import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';
import { MeteringService, SYSTEM_ACTOR_ID } from './metering.service';

export const METERING_TIME_ZONE = 'America/Toronto';

/** Décalage (ms) du fuseau par rapport à UTC à un instant donné. */
function zoneOffsetMs(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - instant;
}

/** Instant UTC de minuit, le 1er du mois (mois 0-11), dans le fuseau donné. */
export function zonedMonthStart(
  year: number,
  month: number,
  timeZone = METERING_TIME_ZONE,
) {
  const naive = Date.UTC(year, month, 1);
  let instant = naive - zoneOffsetMs(naive, timeZone);
  instant = naive - zoneOffsetMs(instant, timeZone);
  return new Date(instant);
}

/** Mois précédent (dans le fuseau) l'instant donné : [début, fin). */
export function previousMonthRange(now: Date, timeZone = METERING_TIME_ZONE) {
  const local = new Date(now.getTime() + zoneOffsetMs(now.getTime(), timeZone));
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  return {
    periodStart: zonedMonthStart(year, month - 1, timeZone),
    periodEnd: zonedMonthStart(year, month, timeZone),
  };
}

/**
 * Le 1er de chaque mois, fige la mesure du mois écoulé (portée organisation)
 * pour chaque organisation sous contrat actif. Idempotent : une mesure déjà
 * figée avec les mêmes sources n'est pas recréée.
 */
@Injectable()
export class MeteringScheduleService {
  private readonly logger = new Logger(MeteringScheduleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly metering: MeteringService,
  ) {}

  async organizationsUnderContract() {
    const rows = await this.prisma.organization.findMany({
      where: {
        isActive: true,
        OR: [
          { contracts: { some: { status: 'ACTIVE' } } },
          {
            commercialSubscriptions: {
              some: { status: { in: ['ACTIVE', 'PAST_DUE'] } },
            },
          },
        ],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  @Cron('0 30 2 1 * *', { timeZone: METERING_TIME_ZONE })
  async monthly() {
    return PlatformMonitor.track('metering.monthly', () => this.monthlyRun());
  }

  async monthlyRun(now = new Date()) {
    const range = previousMonthRange(now);
    const organizations = await this.organizationsUnderContract();
    let created = 0;
    let failed = 0;
    for (const organizationId of organizations) {
      const { outcomes } = await this.metering.calculateAll(
        organizationId,
        { scope: 'ORGANIZATION', ...range, timezone: METERING_TIME_ZONE },
        { userId: SYSTEM_ACTOR_ID, role: 'SYSTEM' },
      );
      created += outcomes.filter((o) => o.created).length;
      failed += outcomes.filter((o) => o.error).length;
    }
    this.logger.log(
      `Mesures mensuelles : ${organizations.length} organisation(s), ${created} mesure(s) figée(s), ${failed} erreur(s).`,
    );
    return { organizations: organizations.length, created, failed, ...range };
  }
}
