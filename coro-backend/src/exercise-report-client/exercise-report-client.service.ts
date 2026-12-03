import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PlatformPermission } from '@prisma/client';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { AdviserActor } from '../auth/project-access';
import { ClientPortalService } from '../client-portal/client-portal.service';
import { EmailService } from '../client-portal/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { ExerciseReportAccessService } from '../exercise-reports/exercise-report-access.service';
import { cleanText } from '../exercise-reports/exercise-prefill';

/**
 * Circuit d'approbation client des rapports d'exercice — même principe que les plans
 * (PMU, PSI…) : la version officielle publiée est envoyée au portail, le client la
 * signe ou demande une correction, CORO produit le PDF signé et relance au besoin.
 */
export interface ClientActor {
  sub: string;
  email: string;
  clientId: string;
  organizationId: string;
  role: string;
  buildingIds?: string[];
}

export type ClientDecision = 'SIGNED' | 'CHANGES_REQUESTED';

const TZ = 'America/Toronto';
const DAY = 86_400_000;
export const REMINDER_INTERVAL_DAYS = 3;
export const REMINDER_MAX = 5;

const TYPE_LABEL: Record<string, string> = {
  EVACUATION: "Exercice d'évacuation",
  TABLETOP: 'Exercice de table',
};

function when(date: Date) {
  return new Intl.DateTimeFormat('fr-CA', {
    timeZone: TZ,
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(date);
}

/** Statut client d'une version : une signature fait foi ; sinon la dernière demande de correction. */
export function clientStatus(decisions: Array<{ decision: string; decidedAt: Date }>) {
  if (decisions.some((d) => d.decision === 'SIGNED')) return 'SIGNED';
  if (decisions.some((d) => d.decision === 'CHANGES_REQUESTED')) return 'CHANGES_REQUESTED';
  return 'AWAITING';
}

@Injectable()
export class ExerciseReportClientService {
  private readonly logger = new Logger(ExerciseReportClientService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly email: EmailService,
    private readonly notifications: NotificationsService,
    private readonly portal: ClientPortalService,
    private readonly access: ExerciseReportAccessService,
  ) {}

  private clientWhere(actor: ClientActor) {
    if (!['CLIENT_MANAGER', 'CLIENT_CORPORATE'].includes(actor.role))
      return { id: '__CLIENT_ROLE_NOT_AUTHORIZED__' };
    return {
      organizationId: actor.organizationId,
      clientId: actor.clientId,
      project: { isActive: true },
      ...(actor.role === 'CLIENT_MANAGER'
        ? { buildingId: { in: actor.buildingIds ?? [] } }
        : {}),
    };
  }

  private latestPublished<T extends { pdfStorageKey: string | null; versionNumber: number }>(versions: T[]) {
    return versions
      .filter((v) => v.pdfStorageKey)
      .sort((a, b) => b.versionNumber - a.versionNumber)[0];
  }

  // ── Portail client ───────────────────────────────────────────

  async listForClient(actor: ClientActor, projectId?: string) {
    const reports = await this.prisma.exerciseReport.findMany({
      where: {
        ...this.clientWhere(actor),
        ...(projectId ? { projectId } : {}),
        versions: { some: { pdfStorageKey: { not: null } } },
      },
      select: {
        id: true,
        type: true,
        status: true,
        activityLabel: true,
        buildingName: true,
        projectId: true,
        project: { select: { name: true } },
        versions: {
          select: { id: true, versionNumber: true, pdfStorageKey: true, createdAt: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    const versionIds = reports
      .map((r) => this.latestPublished(r.versions)?.id)
      .filter((id): id is string => !!id);
    const decisions = await this.prisma.exerciseReportClientDecision.findMany({
      where: { versionId: { in: versionIds } },
      orderBy: { decidedAt: 'asc' },
    });
    return reports.map((r) => {
      const latest = this.latestPublished(r.versions)!;
      const mine = decisions.filter((d) => d.versionId === latest.id);
      return {
        id: r.id,
        type: r.type,
        typeLabel: TYPE_LABEL[r.type as string] ?? 'Exercice',
        activityLabel: r.activityLabel,
        buildingName: r.buildingName,
        projectId: r.projectId,
        projectName: r.project?.name ?? null,
        versionNumber: latest.versionNumber,
        publishedAt: latest.createdAt,
        revisionInProgress: (r.status as string) !== 'PUBLISHED',
        status: clientStatus(mine),
        myDecision: mine.find((d) => d.clientUserId === actor.sub) ?? null,
        decisions: mine.map((d) => ({
          decision: d.decision,
          fullName: d.fullName,
          comment: d.comment,
          decidedAt: d.decidedAt,
        })),
      };
    });
  }

  private async clientReport(actor: ClientActor, reportId: string) {
    const report = await this.prisma.exerciseReport.findFirst({
      where: { id: reportId, ...this.clientWhere(actor) },
      include: { versions: true, project: { select: { name: true, userId: true } } },
    });
    const latest = report && this.latestPublished(report.versions);
    if (!report || !latest) throw new NotFoundException('Rapport introuvable');
    return { report, latest };
  }

  async clientPdf(actor: ClientActor, reportId: string) {
    const { report, latest } = await this.clientReport(actor, reportId);
    return this.signedPdf(report, latest);
  }

  async decide(
    actor: ClientActor,
    reportId: string,
    input: { decision?: string; fullName?: string; comment?: string; ipAddress?: string },
  ) {
    this.portal.assertPilotOperationAllowed(actor.organizationId, 'DOCUMENT_SIGNATURE');
    const decision = input.decision === 'CHANGES_REQUESTED' ? 'CHANGES_REQUESTED' : input.decision === 'SIGNED' ? 'SIGNED' : null;
    if (!decision) throw new BadRequestException('Décision invalide.');
    const fullName = typeof input.fullName === 'string' ? input.fullName.trim().slice(0, 200) : '';
    const comment = typeof input.comment === 'string' ? input.comment.trim().slice(0, 4000) : '';
    if (fullName.length < 3) throw new BadRequestException('Indiquez votre nom complet.');
    if (decision === 'CHANGES_REQUESTED' && comment.length < 3)
      throw new BadRequestException('Décrivez la correction demandée.');
    const { report, latest } = await this.clientReport(actor, reportId);
    const existing = await this.prisma.exerciseReportClientDecision.findUnique({
      where: { versionId_clientUserId: { versionId: latest.id, clientUserId: actor.sub } },
    });
    if (existing) throw new ConflictException('Vous avez déjà répondu pour cette version du rapport.');
    const created = await this.prisma.exerciseReportClientDecision.create({
      data: {
        organizationId: report.organizationId,
        reportId: report.id,
        versionId: latest.id,
        versionNumber: latest.versionNumber,
        clientUserId: actor.sub,
        decision,
        fullName,
        email: actor.email,
        comment: comment || null,
        ipAddress: input.ipAddress?.slice(0, 100) ?? null,
        documentSha256: latest.documentSha256,
      },
    });
    await this.notifyAdvisors(report, latest, created).catch((error) =>
      this.logger.warn(`Avis conseiller non envoyé : ${String(error?.message ?? error).slice(0, 160)}`),
    );
    return created;
  }

  private async notifyAdvisors(report: any, latest: any, decision: any) {
    const recipients = [...new Set([latest.publishedById, report.project?.userId].filter(Boolean))] as string[];
    const signed = decision.decision === 'SIGNED';
    for (const userId of recipients) {
      await this.notifications.create({
        userId,
        organizationId: report.organizationId,
        type: signed ? 'EXERCISE_REPORT_SIGNED' : 'EXERCISE_REPORT_CHANGES_REQUESTED',
        title: signed ? 'Rapport d’exercice signé par le client' : 'Correction demandée par le client',
        message: signed
          ? `${decision.fullName} a approuvé et signé « ${report.activityLabel} » (version ${latest.versionNumber}).`
          : `${decision.fullName} demande une correction sur « ${report.activityLabel} » : ${String(decision.comment ?? '').slice(0, 300)}`,
        projectId: report.projectId,
        link: `/exercise-reports/${report.id}`,
      });
    }
  }

  // ── Application (conseiller) ────────────────────────────────

  async advisorStatus(actor: AdviserActor, reportId: string) {
    const scope = await this.access.readReport(reportId, actor, PlatformPermission.EXERCISE_REPORT_REVIEW);
    const report = await this.prisma.exerciseReport.findFirst({
      where: { id: reportId, organizationId: scope.organizationId },
      include: { versions: true },
    });
    const latest = report && this.latestPublished(report.versions);
    if (!report || !latest) return { published: false, status: 'NOT_SENT', decisions: [] };
    const decisions = await this.prisma.exerciseReportClientDecision.findMany({
      where: { reportId, versionId: latest.id },
      orderBy: { decidedAt: 'asc' },
    });
    return {
      published: true,
      versionNumber: latest.versionNumber,
      sentAt: latest.clientNotifiedAt,
      reminders: latest.clientReminderCount,
      status: clientStatus(decisions),
      decisions: decisions.map((d) => ({
        decision: d.decision,
        fullName: d.fullName,
        email: d.email,
        comment: d.comment,
        decidedAt: d.decidedAt,
      })),
    };
  }

  async advisorSignedPdf(actor: AdviserActor, reportId: string) {
    const scope = await this.access.readReport(reportId, actor, PlatformPermission.EXERCISE_REPORT_REVIEW);
    const report = await this.prisma.exerciseReport.findFirst({
      where: { id: reportId, organizationId: scope.organizationId },
      include: { versions: true },
    });
    const latest = report && this.latestPublished(report.versions);
    if (!report || !latest) throw new NotFoundException('Aucune version publiée');
    return this.signedPdf(report, latest);
  }

  // ── PDF signé : version officielle intacte + attestation d'approbation ──

  private async signedPdf(report: any, version: any) {
    const original = await this.storage.downloadPrivate(version.pdfStorageKey);
    const sha = createHash('sha256').update(original).digest('hex');
    if (version.documentSha256 && sha !== version.documentSha256)
      throw new ConflictException('Intégrité du PDF officiel invalide.');
    const decisions = await this.prisma.exerciseReportClientDecision.findMany({
      where: { versionId: version.id },
      orderBy: { decidedAt: 'asc' },
    });
    const status = clientStatus(decisions);
    const fileBase = `rapport-exercice-v${version.versionNumber}`;
    if (!decisions.length) return { bytes: original, fileName: `${fileBase}.pdf`, status };
    const pdf = await PDFDocument.load(original);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const page = pdf.addPage([612, 792]);
    const navy = rgb(0.12, 0.22, 0.39);
    const blue = rgb(0.18, 0.33, 0.59);
    let y = 730;
    const text = (value: string, size = 9.5, f = font, color = rgb(0.12, 0.12, 0.12), x = 54) => {
      const clean = cleanText(value, 2000) ?? '';
      const words = clean.replace(/\n/g, ' ').split(/\s+/);
      let line = '';
      const lines: string[] = [];
      for (const w of words) {
        const next = line ? `${line} ${w}` : w;
        if (f.widthOfTextAtSize(next, size) > 504 - (x - 54)) {
          lines.push(line);
          line = w;
        } else line = next;
      }
      if (line) lines.push(line);
      for (const l of lines) {
        page.drawText(l, { x, y, size, font: f, color });
        y -= size + 4;
      }
    };
    page.drawRectangle({ x: 54, y: y - 8, width: 504, height: 30, color: navy });
    page.drawText('ATTESTATION D’APPROBATION DU CLIENT', { x: 66, y: y + 2, size: 13, font: bold, color: rgb(1, 1, 1) });
    y -= 40;
    text(`Rapport : ${report.activityLabel} — ${report.buildingName}`, 10, bold);
    text(`Version officielle ${version.versionNumber}, publiée le ${when(version.createdAt)}`);
    text(`Empreinte SHA-256 du document approuvé : ${sha}`, 8, font, rgb(0.35, 0.35, 0.35));
    y -= 10;
    for (const d of decisions) {
      const signed = d.decision === 'SIGNED';
      page.drawRectangle({ x: 54, y: y - 6, width: 504, height: 22, color: signed ? rgb(0.91, 0.96, 0.92) : rgb(0.99, 0.93, 0.92) });
      page.drawText(signed ? 'APPROUVÉ ET SIGNÉ ÉLECTRONIQUEMENT' : 'CORRECTION DEMANDÉE', {
        x: 62, y: y + 1, size: 10, font: bold, color: signed ? rgb(0.18, 0.49, 0.2) : rgb(0.75, 0, 0),
      });
      y -= 26;
      text(`${d.fullName} (${d.email})`, 10, bold);
      text(`Le ${when(d.decidedAt)}${d.ipAddress ? ` — adresse IP ${d.ipAddress}` : ''}`);
      if (d.comment) text(`Commentaire : ${d.comment}`);
      y -= 12;
      if (y < 120) break;
    }
    page.drawLine({ start: { x: 54, y: 60 }, end: { x: 558, y: 60 }, thickness: 1, color: blue });
    page.drawText(
      'Signature électronique enregistrée dans le portail client CORO (identité authentifiée, horodatage, version et empreinte du document).',
      { x: 54, y: 46, size: 7, font, color: rgb(0.4, 0.4, 0.4) },
    );
    const bytes = Buffer.from(await pdf.save({ useObjectStreams: false }));
    return {
      bytes,
      fileName: `${fileBase}${status === 'SIGNED' ? '-signe' : ''}.pdf`,
      status,
    };
  }

  // ── Avis d'envoi et relances (comme les plans) ───────────────

  private recipients(report: { clientId: string; buildingId: string }) {
    return this.prisma.clientUser.findMany({
      where: {
        clientId: report.clientId,
        isActive: true,
        OR: [
          { role: 'CLIENT_CORPORATE' },
          { role: 'CLIENT_MANAGER', buildingIds: { has: report.buildingId } },
        ],
      },
    });
  }

  @Cron('*/10 * * * *', { timeZone: TZ })
  async notifyPublishedVersions() {
    const versions = await this.prisma.exerciseReportVersion.findMany({
      where: { clientNotifiedAt: null, pdfStorageKey: { not: null } },
      include: { report: { include: { client: { select: { name: true } } } } },
      take: 20,
    });
    let sent = 0;
    for (const version of versions) {
      const claimed = await this.prisma.exerciseReportVersion.updateMany({
        where: { id: version.id, clientNotifiedAt: null },
        data: { clientNotifiedAt: new Date() },
      });
      if (claimed.count !== 1) continue;
      const users = await this.recipients(version.report);
      await Promise.allSettled(
        users.map((user) =>
          this.email.sendDocumentAvailable({
            toEmail: user.email,
            toName: `${user.firstName} ${user.lastName}`.trim(),
            projectName: `Rapport d’exercice — ${version.report.activityLabel} (${version.report.buildingName})`,
            documentType: 'Rapport d’exercice',
            clientName: version.report.client?.name ?? '',
          }),
        ),
      );
      sent++;
    }
    return { sent };
  }

  @Cron('5 14 * * 1-5', { timeZone: TZ })
  async sendReminders(now = new Date()) {
    const interval = REMINDER_INTERVAL_DAYS * DAY;
    const versions = await this.prisma.exerciseReportVersion.findMany({
      where: {
        pdfStorageKey: { not: null },
        clientNotifiedAt: { lte: new Date(now.getTime() - interval) },
        clientReminderCount: { lt: REMINDER_MAX },
        report: { status: 'PUBLISHED' as never },
      },
      include: { report: { include: { client: { select: { name: true } }, versions: { select: { versionNumber: true } } } } },
      take: 200,
    });
    let sent = 0;
    for (const version of versions) {
      const newest = Math.max(...version.report.versions.map((v) => v.versionNumber));
      if (version.versionNumber !== newest) continue;
      const last = version.clientLastReminderAt ?? version.clientNotifiedAt!;
      if (now.getTime() - last.getTime() < interval) continue;
      const answered = await this.prisma.exerciseReportClientDecision.count({ where: { versionId: version.id } });
      if (answered) continue;
      const users = await this.recipients(version.report);
      if (!users.length) continue;
      const claimed = await this.prisma.exerciseReportVersion.updateMany({
        where: { id: version.id, clientReminderCount: version.clientReminderCount },
        data: { clientReminderCount: { increment: 1 }, clientLastReminderAt: now },
      });
      if (claimed.count !== 1) continue;
      await Promise.allSettled(
        users.map((user) =>
          this.email.sendDocumentReminder({
            toEmail: user.email,
            toName: `${user.firstName} ${user.lastName}`.trim(),
            projectName: `Rapport d’exercice — ${version.report.activityLabel} (${version.report.buildingName})`,
            documentType: 'Rapport d’exercice',
            clientName: version.report.client?.name ?? '',
            daysWaiting: Math.floor((now.getTime() - version.clientNotifiedAt!.getTime()) / DAY),
            reminderNumber: version.clientReminderCount + 1,
          }),
        ),
      );
      sent++;
    }
    return { sent };
  }
}
