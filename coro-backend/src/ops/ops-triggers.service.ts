import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';
import { CoroEventRecord, CoroEventsService } from '../coro-events/coro-events.service';
import { OpsEngineService } from './ops-engine.service';
import { EventConfig, ScheduleConfig, dueOccurrence, eventMatches } from './ops-triggers';

/**
 * CORO Ops — déclencheurs des routines (lot 1d) : horaire (tâche chaque
 * minute, à l'heure locale du bâtiment) et événement CORO (consommateur de
 * l'événement normalisé). Seule la version approuvée d'une routine se lance.
 */
@Injectable()
export class OpsTriggersService implements OnModuleInit {
  private readonly logger = new Logger(OpsTriggersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: OpsEngineService,
    private readonly events: CoroEventsService,
  ) {}

  onModuleInit() {
    this.events.register({ name: 'ops-routines', handle: (event) => this.onEvent(event) });
  }

  async onEvent(event: CoroEventRecord) {
    if (!event.buildingId) return;
    const protocols = await this.prisma.opsProtocol.findMany({
      where: { organizationId: event.organizationId, buildingId: event.buildingId, triggerKind: 'EVENT', archivedAt: null, activeVersionId: { not: null } },
      select: { id: true, triggerConfig: true },
    });
    for (const protocol of protocols) {
      if (!eventMatches(protocol.triggerConfig as unknown as EventConfig, event as any)) continue;
      await this.engine.launchRoutine({
        organizationId: event.organizationId,
        buildingId: event.buildingId,
        protocolId: protocol.id,
        trigger: 'EVENT',
        occurrenceKey: `event:${event.id}`,
      });
    }
  }

  @Cron('5 * * * * *')
  tick() {
    return PlatformMonitor.track('ops.routine-schedule', () => this.tickRun());
  }

  async tickRun(now = new Date()) {
    const protocols = await this.prisma.opsProtocol.findMany({
      where: { triggerKind: 'SCHEDULE', archivedAt: null, activeVersionId: { not: null } },
      select: { id: true, organizationId: true, buildingId: true, triggerConfig: true },
      take: 2000,
    });
    if (protocols.length === 0) return { checked: 0, launched: 0 };
    const buildings = await this.prisma.building.findMany({ where: { id: { in: Array.from(new Set(protocols.map((p) => p.buildingId))) } }, select: { id: true, timeZone: true } });
    const zone = new Map(buildings.map((b) => [b.id, b.timeZone]));
    let launched = 0;
    for (const protocol of protocols) {
      const config = protocol.triggerConfig as unknown as ScheduleConfig | null;
      if (!config?.time) continue;
      const key = dueOccurrence(config, now, zone.get(protocol.buildingId) || 'America/Toronto');
      if (!key) continue;
      try {
        const result = await this.engine.launchRoutine({ organizationId: protocol.organizationId, buildingId: protocol.buildingId, protocolId: protocol.id, trigger: 'SCHEDULE', occurrenceKey: key });
        if (result.launched) launched += 1;
      } catch (error: any) {
        this.logger.warn(`Routine ${protocol.id} : ${error?.message ?? error}`);
      }
    }
    return { checked: protocols.length, launched };
  }
}
