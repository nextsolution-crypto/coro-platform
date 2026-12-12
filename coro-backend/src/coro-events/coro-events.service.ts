import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CoroEventSeverity, CoroEventSource, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';

/**
 * CORO — événement normalisé (fondation commune Ops / Building Bridge).
 *
 * Producteurs : incidents, pont du panneau d'alarme, demain les appareils du
 * bâtiment. Un même signal ne crée qu'un événement (clé d'idempotence par
 * organisation). Consommateurs : les déclencheurs Ops ; chaque événement leur
 * est remis au plus une fois avec succès, tout de suite après l'écriture puis
 * par la tâche de rattrapage (5 essais, événements de moins de 24 h).
 */
export interface CoroEventInput {
  organizationId: string;
  buildingId?: string | null;
  source: CoroEventSource;
  type: string;
  severity?: CoroEventSeverity;
  floor?: string | null;
  zone?: string | null;
  incidentEventId?: string | null;
  payload?: Record<string, unknown> | null;
  dedupeKey: string;
  occurredAt?: Date;
}

export interface CoroEventRecord {
  id: string;
  organizationId: string;
  buildingId: string | null;
  source: CoroEventSource;
  type: string;
  severity: CoroEventSeverity;
  floor: string | null;
  zone: string | null;
  incidentEventId: string | null;
  payload: unknown;
  occurredAt: Date;
}

export interface CoroEventConsumer {
  name: string;
  handle(event: CoroEventRecord): Promise<void>;
}

export const CORO_EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){1,3}$/;
const MAX_ATTEMPTS = 5;
const RETENTION_FOR_DISPATCH_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class CoroEventsService {
  private readonly logger = new Logger(CoroEventsService.name);
  private readonly consumers: CoroEventConsumer[] = [];

  constructor(private readonly prisma: PrismaService) {}

  register(consumer: CoroEventConsumer) {
    if (!this.consumers.some((c) => c.name === consumer.name)) this.consumers.push(consumer);
  }

  /** Écrit l'événement (une seule fois par clé) puis le remet aux consommateurs. */
  async record(input: CoroEventInput): Promise<{ id: string; created: boolean }> {
    if (!CORO_EVENT_TYPE.test(input.type)) throw new Error(`Type d'événement CORO invalide : ${input.type}`);
    const dedupeKey = input.dedupeKey.slice(0, 200);
    const existing = await this.prisma.coroEvent.findUnique({
      where: { organizationId_dedupeKey: { organizationId: input.organizationId, dedupeKey } },
      select: { id: true },
    });
    if (existing) return { id: existing.id, created: false };
    try {
      const event = await this.prisma.coroEvent.create({
        data: {
          organizationId: input.organizationId,
          buildingId: input.buildingId ?? null,
          source: input.source,
          type: input.type,
          severity: input.severity ?? 'INFO',
          floor: input.floor?.slice(0, 40) ?? null,
          zone: input.zone?.slice(0, 80) ?? null,
          incidentEventId: input.incidentEventId ?? null,
          payload: (input.payload ?? undefined) as Prisma.InputJsonValue | undefined,
          dedupeKey,
          occurredAt: input.occurredAt ?? new Date(),
        },
        select: { id: true },
      });
      setImmediate(() => {
        void this.dispatchOne(event.id).catch((error) => this.logger.warn(`Remise de l'événement ${event.id} : ${error?.message ?? error}`));
      });
      return { id: event.id, created: true };
    } catch (error: any) {
      if (error?.code === 'P2002') {
        const again = await this.prisma.coroEvent.findUnique({
          where: { organizationId_dedupeKey: { organizationId: input.organizationId, dedupeKey } },
          select: { id: true },
        });
        if (again) return { id: again.id, created: false };
      }
      throw error;
    }
  }

  /** Comme record, sans jamais faire échouer l'appelant (journal seulement). */
  async recordSafely(input: CoroEventInput): Promise<void> {
    try {
      await this.record(input);
    } catch (error: any) {
      this.logger.warn(`Événement CORO non enregistré (${input.type}) : ${error?.message ?? error}`);
    }
  }

  async dispatchOne(eventId: string): Promise<'DISPATCHED' | 'FAILED' | 'SKIPPED'> {
    const event = await this.prisma.coroEvent.findUnique({ where: { id: eventId } });
    if (!event || event.dispatchedAt || event.dispatchAttempts >= MAX_ATTEMPTS) return 'SKIPPED';
    const claimed = await this.prisma.coroEvent.updateMany({
      where: { id: event.id, dispatchedAt: null, dispatchAttempts: event.dispatchAttempts },
      data: { dispatchAttempts: { increment: 1 } },
    });
    if (claimed.count !== 1) return 'SKIPPED';
    const record: CoroEventRecord = {
      id: event.id,
      organizationId: event.organizationId,
      buildingId: event.buildingId,
      source: event.source,
      type: event.type,
      severity: event.severity,
      floor: event.floor,
      zone: event.zone,
      incidentEventId: event.incidentEventId,
      payload: event.payload,
      occurredAt: event.occurredAt,
    };
    const errors: string[] = [];
    for (const consumer of this.consumers) {
      try {
        await consumer.handle(record);
      } catch (error: any) {
        errors.push(`${consumer.name}: ${String(error?.message ?? error).slice(0, 200)}`);
      }
    }
    if (errors.length) {
      await this.prisma.coroEvent.update({ where: { id: event.id }, data: { dispatchError: errors.join(' | ').slice(0, 1000) } });
      return 'FAILED';
    }
    await this.prisma.coroEvent.update({ where: { id: event.id }, data: { dispatchedAt: new Date(), dispatchError: null } });
    return 'DISPATCHED';
  }

  @Cron('40 * * * * *')
  dispatchPending() {
    return PlatformMonitor.track('coro-events.dispatch', () => this.dispatchPendingRun());
  }

  async dispatchPendingRun(now = new Date()) {
    const pending = await this.prisma.coroEvent.findMany({
      where: {
        dispatchedAt: null,
        dispatchAttempts: { lt: MAX_ATTEMPTS },
        receivedAt: { gte: new Date(now.getTime() - RETENTION_FOR_DISPATCH_MS), lte: new Date(now.getTime() - 5_000) },
      },
      orderBy: { receivedAt: 'asc' },
      take: 200,
      select: { id: true },
    });
    let dispatched = 0;
    for (const { id } of pending) if ((await this.dispatchOne(id)) === 'DISPATCHED') dispatched += 1;
    return { pending: pending.length, dispatched };
  }

  /** Derniers événements d'un bâtiment (journal, éditeur des déclencheurs). */
  recent(organizationId: string, buildingId: string, take = 50) {
    return this.prisma.coroEvent.findMany({
      where: { organizationId, buildingId },
      orderBy: { occurredAt: 'desc' },
      take: Math.min(Math.max(take, 1), 200),
      select: { id: true, source: true, type: true, severity: true, floor: true, zone: true, incidentEventId: true, occurredAt: true, dispatchedAt: true, dispatchError: true },
    });
  }
}

@Global()
@Module({
  providers: [CoroEventsService, PrismaService],
  exports: [CoroEventsService],
})
export class CoroEventsModule {}
