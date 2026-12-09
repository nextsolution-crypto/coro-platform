import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import { projectReadWhere } from '../auth/project-access';
import { canonicalJson } from '../client-purge/client-purge.service';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeLabel, parseBaselineCsv } from './zoho-csv';

/**
 * Mesure du pilote (déc. 2026) : prouver le gain de temps de CORO.
 * Côté CORO, les heures saisies sur les tâches du projet du pilote (journalisées
 * par déclencheur, voir TaskTimeEntryHistory) et les minutes actives mesurées ;
 * côté témoin, les heures importées de l'export Zoho, classées dans les mêmes
 * étapes. Le rapport figé est scellé (SHA-256) et ne nomme ni le client ni le
 * projet : il survit à la purge des données réelles.
 */

export type Actor = { userId: string; organizationId: string; role: string };

export const UNCLASSIFIED = 'NON CLASSÉ';
const STANDARD_CATEGORIES = [
  'PRÉPARATION',
  'OPÉRATION',
  'VÉRIFICATIONS INTERNES',
  'APPROBATION CLIENT',
  'MANUTENTION',
  'ADMINISTRATION',
];
const MAX_CSV_BYTES = 2 * 1024 * 1024;
const round = (value: number) => Math.round(value * 100) / 100;

export type TimeReport = {
  label: string;
  baselineLabel: string;
  generatedAt: string;
  period: { from: string | null; to: string | null };
  coro: {
    totalHours: number;
    entries: number;
    people: number;
    byCategory: Record<string, number>;
    byTask: Array<{ category: string; taskTitle: string; hours: number }>;
    integrity: {
      sameDayPct: number;
      nextDayPct: number;
      laterPct: number;
      edits: number;
      deletions: number;
      journalSince: string | null;
    };
    activeHours: number;
    activeDays: number;
  };
  baseline: {
    totalHours: number;
    entries: number;
    people: number;
    byCategory: Record<string, number>;
    byTask: Array<{ category: string; taskTitle: string; hours: number }>;
    unclassifiedHours: number;
    importedAt: string | null;
  };
  comparison: {
    categories: Array<{
      category: string;
      coro: number;
      baseline: number;
      deltaHours: number;
      deltaPct: number | null;
    }>;
    gainHours: number;
    gainPct: number | null;
  };
};

const civilKey = (date: Date) => date.toISOString().slice(0, 10);
const torontoKey = (date: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
const dayDiff = (later: string, earlier: string) =>
  Math.round(
    (Date.parse(`${later}T12:00:00Z`) - Date.parse(`${earlier}T12:00:00Z`)) /
      86_400_000,
  );

@Injectable()
export class TimeComparisonService {
  constructor(private readonly prisma: PrismaService) {}

  /** Organisation visée : la sienne, ou celle demandée par un super-administrateur. */
  scopeOrganization(actor: Actor, requested?: string) {
    if (!['ADMIN', 'SUPER_ADMIN'].includes(actor.role))
      throw new ForbiddenException('Accès interdit');
    if (requested && requested !== actor.organizationId) {
      if (actor.role !== 'SUPER_ADMIN')
        throw new ForbiddenException('Accès interdit');
      return requested;
    }
    return actor.organizationId;
  }

  async list(organizationId: string) {
    return this.prisma.timeComparison.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        label: true,
        baselineLabel: true,
        status: true,
        coroProjectId: true,
        createdAt: true,
        frozenAt: true,
        sha256: true,
      },
    });
  }

  async projects(organizationId: string) {
    return this.prisma.project.findMany({
      where: { organizationId, isActive: true },
      orderBy: { updatedAt: 'desc' },
      take: 500,
      select: {
        id: true,
        name: true,
        documentType: true,
        year: true,
        client: { select: { name: true } },
        building: { select: { name: true } },
      },
    });
  }

  async create(
    organizationId: string,
    actor: Actor,
    input: { label?: string; coroProjectId?: string; baselineLabel?: string },
  ) {
    const label = input.label?.trim();
    if (!label || label.length > 120)
      throw new BadRequestException(
        'Nom de la mesure requis (120 caractères maximum).',
      );
    const project = await this.prisma.project.findFirst({
      where: { id: input.coroProjectId ?? '', organizationId },
      select: { id: true },
    });
    if (!project)
      throw new NotFoundException(
        'Projet CORO introuvable dans cette organisation.',
      );
    return this.prisma.timeComparison.create({
      data: {
        organizationId,
        label,
        coroProjectId: project.id,
        baselineLabel:
          input.baselineLabel?.trim().slice(0, 120) ||
          'Méthode habituelle (Zoho)',
        createdById: actor.userId,
      },
    });
  }

  async get(organizationId: string, id: string) {
    const comparison = await this.prisma.timeComparison.findFirst({
      where: { id, organizationId },
    });
    if (!comparison) throw new NotFoundException('Mesure introuvable.');
    const project = await this.prisma.project.findFirst({
      where: { id: comparison.coroProjectId, organizationId },
      select: { id: true, name: true, client: { select: { name: true } } },
    });
    const report =
      comparison.status === 'FROZEN'
        ? (comparison.frozenReport as unknown as TimeReport)
        : await this.buildReport(comparison);
    return { ...comparison, frozenReport: undefined, project, report };
  }

  // ── Import des heures témoins ───────────────────────────────────────────

  async previewBaseline(organizationId: string, id: string, csv: string) {
    const comparison = await this.openComparison(organizationId, id);
    const parsed = this.parse(csv);
    const suggest = await this.categorySuggester(
      comparison.coroProjectId,
      organizationId,
    );
    const groups = new Map<
      string,
      {
        key: string;
        taskList: string | null;
        taskTitle: string;
        hours: number;
        lines: number;
        suggestedCategory: string;
      }
    >();
    for (const row of parsed.rows) {
      const key = this.groupKey(row.taskList, row.taskTitle);
      const group = groups.get(key) ?? {
        key,
        taskList: row.taskList,
        taskTitle: row.taskTitle,
        hours: 0,
        lines: 0,
        suggestedCategory: suggest(row.taskList, row.taskTitle),
      };
      group.hours = round(group.hours + row.hours);
      group.lines++;
      groups.set(key, group);
    }
    return {
      columns: parsed.columns,
      errors: parsed.errors,
      rows: parsed.rows.length,
      totalHours: round(parsed.rows.reduce((sum, row) => sum + row.hours, 0)),
      people: [
        ...new Set(parsed.rows.map((row) => row.personName).filter(Boolean)),
      ],
      categories: [
        ...new Set([
          ...STANDARD_CATEGORIES,
          ...(await this.coroCategories(comparison.coroProjectId)),
          UNCLASSIFIED,
        ]),
      ],
      groups: [...groups.values()].sort((a, b) => b.hours - a.hours),
    };
  }

  async importBaseline(
    organizationId: string,
    id: string,
    input: { csv?: string; mapping?: Record<string, string> },
  ) {
    const comparison = await this.openComparison(organizationId, id);
    const parsed = this.parse(input.csv ?? '');
    if (parsed.errors.length)
      throw new BadRequestException({
        message:
          'Le fichier contient des lignes illisibles : corrigez-les avant l’import.',
        errors: parsed.errors.slice(0, 50),
      });
    if (!parsed.rows.length)
      throw new BadRequestException('Aucune heure à importer.');
    const mapping = input.mapping ?? {};
    const suggest = await this.categorySuggester(
      comparison.coroProjectId,
      organizationId,
    );
    const batch = crypto.randomUUID();
    const data = parsed.rows.map((row) => {
      const chosen =
        mapping[this.groupKey(row.taskList, row.taskTitle)]?.trim();
      return {
        comparisonId: comparison.id,
        organizationId,
        workDate: row.workDate,
        hours: row.hours,
        taskTitle: row.taskTitle,
        taskList: row.taskList,
        category: (chosen || suggest(row.taskList, row.taskTitle)).slice(0, 80),
        personName: row.personName,
        note: row.note,
        importBatchId: batch,
      };
    });
    // Un nouvel import remplace le précédent (export Zoho complet à chaque fois).
    await this.prisma.$transaction([
      this.prisma.timeComparisonBaselineEntry.deleteMany({
        where: { comparisonId: comparison.id },
      }),
      this.prisma.timeComparisonBaselineEntry.createMany({ data }),
    ]);
    return {
      imported: data.length,
      totalHours: round(data.reduce((sum, row) => sum + row.hours, 0)),
    };
  }

  // ── Gel du rapport ─────────────────────────────────────────────────────

  async freeze(
    organizationId: string,
    id: string,
    actor: Actor,
    confirmLabel?: string,
  ) {
    const comparison = await this.openComparison(organizationId, id);
    if ((confirmLabel ?? '').trim() !== comparison.label.trim())
      throw new BadRequestException(
        'Confirmation refusée : saisir exactement le nom de la mesure.',
      );
    const report = await this.buildReport(comparison);
    if (!report.coro.entries || !report.baseline.entries)
      throw new ConflictException(
        'Il faut des heures des deux côtés avant de figer le rapport.',
      );
    const sha256 = crypto
      .createHash('sha256')
      .update(canonicalJson(report))
      .digest('hex');
    return this.prisma.timeComparison.update({
      where: { id: comparison.id },
      data: {
        status: 'FROZEN',
        frozenAt: new Date(),
        frozenById: actor.userId,
        frozenReport: report as unknown as Prisma.InputJsonValue,
        sha256,
      },
    });
  }

  async deleteOpen(organizationId: string, id: string) {
    const comparison = await this.openComparison(organizationId, id);
    await this.prisma.timeComparison.delete({ where: { id: comparison.id } });
    return { deleted: true };
  }

  // ── Calcul ─────────────────────────────────────────────────────────────

  async buildReport(comparison: {
    id: string;
    organizationId: string;
    coroProjectId: string;
    label: string;
    baselineLabel: string;
  }): Promise<TimeReport> {
    const { organizationId, coroProjectId } = comparison;
    const entries = await this.prisma.taskTimeEntry.findMany({
      where: { organizationId, task: { projectId: coroProjectId } },
      select: {
        id: true,
        userId: true,
        date: true,
        heures: true,
        createdAt: true,
        task: { select: { categoryName: true, taskTitle: true } },
      },
    });
    const history = await this.prisma.taskTimeEntryHistory.findMany({
      where: { organizationId, projectId: coroProjectId },
      select: { operation: true, occurredAt: true },
      orderBy: { occurredAt: 'asc' },
    });
    const baseline = await this.prisma.timeComparisonBaselineEntry.findMany({
      where: { comparisonId: comparison.id },
      orderBy: { workDate: 'asc' },
    });
    const minutes = await this.prisma.projectActiveMinute.findMany({
      where: { organizationId, projectId: coroProjectId },
      select: { minute: true, userId: true },
    });

    const loggers = new Set(entries.map((entry) => entry.userId));
    const activeMinutes = minutes.filter((row) => loggers.has(row.userId));
    const coroByCategory: Record<string, number> = {};
    const coroByTask = new Map<
      string,
      { category: string; taskTitle: string; hours: number }
    >();
    let sameDay = 0;
    let nextDay = 0;
    let later = 0;
    for (const entry of entries) {
      const category = entry.task.categoryName?.trim() || UNCLASSIFIED;
      coroByCategory[category] = round(
        (coroByCategory[category] ?? 0) + entry.heures,
      );
      const key = `${category}|${entry.task.taskTitle}`;
      const task = coroByTask.get(key) ?? {
        category,
        taskTitle: entry.task.taskTitle,
        hours: 0,
      };
      task.hours = round(task.hours + entry.heures);
      coroByTask.set(key, task);
      const lag = dayDiff(torontoKey(entry.createdAt), civilKey(entry.date));
      if (lag <= 0) sameDay += entry.heures;
      else if (lag === 1) nextDay += entry.heures;
      else later += entry.heures;
    }
    const coroTotal = round(
      entries.reduce((sum, entry) => sum + entry.heures, 0),
    );
    const pct = (value: number, total: number) =>
      total ? round((value / total) * 100) : 0;

    const baseByCategory: Record<string, number> = {};
    const baseByTask = new Map<
      string,
      { category: string; taskTitle: string; hours: number }
    >();
    for (const row of baseline) {
      baseByCategory[row.category] = round(
        (baseByCategory[row.category] ?? 0) + row.hours,
      );
      const key = `${row.category}|${row.taskTitle}`;
      const task = baseByTask.get(key) ?? {
        category: row.category,
        taskTitle: row.taskTitle,
        hours: 0,
      };
      task.hours = round(task.hours + row.hours);
      baseByTask.set(key, task);
    }
    const baseTotal = round(baseline.reduce((sum, row) => sum + row.hours, 0));

    const order = [...STANDARD_CATEGORIES, UNCLASSIFIED];
    const categories = [
      ...new Set([
        ...Object.keys(coroByCategory),
        ...Object.keys(baseByCategory),
      ]),
    ].sort(
      (a, b) =>
        (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) -
          (order.indexOf(b) < 0 ? 99 : order.indexOf(b)) ||
        a.localeCompare(b, 'fr'),
    );
    const dates = [
      ...entries.map((entry) => civilKey(entry.date)),
      ...baseline.map((row) => civilKey(row.workDate)),
    ].sort();

    return {
      label: comparison.label,
      baselineLabel: comparison.baselineLabel,
      generatedAt: new Date().toISOString(),
      period: { from: dates[0] ?? null, to: dates[dates.length - 1] ?? null },
      coro: {
        totalHours: coroTotal,
        entries: entries.length,
        people: new Set(entries.map((entry) => entry.userId)).size,
        byCategory: coroByCategory,
        byTask: [...coroByTask.values()].sort((a, b) => b.hours - a.hours),
        integrity: {
          sameDayPct: pct(sameDay, coroTotal),
          nextDayPct: pct(nextDay, coroTotal),
          laterPct: pct(later, coroTotal),
          edits: history.filter((row) => row.operation === 'UPDATE').length,
          deletions: history.filter((row) => row.operation === 'DELETE').length,
          journalSince: history[0]?.occurredAt.toISOString() ?? null,
        },
        // Seulement les personnes qui ont saisi des heures sur le projet (pas les réviseurs).
        activeHours: round(activeMinutes.length / 60),
        activeDays: new Set(activeMinutes.map((row) => torontoKey(row.minute)))
          .size,
      },
      baseline: {
        totalHours: baseTotal,
        entries: baseline.length,
        people: new Set(baseline.map((row) => row.personName).filter(Boolean))
          .size,
        byCategory: baseByCategory,
        byTask: [...baseByTask.values()].sort((a, b) => b.hours - a.hours),
        unclassifiedHours: baseByCategory[UNCLASSIFIED] ?? 0,
        importedAt: baseline[0]?.createdAt.toISOString() ?? null,
      },
      comparison: {
        categories: categories.map((category) => {
          const coro = coroByCategory[category] ?? 0;
          const base = baseByCategory[category] ?? 0;
          return {
            category,
            coro,
            baseline: base,
            deltaHours: round(base - coro),
            deltaPct: base ? round(((base - coro) / base) * 100) : null,
          };
        }),
        gainHours: round(baseTotal - coroTotal),
        gainPct: baseTotal
          ? round(((baseTotal - coroTotal) / baseTotal) * 100)
          : null,
      },
    };
  }

  // ── Outils ─────────────────────────────────────────────────────────────

  private async openComparison(organizationId: string, id: string) {
    const comparison = await this.prisma.timeComparison.findFirst({
      where: { id, organizationId },
    });
    if (!comparison) throw new NotFoundException('Mesure introuvable.');
    if (comparison.status === 'FROZEN')
      throw new ConflictException(
        'Ce rapport est figé : il ne peut plus être modifié.',
      );
    return comparison;
  }

  private parse(csv: string) {
    if (!csv?.trim()) throw new BadRequestException('Fichier CSV vide.');
    if (Buffer.byteLength(csv, 'utf8') > MAX_CSV_BYTES)
      throw new BadRequestException('Fichier trop volumineux (2 Mo maximum).');
    return parseBaselineCsv(csv);
  }

  private groupKey(taskList: string | null, taskTitle: string) {
    return `${normalizeLabel(taskList ?? '')}|${normalizeLabel(taskTitle)}`;
  }

  private async coroCategories(projectId: string) {
    return (
      await this.prisma.projectTask.findMany({
        where: { projectId },
        distinct: ['categoryName'],
        select: { categoryName: true },
      })
    ).map((task) => task.categoryName);
  }

  /** Étape proposée : nom de liste = étape, sinon tâche du projet ou du modèle portant le même titre. */
  private async categorySuggester(projectId: string, organizationId: string) {
    const known = new Map<string, string>();
    for (const category of [
      ...STANDARD_CATEGORIES,
      ...(await this.coroCategories(projectId)),
    ])
      known.set(normalizeLabel(category), category);
    const titles = new Map<string, string>();
    const tasks = await this.prisma.projectTask.findMany({
      where: { projectId, organizationId },
      select: { taskTitle: true, categoryName: true },
    });
    const templates = await this.prisma.taskTemplate.findMany({
      where: {
        isActive: true,
        OR: [{ organizationId: null }, { organizationId }],
      },
      select: { taskTitle: true, categoryName: true },
    });
    for (const item of [...templates, ...tasks])
      titles.set(normalizeLabel(item.taskTitle), item.categoryName);
    return (taskList: string | null, taskTitle: string) =>
      known.get(normalizeLabel(taskList ?? '')) ??
      titles.get(normalizeLabel(taskTitle)) ??
      UNCLASSIFIED;
  }

  // ── Minutes actives ────────────────────────────────────────────────────

  async recordActiveMinute(actor: Actor, projectId: string, surface?: string) {
    const project = await this.prisma.project.findFirst({
      where: { AND: [{ id: projectId }, projectReadWhere(actor)] },
      select: { id: true },
    });
    if (!project) throw new NotFoundException('Projet introuvable.');
    // Minimisation (Loi 25) : le temps actif n'est noté que sur un projet
    // désigné pour une mesure en cours, jamais sur les autres projets.
    const measured = await this.prisma.timeComparison.findFirst({
      where: {
        organizationId: actor.organizationId,
        coroProjectId: projectId,
        status: 'OPEN',
      },
      select: { id: true },
    });
    if (!measured) return { ok: true, measured: false };
    const minute = new Date();
    minute.setUTCSeconds(0, 0);
    await this.prisma.projectActiveMinute.createMany({
      data: [
        {
          organizationId: actor.organizationId,
          projectId,
          userId: actor.userId,
          minute,
          surface:
            (surface ?? 'project').replace(/[^a-z-]/gi, '').slice(0, 30) ||
            'project',
        },
      ],
      skipDuplicates: true,
    });
    return { ok: true, measured: true };
  }
}
