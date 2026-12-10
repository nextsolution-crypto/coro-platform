import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  channelProgress,
  PROGRESS_WINDOW_SECONDS,
  type GroupCount,
} from './delivery-progress';

// Suivi en direct d'un envoi Population : comptes groupés seulement (aucune
// destination ni identité), conçu pour être rafraîchi toutes les 3 s.

@Injectable()
export class PopulationDeliveryProgressService {
  constructor(private readonly prisma: PrismaService) {}

  async progress(buildingId: string, organizationId: string, alertId: string) {
    const alert = await this.prisma.populationAlert.findFirst({
      where: {
        id: alertId,
        program: {
          rueFacilityProfile: { buildingId, building: { organizationId } },
        },
      },
      select: {
        id: true,
        status: true,
        type: true,
        sendingAt: true,
        deliveryModeSnapshot: true,
      },
    });
    if (!alert) throw new NotFoundException('Alerte introuvable');

    const now = new Date();
    const windowStart = new Date(
      now.getTime() - PROGRESS_WINDOW_SECONDS * 1000,
    );
    const [byStatus, recent, last] = await Promise.all([
      this.prisma.populationAlertDelivery.groupBy({
        by: ['channel', 'status'],
        where: { alertId },
        _count: { _all: true },
      }),
      this.prisma.populationAlertDelivery.groupBy({
        by: ['channel'],
        where: { alertId, sentAt: { gte: windowStart } },
        _count: { _all: true },
      }),
      this.prisma.populationAlertDelivery.groupBy({
        by: ['channel'],
        where: { alertId },
        _max: { sentAt: true },
      }),
    ]);

    const groups: GroupCount[] = byStatus.map((g: any) => ({
      channel: String(g.channel),
      status: String(g.status),
      count: g._count._all,
    }));
    const recentOf = (channel: string) =>
      (recent as any[]).find((r) => r.channel === channel)?._count._all ?? 0;
    const lastOf = (channel: string) =>
      (last as any[]).find((r) => r.channel === channel)?._max.sentAt ?? null;

    const channels = (['SMS', 'EMAIL'] as const).map((channel) =>
      channelProgress({
        channel,
        groups,
        sentInWindow: recentOf(channel),
        startedAt: alert.sendingAt,
        lastSentAt: lastOf(channel),
        now,
      }),
    );

    return {
      alertId: alert.id,
      status: alert.status,
      type: alert.type,
      deliveryMode: alert.deliveryModeSnapshot,
      startedAt: alert.sendingAt?.toISOString() ?? null,
      measuredAt: now.toISOString(),
      done: channels.every((c) => c.done),
      channels,
    };
  }
}
