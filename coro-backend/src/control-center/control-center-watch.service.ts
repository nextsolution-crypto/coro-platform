import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  PLATFORM_JOBS,
  PlatformMonitor,
} from '../platform-monitor/platform-monitor';
import {
  ControlCenterCockpitService,
  jobStatus,
  TodoItem,
} from './control-center-cockpit.service';
import {
  CERTIFICATE_CRITICAL_DAYS,
  PlatformProbesService,
} from './platform-probes.service';

/**
 * Rend le centre de contrôle actif :
 * - résumé quotidien par courriel aux super admins, à l'heure choisie (heure de Montréal) ;
 * - SMS au fondateur seulement pour le critique, au plus une fois par 6 h et par cause.
 * L'anti-doublon repose sur une clé unique en base (sûr même avec plusieurs instances).
 */

const TIME_ZONE = 'America/Toronto';
const SMS_WINDOW_MS = 6 * 3_600_000;
const APP_URL = 'https://app.getcoro.io/admin/control-center';

/** windowMs : un SMS au plus par fenêtre (6 h par défaut). */
export type CriticalCondition = { key: string; message: string; windowMs?: number };
const DAY_WINDOW_MS = 24 * 3_600_000;

export function localParts(now: Date, timeZone = TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')),
  };
}

/** Numéro nord-américain en E.164 (+1XXXXXXXXXX) ; sinon null. */
export function toE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\+\d{10,15}$/.test(trimmed.replace(/[\s().-]/g, '')))
    return trimmed.replace(/[\s().-]/g, '');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return null;
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ] as string,
  );
const money = (minor: number) =>
  (minor / 100).toLocaleString('fr-CA', {
    style: 'currency',
    currency: 'CAD',
    maximumFractionDigits: 0,
  });
const gb = (bytes: number) =>
  `${(bytes / 1024 ** 3).toLocaleString('fr-CA', { maximumFractionDigits: 1 })} Go`;
const SEVERITY_LABEL: Record<string, string> = {
  CRITICAL: 'Critique',
  HIGH: 'Important',
  MEDIUM: 'À faire',
  LOW: 'Info',
};
const SEVERITY_COLOR: Record<string, string> = {
  CRITICAL: '#C0392B',
  HIGH: '#E67E22',
  MEDIUM: '#2C3E50',
  LOW: '#6C757D',
};

export function renderDigestHtml(
  cockpit: Awaited<ReturnType<ControlCenterCockpitService['cockpit']>>,
  dateLabel: string,
) {
  const {
    todos,
    money: m,
    clients,
    alerts,
    platform,
    security,
    support,
  } = cockpit;
  const row = (label: string, value: string) =>
    `<tr><td style="padding:4px 0;color:#6C757D;font-size:13px">${escapeHtml(label)}</td><td style="padding:4px 0;text-align:right;font-weight:700;color:#2C3E50;font-size:13px">${escapeHtml(value)}</td></tr>`;
  const section = (title: string, rows: string) =>
    `<h3 style="margin:22px 0 6px;font-size:14px;color:#2C3E50;border-bottom:1px solid #E9ECEF;padding-bottom:4px">${escapeHtml(title)}</h3><table width="100%" cellspacing="0" cellpadding="0">${rows}</table>`;
  const todoList = todos.length
    ? todos
        .slice(0, 12)
        .map(
          (t: TodoItem) =>
            `<li style="margin:0 0 6px"><span style="display:inline-block;min-width:74px;font-size:11px;font-weight:700;color:${SEVERITY_COLOR[t.severity]}">${SEVERITY_LABEL[t.severity]}</span>${escapeHtml(t.title)}${t.detail ? `<br><span style="color:#6C757D;font-size:12px;margin-left:78px">${escapeHtml(t.detail)}</span>` : ''}</li>`,
        )
        .join('')
    : '<li style="color:#27AE60">Rien à signaler. Tout fonctionne.</li>';
  const late = alerts.jobs.filter(
    (j) => j.status === 'LATE' || j.status === 'FAILING',
  ).length;
  return `<!DOCTYPE html><html lang="fr"><body style="margin:0;background:#F8F9FA;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:640px;margin:0 auto;padding:24px">
<div style="background:#FFFFFF;border:1px solid #DEE2E6;border-radius:6px;padding:24px">
<div style="font-weight:700;letter-spacing:.08em;color:#C0392B;font-size:13px">CORO · CENTRE DE CONTRÔLE</div>
<h2 style="margin:6px 0 2px;color:#2C3E50;font-size:20px">Résumé du ${escapeHtml(dateLabel)}</h2>
<p style="margin:0 0 14px;color:#6C757D;font-size:13px">${todos.length} point(s) à traiter.</p>
<ul style="padding-left:0;list-style:none;margin:0;font-size:14px;color:#2C3E50">${todoList}</ul>
${section('Argent', row('Revenu mensuel récurrent', money(m.mrrMinor)) + row('Revenu annuel récurrent', money(m.arrMinor)) + row('Factures en retard', `${m.invoices.overdueCount} (${money(m.invoices.overdueMinor)})`) + row('Offres en cours', `${m.pipeline.openProposals} (${money(m.pipeline.firstYearMinor)} la 1re année)`))}
${section('Clients', row('Conseillers actifs (7 j / 30 j)', `${clients.activeAdvisors7d} / ${clients.activeAdvisors30d}`) + row('Consultations de documents par les clients (30 j)', String(clients.documentViews30d)) + row('Organisations qui décrochent', String(clients.byStatus['DÉCROCHE'] ?? 0)))}
${section('Alertes d’urgence', row('Envois réussis (30 j)', alerts.deliveries.successRate30d === null ? 'Aucun envoi' : `${alerts.deliveries.successRate30d} %`) + row('Échecs en incident réel (24 h)', String(alerts.deliveries.realIncidentFailed24h)) + row('Bornes / écrans hors ligne', `${alerts.kiosks.offline} / ${alerts.displays.offline}`) + row('Tâches automatiques en retard', String(late)))}
${section('Plateforme', row('Version en ligne', platform.release.shortCommit ?? 'inconnue') + row('Stockage', platform.storage.available ? `${gb(platform.storage.usedBytes)} sur ${gb(platform.storage.limitBytes)}` : 'non mesuré') + row('Crédit SMS Brevo', platform.brevo.available && platform.brevo.smsCredits !== null ? String(platform.brevo.smsCredits) : 'non mesuré') + row('Appels à l’IA (30 j)', String(platform.ai.calls30d)) + (platform.certificates ?? []).filter((c) => c.available && c.key === 'coro-ai-server').map((c) => row('Certificat CORO AI', c.available ? `expire dans ${c.daysLeft} j` : '')).join(''))}
${section('Sécurité et support', row('Connexions échouées (24 h)', String(security.loginFailed24h)) + row('Nouveaux appareils de confiance (7 j)', String(security.trustedDevicesNew7d)) + row('Billets de support ouverts', String(support.open)))}
<p style="margin:24px 0 0"><a href="${APP_URL}" style="display:inline-block;background:#C0392B;color:#FFFFFF;text-decoration:none;padding:10px 16px;border-radius:4px;font-weight:700;font-size:14px">Ouvrir le centre de contrôle</a></p>
</div>
<p style="color:#ADB5BD;font-size:11px;margin:12px 0 0">Envoyé automatiquement aux super admins de CORO. Réglages : centre de contrôle → Veille.</p>
</div></body></html>`;
}

@Injectable()
export class ControlCenterWatchService {
  private readonly logger = new Logger(ControlCenterWatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cockpit: ControlCenterCockpitService,
    private readonly probes: PlatformProbesService,
  ) {}

  async settings() {
    return (
      (await this.prisma.platformControlCenterSetting.findUnique({
        where: { id: 'platform' },
      })) ?? {
        id: 'platform',
        digestEnabled: true,
        digestHourLocal: 7,
        criticalSmsEnabled: true,
        updatedByUserId: null,
        updatedAt: null,
      }
    );
  }

  async updateSettings(
    input: {
      digestEnabled?: boolean;
      digestHourLocal?: number;
      criticalSmsEnabled?: boolean;
      myMobilePhone?: string;
    },
    userId: string,
  ) {
    if (input.myMobilePhone !== undefined) {
      const raw = input.myMobilePhone.trim();
      const phone = raw ? toE164(raw) : null;
      if (raw && !phone)
        throw new BadRequestException(
          'Numéro de cellulaire invalide (ex. 514 555-0199).',
        );
      await this.prisma.user.update({
        where: { id: userId },
        data: { phoneMobile: phone },
      });
    }
    const data = {
      ...(typeof input.digestEnabled === 'boolean'
        ? { digestEnabled: input.digestEnabled }
        : {}),
      ...(Number.isInteger(input.digestHourLocal) &&
      input.digestHourLocal! >= 0 &&
      input.digestHourLocal! <= 23
        ? { digestHourLocal: input.digestHourLocal }
        : {}),
      ...(typeof input.criticalSmsEnabled === 'boolean'
        ? { criticalSmsEnabled: input.criticalSmsEnabled }
        : {}),
      updatedByUserId: userId,
    };
    return this.prisma.platformControlCenterSetting.upsert({
      where: { id: 'platform' },
      create: { id: 'platform', ...data },
      update: data,
    });
  }

  private async recipients() {
    const admins = await this.prisma.user.findMany({
      where: { role: 'SUPER_ADMIN', isActive: true },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phoneMobile: true,
      },
    });
    return admins.map((a) => ({
      ...a,
      name: `${a.firstName} ${a.lastName}`.trim(),
      phone: toE164(a.phoneMobile),
    }));
  }

  async recipientSummary(userId?: string) {
    const list = await this.recipients();
    const mine = list.find((r) => r.id === userId);
    return {
      myPhoneMasked: mine?.phone ? `••• ${mine.phone.slice(-4)}` : null,
      emailRecipients: list.length,
      smsRecipients: list.filter((r) => r.phone).length,
      missingPhone: list.filter((r) => !r.phone).map((r) => r.name),
    };
  }

  /** Réserve une clé d'envoi ; false si déjà envoyée (anti-doublon atomique). */
  private async reserve(key: string, channel: string, detail?: string) {
    try {
      await this.prisma.platformAlertNotice.create({
        data: {
          key: key.slice(0, 160),
          channel,
          detail: detail?.slice(0, 300),
        },
      });
      return true;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        return false;
      throw error;
    }
  }

  private async sendEmail(
    to: { email: string; name: string },
    subject: string,
    html: string,
  ) {
    const apiKey = process.env.BREVO_API_KEY?.trim();
    const senderEmail =
      process.env.BREVO_SENDER_EMAIL?.trim() || 'noreply@getcoro.io';
    if (!apiKey || process.env.NODE_ENV === 'test') return false;
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        sender: { email: senderEmail, name: 'CORO' },
        to: [to],
        subject,
        htmlContent: html,
      }),
    });
    return res.ok;
  }

  private async sendSms(phone: string, content: string) {
    const apiKey = process.env.BREVO_API_KEY?.trim();
    const sender = process.env.BREVO_SMS_SENDER?.trim();
    if (!apiKey || !sender || process.env.NODE_ENV === 'test') return false;
    const res = await fetch('https://api.brevo.com/v3/transactionalSMS/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        sender,
        recipient: phone,
        content: content.slice(0, 300),
        type: 'transactional',
      }),
    });
    return res.ok;
  }

  /** Conditions critiques, calculées à faible coût (sans le cockpit complet). */
  async criticalConditions(now = new Date()): Promise<CriticalCondition[]> {
    const conditions: CriticalCondition[] = [];
    const since30m = new Date(now.getTime() - 30 * 60_000);
    const stale = new Date(now.getTime() - 3 * 60_000);
    const [realFailed, stuckIncident, stuckPopulation, heartbeats] =
      await Promise.all([
        this.prisma.incidentNotificationDelivery.count({
          where: {
            status: { in: ['FAILED', 'EXHAUSTED'] },
            updatedAt: { gte: since30m },
            incidentEvent: { isExercise: false },
          },
        }),
        this.prisma.incidentNotificationDelivery.count({
          where: {
            status: { in: ['QUEUED', 'PROCESSING'] },
            createdAt: { lt: stale },
          },
        }),
        this.prisma.populationAlertDelivery.count({
          where: {
            status: { in: ['QUEUED', 'SENDING'] },
            queuedAt: { lt: stale },
          },
        }),
        this.prisma.platformJobHeartbeat.findMany(),
      ]);
    if (realFailed)
      conditions.push({
        key: 'real-incident-failed',
        message: `${realFailed} alerte(s) d'incident REEL non livree(s) dans les 30 dernieres minutes.`,
      });
    if (stuckIncident + stuckPopulation)
      conditions.push({
        key: 'deliveries-stuck',
        message: `${stuckIncident + stuckPopulation} alerte(s) d'urgence bloquee(s) en file d'envoi depuis plus de 3 min.`,
      });
    const byKey = new Map(heartbeats.map((h) => [h.jobKey, h]));
    const started = new Date(this.probes.release().processStartedAt);
    for (const job of PLATFORM_JOBS.filter((j) => j.critical)) {
      const status = jobStatus(job, byKey.get(job.key), now, started);
      if (status === 'LATE' || status === 'FAILING')
        conditions.push({
          key: `job-${job.key}`,
          message: `Tache critique ${status === 'FAILING' ? 'en echec' : 'arretee'} : ${job.label}.`,
        });
    }
    for (const cert of this.probes.certificates(now)) {
      if (!cert.available || cert.daysLeft > CERTIFICATE_CRITICAL_DAYS) continue;
      conditions.push({
        key: `certificate-${cert.key}`,
        windowMs: DAY_WINDOW_MS,
        message:
          cert.daysLeft < 0
            ? `${cert.label} EXPIRE : CORO AI est arrete. Renouveler le certificat.`
            : `${cert.label} expire dans ${cert.daysLeft} jour(s). Renouveler le certificat.`,
      });
    }
    const brevo = await this.probes.brevo();
    if (brevo.available && brevo.smsCredits !== null && brevo.smsCredits < 50)
      conditions.push({
        key: 'sms-credits',
        message: `Credit SMS Brevo presque epuise : ${brevo.smsCredits} SMS restants.`,
      });
    return conditions;
  }

  async sendDigest(onlyUserId?: string, now = new Date()) {
    const data = await this.cockpit.cockpit(now);
    const local = localParts(now);
    const dateLabel = new Intl.DateTimeFormat('fr-CA', {
      timeZone: TIME_ZONE,
      dateStyle: 'full',
    }).format(now);
    const html = renderDigestHtml(data, dateLabel);
    const critical = data.todos.filter((t) => t.severity === 'CRITICAL').length;
    const subject = critical
      ? `CORO — ${critical} point(s) critique(s) · résumé du ${local.date}`
      : `CORO — Résumé du ${local.date} · ${data.todos.length} point(s)`;
    const recipients = (await this.recipients()).filter(
      (r) => !onlyUserId || r.id === onlyUserId,
    );
    let sent = 0;
    for (const r of recipients)
      if (
        await this.sendEmail(
          { email: r.email, name: r.name },
          subject,
          html,
        ).catch(() => false)
      )
        sent += 1;
    return { sent, recipients: recipients.length, todos: data.todos.length };
  }

  @Cron('*/5 * * * *')
  async watch() {
    return PlatformMonitor.track('control-center.watch', () => this.watchRun());
  }

  async watchRun(now = new Date()) {
    const settings = await this.settings();
    if (settings.criticalSmsEnabled) {
      const conditions = await this.criticalConditions(now);
      if (conditions.length) {
        const recipients = (await this.recipients()).filter((r) => r.phone);
        for (const condition of conditions) {
          const window = Math.floor(
            now.getTime() / (condition.windowMs ?? SMS_WINDOW_MS),
          );
          if (
            !(await this.reserve(
              `sms:${condition.key}:${window}`,
              'SMS',
              condition.message,
            ))
          )
            continue;
          for (const r of recipients) {
            const ok = await this.sendSms(
              r.phone!,
              `CORO - CRITIQUE : ${condition.message} ${APP_URL}`,
            ).catch(() => false);
            if (!ok)
              this.logger.warn(`SMS critique non envoyé (${condition.key}).`);
          }
        }
      }
    }
    if (settings.digestEnabled) {
      const local = localParts(now);
      if (
        local.hour === settings.digestHourLocal &&
        (await this.reserve(`digest:${local.date}`, 'EMAIL'))
      ) {
        const result = await this.sendDigest(undefined, now);
        this.logger.log(
          `Résumé quotidien envoyé à ${result.sent}/${result.recipients} super admin(s).`,
        );
      }
    }
  }
}
