import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../client-portal/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';
import {
  clock,
  describeOutage,
  formatDuration,
  moment,
  KIOSK_EVENT_RETENTION_MS,
  kioskOfflineMinutes,
  LOW_BATTERY_PERCENT,
  RECOVERY_SETTLE_MS,
  UNPLUGGED_ALERT_AFTER_MS,
} from './kiosk-health-text';

export { kioskOfflineMinutes } from './kiosk-health-text';

// Surveillance des bornes Sentinelle (mode dégradé, décision du 8 déc. 2026).
//
// Prévient (courriel FR/EN) le responsable du bâtiment, les comptes de
// gestion du bâtiment (responsable corporatif de la fiche client, gestionnaire
// du portefeuille) et l'équipe de sécurité affectée au bâtiment, ainsi que
// l'organisation (notification CORO) :
// - borne silencieuse depuis plus de 10 minutes (une alerte par coupure) ;
// - borne rétablie après une alerte, avec la cause tirée de son journal ;
// - tablette débranchée depuis plus de 5 minutes ;
// - batterie sous 20 % hors charge.
// Une borne déjà muette depuis plus d'une journée (rangée, retirée, ou muette
// avant la mise en service du suivi) ne déclenche pas d'alerte : une vraie
// coupure est signalée dès les 10 premières minutes.

const RETIRED_AFTER_MS = 24 * 60 * 60_000;
const PURGE_EVERY_MS = 60 * 60_000;

export type KioskOfflineRecipient = { email: string; name: string };

/** Responsable du bâtiment + gestion + équipe de sécurité, sans doublon d'adresse. */
export function kioskOfflineRecipients(
  building: { responsableEmail?: string | null; responsableFirstName?: string | null; responsableLastName?: string | null },
  securityTeam: { email: string; firstName?: string | null; lastName?: string | null }[],
): KioskOfflineRecipient[] {
  const seen = new Set<string>();
  const result: KioskOfflineRecipient[] = [];
  const add = (email: string | null | undefined, name: string) => {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized || !normalized.includes('@') || seen.has(normalized)) return;
    seen.add(normalized);
    result.push({ email: String(email).trim(), name: name || 'responsable' });
  };
  add(
    building.responsableEmail,
    [building.responsableFirstName, building.responsableLastName].filter(Boolean).join(' '),
  );
  for (const member of securityTeam) {
    add(member.email, [member.firstName, member.lastName].filter(Boolean).join(' '));
  }
  return result;
}

const KIOSK_SELECT = {
  id: true,
  buildingId: true,
  lastSeenAt: true,
  offlineAlertedAt: true,
  offlineSince: true,
  backOnlineAt: true,
  batteryLevel: true,
  charging: true,
  unpluggedSince: true,
  unpluggedAlertedAt: true,
  lowBatteryAlertedAt: true,
  building: {
    select: {
      name: true,
      organizationId: true,
      clientId: true,
      responsableEmail: true,
      responsableFirstName: true,
      responsableLastName: true,
    },
  },
} as const;

export type KioskStatusMessage = {
  kind: 'ALERT' | 'OK';
  type: string;
  titleFr: string;
  titleEn: string;
  messageFr: string;
  messageEn: string;
};

@Injectable()
export class KioskOfflineWatchService {
  private readonly logger = new Logger(KioskOfflineWatchService.name);
  private lastPurgeAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly email?: EmailService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  @Cron('*/30 * * * * *')
  async tick() {
    return PlatformMonitor.track('sentinelle.kiosk-offline-watch', () => this.tickRun());
  }

  async tickRun(now = new Date()) {
    for (const step of [
      () => this.alertOfflineKiosks(now),
      () => this.announceRecoveries(now),
      () => this.alertPowerProblems(now),
      () => this.purge(now),
    ]) {
      try {
        await step();
      } catch (error) {
        this.logger.error(`Guet des bornes : ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  // ── 1. Borne silencieuse ───────────────────────────────────────────────────
  async alertOfflineKiosks(now = new Date()) {
    const minutes = kioskOfflineMinutes();
    const candidates = await this.prisma.buildingKioskToken.findMany({
      where: {
        isActive: true,
        lastSeenAt: { lt: new Date(now.getTime() - minutes * 60_000), gt: new Date(now.getTime() - RETIRED_AFTER_MS) },
        building: { isActive: true },
      },
      select: KIOSK_SELECT,
      take: 500,
    });
    const fresh = candidates.filter(
      (kiosk: any) => !kiosk.offlineAlertedAt || kiosk.offlineAlertedAt < kiosk.lastSeenAt,
    );
    let alerted = 0;
    for (const kiosk of fresh as any[]) {
      // Réservée en base : une seule instance du serveur envoie l'alerte.
      const claimed = await this.prisma.buildingKioskToken.updateMany({
        where: {
          id: kiosk.id,
          lastSeenAt: kiosk.lastSeenAt,
          OR: [{ offlineAlertedAt: null }, { offlineAlertedAt: { lt: kiosk.lastSeenAt } }],
        },
        data: { offlineAlertedAt: now, offlineSince: kiosk.lastSeenAt, backOnlineAt: null },
      });
      if (claimed.count !== 1) continue;
      alerted++;
      const lastSeen = new Date(kiosk.lastSeenAt).toLocaleString('fr-CA', { timeZone: 'America/Toronto' });
      await this.recordServerEvent(kiosk, 'SILENT', now, { since: new Date(kiosk.lastSeenAt).toISOString() });
      await this.notify(kiosk, {
        kind: 'ALERT',
        type: 'SENTINELLE_KIOSK_OFFLINE',
        titleFr: 'Borne Sentinelle hors ligne',
        titleEn: 'Sentinelle kiosk offline',
        messageFr: `La borne de pointage n’a envoyé aucun signal depuis plus de ${minutes} minutes (dernier signal : ${lastSeen}). Si elle est restée allumée, elle garde les pointages et les enverra au retour du réseau ; sinon le registre d’occupation n’est plus à jour. Vérifiez l’alimentation et le réseau de la borne et gardez une liste des présents imprimée à portée de main.`,
        messageEn: `The check-in kiosk has not reported for more than ${minutes} minutes (last signal: ${lastSeen}). If it is still on, it keeps check-ins and will send them when the network returns; otherwise the occupancy register is no longer up to date. Check the kiosk's power and network and keep a printed list of occupants at hand.`,
      });
    }
    return alerted;
  }

  // ── 2. Borne rétablie, avec la cause ──────────────────────────────────────
  async announceRecoveries(now = new Date()) {
    const kiosks = await this.prisma.buildingKioskToken.findMany({
      where: { isActive: true, offlineSince: { not: null }, offlineAlertedAt: { not: null } },
      select: KIOSK_SELECT,
      take: 500,
    });
    let announced = 0;
    for (const kiosk of kiosks as any[]) {
      if (!(kiosk.lastSeenAt > kiosk.offlineAlertedAt)) continue;
      if (!kiosk.backOnlineAt) {
        // Premier signal revu : on attend ~1 min que la borne envoie son journal.
        await this.prisma.buildingKioskToken.updateMany({
          where: { id: kiosk.id, backOnlineAt: null, offlineSince: kiosk.offlineSince },
          data: { backOnlineAt: now },
        });
        continue;
      }
      if (now.getTime() - new Date(kiosk.backOnlineAt).getTime() < RECOVERY_SETTLE_MS) continue;
      const claimed = await this.prisma.buildingKioskToken.updateMany({
        where: { id: kiosk.id, offlineSince: kiosk.offlineSince, backOnlineAt: kiosk.backOnlineAt },
        data: { offlineSince: null, backOnlineAt: null },
      });
      if (claimed.count !== 1) continue;
      announced++;
      const offlineSince = new Date(kiosk.offlineSince);
      const backAt = new Date(kiosk.backOnlineAt);
      const journal = await this.prisma.sentinelleKioskEvent.findMany({
        where: { kioskTokenId: kiosk.id, source: 'BORNE', occurredAt: { gte: new Date(offlineSince.getTime() - 60 * 60_000) } },
        select: { type: true, occurredAt: true, details: true },
        orderBy: { occurredAt: 'asc' },
        take: 500,
      });
      const outage = describeOutage(journal as any, offlineSince, backAt);
      await this.recordServerEvent(kiosk, 'RECOVERED', now, {
        since: offlineSince.toISOString(),
        durationMs: backAt.getTime() - offlineSince.getTime(),
        cause: outage.cause,
      });
      await this.notify(kiosk, {
        kind: 'OK',
        type: 'SENTINELLE_KIOSK_RECOVERED',
        titleFr: 'Borne Sentinelle rétablie',
        titleEn: 'Sentinelle kiosk back online',
        messageFr: `La borne de pointage fonctionne de nouveau (hors service environ ${formatDuration(outage.minutes)}, de ${moment(offlineSince, backAt)} à ${clock(backAt)}). ${outage.fr}`,
        messageEn: `The check-in kiosk is working again (out of service about ${formatDuration(outage.minutes, 'en')}, from ${moment(offlineSince, backAt)} to ${clock(backAt)}). ${outage.en}`,
      });
    }
    return announced;
  }

  // ── 3. Alimentation : débranchée, batterie faible ─────────────────────────
  async alertPowerProblems(now = new Date()) {
    const recent = new Date(now.getTime() - kioskOfflineMinutes() * 60_000);
    const kiosks = await this.prisma.buildingKioskToken.findMany({
      where: {
        isActive: true,
        lastSeenAt: { gte: recent },
        charging: false,
        building: { isActive: true },
      },
      select: KIOSK_SELECT,
      take: 500,
    });
    let alerted = 0;
    for (const kiosk of kiosks as any[]) {
      const battery = kiosk.batteryLevel !== null && kiosk.batteryLevel !== undefined ? `${kiosk.batteryLevel} %` : 'inconnue';
      const batteryEn = kiosk.batteryLevel !== null && kiosk.batteryLevel !== undefined ? `${kiosk.batteryLevel}%` : 'unknown';
      if (
        kiosk.unpluggedSince &&
        now.getTime() - new Date(kiosk.unpluggedSince).getTime() >= UNPLUGGED_ALERT_AFTER_MS &&
        (!kiosk.unpluggedAlertedAt || kiosk.unpluggedAlertedAt < kiosk.unpluggedSince)
      ) {
        const claimed = await this.prisma.buildingKioskToken.updateMany({
          where: { id: kiosk.id, unpluggedSince: kiosk.unpluggedSince, charging: false },
          data: { unpluggedAlertedAt: now },
        });
        if (claimed.count === 1) {
          alerted++;
          await this.recordServerEvent(kiosk, 'UNPLUGGED_ALERT', now, { level: kiosk.batteryLevel ?? undefined });
          await this.notify(kiosk, {
            kind: 'ALERT',
            type: 'SENTINELLE_KIOSK_UNPLUGGED',
            titleFr: 'Borne Sentinelle débranchée',
            titleEn: 'Sentinelle kiosk unplugged',
            messageFr: `La tablette de la borne fonctionne sur batterie depuis ${clock(kiosk.unpluggedSince)} (batterie : ${battery}). Rebranchez-la avant qu’elle s’éteigne.`,
            messageEn: `The kiosk tablet has been running on battery since ${clock(kiosk.unpluggedSince)} (battery: ${batteryEn}). Plug it back in before it shuts down.`,
          });
        }
      }
      if (
        kiosk.batteryLevel !== null &&
        kiosk.batteryLevel !== undefined &&
        kiosk.batteryLevel < LOW_BATTERY_PERCENT &&
        !kiosk.lowBatteryAlertedAt
      ) {
        const claimed = await this.prisma.buildingKioskToken.updateMany({
          where: { id: kiosk.id, lowBatteryAlertedAt: null },
          data: { lowBatteryAlertedAt: now },
        });
        if (claimed.count === 1) {
          alerted++;
          await this.recordServerEvent(kiosk, 'BATTERY_ALERT', now, { level: kiosk.batteryLevel });
          await this.notify(kiosk, {
            kind: 'ALERT',
            type: 'SENTINELLE_KIOSK_BATTERY',
            titleFr: 'Batterie de la borne Sentinelle faible',
            titleEn: 'Sentinelle kiosk battery low',
            messageFr: `La batterie de la borne est à ${battery} et la tablette n’est pas en charge. Branchez-la maintenant : éteinte, elle ne pointe plus personne.`,
            messageEn: `The kiosk battery is at ${batteryEn} and the tablet is not charging. Plug it in now: once off, it records no one.`,
          });
        }
      }
    }
    return alerted;
  }

  async purge(now = new Date()) {
    if (now.getTime() - this.lastPurgeAt < PURGE_EVERY_MS) return 0;
    this.lastPurgeAt = now.getTime();
    const result = await this.prisma.sentinelleKioskEvent.deleteMany({
      where: { occurredAt: { lt: new Date(now.getTime() - KIOSK_EVENT_RETENTION_MS) } },
    });
    return result.count;
  }

  private async recordServerEvent(kiosk: any, type: string, at: Date, details: Record<string, unknown>) {
    await this.prisma.sentinelleKioskEvent
      .create({
        data: {
          kioskTokenId: kiosk.id,
          buildingId: kiosk.buildingId,
          organizationId: kiosk.building.organizationId,
          type,
          source: 'SERVEUR',
          occurredAt: at,
          details: details as any,
        },
      })
      .catch(() => undefined);
  }

  /** Avise les responsables du bâtiment (aussi utilisé par la surveillance du boîtier d'alarme). */
  async notify(kiosk: any, message: KioskStatusMessage) {
    // Équipe de sécurité du bâtiment, gestionnaire du portefeuille et, si le
    // bâtiment est rattaché à une fiche client, son responsable corporatif.
    const securityTeam = await this.prisma.clientUser.findMany({
      where: {
        organizationId: kiosk.building.organizationId,
        isActive: true,
        OR: [
          { securityRole: { not: null }, buildingIds: { has: kiosk.buildingId } },
          { securityRole: null, role: 'CLIENT_MANAGER', buildingIds: { has: kiosk.buildingId } },
          ...(kiosk.building.clientId
            ? [{ securityRole: null, role: 'CLIENT_CORPORATE' as const, clientId: kiosk.building.clientId }]
            : []),
        ],
      },
      select: { email: true, firstName: true, lastName: true },
      take: 50,
    });
    const recipients = kioskOfflineRecipients(kiosk.building, securityTeam);
    const buildingName = kiosk.building.name ?? 'Bâtiment';
    for (const recipient of recipients) {
      await this.email
        ?.sendSentinelleKioskStatus({
          toEmail: recipient.email,
          toName: recipient.name,
          buildingName,
          kind: message.kind,
          titleFr: message.titleFr,
          titleEn: message.titleEn,
          messageFr: message.messageFr,
          messageEn: message.messageEn,
        })
        .catch(() => undefined);
    }
    await this.notifications
      ?.createForOrganization({
        organizationId: kiosk.building.organizationId,
        type: message.type,
        title: `${message.titleFr} — ${buildingName}`,
        message: message.messageFr.slice(0, 500),
      })
      .catch(() => undefined);
    this.logger.warn(`${message.type} au bâtiment ${kiosk.buildingId} (${recipients.length} destinataire(s)).`);
  }
}
