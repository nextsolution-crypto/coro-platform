import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../client-portal/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';

// Borne Sentinelle hors ligne (mode dégradé, décision du 8 déc. 2026).
//
// La borne donne signe de vie environ chaque minute (vérification de
// l'incident actif). Sans signe depuis plus de 10 minutes, on prévient le
// responsable du bâtiment et l'équipe de sécurité affectée au bâtiment, une
// seule fois par coupure : le prochain signe de vie réarme l'alerte.
// Une borne muette depuis plus de 7 jours est considérée comme retirée.

export function kioskOfflineMinutes(): number {
  const value = Number(process.env.SENTINELLE_KIOSK_OFFLINE_MINUTES);
  return Number.isInteger(value) && value >= 2 && value <= 1440 ? value : 10;
}

const RETIRED_AFTER_MS = 7 * 24 * 60 * 60_000;

export type KioskOfflineRecipient = { email: string; name: string };

/** Responsable du bâtiment + équipe de sécurité, sans doublon d'adresse. */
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

@Injectable()
export class KioskOfflineWatchService {
  private readonly logger = new Logger(KioskOfflineWatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly email?: EmailService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  @Cron('30 * * * * *')
  async tick() {
    return PlatformMonitor.track('sentinelle.kiosk-offline-watch', () => this.tickRun());
  }

  async tickRun() {
    try {
      await this.alertOfflineKiosks();
    } catch (error) {
      this.logger.error(`Guet des bornes : ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async alertOfflineKiosks(now = new Date()) {
    const minutes = kioskOfflineMinutes();
    const threshold = new Date(now.getTime() - minutes * 60_000);
    const candidates = await this.prisma.buildingKioskToken.findMany({
      where: {
        isActive: true,
        lastSeenAt: { lt: threshold, gt: new Date(now.getTime() - RETIRED_AFTER_MS) },
        building: { isActive: true },
      },
      select: {
        id: true,
        buildingId: true,
        lastSeenAt: true,
        offlineAlertedAt: true,
        building: {
          select: {
            name: true,
            organizationId: true,
            responsableEmail: true,
            responsableFirstName: true,
            responsableLastName: true,
          },
        },
      },
      take: 500,
    });
    // Une seule alerte par coupure : déjà prévenu depuis le dernier signe de vie.
    const fresh = candidates.filter(
      (kiosk: any) => !kiosk.offlineAlertedAt || kiosk.offlineAlertedAt < kiosk.lastSeenAt,
    );
    let alerted = 0;
    for (const kiosk of fresh as any[]) {
      // Réserve l'alerte d'abord (plusieurs instances du serveur) : seule celle
      // qui l'obtient envoie.
      const claimed = await this.prisma.buildingKioskToken.updateMany({
        where: {
          id: kiosk.id,
          lastSeenAt: kiosk.lastSeenAt,
          OR: [{ offlineAlertedAt: null }, { offlineAlertedAt: { lt: kiosk.lastSeenAt } }],
        },
        data: { offlineAlertedAt: now },
      });
      if (claimed.count !== 1) continue;
      alerted++;

      const securityTeam = await this.prisma.clientUser.findMany({
        where: {
          organizationId: kiosk.building.organizationId,
          isActive: true,
          securityRole: { not: null },
          buildingIds: { has: kiosk.buildingId },
        },
        select: { email: true, firstName: true, lastName: true },
        take: 50,
      });
      const recipients = kioskOfflineRecipients(kiosk.building, securityTeam);
      const buildingName = kiosk.building.name ?? 'Bâtiment';
      const lastSeen = new Date(kiosk.lastSeenAt).toLocaleString('fr-CA', { timeZone: 'America/Toronto' });
      for (const recipient of recipients) {
        await this.email
          ?.sendSentinelleKioskOffline({
            toEmail: recipient.email,
            toName: recipient.name,
            buildingName,
            lastSeen,
            offlineMinutes: minutes,
          })
          .catch(() => undefined);
      }
      await this.notifications
        ?.createForOrganization({
          organizationId: kiosk.building.organizationId,
          type: 'SENTINELLE_KIOSK_OFFLINE',
          title: `Borne Sentinelle hors ligne — ${buildingName}`,
          message: `Aucun signal de la borne depuis plus de ${minutes} min (dernier signal : ${lastSeen}). Les pointages sont gardés sur la borne s’il reste allumée.`.slice(0, 500),
        })
        .catch(() => undefined);
      this.logger.warn(
        `Borne Sentinelle hors ligne au bâtiment ${kiosk.buildingId} (${recipients.length} destinataire(s)).`,
      );
    }
    return alerted;
  }
}
