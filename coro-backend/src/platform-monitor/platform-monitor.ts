import { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Suivi léger de la plateforme pour le centre de contrôle du fondateur.
 *
 * - `count` : compteur horaire (connexions, échecs, consommation IA…).
 * - `track` : battement d'une tâche automatique (dernière réussite/échec).
 *
 * Volontairement statique : les services instrumentés n'ont pas à changer de
 * constructeur. Sans base attachée (tests unitaires), tout est sans effet.
 * Une erreur de suivi n'interrompt jamais la tâche suivie.
 */

export type PlatformJobDefinition = {
  key: string;
  label: string;
  /** Délai maximal normal entre deux réussites, en minutes. */
  expectedEveryMinutes: number;
  /** Une tâche critique en retard déclenche un SMS au fondateur. */
  critical?: boolean;
};

export const PLATFORM_JOBS: PlatformJobDefinition[] = [
  {
    key: 'incident.notifications',
    label: 'Envoi des alertes d’incident (SMS, courriels)',
    expectedEveryMinutes: 5,
    critical: true,
  },
  {
    key: 'incident.task-escalations',
    label: 'Relances des tâches d’incident',
    expectedEveryMinutes: 5,
    critical: true,
  },
  {
    key: 'population.delivery',
    label: 'Envoi des alertes à la population',
    expectedEveryMinutes: 5,
    critical: true,
  },
  {
    key: 'display.incident-bridge',
    label: 'Bascule des écrans en mode urgence',
    expectedEveryMinutes: 5,
    critical: true,
  },
  {
    key: 'display.heartbeat-watch',
    label: 'Surveillance des écrans CORO Display',
    expectedEveryMinutes: 10,
  },
  {
    key: 'sentinelle.kiosk-offline-watch',
    label: 'Surveillance des bornes Sentinelle',
    expectedEveryMinutes: 10,
  },
  {
    key: 'ops.engine-tick',
    label: 'Protocoles CORO Ops : attentes et rappels',
    expectedEveryMinutes: 10,
  },
  {
    key: 'ops.routine-schedule',
    label: 'Routines CORO Ops programmées',
    expectedEveryMinutes: 10,
  },
  {
    key: 'coro-events.dispatch',
    label: 'Remise des événements CORO aux protocoles Ops',
    expectedEveryMinutes: 10,
  },
  {
    key: 'sentinelle.alarm-bridge-watch',
    label: 'Surveillance des boîtiers reliés aux panneaux d’alarme',
    expectedEveryMinutes: 10,
  },
  {
    key: 'invitations.users',
    label: 'Invitations des conseillers',
    expectedEveryMinutes: 10,
  },
  {
    key: 'invitations.clients',
    label: 'Invitations des clients',
    expectedEveryMinutes: 10,
  },
  {
    key: 'approval.notifications-retry',
    label: 'Avis d’approbation (reprises)',
    expectedEveryMinutes: 10,
  },
  {
    key: 'readiness.gaps',
    label: 'Contrôle de préparation Sentinelle',
    expectedEveryMinutes: 30,
  },
  {
    key: 'incident-reports.scan',
    label: 'Analyse antivirus des pièces jointes',
    expectedEveryMinutes: 10,
  },
  {
    key: 'knowledge.sync',
    label: 'Indexation des plans approuvés (CORO AI)',
    expectedEveryMinutes: 15,
  },
  {
    key: 'knowledge.embeddings',
    label: 'Calcul des vecteurs CORO AI',
    expectedEveryMinutes: 15,
  },
  {
    key: 'knowledge.reconcile',
    label: 'Réconciliation de l’index CORO AI',
    expectedEveryMinutes: 15,
  },
  {
    key: 'partner-mandates.sync',
    label: 'Publication des mandats partenaires',
    expectedEveryMinutes: 15,
  },
  {
    key: 'occupancy.close-stale-checkins',
    label: 'Fermeture des check-ins oubliés',
    expectedEveryMinutes: 90,
  },
  {
    key: 'blog.scheduled',
    label: 'Publication programmée du blogue',
    expectedEveryMinutes: 120,
  },
  {
    key: 'resilience.snapshot',
    label: 'Indice CORO quotidien',
    expectedEveryMinutes: 26 * 60,
  },
  {
    key: 'occupancy.purge',
    label: 'Purge des registres de présence',
    expectedEveryMinutes: 26 * 60,
  },
  {
    key: 'advisor-departures.reminders',
    label: 'Rappels de départ des conseillers',
    expectedEveryMinutes: 26 * 60,
  },
  {
    key: 'reminders.signatures',
    label: 'Rappels de signature',
    expectedEveryMinutes: 26 * 60,
  },
  {
    key: 'approval.signature-reminders',
    label: 'Rappels d’approbation client',
    expectedEveryMinutes: 4 * 24 * 60,
  },
  {
    key: 'project-files.expiry',
    label: 'Rappels d’échéance des fichiers',
    expectedEveryMinutes: 26 * 60,
  },
  {
    key: 'support.close-stale',
    label: 'Fermeture des billets de support résolus',
    expectedEveryMinutes: 26 * 60,
  },
  {
    key: 'commercial.subscription-billing',
    label: 'Facturation des abonnements et factures en retard (chaque jour)',
    expectedEveryMinutes: 26 * 60,
  },
  {
    key: 'commercial.quickbooks-sync',
    label: 'Synchronisation QuickBooks (toutes les 5 minutes)',
    expectedEveryMinutes: 30,
  },
  {
    key: 'sms.billing-monthly',
    label: 'Refacturation des SMS (1er du mois)',
    expectedEveryMinutes: 32 * 24 * 60,
  },
  {
    key: 'metering.monthly',
    label: 'Mesures mensuelles figées (1er du mois)',
    expectedEveryMinutes: 32 * 24 * 60,
  },
  {
    key: 'control-center.watch',
    label: 'Veille du centre de contrôle (résumé, SMS)',
    expectedEveryMinutes: 15,
  },
];

/** Écritures de battement réussi au plus une fois par minute et par tâche. */
const SUCCESS_WRITE_INTERVAL_MS = 60_000;

export class PlatformMonitor {
  private static prisma?: PrismaService;
  private static readonly logger = new Logger('PlatformMonitor');
  private static readonly lastSuccessWrite = new Map<string, number>();

  static attach(prisma: PrismaService) {
    PlatformMonitor.prisma = prisma;
  }

  static detach() {
    PlatformMonitor.prisma = undefined;
    PlatformMonitor.lastSuccessWrite.clear();
  }

  /** Incrémente un compteur horaire. Ne lève jamais. */
  static count(metric: string, value = 1, scope = ''): void {
    const prisma = PlatformMonitor.prisma;
    if (!prisma || !Number.isFinite(value) || value <= 0) return;
    const safeScope = (scope ?? '').slice(0, 64);
    void prisma.$executeRaw`INSERT INTO "PlatformMetricBucket" ("bucketStart", "metric", "scope", "value")
        VALUES (date_trunc('hour', now()), ${metric.slice(0, 80)}, ${safeScope}, ${BigInt(Math.round(value))})
        ON CONFLICT ("bucketStart", "metric", "scope")
        DO UPDATE SET "value" = "PlatformMetricBucket"."value" + EXCLUDED."value"`.catch(
      (error: unknown) =>
        PlatformMonitor.logger.warn(
          `Compteur ${metric} non enregistré : ${(error as Error)?.message ?? error}`,
        ),
    );
  }

  /** Exécute une tâche automatique et note son battement. */
  static async track<T>(jobKey: string, run: () => Promise<T> | T): Promise<T> {
    const prisma = PlatformMonitor.prisma;
    if (!prisma) return run();
    const started = Date.now();
    try {
      const result = await run();
      const last = PlatformMonitor.lastSuccessWrite.get(jobKey) ?? 0;
      if (started - last >= SUCCESS_WRITE_INTERVAL_MS) {
        PlatformMonitor.lastSuccessWrite.set(jobKey, started);
        const now = new Date();
        const durationMs = Date.now() - started;
        void prisma.platformJobHeartbeat
          .upsert({
            where: { jobKey },
            create: {
              jobKey,
              lastStartedAt: new Date(started),
              lastSucceededAt: now,
              lastDurationMs: durationMs,
              successCount: 1n,
            },
            update: {
              lastStartedAt: new Date(started),
              lastSucceededAt: now,
              lastDurationMs: durationMs,
              successCount: { increment: 1n },
            },
          })
          .catch(() => undefined);
      }
      return result;
    } catch (error) {
      const message = String((error as Error)?.message ?? error).slice(0, 300);
      const now = new Date();
      void prisma.platformJobHeartbeat
        .upsert({
          where: { jobKey },
          create: {
            jobKey,
            lastStartedAt: new Date(started),
            lastFailedAt: now,
            lastError: message,
            failureCount: 1n,
          },
          update: {
            lastStartedAt: new Date(started),
            lastFailedAt: now,
            lastError: message,
            failureCount: { increment: 1n },
          },
        })
        .catch(() => undefined);
      throw error;
    }
  }
}
