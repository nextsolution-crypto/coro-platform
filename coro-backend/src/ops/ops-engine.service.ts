import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';
import { IncidentNotificationDispatcherService } from '../occupancy/incident-notification-dispatcher.service';
import { OpsDefinition, OpsStep } from './ops-definition';
import {
  ConditionContext,
  RunStepState,
  coordinatorPreview,
  coveredSentinelleRoles,
  evaluateCondition,
  laneAssignment,
  localClock,
  nextTransitions,
  runFinished,
} from './ops-run-planner';

/**
 * CORO Ops — moteur d'exécution (lot 1c).
 *
 * Fourni par le module occupancy (sans dépendre d'IncidentService, pour
 * éviter une dépendance circulaire). L'incident décide du mode au
 * déclenchement : protocole approuvé + bascule du client ouverte → Ops,
 * sinon l'ancien mode, inchangé.
 */
export interface OpsActiveVersion {
  protocolId: string;
  versionId: string;
  versionNumber: number;
  definition: OpsDefinition;
}

type Tx = any;

const PORTAL_URL = process.env.CLIENT_PORTAL_URL || 'https://client.getcoro.io';
const OPS_LINK_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_CASCADE = 500;
/** Membre en relais radio : rappel à la console après ce silence (10 min par défaut). */
const RADIO_SILENCE_MS = (Number(process.env.OPS_RADIO_SILENCE_MINUTES) > 0 ? Number(process.env.OPS_RADIO_SILENCE_MINUTES) : 10) * 60 * 1000;

type AssigneeMode = 'MEMBER' | 'RADIO' | 'QUIET' | 'DELEGATED' | 'CONSOLE';

/**
 * Menace active : aucun avis d'étape n'est envoyé aux téléphones (un
 * téléphone qui sonne peut trahir une cachette). Les étapes des membres sont
 * suivies et confirmées à la console, comme pour un relais radio.
 */
export const isQuietIncident = (incident: { type?: string | null } | null | undefined) => incident?.type === 'ACTIVE_THREAT';
export type OpsDoneBy = { type: 'USER' | 'CLIENT_USER' | 'SYSTEM'; id: string; label: string };

/** Nom court d'un membre : « Jean T. ». */
export function shortName(member: { firstName?: string | null; lastName?: string | null } | null | undefined) {
  if (!member) return '';
  const last = String(member.lastName ?? '').trim();
  return `${String(member.firstName ?? '').trim()}${last ? ` ${last[0].toUpperCase()}.` : ''}`.trim();
}

/**
 * Titre et consigne d'une tâche selon qui l'exécute. À la console, le rôle
 * est rappelé (sauf pour le coordonnateur) : la liste mélange plusieurs rôles.
 */
export function taskWording(step: OpsStep, laneLabel: string, mode: AssigneeMode, member: { firstName?: string | null; lastName?: string | null } | null, originFloor?: string | null, laneLabelEN?: string) {
  const who = member ? ` (${shortName(member)})` : '';
  const laneEN = laneLabelEN || laneLabel;
  const consoleRole = mode === 'CONSOLE' && step.lane !== 'ROLE-CU' && step.lane !== 'SYSTEM';
  const prefix =
    mode === 'DELEGATED' ? `À déléguer — ${laneLabel} : `
    : mode === 'RADIO' ? `Par radio — ${laneLabel}${who} : `
    : mode === 'QUIET' ? `Sans avis (menace) — ${laneLabel}${who} : `
    : consoleRole ? `${laneLabel} : `
    : '';
  const prefixEN =
    mode === 'DELEGATED' ? `To delegate — ${laneEN}: `
    : mode === 'RADIO' ? `By radio — ${laneEN}${who}: `
    : mode === 'QUIET' ? `No alert (threat) — ${laneEN}${who}: `
    : consoleRole ? `${laneEN}: `
    : '';
  const baseTitle = step.kind === 'WAIT' ? `Attendre : ${step.title}` : step.title;
  const titleEN0 = step.titleEN || step.title;
  const baseTitleEN = step.kind === 'WAIT' ? `Wait: ${titleEN0}` : titleEN0;
  const floorHint = step.originFloorFirst && originFloor ? ` Commencez par l’étage d’origine : ${originFloor}.` : '';
  const floorHintEN = step.originFloorFirst && originFloor ? ` Start with the floor of origin: ${originFloor}.` : '';
  return {
    title: `${prefix}${baseTitle}`,
    text: `${prefix}${step.text || baseTitle}${floorHint}`,
    titleEN: `${prefixEN}${baseTitleEN}`,
    textEN: `${prefixEN}${step.textEN || (step.titleEN ? baseTitleEN : step.text || baseTitleEN)}${floorHintEN}`,
  };
}

/** Même phrase (au point final près) : la consigne ne répète pas le titre. */
export function sameText(a: string, b: string) {
  const norm = (v: string) => String(v ?? '').replace(/[\s.…:;]+$/u, '').trim().toLowerCase();
  return norm(a) === norm(b);
}

function esc(value: string) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

@Injectable()
export class OpsEngineService {
  private readonly logger = new Logger(OpsEngineService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly dispatcher?: IncidentNotificationDispatcherService,
  ) {}

  // ── Choix du mode ────────────────────────────────────────────────────────

  /** Version approuvée qui pilote ce type d'incident, ou null (ancien mode). */
  async activeVersionFor(organizationId: string, buildingId: string, incidentType: string): Promise<OpsActiveVersion | null> {
    const building = await this.prisma.building.findFirst({ where: { id: buildingId, organizationId }, select: { client: { select: { opsEngineEnabled: true } } } });
    if (!building?.client?.opsEngineEnabled) return null;
    const protocol = await this.prisma.opsProtocol.findFirst({
      where: { organizationId, buildingId, key: `incident:${incidentType}`, archivedAt: null, activeVersionId: { not: null } },
      select: { id: true, activeVersionId: true },
    });
    if (!protocol?.activeVersionId) return null;
    const version = await this.prisma.opsProtocolVersion.findFirst({ where: { id: protocol.activeVersionId, protocolId: protocol.id, status: 'APPROVED' } });
    if (!version) return null;
    return { protocolId: protocol.id, versionId: version.id, versionNumber: version.versionNumber, definition: version.definition as unknown as OpsDefinition };
  }

  coordinatorPreview(version: OpsActiveVersion) {
    return coordinatorPreview(version.definition, `OPS-v${version.versionNumber}`);
  }

  coveredRoles(version: OpsActiveVersion | null): Set<string> {
    return version ? coveredSentinelleRoles(version.definition) : new Set();
  }

  /** Rôles couverts par le déroulement en attente d'un incident (pré-alerte). */
  async coveredRolesForIncident(tx: Tx, incidentEventId: string): Promise<Set<string>> {
    const run = await tx.opsRun.findFirst({ where: { incidentEventId, status: { in: ['PENDING', 'RUNNING'] } }, select: { versionId: true } });
    if (!run) return new Set();
    const version = await tx.opsProtocolVersion.findUnique({ where: { id: run.versionId }, select: { definition: true } });
    return version ? coveredSentinelleRoles(version.definition as OpsDefinition) : new Set();
  }

  // ── Cycle de vie du déroulement ─────────────────────────────────────────

  /** Crée le déroulement de l'incident ; le démarre tout de suite sauf en pré-alerte. */
  async createRun(tx: Tx, incident: { id: string; organizationId: string; buildingId: string; isExercise: boolean }, version: OpsActiveVersion, start: boolean) {
    const run = await tx.opsRun.create({
      data: {
        organizationId: incident.organizationId,
        buildingId: incident.buildingId,
        protocolId: version.protocolId,
        versionId: version.versionId,
        versionNumber: version.versionNumber,
        incidentEventId: incident.id,
        status: 'PENDING',
        isExercise: incident.isExercise,
      },
    });
    await tx.opsRunStep.createMany({
      data: version.definition.steps.map((s) => ({ runId: run.id, stepId: s.id, kind: s.kind, lane: s.lane, title: s.title.slice(0, 160) })),
    });
    await tx.incidentLog.create({
      data: { incidentEventId: incident.id, action: `Protocole CORO Ops v${version.versionNumber} appliqué`, details: `${version.definition.steps.length} étapes · ${version.definition.lanes.length} rôles`, isAutomatic: true },
    });
    if (start) await this.startRun(tx, run.id);
    return run;
  }

  /** Pré-alerte confirmée : le déroulement en attente démarre. */
  async startPendingRun(tx: Tx, incidentEventId: string) {
    const run = await tx.opsRun.findFirst({ where: { incidentEventId, status: 'PENDING' }, select: { id: true } });
    if (run) await this.startRun(tx, run.id);
  }

  private async startRun(tx: Tx, runId: string) {
    const claimed = await tx.opsRun.updateMany({ where: { id: runId, status: 'PENDING' }, data: { status: 'RUNNING', startedAt: new Date() } });
    if (claimed.count === 1) await this.advance(tx, runId);
  }

  async cancelForIncident(tx: Tx, incidentEventId: string, reason: string) {
    const run = await tx.opsRun.findFirst({ where: { incidentEventId, status: { in: ['PENDING', 'RUNNING'] } }, select: { id: true } });
    if (!run) return;
    const now = new Date();
    await tx.opsRun.update({ where: { id: run.id }, data: { status: 'CANCELLED', cancelledAt: now, cancelReason: reason.slice(0, 200) } });
    await tx.opsRunStep.updateMany({ where: { runId: run.id, status: { in: ['WAITING', 'ACTIVE'] } }, data: { status: 'CANCELLED', finishedAt: now, dueAt: null } });
  }

  /** Une tâche d'incident liée à une étape Ops est terminée : l'étape l'est, la suite démarre. */
  async onTaskCompleted(taskId: string, doneBy?: OpsDoneBy | null) {
    const task = await this.prisma.incidentTask.findUnique({ where: { id: taskId }, select: { opsRunStepId: true, status: true, incidentEventId: true } });
    if (!task?.opsRunStepId || task.status !== 'COMPLETED') return { advanced: false };
    return this.prisma.$transaction(async (tx: Tx) => {
      const step = await tx.opsRunStep.findUnique({ where: { id: task.opsRunStepId }, select: { id: true, runId: true, status: true, lockVersion: true, title: true } });
      if (!step || step.status !== 'ACTIVE') return { advanced: false };
      const claimed = await tx.opsRunStep.updateMany({ where: { id: step.id, status: 'ACTIVE', lockVersion: step.lockVersion }, data: { status: 'DONE', finishedAt: new Date(), dueAt: null, ...(doneBy ? { doneByType: doneBy.type, doneById: doneBy.id, doneByLabel: doneBy.label.slice(0, 120) } : {}), lockVersion: { increment: 1 } } });
      if (claimed.count !== 1) return { advanced: false };
      await this.advance(tx, step.runId);
      return { advanced: true };
    }, { maxWait: 10_000, timeout: 30_000 });
  }

  /**
   * Fait progresser le déroulement : démarre les étapes prêtes, ignore celles
   * dont aucune branche n'est retenue, évalue les conditions (cascade), puis
   * clôt le déroulement quand tout est terminé.
   */
  async advance(tx: Tx, runId: string) {
    const run = await tx.opsRun.findUnique({ where: { id: runId }, include: { steps: true } });
    if (!run || run.status !== 'RUNNING') return;
    const version = await tx.opsProtocolVersion.findUnique({ where: { id: run.versionId }, select: { definition: true } });
    if (!version) return;
    const definition = version.definition as OpsDefinition;
    const byId = new Map(definition.steps.map((s) => [s.id, s]));
    const laneLabels = new Map(definition.lanes.map((l) => [l.roleCode, l.label]));
    const laneLabelsEN = new Map(definition.lanes.map((l) => [l.roleCode, l.labelEN ?? l.label]));
    const rows = new Map<string, any>(run.steps.map((s: any) => [s.stepId, s]));
    const states: Record<string, RunStepState> = {};
    for (const s of run.steps) states[s.stepId] = { status: s.status, outcome: s.outcome };

    let ctx: (ConditionContext & { incident: any; building: any; members: any[] }) | null = null;
    const context = async () => (ctx ??= await this.context(tx, run.incidentEventId, run.buildingId));
    const notified = new Set<string>(
      run.incidentEventId
        ? (await tx.incidentTask.findMany({ where: { incidentEventId: run.incidentEventId, opsRunStepId: { not: null }, employeeId: { not: null } }, select: { employeeId: true } })).map((t: any) => t.employeeId)
        : [],
    );

    for (let guard = 0; guard < MAX_CASCADE; guard += 1) {
      const { activate, skip } = nextTransitions(definition, states);
      if (activate.length === 0 && skip.length === 0) break;
      const now = new Date();
      for (const id of skip) {
        states[id] = { status: 'SKIPPED' };
        await tx.opsRunStep.update({ where: { id: rows.get(id).id }, data: { status: 'SKIPPED', finishedAt: now } });
        await this.log(tx, run, `Étape non requise : ${byId.get(id)?.title ?? id}`, 'Branche non retenue par une condition du protocole.');
      }
      for (const id of activate) {
        const step = byId.get(id)!;
        const row = rows.get(id);
        if (step.kind === 'CONDITION') {
          const answer = evaluateCondition(step, await context()) ? 'YES' : 'NO';
          states[id] = { status: 'DONE', outcome: answer };
          await tx.opsRunStep.update({ where: { id: row.id }, data: { status: 'DONE', outcome: answer, activatedAt: now, finishedAt: now } });
          await this.log(tx, run, `Condition « ${step.title} » : ${answer === 'YES' ? 'oui' : 'non'}`);
          continue;
        }
        if (step.kind === 'WAIT' && step.wait?.mode === 'DURATION') {
          states[id] = { status: 'ACTIVE' };
          await tx.opsRunStep.update({ where: { id: row.id }, data: { status: 'ACTIVE', activatedAt: now, dueAt: new Date(now.getTime() + (step.wait.seconds ?? 60) * 1000) } });
          continue;
        }
        states[id] = { status: 'ACTIVE' };
        // Routine (sans incident) : l'étape devient une case à cocher dans CORO.
        const created = run.incidentEventId ? await this.createTask(tx, await context(), run, row, step, notified, laneLabels.get(step.lane) ?? step.lane, laneLabelsEN.get(step.lane)) : null;
        await tx.opsRunStep.update({
          where: { id: row.id },
          data: {
            status: 'ACTIVE',
            activatedAt: now,
            incidentTaskId: created?.taskId ?? null,
            dueAt: step.kind === 'WAIT' && step.wait?.reminderSeconds ? new Date(now.getTime() + step.wait.reminderSeconds * 1000) : created?.dueAt ?? null,
          },
        });
      }
    }

    if (runFinished(definition, states)) {
      await tx.opsRun.update({ where: { id: run.id }, data: { status: 'COMPLETED', completedAt: new Date() } });
      await this.log(tx, run, `Protocole CORO Ops v${run.versionNumber} terminé`, 'Toutes les étapes sont faites ou non requises.');
    }
  }

  private async log(tx: Tx, run: { incidentEventId: string | null }, action: string, details?: string) {
    if (!run.incidentEventId) return;
    await tx.incidentLog.create({ data: { incidentEventId: run.incidentEventId, action, details: details ?? null, isAutomatic: true } });
  }

  /** Situation lue au moment où une condition est atteinte (Sentinelle + incident). */
  private async context(tx: Tx, incidentEventId: string | null, buildingId: string) {
    const [incident, building, present, occupants] = await Promise.all([
      incidentEventId ? tx.incidentEvent.findUnique({ where: { id: incidentEventId } }) : Promise.resolve(null),
      tx.building.findUnique({ where: { id: buildingId }, select: { id: true, name: true, address: true, city: true, timeZone: true, responsableEmail: true } }),
      tx.occupancyRecord.findMany({ where: { buildingId, status: 'IN', type: 'EMPLOYE' }, select: { employeeId: true } }),
      tx.occupancyRecord.count({ where: { buildingId, status: 'IN' } }),
    ]);
    const ids = present.map((r: any) => r.employeeId).filter(Boolean);
    const members = ids.length
      ? await tx.buildingEmployee.findMany({ where: { id: { in: ids }, buildingId, isActive: true, isEmergencyMember: true }, include: { emergencyRoles: { orderBy: { priority: 'asc' } } } })
      : [];
    const presentRoles = new Set<string>(members.flatMap((m: any) => m.emergencyRoles.map((r: any) => r.role)));
    const clock = localClock(building?.timeZone);
    return {
      incident,
      building,
      members,
      isExercise: Boolean(incident?.isExercise),
      originFloor: incident?.originFloor ?? null,
      alarmStage: incident?.alarmStage ?? null,
      presentRoles,
      occupants,
      localHour: clock.hour,
      localWeekday: clock.weekday,
    };
  }

  /** Membres présents d'un rôle, titulaires d'abord puis par priorité. */
  private membersFor(members: any[], role: string) {
    const rank = (m: any) => {
      const r = m.emergencyRoles.find((x: any) => x.role === role);
      return (r?.assignType === 'PRIMARY' ? 0 : 1000) + (r?.priority ?? 999);
    };
    return members.filter((m) => m.emergencyRoles.some((r: any) => r.role === role)).sort((a, b) => rank(a) - rank(b));
  }

  private async createTask(tx: Tx, ctx: any, run: any, row: any, step: OpsStep, notified: Set<string>, laneLabel: string, laneLabelEN?: string): Promise<{ taskId: string; dueAt: Date | null }> {
    const now = new Date();
    const incident = ctx.incident;
    const assignment = step.kind === 'WAIT' ? ({ mode: 'CONSOLE' } as const) : laneAssignment(step.lane);
    const escalation = step.escalation ?? [];
    let employee: any = null;
    let alternates: any[] = [];
    let delegated = false;
    if (assignment.mode === 'MEMBER') {
      const candidates = this.membersFor(ctx.members, assignment.sentinelleRole);
      employee = candidates[0] ?? null;
      alternates = escalation.includes('ALTERNATE') ? candidates.slice(1, 3) : [];
      delegated = !employee;
    } else if (step.lane === 'ROLE-CU' && escalation.includes('ALTERNATE')) {
      // Coordonnateur : le premier présent tient la console ; les suivants sont ses suppléants.
      alternates = this.membersFor(ctx.members, 'COORDINATOR').slice(1, 3);
    }
    // Relais radio : l'étape est confirmée par la console, sans lien ni relance au suppléant.
    const radio = Boolean(employee?.radioRelay);
    const quiet = Boolean(employee) && !radio && isQuietIncident(incident);
    const atConsole = radio || quiet;
    if (atConsole) alternates = [];
    const ack = step.kind === 'TASK' && step.ackSeconds && !atConsole ? step.ackSeconds * 1000 : null;
    const policy = ack
      ? {
          version: 1,
          severity: 'NORMAL',
          acknowledgmentWindowMs: ack,
          alternateWindowMs: ack,
          maximumAutomaticAlternateLevels: alternates.length,
          escalation,
          configuredAt: now.toISOString(),
          source: 'OPS_PROTOCOL',
          regulatoryClaim: false,
        }
      : null;
    const mode: AssigneeMode = delegated ? 'DELEGATED' : radio ? 'RADIO' : quiet ? 'QUIET' : employee ? 'MEMBER' : 'CONSOLE';
    const { title, text, titleEN, textEN } = taskWording(step, laneLabel, mode, employee, incident?.originFloor, laneLabelEN);
    const withLink = Boolean(employee) && !atConsole;
    const task = await tx.incidentTask.create({
      data: {
        incidentEventId: run.incidentEventId,
        employeeId: employee?.id ?? null,
        role: (assignment.mode === 'MEMBER' && employee ? assignment.sentinelleRole : 'COORDINATOR') as any,
        title: title.slice(0, 100),
        titleEN: titleEN.slice(0, 160),
        stepId: `ops:${step.id}`,
        stepText: text.slice(0, 2000),
        stepTextEN: textEN.slice(0, 2000),
        stepOrder: 0,
        isCoordinatorStep: !withLink,
        viaRadio: radio,
        status: 'PENDING',
        severity: 'NORMAL',
        alternateEmployeeIds: alternates.map((m) => m.id),
        ackToken: withLink ? randomUUID() : null,
        ackExpiresAt: withLink ? new Date(now.getTime() + OPS_LINK_TTL_MS) : null,
        ackDeadlineAt: ack ? new Date(now.getTime() + ack) : null,
        ackPolicySnapshot: policy as any,
        nextEscalationAt: ack ? new Date(now.getTime() + ack) : null,
        notifiedAt: now,
        opsRunStepId: row.id,
      },
    });
    if (delegated) {
      await tx.incidentLog.create({ data: { incidentEventId: run.incidentEventId, action: `Aucun membre présent pour « ${step.title} »`, details: 'Étape confiée à la console pour délégation.', isAutomatic: true } });
    }
    // Avis au membre : sa première étape, et toute étape qui exige un accusé.
    if (withLink && (ack || !notified.has(employee.id)) && !(incident?.status === 'PRE_ALERT')) {
      notified.add(employee.id);
      await this.notifyMember(tx, ctx, employee, task, step, text, textEN, titleEN);
    }
    return { taskId: task.id, dueAt: atConsole ? new Date(now.getTime() + RADIO_SILENCE_MS) : null };
  }

  /**
   * Le membre ne peut pas faire l'étape (« Je ne peux pas ») ou ne l'a pas
   * prise en charge à temps : elle passe au membre présent suivant du même
   * rôle (titulaires d'abord), sinon à la console, à déléguer. Personne ne la
   * reçoit deux fois.
   */
  async handOverTask(taskId: string, reason: 'DECLINED' | 'NO_ANSWER', note?: string | null): Promise<{ ok: false } | { ok: true; outcome: 'MEMBER' | 'RADIO' | 'CONSOLE'; to: string | null }> {
    return this.prisma.$transaction(async (tx: Tx) => {
      const task = await tx.incidentTask.findUnique({
        where: { id: taskId },
        include: { employee: { select: { id: true, firstName: true, lastName: true } }, incidentEvent: { select: { id: true, organizationId: true, buildingId: true, isActive: true, status: true } } },
      });
      const allowed = reason === 'NO_ANSWER' ? ['PENDING'] : ['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'];
      if (!task?.opsRunStepId || !allowed.includes(task.status) || !task.incidentEvent.isActive) return { ok: false as const };
      const row = await tx.opsRunStep.findUnique({ where: { id: task.opsRunStepId }, select: { id: true, stepId: true, status: true, run: { select: { versionId: true, status: true } } } });
      if (!row || row.status !== 'ACTIVE' || row.run.status !== 'RUNNING') return { ok: false as const };
      const version = await tx.opsProtocolVersion.findUnique({ where: { id: row.run.versionId }, select: { definition: true } });
      const definition = version?.definition as OpsDefinition | undefined;
      const step = definition?.steps.find((s) => s.id === row.stepId);
      if (!definition || !step) return { ok: false as const };
      const laneDef = definition.lanes.find((l) => l.roleCode === step.lane);
      const laneLabel = laneDef?.label ?? step.lane;
      const ctx = await this.context(tx, task.incidentEventId, task.incidentEvent.buildingId);
      const declined = Array.from(new Set([...(task.declinedByEmployeeIds ?? []), ...(task.employeeId ? [task.employeeId] : [])]));
      const assignment = laneAssignment(step.lane);
      const policy = (task.ackPolicySnapshot ?? {}) as any;
      const escalation: string[] = Array.isArray(policy.escalation) ? policy.escalation : step.escalation ?? [];
      // Sans réponse, on ne passe au suivant que si le protocole prévoit le suppléant.
      const mayPass = reason === 'DECLINED' || escalation.includes('ALTERNATE');
      const pool = assignment.mode === 'MEMBER' && mayPass ? this.membersFor(ctx.members, assignment.sentinelleRole).filter((m) => !declined.includes(m.id)) : [];
      const next = pool[0] ?? null;
      const radio = Boolean(next?.radioRelay);
      const quiet = Boolean(next) && !radio && isQuietIncident(ctx.incident);
      const atConsole = radio || quiet;
      const mode: AssigneeMode = next ? (radio ? 'RADIO' : quiet ? 'QUIET' : 'MEMBER') : 'DELEGATED';
      const { title, text, titleEN, textEN } = taskWording(step, laneLabel, mode, next, ctx.incident?.originFloor, laneDef?.labelEN);
      const now = new Date();
      const ackMs = next && !atConsole && step.ackSeconds ? step.ackSeconds * 1000 : null;
      const withLink = Boolean(next) && !atConsole;
      const claimed = await tx.incidentTask.updateMany({
        where: { id: task.id, lockVersion: task.lockVersion, status: { in: allowed } },
        data: {
          employeeId: next?.id ?? null,
          role: (next && assignment.mode === 'MEMBER' ? assignment.sentinelleRole : 'COORDINATOR') as any,
          title: title.slice(0, 100),
          titleEN: titleEN.slice(0, 160),
          stepText: text.slice(0, 2000),
          stepTextEN: textEN.slice(0, 2000),
          isCoordinatorStep: !withLink,
          viaRadio: radio,
          status: 'PENDING',
          acknowledgedAt: null,
          ackToken: withLink ? randomUUID() : null,
          ackExpiresAt: withLink ? new Date(now.getTime() + OPS_LINK_TTL_MS) : null,
          ackDeadlineAt: ackMs ? new Date(now.getTime() + ackMs) : null,
          nextEscalationAt: ackMs ? new Date(now.getTime() + ackMs) : null,
          escalationStatus: ackMs ? 'PENDING' : 'CANCELLED',
          escalationLevel: 0,
          escalationCycle: { increment: 1 },
          operatorQueuedAt: null,
          alternateEmployeeIds: pool.slice(1, 3).map((m: any) => m.id),
          declinedByEmployeeIds: declined,
          reassignedAt: now,
          reassignedByType: 'SYSTEM',
          reassignedById: reason === 'DECLINED' ? 'ops-step-declined' : 'ops-no-answer',
          notifiedAt: now,
          lockVersion: { increment: 1 },
        },
      });
      if (claimed.count !== 1) return { ok: false as const };
      await tx.opsRunStep.update({ where: { id: row.id }, data: { dueAt: atConsole ? new Date(now.getTime() + RADIO_SILENCE_MS) : null } });
      const who = task.employee ? `${task.employee.firstName} ${task.employee.lastName}`.trim() : 'Le membre';
      const why = reason === 'DECLINED' ? `${who} ne peut pas faire l’étape « ${step.title} »` : `${who} n’a pas pris en charge l’étape « ${step.title} » à temps`;
      const to = next ? `${next.firstName} ${next.lastName}`.trim() : null;
      await tx.incidentLog.create({
        data: {
          incidentEventId: task.incidentEventId,
          action: next ? `${why} — confiée à ${to}${radio ? ' (par radio)' : ''}` : `${why} — à déléguer par la console`,
          details: [note?.trim() ? `Motif : ${note.trim().slice(0, 300)}` : null, next ? null : 'Aucun autre membre présent de ce rôle.'].filter(Boolean).join(' ') || null,
          isAutomatic: reason === 'NO_ANSWER',
        },
      });
      if (!next && reason === 'NO_ANSWER' && escalation.includes('BUILDING_MANAGER') && this.dispatcher && ctx.building?.responsableEmail) {
        await this.dispatcher.enqueue({ organizationId: task.incidentEvent.organizationId, incidentEventId: task.incidentEventId, channel: 'EMAIL', purpose: 'TASK_ACK_ESCALATION_MANAGER', idempotencyKey: `${task.incidentEventId}:ops-handover:${task.id}:${task.escalationCycle}:manager`, envelope: { destination: ctx.building.responsableEmail, subject: `CORO - Étape sans réponse · ${ctx.building.name}`, html: `<p>Aucune prise en charge pour l’étape « ${esc(step.title)} ». Elle est à déléguer par la console du poste.</p>` } }, tx);
      }
      if (withLink && ctx.incident?.status !== 'PRE_ALERT') {
        const updated = await tx.incidentTask.findUnique({ where: { id: task.id } });
        await this.notifyMember(tx, ctx, next, updated, step, text, textEN, titleEN);
      }
      return { ok: true as const, outcome: next ? (atConsole ? 'RADIO' as const : 'MEMBER' as const) : 'CONSOLE' as const, to };
    }, { maxWait: 10_000, timeout: 30_000 });
  }

  private async notifyMember(tx: Tx, ctx: any, member: any, task: any, step: OpsStep, text: string, textEN?: string, titleEN?: string) {
    if (!this.dispatcher) return;
    const incident = ctx.incident;
    const building = ctx.building;
    const drill = incident.isExercise;
    const prefix = drill ? '[EXERCICE / DRILL] ' : '';
    const link = `${PORTAL_URL}/etape/${task.ackToken}`;
    const minutes = step.ackSeconds ? Math.max(1, Math.round(step.ackSeconds / 60)) : 0;
    const ackLine = minutes ? `Confirmez la prise en charge dans les ${minutes} min.` : 'Confirmez quand c’est fait.';
    const ackLineEN = minutes ? `Confirm you are taking charge within ${minutes} min.` : 'Confirm when it is done.';
    const tEN = titleEN || step.titleEN || step.title;
    const xEN = textEN || step.textEN || text;
    const subject = `${prefix}CORO — ${step.title} / ${tEN} · ${building?.name ?? ''}`.slice(0, 180);
    const block = (lang: 'fr' | 'en', title: string, body: string, ack: string) => `
          <div lang="${lang}" style="${lang === 'en' ? 'margin-top:22px;padding-top:18px;border-top:1px solid #E9ECEF;' : ''}">
            <p style="margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:0.06em;color:#ADB5BD;">${lang === 'fr' ? 'FRANÇAIS' : 'ENGLISH'}</p>
            <p style="margin:0 0 12px;font-size:19px;font-weight:800;color:#C0392B;">${esc(title)}</p>
            ${sameText(body, title) ? '' : `<p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#2C3E50;">${esc(body)}</p>`}
            <p style="margin:0;font-size:13px;color:#6C757D;">${esc(ack)}</p>
          </div>`;
    const html = `
      <div style="font-family:-apple-system,sans-serif;max-width:540px;margin:0 auto;">
        <div style="background:#2C3E50;padding:20px 24px;border-radius:8px 8px 0 0;"><span style="color:#FFFFFF;font-size:24px;font-weight:900;">CO<span style="color:#C0392B;">RO</span></span>${drill ? '<span style="background:#E67E22;color:#FFFFFF;font-size:12px;font-weight:800;padding:4px 10px;border-radius:4px;margin-left:12px;">EXERCICE / DRILL</span>' : ''}</div>
        <div style="background:#FFFFFF;padding:28px;border:1px solid #E9ECEF;border-radius:0 0 8px 8px;">
          <p style="margin:0 0 14px;font-size:13px;color:#6C757D;">${esc(building?.name ?? '')}</p>
          ${block('fr', step.title, text, ackLine)}
          ${block('en', tEN, xEN, ackLineEN)}
          <a href="${link}" style="display:inline-block;margin-top:22px;background:#27AE60;color:#FFFFFF;padding:13px 26px;border-radius:6px;text-decoration:none;font-weight:700;font-size:15px;">Ouvrir mon étape · Open my step</a>
        </div>
      </div>`;
    const key = `${incident.id}:ops:${task.id}${task.escalationCycle ? `:c${task.escalationCycle}` : ''}`;
    if (member.email) await this.dispatcher.enqueue({ organizationId: incident.organizationId, incidentEventId: incident.id, channel: 'EMAIL', purpose: 'OPS_STEP', idempotencyKey: `${key}:email`, envelope: { destination: member.email, subject, html } }, tx);
    if (member.smsConsent && member.phone) {
      const sms = `${prefix}CORO - ${building?.name ?? ''}\nFR: ${step.title}\nEN: ${tEN}\n${link}`.slice(0, 600);
      await this.dispatcher.enqueue({ organizationId: incident.organizationId, incidentEventId: incident.id, channel: 'SMS', purpose: 'OPS_STEP', idempotencyKey: `${key}:sms`, envelope: { destination: member.phone, message: sms } }, tx);
    }
  }

  /**
   * Un superviseur rouvre une étape faite (avec un motif). Refusé si une étape
   * qui en dépend a déjà été prise en charge ou faite par quelqu'un ; sinon,
   * les suites non commencées (y compris conditions évaluées et étapes
   * écartées) repassent en attente et leurs tâches sont retirées.
   */
  async reopenStep(taskId: string, reason: string, actorLabel: string): Promise<{ ok: true; reset: number } | { ok: false; message: string }> {
    return this.prisma.$transaction(async (tx: Tx) => {
      const task = await tx.incidentTask.findUnique({ where: { id: taskId }, include: { incidentEvent: { select: { isActive: true } } } });
      if (!task?.opsRunStepId) return { ok: false as const, message: 'Étape introuvable.' };
      if (!task.incidentEvent?.isActive) return { ok: false as const, message: 'L’incident est terminé.' };
      if (task.status !== 'COMPLETED') return { ok: false as const, message: 'Cette étape n’est pas terminée.' };
      const row = await tx.opsRunStep.findUnique({ where: { id: task.opsRunStepId } });
      if (!row || row.status !== 'DONE') return { ok: false as const, message: 'Cette étape n’est pas terminée.' };
      const run = await tx.opsRun.findUnique({ where: { id: row.runId }, include: { steps: true } });
      if (!run || !['RUNNING', 'COMPLETED'].includes(run.status)) return { ok: false as const, message: 'Le protocole de cet incident est arrêté.' };
      const version = await tx.opsProtocolVersion.findUnique({ where: { id: run.versionId }, select: { definition: true } });
      const definition = version?.definition as OpsDefinition | undefined;
      if (!definition) return { ok: false as const, message: 'Protocole introuvable.' };
      // Étapes qui dépendent (directement ou non) de celle qu'on rouvre.
      const below = new Set<string>();
      const stack = [row.stepId];
      while (stack.length) {
        const cur = stack.pop()!;
        for (const st of definition.steps) if (st.after.some((p) => p.stepId === cur) && !below.has(st.id)) { below.add(st.id); stack.push(st.id); }
      }
      const rows = run.steps.filter((r: any) => below.has(r.stepId));
      const taskIds = rows.map((r: any) => r.incidentTaskId).filter(Boolean);
      const tasks = taskIds.length ? await tx.incidentTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, status: true, acknowledgedAt: true } }) : [];
      const touched = tasks.some((t: any) => t.status !== 'PENDING' || t.acknowledgedAt) || rows.some((r: any) => r.status === 'DONE' && r.doneByLabel);
      if (touched) return { ok: false as const, message: 'Une étape qui suit a déjà été prise en charge ou faite : ajoutez plutôt une note au journal.' };
      const now = new Date();
      if (taskIds.length) {
        await tx.incidentTask.updateMany({ where: { id: { in: taskIds } }, data: { status: 'CANCELLED', ackRevokedAt: now, nextEscalationAt: null, escalationStatus: 'CANCELLED', escalationCancelledAt: now, escalationCancellationReason: 'OPS_STEP_REOPENED' } });
      }
      const reset = rows.filter((r: any) => r.status !== 'WAITING');
      if (reset.length) {
        await tx.opsRunStep.updateMany({
          where: { id: { in: reset.map((r: any) => r.id) } },
          data: { status: 'WAITING', outcome: null, activatedAt: null, finishedAt: null, dueAt: null, incidentTaskId: null, doneByType: null, doneById: null, doneByLabel: null },
        });
      }
      await tx.opsRunStep.update({ where: { id: row.id }, data: { status: 'ACTIVE', finishedAt: null, doneByType: null, doneById: null, doneByLabel: null, lockVersion: { increment: 1 } } });
      await tx.incidentTask.update({ where: { id: task.id }, data: { status: 'PENDING', completedAt: null, acknowledgedAt: null, lockVersion: { increment: 1 } } });
      if (run.status === 'COMPLETED') await tx.opsRun.update({ where: { id: run.id }, data: { status: 'RUNNING', completedAt: null } });
      await tx.incidentLog.create({
        data: {
          incidentEventId: task.incidentEventId,
          action: `Étape rouverte : ${row.title}`,
          details: `Motif : ${reason}${reset.length ? ` · ${reset.length} étape${reset.length > 1 ? 's' : ''} suivante${reset.length > 1 ? 's' : ''} remise${reset.length > 1 ? 's' : ''} en attente` : ''}`,
          actor: actorLabel.slice(0, 120),
          isAutomatic: false,
        },
      });
      return { ok: true as const, reset: reset.length };
    }, { maxWait: 10_000, timeout: 30_000 });
  }

  // ── Attentes (durée et rappels) ─────────────────────────────────────────

  @Cron('20,50 * * * * *')
  tick() {
    return PlatformMonitor.track('ops.engine-tick', () => this.tickRun());
  }

  async tickRun(now = new Date()) {
    const due = await this.prisma.opsRunStep.findMany({
      where: { status: 'ACTIVE', dueAt: { lte: now }, run: { status: 'RUNNING' } },
      select: { id: true, runId: true, stepId: true, kind: true, incidentTaskId: true, title: true, lockVersion: true, run: { select: { incidentEventId: true, versionId: true } } },
      take: 200,
    });
    let finished = 0;
    for (const step of due) {
      try {
        await this.prisma.$transaction(async (tx: Tx) => {
          const version = await tx.opsProtocolVersion.findUnique({ where: { id: step.run.versionId }, select: { definition: true } });
          const def = (version?.definition as OpsDefinition | undefined)?.steps.find((s) => s.id === step.stepId);
          if (def?.kind === 'WAIT' && def.wait?.mode === 'DURATION') {
            // Attente d'une durée : terminée, la suite démarre.
            const claimed = await tx.opsRunStep.updateMany({ where: { id: step.id, status: 'ACTIVE', lockVersion: step.lockVersion }, data: { status: 'DONE', finishedAt: now, dueAt: null, lockVersion: { increment: 1 } } });
            if (claimed.count !== 1) return;
            await this.log(tx, step.run, `Attente terminée : ${step.title}`);
            await this.advance(tx, step.runId);
            finished += 1;
            return;
          }
          if (def?.kind === 'TASK') {
            // Membre en relais radio sans nouvelles : rappel au poste, puis à nouveau plus tard.
            await tx.opsRunStep.updateMany({ where: { id: step.id, lockVersion: step.lockVersion }, data: { dueAt: new Date(now.getTime() + RADIO_SILENCE_MS), lockVersion: { increment: 1 } } });
            await this.log(tx, step.run, `Sans nouvelles depuis ${Math.round(RADIO_SILENCE_MS / 60000)} min : « ${step.title} »`, 'Joignez le membre (radio, de vive voix), puis confirmez l’étape à la console.');
            return;
          }
          // Attente confirmée à la main : rappel au journal, puis prochain rappel.
          const every = def?.wait?.reminderSeconds;
          await tx.opsRunStep.updateMany({ where: { id: step.id, lockVersion: step.lockVersion }, data: { dueAt: every ? new Date(now.getTime() + every * 1000) : null, lockVersion: { increment: 1 } } });
          await this.log(tx, step.run, `Rappel : en attente de « ${step.title} »`, 'À confirmer dans la console quand c’est fait.');
        });
      } catch (error: any) {
        this.logger.warn(`Étape Ops ${step.id} : ${error?.message ?? error}`);
      }
    }
    return { due: due.length, finished };
  }

  // ── Routines : protocoles programmés, sur événement ou lancés à la main ─

  /**
   * Lance une routine (sans incident). Une seule exécution par occurrence
   * (horaire, événement ou lancement) grâce à la clé d'occurrence.
   */
  async launchRoutine(input: {
    organizationId: string;
    buildingId: string;
    protocolId: string;
    trigger: 'SCHEDULE' | 'EVENT' | 'MANUAL';
    occurrenceKey: string;
    actor?: { type: 'USER' | 'CLIENT_USER'; id: string; label: string } | null;
  }) {
    const protocol = await this.prisma.opsProtocol.findFirst({ where: { id: input.protocolId, organizationId: input.organizationId, buildingId: input.buildingId, archivedAt: null }, select: { id: true, activeVersionId: true, incidentType: true } });
    if (!protocol?.activeVersionId || protocol.incidentType) return { launched: false, reason: 'NO_APPROVED_ROUTINE' as const };
    const version = await this.prisma.opsProtocolVersion.findFirst({ where: { id: protocol.activeVersionId, status: 'APPROVED' } });
    if (!version) return { launched: false, reason: 'NO_APPROVED_ROUTINE' as const };
    const existing = await this.prisma.opsRun.findFirst({ where: { protocolId: protocol.id, occurrenceKey: input.occurrenceKey }, select: { id: true } });
    if (existing) return { launched: false, reason: 'ALREADY_LAUNCHED' as const, runId: existing.id };
    const definition = version.definition as unknown as OpsDefinition;
    try {
      const runId = await this.prisma.$transaction(async (tx: Tx) => {
        const run = await tx.opsRun.create({
          data: {
            organizationId: input.organizationId,
            buildingId: input.buildingId,
            protocolId: protocol.id,
            versionId: version.id,
            versionNumber: version.versionNumber,
            trigger: input.trigger,
            occurrenceKey: input.occurrenceKey.slice(0, 200),
            launchedByType: input.actor?.type ?? null,
            launchedById: input.actor?.id ?? null,
            launchedByLabel: input.actor?.label?.slice(0, 120) ?? null,
            status: 'PENDING',
          },
        });
        await tx.opsRunStep.createMany({ data: definition.steps.map((st) => ({ runId: run.id, stepId: st.id, kind: st.kind, lane: st.lane, title: st.title.slice(0, 160) })) });
        await this.startRun(tx, run.id);
        return run.id;
      });
      return { launched: true, runId };
    } catch (error: any) {
      if (error?.code === 'P2002') return { launched: false, reason: 'ALREADY_LAUNCHED' as const };
      throw error;
    }
  }

  /** Coche une étape de routine (ou confirme une attente) ; la suite démarre. */
  async completeRoutineStep(organizationId: string, buildingId: string, runId: string, runStepId: string, actor: { type: 'USER' | 'CLIENT_USER'; id: string; label: string }, note?: string) {
    return this.prisma.$transaction(async (tx: Tx) => {
      const run = await tx.opsRun.findFirst({ where: { id: runId, organizationId, buildingId, incidentEventId: null }, select: { id: true, status: true } });
      if (!run || run.status !== 'RUNNING') return { ok: false, reason: 'RUN_CLOSED' };
      const step = await tx.opsRunStep.findFirst({ where: { id: runStepId, runId }, select: { id: true, status: true, kind: true, lockVersion: true } });
      if (!step || step.status !== 'ACTIVE' || step.kind === 'CONDITION') return { ok: false, reason: 'STEP_NOT_ACTIVE' };
      const claimed = await tx.opsRunStep.updateMany({
        where: { id: step.id, status: 'ACTIVE', lockVersion: step.lockVersion },
        data: { status: 'DONE', finishedAt: new Date(), dueAt: null, doneByType: actor.type, doneById: actor.id, doneByLabel: actor.label.slice(0, 120), note: note?.trim().slice(0, 500) || null, lockVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) return { ok: false, reason: 'STEP_NOT_ACTIVE' };
      await this.advance(tx, run.id);
      return { ok: true };
    });
  }

  async cancelRoutine(organizationId: string, buildingId: string, runId: string, reason: string) {
    return this.prisma.$transaction(async (tx: Tx) => {
      const run = await tx.opsRun.findFirst({ where: { id: runId, organizationId, buildingId, incidentEventId: null, status: { in: ['PENDING', 'RUNNING'] } }, select: { id: true } });
      if (!run) return { ok: false };
      const now = new Date();
      await tx.opsRun.update({ where: { id: run.id }, data: { status: 'CANCELLED', cancelledAt: now, cancelReason: reason.slice(0, 200) } });
      await tx.opsRunStep.updateMany({ where: { runId: run.id, status: { in: ['WAITING', 'ACTIVE'] } }, data: { status: 'CANCELLED', finishedAt: now, dueAt: null } });
      return { ok: true };
    });
  }

  /** Routines d'un bâtiment (en cours d'abord), avec leurs étapes. */
  async listRoutines(organizationId: string, buildingId: string, opts: { protocolId?: string; openOnly?: boolean } = {}) {
    const runs = await this.prisma.opsRun.findMany({
      where: { organizationId, buildingId, incidentEventId: null, ...(opts.protocolId ? { protocolId: opts.protocolId } : {}), ...(opts.openOnly ? { status: { in: ['PENDING', 'RUNNING'] } } : {}) },
      orderBy: [{ createdAt: 'desc' }],
      take: opts.openOnly ? 50 : 20,
      include: { steps: true },
    });
    const protocols = await this.prisma.opsProtocol.findMany({ where: { id: { in: Array.from(new Set(runs.map((r) => r.protocolId))) } }, select: { id: true, name: true } });
    const versions = await this.prisma.opsProtocolVersion.findMany({ where: { id: { in: Array.from(new Set(runs.map((r) => r.versionId))) } }, select: { id: true, definition: true } });
    const nameOf = new Map(protocols.map((p) => [p.id, p.name]));
    const defOf = new Map(versions.map((v) => [v.id, v.definition as unknown as OpsDefinition]));
    return runs.map((r) => {
      const order = (defOf.get(r.versionId)?.steps ?? []).map((st) => st.id);
      const text = new Map((defOf.get(r.versionId)?.steps ?? []).map((st) => [st.id, st.text ?? null]));
      return {
        id: r.id,
        protocolId: r.protocolId,
        protocolName: nameOf.get(r.protocolId) ?? 'Protocole',
        versionNumber: r.versionNumber,
        trigger: r.trigger,
        status: r.status,
        launchedByLabel: r.launchedByLabel,
        createdAt: r.createdAt,
        completedAt: r.completedAt,
        cancelledAt: r.cancelledAt,
        steps: [...r.steps].sort((a, b) => order.indexOf(a.stepId) - order.indexOf(b.stepId)).map((st) => ({
          id: st.id, stepId: st.stepId, kind: st.kind, lane: st.lane, title: st.title, text: text.get(st.stepId) ?? null,
          status: st.status, outcome: st.outcome, dueAt: st.dueAt, finishedAt: st.finishedAt, doneByLabel: st.doneByLabel, note: st.note,
        })),
      };
    });
  }

  // ── Lecture (tableau « qui fait quoi », lot 1e) ─────────────────────────

  async runForIncident(organizationId: string, incidentEventId: string, buildingId: string) {
    const run = await this.prisma.opsRun.findFirst({
      where: { organizationId, incidentEventId, buildingId },
      include: { steps: { orderBy: [{ activatedAt: 'asc' }] } },
    });
    if (!run) return null;
    const [version, tasks] = await Promise.all([
      this.prisma.opsProtocolVersion.findUnique({ where: { id: run.versionId }, select: { definition: true } }),
      this.prisma.incidentTask.findMany({
        where: { incidentEventId, opsRunStepId: { not: null } },
        select: { id: true, opsRunStepId: true, status: true, acknowledgedAt: true, completedAt: true, escalationStatus: true, escalationLevel: true, ackDeadlineAt: true, isCoordinatorStep: true, viaRadio: true, declinedByEmployeeIds: true, employee: { select: { id: true, firstName: true, lastName: true } } },
      }),
    ]);
    const taskByStep = new Map(tasks.map((t) => [t.opsRunStepId, t]));
    return {
      id: run.id,
      status: run.status,
      versionNumber: run.versionNumber,
      protocolId: run.protocolId,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      definition: version?.definition ?? null,
      steps: run.steps.map((s) => {
        const t = taskByStep.get(s.id);
        return {
          id: s.id,
          stepId: s.stepId,
          kind: s.kind,
          lane: s.lane,
          title: s.title,
          status: s.status,
          outcome: s.outcome,
          activatedAt: s.activatedAt,
          finishedAt: s.finishedAt,
          dueAt: s.dueAt,
          doneByLabel: s.doneByLabel,
          task: t ? {
            id: t.id,
            status: t.status,
            acknowledgedAt: t.acknowledgedAt,
            completedAt: t.completedAt,
            escalationStatus: t.escalationStatus,
            escalationLevel: t.escalationLevel,
            ackDeadlineAt: t.ackDeadlineAt,
            atConsole: t.isCoordinatorStep,
            viaRadio: t.viaRadio,
            handedOver: (t.declinedByEmployeeIds ?? []).length,
            assignee: t.employee ? `${t.employee.firstName} ${t.employee.lastName}` : null,
          } : null,
        };
      }),
    };
  }
}
