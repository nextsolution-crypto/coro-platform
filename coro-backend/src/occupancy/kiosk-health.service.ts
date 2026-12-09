import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  KIOSK_EVENT_LABELS,
  KIOSK_EVENT_RETENTION_MS,
  kioskOfflineMinutes,
  LOW_BATTERY_REARM_PERCENT,
  minutesBetween,
  sanitizeKioskEvent,
} from './kiosk-health-text';

// Signe de vie et journal des bornes Sentinelle (décision du 8 déc. 2026).
//
// Chaque minute, la borne envoie son état (batterie, alimentation, pointages
// en attente) et les événements qu'elle a notés elle-même : démarrage, perte
// et retour du réseau, débranchement. Avec ce journal, CORO sait dire POURQUOI
// une borne s'est tue (éteinte, réseau coupé) et non seulement qu'elle s'est tue.

@Injectable()
export class KioskHealthService {
  private readonly logger = new Logger(KioskHealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async recordHeartbeat(body: any, now = new Date()) {
    if (typeof body?.kioskToken !== 'string' || !body.kioskToken) throw new NotFoundException('Borne invalide');
    const bootId = typeof body?.bootId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.bootId) ? body.bootId : null;
    if (!bootId) throw new BadRequestException('Signe de vie invalide');
    const kiosk = await this.prisma.buildingKioskToken.findFirst({
      where: { token: body.kioskToken, isActive: true },
      include: { building: { select: { name: true, organizationId: true } } },
    });
    if (!kiosk) throw new NotFoundException('Borne invalide');

    const events = (Array.isArray(body?.events) ? body.events.slice(0, 200) : [])
      .map((raw: any) => sanitizeKioskEvent(raw, now))
      .filter(Boolean) as NonNullable<ReturnType<typeof sanitizeKioskEvent>>[];
    if (events.length) {
      await this.prisma.sentinelleKioskEvent.createMany({
        data: events.map((event) => ({
          kioskTokenId: kiosk.id,
          buildingId: kiosk.buildingId,
          organizationId: kiosk.building.organizationId,
          type: event.type,
          source: 'BORNE',
          occurredAt: event.occurredAt,
          bootId,
          clientEventId: event.clientEventId,
          details: event.details,
        })),
        skipDuplicates: true,
      });
    }

    const bootStarted = new Date(body?.bootStartedAt);
    const level = body?.battery && Number.isFinite(Number(body.battery.level)) ? Number(body.battery.level) : null;
    const batteryLevel = level === null ? null : Math.max(0, Math.min(100, Math.round(level <= 1 ? level * 100 : level)));
    const charging = typeof body?.battery?.charging === 'boolean' ? body.battery.charging : null;
    const pendingCount = Number.isInteger(body?.pendingCount) && body.pendingCount >= 0 ? Math.min(body.pendingCount, 100000) : null;

    let unpluggedSince: Date | null = kiosk.unpluggedSince;
    if (charging === true || charging === null) unpluggedSince = null;
    else if (!unpluggedSince) {
      const unpluggedEvent = events.find((event) => event.type === 'POWER_UNPLUGGED');
      unpluggedSince = unpluggedEvent?.occurredAt ?? now;
    }

    await this.prisma.buildingKioskToken.update({
      where: { id: kiosk.id },
      data: {
        lastSeenAt: now,
        lastHeartbeatAt: now,
        bootId,
        bootStartedAt: Number.isNaN(bootStarted.getTime()) ? null : bootStarted,
        batteryLevel,
        charging,
        unpluggedSince,
        // Réarme les alertes d'alimentation une fois le problème réglé.
        ...(charging === true ? { unpluggedAlertedAt: null } : {}),
        ...(charging === true || (batteryLevel !== null && batteryLevel >= LOW_BATTERY_REARM_PERCENT)
          ? { lowBatteryAlertedAt: null }
          : {}),
        pendingCount,
        appVersion: typeof body?.appVersion === 'string' ? body.appVersion.slice(0, 40) : null,
      },
    });

    // Incidents courts (sans alerte de silence) : notification CORO seulement.
    if (!kiosk.offlineSince) {
      await this.notifyShortEvents(kiosk, events, bootId, now).catch((error) =>
        this.logger.warn(`Avis court de borne non envoyé : ${error instanceof Error ? error.message : error}`),
      );
    }
    return { ok: true, serverTime: now.toISOString() };
  }

  private async notifyShortEvents(kiosk: any, events: any[], bootId: string, now: Date) {
    if (!this.notifications) return;
    const buildingName = kiosk.building.name ?? 'Bâtiment';
    const restarted = kiosk.bootId && kiosk.bootId !== bootId && events.some((e) => e.type === 'STARTED');
    const threshold = kioskOfflineMinutes() * 60_000;
    const shortCut = events.find(
      (e) => e.type === 'NETWORK_RESTORED' && Number(e.details?.durationMs) >= 60_000 && Number(e.details?.durationMs) < threshold,
    );
    const messages: string[] = [];
    if (restarted) messages.push('la borne a redémarré (éteinte, déchargée ou page relancée)');
    if (shortCut) {
      const minutes = minutesBetween(new Date(now.getTime() - Number(shortCut.details.durationMs)), now);
      messages.push(`coupure réseau de ${minutes} min, pointages gardés puis transmis`);
    }
    if (!messages.length) return;
    await this.notifications.createForOrganization({
      organizationId: kiosk.building.organizationId,
      type: 'SENTINELLE_KIOSK_EVENT',
      title: `Borne Sentinelle — ${buildingName}`,
      message: `Événement bref : ${messages.join(' ; ')}.`.slice(0, 500),
    });
  }

  /** État et journal de la borne d'un bâtiment (portail ; accès vérifié par l'appelant). */
  async getKioskHealth(buildingId: string, organizationId: string, now = new Date()) {
    const kiosk = await this.prisma.buildingKioskToken.findFirst({
      where: { buildingId, building: { organizationId } },
      select: {
        id: true,
        isActive: true,
        lastSeenAt: true,
        lastHeartbeatAt: true,
        bootStartedAt: true,
        batteryLevel: true,
        charging: true,
        unpluggedSince: true,
        pendingCount: true,
        offlineSince: true,
        appVersion: true,
      },
    });
    if (!kiosk) return { configured: false };
    const events = await this.prisma.sentinelleKioskEvent.findMany({
      where: { kioskTokenId: kiosk.id, occurredAt: { gte: new Date(now.getTime() - 30 * 24 * 60 * 60_000) } },
      orderBy: { occurredAt: 'desc' },
      take: 200,
      select: { id: true, type: true, source: true, occurredAt: true, details: true },
    });
    const silentMs = kiosk.lastSeenAt ? now.getTime() - new Date(kiosk.lastSeenAt).getTime() : null;
    const status = !kiosk.isActive
      ? 'DISABLED'
      : silentMs === null
        ? 'NEVER_SEEN'
        : silentMs > kioskOfflineMinutes() * 60_000
          ? 'OFFLINE'
          : silentMs > 3 * 60_000
            ? 'LATE'
            : 'ONLINE';
    return {
      configured: true,
      status,
      lastSeenAt: kiosk.lastSeenAt,
      reportsStatus: !!kiosk.lastHeartbeatAt,
      bootStartedAt: kiosk.bootStartedAt,
      batteryLevel: kiosk.batteryLevel,
      charging: kiosk.charging,
      unpluggedSince: kiosk.unpluggedSince,
      pendingCount: kiosk.pendingCount,
      offlineSince: kiosk.offlineSince,
      events: events.map((event: any) => ({
        ...event,
        label: KIOSK_EVENT_LABELS[event.type] ?? event.type,
      })),
    };
  }

  async purgeOldEvents(now = new Date()) {
    const result = await this.prisma.sentinelleKioskEvent.deleteMany({
      where: { occurredAt: { lt: new Date(now.getTime() - KIOSK_EVENT_RETENTION_MS) } },
    });
    return result.count;
  }
}
