import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';
import { KioskOfflineWatchService } from './kiosk-offline-watch.service';

// Surveillance du boîtier relié au panneau d'alarme incendie (déc. 2026).
//
// Le boîtier envoie un signe de vie (signal HEARTBEAT) toutes les 15 minutes ;
// le premier met le boîtier sous surveillance. S'il se tait plus longtemps que
// le seuil (40 min par défaut, PANEL_BRIDGE_SILENCE_MINUTES), les responsables
// du bâtiment sont avisés une fois (courriel FR/EN + notification CORO) :
// une alarme incendie ne déclencherait plus CORO. Au retour du boîtier, un
// avis « rétabli » est envoyé. Un boîtier muet depuis plus d'une journée
// (retiré) ne déclenche pas d'alerte.

const RETIRED_AFTER_MS = 24 * 60 * 60_000;

export function panelBridgeSilenceMinutes() {
  const value = Number(process.env.PANEL_BRIDGE_SILENCE_MINUTES);
  return Number.isFinite(value) && value >= 5 && value <= 24 * 60 ? Math.round(value) : 40;
}

const SELECT = {
  id: true,
  buildingId: true,
  lastHeartbeatAt: true,
  silenceAlertedAt: true,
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

const fmt = (date: Date) => date.toLocaleString('fr-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' });
const fmtEn = (date: Date) => date.toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' });

@Injectable()
export class AlarmBridgeWatchService {
  private readonly logger = new Logger(AlarmBridgeWatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly kioskWatch: KioskOfflineWatchService,
  ) {}

  @Cron('15 * * * * *')
  async tick() {
    return PlatformMonitor.track('sentinelle.alarm-bridge-watch', () => this.tickRun());
  }

  async tickRun(now = new Date()) {
    let alerted = 0;
    let recovered = 0;
    try {
      alerted = await this.alertSilentBridges(now);
    } catch (error) {
      this.logger.error(`Boîtiers d'alarme muets : ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      recovered = await this.announceRecoveries();
    } catch (error) {
      this.logger.error(`Boîtiers d'alarme rétablis : ${error instanceof Error ? error.message : String(error)}`);
    }
    return { alerted, recovered };
  }

  async alertSilentBridges(now = new Date()) {
    const minutes = panelBridgeSilenceMinutes();
    const candidates = await this.prisma.buildingAlarmToken.findMany({
      where: {
        isActive: true,
        supervisedSince: { not: null },
        lastHeartbeatAt: {
          lt: new Date(now.getTime() - minutes * 60_000),
          gt: new Date(now.getTime() - RETIRED_AFTER_MS),
        },
        building: { isActive: true },
      },
      select: SELECT,
      take: 500,
    });
    let alerted = 0;
    for (const bridge of candidates as any[]) {
      if (bridge.silenceAlertedAt && bridge.silenceAlertedAt >= bridge.lastHeartbeatAt) continue;
      // Réservée en base : une seule instance du serveur envoie l'alerte.
      const claimed = await this.prisma.buildingAlarmToken.updateMany({
        where: {
          id: bridge.id,
          lastHeartbeatAt: bridge.lastHeartbeatAt,
          OR: [{ silenceAlertedAt: null }, { silenceAlertedAt: { lt: bridge.lastHeartbeatAt } }],
        },
        data: { silenceAlertedAt: now },
      });
      if (claimed.count !== 1) continue;
      alerted++;
      const last = new Date(bridge.lastHeartbeatAt);
      await this.kioskWatch.notify(bridge, {
        kind: 'ALERT',
        type: 'SENTINELLE_ALARM_BRIDGE_SILENT',
        titleFr: 'Liaison avec le panneau d’alarme interrompue',
        titleEn: 'Fire alarm panel link interrupted',
        messageFr: `Le boîtier relié au panneau d’alarme incendie n’a envoyé aucun signe de vie depuis plus de ${minutes} minutes (dernier signal : ${fmt(last)}). Tant qu’il est muet, une alarme incendie ne déclencherait pas CORO automatiquement : la surveillance par la centrale et le déclenchement manuel dans CORO restent disponibles. Vérifiez l’alimentation et la connexion du boîtier.`,
        messageEn: `The device connected to the fire alarm panel has not reported for more than ${minutes} minutes (last signal: ${fmtEn(last)}). While it is silent, a fire alarm would not trigger CORO automatically: central station monitoring and manual triggering in CORO remain available. Check the device's power and connection.`,
      });
    }
    return alerted;
  }

  async announceRecoveries() {
    const bridges = await this.prisma.buildingAlarmToken.findMany({
      where: { isActive: true, silenceAlertedAt: { not: null }, supervisedSince: { not: null } },
      select: SELECT,
      take: 500,
    });
    let announced = 0;
    for (const bridge of bridges as any[]) {
      if (!(bridge.lastHeartbeatAt > bridge.silenceAlertedAt)) continue;
      const claimed = await this.prisma.buildingAlarmToken.updateMany({
        where: { id: bridge.id, silenceAlertedAt: bridge.silenceAlertedAt },
        data: { silenceAlertedAt: null },
      });
      if (claimed.count !== 1) continue;
      announced++;
      const back = new Date(bridge.lastHeartbeatAt);
      await this.kioskWatch.notify(bridge, {
        kind: 'OK',
        type: 'SENTINELLE_ALARM_BRIDGE_RECOVERED',
        titleFr: 'Liaison avec le panneau d’alarme rétablie',
        titleEn: 'Fire alarm panel link restored',
        messageFr: `Le boîtier relié au panneau d’alarme incendie fonctionne de nouveau (signal reçu : ${fmt(back)}). Une alarme incendie déclenche de nouveau CORO automatiquement.`,
        messageEn: `The device connected to the fire alarm panel is working again (signal received: ${fmtEn(back)}). A fire alarm triggers CORO automatically again.`,
      });
    }
    return announced;
  }
}
