import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PLATFORM_JOBS } from '../platform-monitor/platform-monitor';
import {
  CERTIFICATE_CRITICAL_DAYS,
  CERTIFICATE_WARN_DAYS,
  PlatformProbesService,
} from './platform-probes.service';

/**
 * Centre de contrôle du fondateur : une seule lecture qui répond aux six
 * questions (à faire, argent, clients, alertes, plateforme, sécurité) avec
 * les séries d'évolution. Lecture seule ; aucune donnée nominative de
 * personne cliente n'est renvoyée (organisations seulement).
 */

export type TodoSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type TodoItem = {
  key: string;
  severity: TodoSeverity;
  category:
    | 'ALERTES'
    | 'ARGENT'
    | 'CLIENTS'
    | 'SUPPORT'
    | 'PLATEFORME'
    | 'SÉCURITÉ';
  title: string;
  detail?: string;
  href?: string;
  count?: number;
};

const DAY = 86_400_000;
const MIN = 60_000;
const SEVERITY_ORDER: Record<TodoSeverity, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

const num = (value: unknown) =>
  typeof value === 'bigint' ? Number(value) : Number(value ?? 0);
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const monthKey = (d: Date) => d.toISOString().slice(0, 7);

export function monthlyEquivalentMinor(
  amountMinor: bigint | number | null,
  period: string | null,
  cadence: string,
): number {
  const amount = num(amountMinor);
  if (!amount) return 0;
  if (period === 'YEAR') return amount / 12;
  if (period === 'MONTH') return amount;
  if (cadence === 'ANNUAL') return amount / 12;
  if (cadence === 'QUARTERLY') return amount / 3;
  return amount;
}

export function jobStatus(
  definition: { expectedEveryMinutes: number },
  heartbeat:
    | { lastSucceededAt: Date | null; lastFailedAt: Date | null }
    | undefined,
  now: Date,
  processStartedAt: Date,
): 'OK' | 'LATE' | 'FAILING' | 'WAITING' {
  const expectedMs = definition.expectedEveryMinutes * MIN;
  const success = heartbeat?.lastSucceededAt?.getTime() ?? 0;
  const failure = heartbeat?.lastFailedAt?.getTime() ?? 0;
  if (failure && failure > success) return 'FAILING';
  if (success && now.getTime() - success <= expectedMs) return 'OK';
  // Jamais vue depuis le démarrage : on attend une période complète avant de crier au retard.
  if (now.getTime() - processStartedAt.getTime() < expectedMs) return 'WAITING';
  return 'LATE';
}

export function sortTodos(items: TodoItem[]) {
  return [...items].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );
}

@Injectable()
export class ControlCenterCockpitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly probes: PlatformProbesService,
  ) {}

  private daysBack(days: number, now: Date) {
    const out: string[] = [];
    for (let i = days - 1; i >= 0; i -= 1)
      out.push(dayKey(new Date(now.getTime() - i * DAY)));
    return out;
  }

  private monthsBack(months: number, now: Date) {
    const out: Date[] = [];
    for (let i = months - 1; i >= 0; i -= 1)
      out.push(
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)),
      );
    return out;
  }

  private async metricSeries(metrics: string[], since: Date) {
    const rows = await this.prisma.$queryRaw<
      Array<{ day: Date; metric: string; value: bigint }>
    >`
      SELECT date_trunc('day', "bucketStart") AS day, "metric", SUM("value")::bigint AS value
      FROM "PlatformMetricBucket"
      WHERE "metric" IN (${Prisma.join(metrics)}) AND "bucketStart" >= ${since}
      GROUP BY 1, 2`;
    const map = new Map<string, number>();
    for (const row of rows)
      map.set(`${dayKey(new Date(row.day))}|${row.metric}`, num(row.value));
    return map;
  }

  private async metricTotal(metric: string, since: Date) {
    const rows = await this.prisma.$queryRaw<Array<{ value: bigint | null }>>`
      SELECT SUM("value")::bigint AS value FROM "PlatformMetricBucket" WHERE "metric" = ${metric} AND "bucketStart" >= ${since}`;
    return num(rows[0]?.value);
  }

  // ── 4. Les alertes partent-elles vraiment ? ───────────────────────────────
  async alerts(now = new Date()) {
    const since30 = new Date(now.getTime() - 30 * DAY);
    const since24 = new Date(now.getTime() - DAY);
    const stale = new Date(now.getTime() - 3 * MIN);
    const [
      incidentDaily,
      populationDaily,
      incidentStuck,
      populationStuck,
      realIncidentFailed24,
      exerciseIncidentFailed24,
      populationFailed24,
    ] = await Promise.all([
      this.prisma.$queryRaw<Array<{ day: Date; ok: bigint; failed: bigint }>>`
          SELECT date_trunc('day', "createdAt") AS day,
                 COUNT(*) FILTER (WHERE "status" IN ('SENT','DELIVERED','ACKNOWLEDGED')) AS ok,
                 COUNT(*) FILTER (WHERE "status" IN ('FAILED','EXHAUSTED')) AS failed
          FROM "IncidentNotificationDelivery" WHERE "createdAt" >= ${since30} GROUP BY 1`,
      this.prisma.$queryRaw<Array<{ day: Date; ok: bigint; failed: bigint }>>`
          SELECT date_trunc('day', "queuedAt") AS day,
                 COUNT(*) FILTER (WHERE "status" IN ('SENT','DELIVERED')) AS ok,
                 COUNT(*) FILTER (WHERE "status" = 'FAILED') AS failed
          FROM "PopulationAlertDelivery" WHERE "queuedAt" >= ${since30} GROUP BY 1`,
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
      this.prisma.incidentNotificationDelivery.count({
        where: {
          status: { in: ['FAILED', 'EXHAUSTED'] },
          updatedAt: { gte: since24 },
          incidentEvent: { isExercise: false },
        },
      }),
      this.prisma.incidentNotificationDelivery.count({
        where: {
          status: { in: ['FAILED', 'EXHAUSTED'] },
          updatedAt: { gte: since24 },
          incidentEvent: { isExercise: true },
        },
      }),
      this.prisma.populationAlertDelivery.count({
        where: { status: 'FAILED', updatedAt: { gte: since24 } },
      }),
    ]);

    const [
      userInvFailed,
      userInvStuck,
      clientInvFailed,
      clientInvStuck,
      approvalFailed,
    ] = await Promise.all([
      this.prisma.organizationUserInvitationEvent.count({
        where: {
          status: { in: ['FAILED', 'EXHAUSTED'] },
          updatedAt: { gte: since30 },
        },
      }),
      this.prisma.organizationUserInvitationEvent.count({
        where: {
          status: { in: ['PENDING', 'PROCESSING'] },
          createdAt: { lt: new Date(now.getTime() - 15 * MIN) },
        },
      }),
      this.prisma.clientInvitationEvent.count({
        where: {
          status: { in: ['FAILED', 'EXHAUSTED'] },
          updatedAt: { gte: since30 },
        },
      }),
      this.prisma.clientInvitationEvent.count({
        where: {
          status: { in: ['PENDING', 'PROCESSING'] },
          createdAt: { lt: new Date(now.getTime() - 15 * MIN) },
        },
      }),
      this.prisma.documentReviewNotificationEvent.count({
        where: { status: 'FAILED', createdAt: { gte: since30 } },
      }),
    ]);

    const offlineCutoff = new Date(now.getTime() - 10 * MIN);
    const recentCutoff = new Date(now.getTime() - 7 * DAY);
    const [devices, webSessions, kiosks] = await Promise.all([
      this.prisma.displayDevice.findMany({
        where: { status: 'ACTIVE', revokedAt: null },
        select: {
          id: true,
          organizationId: true,
          buildingId: true,
          lastHeartbeatAt: true,
        },
      }),
      this.prisma.displayWebSession.findMany({
        where: {
          status: 'ACTIVE',
          revokedAt: null,
          expiresAt: { gt: now },
          lastSeenAt: { gte: recentCutoff },
        },
        select: { id: true, organizationId: true, lastSeenAt: true },
      }),
      this.prisma.buildingKioskToken.findMany({
        where: { isActive: true, lastSeenAt: { gte: recentCutoff } },
        select: {
          id: true,
          lastSeenAt: true,
          building: {
            select: { name: true, organization: { select: { name: true } } },
          },
        },
      }),
    ]);
    const kioskOfflineCutoff = new Date(now.getTime() - 15 * MIN);
    const offlineDevices = devices.filter(
      (d) => !d.lastHeartbeatAt || d.lastHeartbeatAt < offlineCutoff,
    );
    const offlineWeb = webSessions.filter(
      (s) => s.lastSeenAt && s.lastSeenAt < offlineCutoff,
    );
    const offlineKiosks = kiosks.filter(
      (k) => k.lastSeenAt && k.lastSeenAt < kioskOfflineCutoff,
    );
    const deviceBuildings = offlineDevices.length
      ? await this.prisma.building.findMany({
          where: {
            id: { in: offlineDevices.slice(0, 8).map((d) => d.buildingId) },
          },
          select: {
            id: true,
            name: true,
            organization: { select: { name: true } },
          },
        })
      : [];
    const buildingById = new Map(deviceBuildings.map((b) => [b.id, b]));

    const days = this.daysBack(30, now);
    const inc = new Map(incidentDaily.map((r) => [dayKey(new Date(r.day)), r]));
    const pop = new Map(
      populationDaily.map((r) => [dayKey(new Date(r.day)), r]),
    );
    const series30d = days.map((day) => ({
      day,
      sent: num(inc.get(day)?.ok) + num(pop.get(day)?.ok),
      failed: num(inc.get(day)?.failed) + num(pop.get(day)?.failed),
    }));
    const totalSent = series30d.reduce((s, d) => s + d.sent, 0);
    const totalFailed = series30d.reduce((s, d) => s + d.failed, 0);

    const heartbeats = await this.prisma.platformJobHeartbeat.findMany();
    const byKey = new Map(heartbeats.map((h) => [h.jobKey, h]));
    const started = new Date(this.probes.release().processStartedAt);
    const jobs = PLATFORM_JOBS.map((job) => {
      const hb = byKey.get(job.key);
      return {
        key: job.key,
        label: job.label,
        critical: Boolean(job.critical),
        expectedEveryMinutes: job.expectedEveryMinutes,
        status: jobStatus(job, hb, now, started),
        lastSucceededAt: hb?.lastSucceededAt ?? null,
        lastFailedAt: hb?.lastFailedAt ?? null,
        lastError: hb?.lastError ?? null,
        lastDurationMs: hb?.lastDurationMs ?? null,
      };
    });

    return {
      deliveries: {
        sent30d: totalSent,
        failed30d: totalFailed,
        successRate30d:
          totalSent + totalFailed
            ? Math.round((totalSent / (totalSent + totalFailed)) * 1000) / 10
            : null,
        realIncidentFailed24h: realIncidentFailed24,
        exerciseFailed24h: exerciseIncidentFailed24,
        populationFailed24h: populationFailed24,
        stuck: incidentStuck + populationStuck,
        series30d,
      },
      invitations: {
        failed30d: userInvFailed + clientInvFailed,
        stuck: userInvStuck + clientInvStuck,
      },
      approvalNotificationsFailed30d: approvalFailed,
      displays: {
        active: devices.length + webSessions.length,
        offline: offlineDevices.length + offlineWeb.length,
        offlineList: offlineDevices.slice(0, 8).map((d) => ({
          building: buildingById.get(d.buildingId)?.name ?? '—',
          organization:
            buildingById.get(d.buildingId)?.organization?.name ?? '—',
          lastSeenAt: d.lastHeartbeatAt,
        })),
      },
      kiosks: {
        active: kiosks.length,
        offline: offlineKiosks.length,
        offlineList: offlineKiosks.slice(0, 8).map((k) => ({
          building: k.building?.name ?? '—',
          organization: k.building?.organization?.name ?? '—',
          lastSeenAt: k.lastSeenAt,
        })),
      },
      jobs,
    };
  }

  // ── 2. Combien CORO rapporte-t-il ? ──────────────────────────────────────
  async money(now = new Date()) {
    const subscriptions = await this.prisma.commercialSubscription.findMany({
      where: { status: { not: 'DRAFT' } },
      select: {
        id: true,
        status: true,
        billingCadence: true,
        effectiveFrom: true,
        effectiveUntil: true,
        renewalAt: true,
        terminatedAt: true,
        organization: { select: { id: true, name: true } },
        items: {
          where: { active: true },
          select: { amountMinor: true, billingPeriod: true },
        },
      },
    });
    const mrrOf = (s: (typeof subscriptions)[number]) =>
      s.items.reduce(
        (sum, item) =>
          sum +
          monthlyEquivalentMinor(
            item.amountMinor,
            item.billingPeriod,
            s.billingCadence,
          ),
        0,
      );
    const live = subscriptions.filter(
      (s) => s.status === 'ACTIVE' || s.status === 'PAST_DUE',
    );
    const mrrMinor = Math.round(live.reduce((sum, s) => sum + mrrOf(s), 0));

    const months = this.monthsBack(12, now);
    const since12 = months[0];
    const [
      invoices,
      payments,
      openInvoices,
      toIssue,
      proposals,
      prospectsActive,
      conversions90,
      newProspects,
    ] = await Promise.all([
      this.prisma.commercialInvoice.findMany({
        where: {
          issuedAt: { gte: since12 },
          status: { notIn: ['DRAFT', 'CANCELLED'] },
        },
        select: { issuedAt: true, totalMinor: true },
      }),
      this.prisma.commercialPayment.findMany({
        where: { status: 'RECORDED', paidAt: { gte: since12 } },
        select: { paidAt: true, amountMinor: true },
      }),
      this.prisma.commercialInvoice.findMany({
        where: { status: { in: ['ISSUED', 'PARTIAL', 'PAST_DUE'] } },
        select: {
          totalMinor: true,
          paidMinor: true,
          dueDate: true,
          status: true,
        },
      }),
      this.prisma.commercialInvoice.findMany({
        where: { status: { in: ['DRAFT', 'APPROVED'] } },
        select: { totalMinor: true },
      }),
      this.prisma.commercialProposal.findMany({
        where: { status: 'OPEN' },
        select: {
          id: true,
          reference: true,
          title: true,
          revisions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              validUntil: true,
              firstYearCommitmentMinor: true,
              annualRecurringEquivalentMinor: true,
              monthlyRecurringEquivalentMinor: true,
            },
          },
        },
      }),
      this.prisma.commercialProspect.count({ where: { status: 'ACTIVE' } }),
      this.prisma.commercialProspect.count({
        where: {
          status: 'CONVERTED',
          convertedAt: { gte: new Date(now.getTime() - 90 * DAY) },
        },
      }),
      this.prisma.commercialProspect.findMany({
        where: { createdAt: { gte: since12 } },
        select: { createdAt: true },
      }),
    ]);

    const series12m = months.map((start) => {
      const end = new Date(
        Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
      );
      const key = monthKey(start);
      const mrr = subscriptions
        .filter(
          (s) =>
            s.effectiveFrom < end &&
            (!s.terminatedAt || s.terminatedAt >= end) &&
            (!s.effectiveUntil || s.effectiveUntil >= start),
        )
        .reduce((sum, s) => sum + mrrOf(s), 0);
      return {
        month: key,
        mrrMinor: Math.round(mrr),
        invoicedMinor: invoices
          .filter((i) => i.issuedAt && monthKey(i.issuedAt) === key)
          .reduce((s, i) => s + num(i.totalMinor), 0),
        paidMinor: payments
          .filter((p) => monthKey(p.paidAt) === key)
          .reduce((s, p) => s + num(p.amountMinor), 0),
        newProspects: newProspects.filter((p) => monthKey(p.createdAt) === key)
          .length,
      };
    });

    const overdue = openInvoices.filter(
      (i) => i.status === 'PAST_DUE' || (i.dueDate && i.dueDate < now),
    );
    const horizon = new Date(now.getTime() + 90 * DAY);
    const renewals = live
      .map((s) => ({ s, at: s.renewalAt ?? s.effectiveUntil }))
      .filter((r) => r.at && r.at >= now && r.at <= horizon)
      .sort((a, b) => a.at!.getTime() - b.at!.getTime())
      .map((r) => ({
        organization: r.s.organization.name,
        organizationId: r.s.organization.id,
        at: r.at,
        mrrMinor: Math.round(mrrOf(r.s)),
      }));
    const openProposals = proposals.map((p) => ({
      id: p.id,
      reference: p.reference,
      title: p.title,
      validUntil: p.revisions[0]?.validUntil ?? null,
      firstYearMinor: num(p.revisions[0]?.firstYearCommitmentMinor),
      annualMinor: num(p.revisions[0]?.annualRecurringEquivalentMinor),
    }));

    const siteCompliance = await this.siteCompliance(now);
    return {
      siteCompliance,
      mrrMinor,
      arrMinor: mrrMinor * 12,
      activeSubscriptions: live.filter((s) => s.status === 'ACTIVE').length,
      pastDueSubscriptions: live.filter((s) => s.status === 'PAST_DUE').length,
      invoices: {
        toIssueCount: toIssue.length,
        toIssueMinor: toIssue.reduce((s, i) => s + num(i.totalMinor), 0),
        overdueCount: overdue.length,
        overdueMinor: overdue.reduce(
          (s, i) => s + Math.max(0, num(i.totalMinor) - num(i.paidMinor)),
          0,
        ),
        outstandingMinor: openInvoices.reduce(
          (s, i) => s + Math.max(0, num(i.totalMinor) - num(i.paidMinor)),
          0,
        ),
      },
      renewals90d: renewals,
      pipeline: {
        openProposals: openProposals.length,
        firstYearMinor: openProposals.reduce((s, p) => s + p.firstYearMinor, 0),
        annualMinor: openProposals.reduce((s, p) => s + p.annualMinor, 0),
        expiringSoon: openProposals.filter(
          (p) =>
            p.validUntil &&
            p.validUntil >= now &&
            p.validUntil.getTime() - now.getTime() <= 14 * DAY,
        ),
        proposals: openProposals.slice(0, 10),
        prospectsActive,
        conversions90d: conversions90,
      },
      series12m,
    };
  }

  /**
   * Bâtiments actifs comparés au nombre de sites du contrat CORO Professional
   * (ligne du forfait annuel de la révision signée en vigueur).
   */
  async siteCompliance(now = new Date()) {
    const contracts = await this.prisma.organizationContract.findMany({
      where: { status: 'ACTIVE' },
      select: {
        organizationId: true,
        reference: true,
        organization: { select: { name: true } },
        revisions: {
          where: {
            status: 'SIGNED',
            effectiveFrom: { lte: now },
            OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }],
          },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
          select: {
            priceLines: {
              where: {
                componentCode: {
                  in: [
                    'CORO_PROFESSIONAL_ANNUAL',
                    'CORO_PROFESSIONAL_ADDITIONAL_SITE',
                  ],
                },
              },
              select: { componentCode: true, quantity: true },
            },
          },
        },
      },
    });
    const rows = contracts
      .map((c) => {
        const lines = c.revisions[0]?.priceLines ?? [];
        const annual = lines.find(
          (l) => l.componentCode === 'CORO_PROFESSIONAL_ANNUAL',
        );
        const additional = lines.find(
          (l) => l.componentCode === 'CORO_PROFESSIONAL_ADDITIONAL_SITE',
        );
        if (!annual?.quantity) return null;
        // La ligne du forfait porte le nombre total de sites ; les sites additionnels en font partie.
        const contracted = Math.max(
          num(annual.quantity),
          num(additional?.quantity ?? 0),
        );
        return {
          organizationId: c.organizationId,
          organization: c.organization.name,
          reference: c.reference,
          contractedSites: contracted,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
    if (!rows.length) return [];
    const counts = await this.prisma.building.groupBy({
      by: ['organizationId'],
      where: {
        organizationId: { in: rows.map((r) => r.organizationId) },
        isActive: true,
      },
      _count: { _all: true },
    });
    const byOrg = new Map(counts.map((c) => [c.organizationId, c._count._all]));
    return rows.map((r) => {
      const activeBuildings = byOrg.get(r.organizationId) ?? 0;
      return {
        ...r,
        activeBuildings,
        overage: Math.max(0, activeBuildings - r.contractedSites),
      };
    });
  }

  // ── 3. Mes clients utilisent-ils CORO ? ──────────────────────────────────
  async clients(now = new Date()) {
    const since90 = new Date(now.getTime() - 90 * DAY);
    const since30 = new Date(now.getTime() - 30 * DAY);
    const since7 = new Date(now.getTime() - 7 * DAY);
    const [
      orgs,
      advisorLast,
      advisorDaily,
      active7,
      active30,
      docDaily,
      docByOrg,
      clientSessionsByOrg,
      projectsByOrg,
      approvedByOrg,
    ] = await Promise.all([
      this.prisma.organization.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          commercialRelationship: true,
          createdAt: true,
          _count: { select: { users: true, clients: true, buildings: true } },
        },
      }),
      this.prisma.$queryRaw<
        Array<{ organizationId: string; last: Date; users30: bigint }>
      >`
        SELECT u."organizationId", MAX(r."createdAt") AS last,
               COUNT(DISTINCT r."userId") FILTER (WHERE r."createdAt" >= ${since30}) AS users30
        FROM "RefreshToken" r JOIN "User" u ON u."id" = r."userId"
        GROUP BY u."organizationId"`,
      this.prisma.$queryRaw<Array<{ day: Date; users: bigint }>>`
        SELECT date_trunc('day', "createdAt") AS day, COUNT(DISTINCT "userId") AS users
        FROM "RefreshToken" WHERE "createdAt" >= ${since90} GROUP BY 1`,
      this.prisma.$queryRaw<
        Array<{ n: bigint }>
      >`SELECT COUNT(DISTINCT "userId") AS n FROM "RefreshToken" WHERE "createdAt" >= ${since7}`,
      this.prisma.$queryRaw<
        Array<{ n: bigint }>
      >`SELECT COUNT(DISTINCT "userId") AS n FROM "RefreshToken" WHERE "createdAt" >= ${since30}`,
      this.prisma.$queryRaw<Array<{ day: Date; views: bigint; users: bigint }>>`
        SELECT date_trunc('day', "createdAt") AS day, COUNT(*) AS views, COUNT(DISTINCT "clientUserId") AS users
        FROM "DocumentEngagement" WHERE "createdAt" >= ${since90} GROUP BY 1`,
      this.prisma.$queryRaw<
        Array<{ organizationId: string; last: Date; views30: bigint }>
      >`
        SELECT c."organizationId", MAX(e."createdAt") AS last, COUNT(*) FILTER (WHERE e."createdAt" >= ${since30}) AS views30
        FROM "DocumentEngagement" e JOIN "ClientUser" c ON c."id" = e."clientUserId"
        GROUP BY c."organizationId"`,
      this.prisma.$queryRaw<
        Array<{ scope: string; value: bigint; last: Date }>
      >`
        SELECT "scope", SUM("value")::bigint AS value, MAX("bucketStart") AS last FROM "PlatformMetricBucket"
        WHERE "metric" = 'auth.client.session' AND "bucketStart" >= ${since90} GROUP BY "scope"`,
      this.prisma.project.groupBy({
        by: ['organizationId'],
        where: { isActive: true, status: { notIn: ['ARCHIVED'] } },
        _count: { _all: true },
      }),
      this.prisma.project.groupBy({
        by: ['organizationId'],
        where: { approvedAt: { gte: since90 } },
        _count: { _all: true },
      }),
    ]);

    const metric = await this.metricSeries(
      ['auth.platform.session', 'auth.client.session'],
      since90,
    );
    const adv = new Map(
      advisorDaily.map((r) => [dayKey(new Date(r.day)), num(r.users)]),
    );
    const docs = new Map(docDaily.map((r) => [dayKey(new Date(r.day)), r]));
    const series90d = this.daysBack(90, now).map((day) => ({
      day,
      activeAdvisors: adv.get(day) ?? 0,
      advisorLogins: metric.get(`${day}|auth.platform.session`) ?? 0,
      clientLogins: metric.get(`${day}|auth.client.session`) ?? 0,
      documentViews: num(docs.get(day)?.views),
      activeClientUsers: num(docs.get(day)?.users),
    }));

    const advMap = new Map(advisorLast.map((r) => [r.organizationId, r]));
    const docMap = new Map(docByOrg.map((r) => [r.organizationId, r]));
    const sessMap = new Map(clientSessionsByOrg.map((r) => [r.scope, r]));
    const projMap = new Map(
      projectsByOrg.map((r) => [r.organizationId, r._count._all]),
    );
    const apprMap = new Map(
      approvedByOrg.map((r) => [r.organizationId, r._count._all]),
    );

    const organizations = orgs
      .map((o) => {
        const a = advMap.get(o.id);
        const d = docMap.get(o.id);
        const s = sessMap.get(o.id);
        const lastAdvisor = a?.last ? new Date(a.last) : null;
        const lastClientCandidates = [d?.last, s?.last]
          .filter(Boolean)
          .map((v) => new Date(v as Date));
        const lastClient = lastClientCandidates.length
          ? new Date(Math.max(...lastClientCandidates.map((v) => v.getTime())))
          : null;
        const last = [lastAdvisor, lastClient]
          .filter(Boolean)
          .map((v) => (v as Date).getTime());
        const lastActivity = last.length ? new Date(Math.max(...last)) : null;
        const idleDays = lastActivity
          ? Math.floor((now.getTime() - lastActivity.getTime()) / DAY)
          : null;
        const young = now.getTime() - o.createdAt.getTime() < 30 * DAY;
        const status =
          lastActivity && idleDays! <= 7
            ? 'ACTIF'
            : lastActivity && idleDays! <= 21
              ? 'RALENTI'
              : young
                ? 'NOUVEAU'
                : 'DÉCROCHE';
        return {
          id: o.id,
          name: o.name,
          relationship: o.commercialRelationship,
          status,
          lastAdvisorActivityAt: lastAdvisor,
          lastClientActivityAt: lastClient,
          idleDays,
          activeAdvisors30d: num(a?.users30),
          clientDocumentViews30d: num(d?.views30),
          clientLogins90d: num(s?.value),
          activeProjects: projMap.get(o.id) ?? 0,
          approvedDocuments90d: apprMap.get(o.id) ?? 0,
          users: o._count.users,
          clients: o._count.clients,
          buildings: o._count.buildings,
        };
      })
      .sort(
        (a, b) =>
          (b.lastAdvisorActivityAt?.getTime() ?? 0) -
          (a.lastAdvisorActivityAt?.getTime() ?? 0),
      );

    return {
      activeAdvisors7d: num(active7[0]?.n),
      activeAdvisors30d: num(active30[0]?.n),
      activeClientUsers30d: series90d
        .slice(-30)
        .reduce((s, d) => s + d.activeClientUsers, 0),
      documentViews30d: series90d
        .slice(-30)
        .reduce((s, d) => s + d.documentViews, 0),
      byStatus: organizations.reduce<Record<string, number>>(
        (acc, o) => ({ ...acc, [o.status]: (acc[o.status] ?? 0) + 1 }),
        {},
      ),
      organizations,
      series90d,
    };
  }

  // ── Support ─────────────────────────────────────────────────────────────
  async support(now = new Date()) {
    const open = { notIn: ['RESOLVED', 'CLOSED'] };
    const [openCount, overdueFirst, waitingUs, newFeedback, series, webLeads7d] =
      await Promise.all([
        this.prisma.supportTicket.count({
          where: { status: open, archivedAt: null },
        }),
        this.prisma.supportTicket.count({
          where: {
            status: open,
            archivedAt: null,
            firstRespondedAt: null,
            firstResponseDueAt: { lt: now },
          },
        }),
        this.prisma.supportTicket.count({
          where: {
            status: open,
            archivedAt: null,
            lastRequesterActivityAt: { lt: new Date(now.getTime() - DAY) },
            NOT: { status: 'WAITING_REQUESTER' },
          },
        }),
        this.prisma.feedback.count({ where: { status: 'NOUVEAU' } }),
        this.prisma.$queryRaw<Array<{ day: Date; opened: bigint }>>`
        SELECT date_trunc('day', "createdAt") AS day, COUNT(*) AS opened FROM "SupportTicket"
        WHERE "createdAt" >= ${new Date(now.getTime() - 30 * DAY)} GROUP BY 1`,
        this.prisma.webAICommercialRequest
          .count({
            where: {
              status: 'PROCESSED',
              createdAt: { gte: new Date(now.getTime() - 7 * DAY) },
            },
          })
          .catch(() => 0),
      ]);
    const m = new Map(
      series.map((r) => [dayKey(new Date(r.day)), num(r.opened)]),
    );
    return {
      open: openCount,
      overdueFirstResponse: overdueFirst,
      waitingOnUs24h: waitingUs,
      newFeedback,
      webLeads7d,
      series30d: this.daysBack(30, now).map((day) => ({
        day,
        opened: m.get(day) ?? 0,
      })),
    };
  }

  // ── 5. Plateforme ────────────────────────────────────────────────────────
  async platform(now = new Date(), force = false) {
    const since30 = new Date(now.getTime() - 30 * DAY);
    const [database, storage, backups, brevo, aiSeries] = await Promise.all([
      this.probes.database(),
      this.probes.storage(force),
      this.probes.backups(force),
      this.probes.brevo(force),
      this.metricSeries(
        [
          'ai.coro.calls',
          'ai.coro.input_tokens',
          'ai.coro.output_tokens',
          'ai.coro.failures',
          'ai.web.calls',
          'ai.web.input_tokens',
          'ai.web.output_tokens',
          'ai.web.failures',
        ],
        since30,
      ),
    ]);
    const days = this.daysBack(30, now);
    const series30d = days.map((day) => ({
      day,
      coroCalls: aiSeries.get(`${day}|ai.coro.calls`) ?? 0,
      webCalls: aiSeries.get(`${day}|ai.web.calls`) ?? 0,
      tokens:
        (aiSeries.get(`${day}|ai.coro.input_tokens`) ?? 0) +
        (aiSeries.get(`${day}|ai.coro.output_tokens`) ?? 0) +
        (aiSeries.get(`${day}|ai.web.input_tokens`) ?? 0) +
        (aiSeries.get(`${day}|ai.web.output_tokens`) ?? 0),
      failures:
        (aiSeries.get(`${day}|ai.coro.failures`) ?? 0) +
        (aiSeries.get(`${day}|ai.web.failures`) ?? 0),
    }));
    const sum = (k: keyof (typeof series30d)[number]) =>
      series30d.reduce((s, d) => s + Number(d[k] ?? 0), 0);
    return {
      release: this.probes.release(),
      certificates: this.probes.certificates(now),
      database,
      storage,
      backups,
      brevo,
      ai: {
        calls30d: sum('coroCalls') + sum('webCalls'),
        coroCalls30d: sum('coroCalls'),
        webCalls30d: sum('webCalls'),
        tokens30d: sum('tokens'),
        failures30d: sum('failures'),
        series30d,
      },
    };
  }

  // ── 6. Sécurité ──────────────────────────────────────────────────────────
  async security(now = new Date()) {
    const since48h = new Date(now.getTime() - 2 * DAY);
    const since24 = new Date(now.getTime() - DAY);
    const since7 = new Date(now.getTime() - 7 * DAY);
    const hourly = await this.prisma.$queryRaw<
      Array<{ hour: Date; metric: string; value: bigint }>
    >`
      SELECT "bucketStart" AS hour, "metric", SUM("value")::bigint AS value FROM "PlatformMetricBucket"
      WHERE "metric" IN ('auth.platform.login_failed','auth.platform.mfa_failed','auth.client.login_failed','auth.client.mfa_failed')
        AND "bucketStart" >= ${since48h}
      GROUP BY 1, 2`;
    const hours: string[] = [];
    for (let i = 47; i >= 0; i -= 1) {
      const h = new Date(now.getTime() - i * 3_600_000);
      h.setUTCMinutes(0, 0, 0);
      hours.push(h.toISOString());
    }
    const m = new Map<string, number>();
    for (const r of hourly) {
      const key = new Date(r.hour).toISOString();
      m.set(key, (m.get(key) ?? 0) + num(r.value));
    }
    const series48h = hours.map((hour) => ({
      hour,
      failures: m.get(hour) ?? 0,
    }));
    const peakHour = series48h.reduce((max, h) => Math.max(max, h.failures), 0);
    const [
      platformFailed24,
      mfaFailed24,
      clientFailed24,
      clientMfaFailed24,
      unknownAccountFailed24,
      trustedNew7,
      clientTrustedNew7,
      superAdmins,
      recentAdmin,
    ] = await Promise.all([
      this.metricTotal('auth.platform.login_failed', since24),
      this.metricTotal('auth.platform.mfa_failed', since24),
      this.metricTotal('auth.client.login_failed', since24),
      this.metricTotal('auth.client.mfa_failed', since24),
      this.metricTotal('auth.platform.login_failed_unknown', since24),
      this.prisma.trustedDevice.count({
        where: { createdAt: { gte: since7 } },
      }),
      this.prisma.clientTrustedDevice.count({
        where: { createdAt: { gte: since7 } },
      }),
      this.prisma.user.findMany({
        where: { role: 'SUPER_ADMIN' },
        select: { id: true, firstName: true, lastName: true, isActive: true },
      }),
      this.prisma.adminAuditEvent.findMany({
        take: 12,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          action: true,
          targetType: true,
          targetLabel: true,
          createdAt: true,
        },
      }),
    ]);
    const lastSessions = superAdmins.length
      ? await this.prisma.refreshToken.groupBy({
          by: ['userId'],
          where: { userId: { in: superAdmins.map((u) => u.id) } },
          _max: { createdAt: true },
        })
      : [];
    const lastByUser = new Map(
      lastSessions.map((r) => [r.userId, r._max.createdAt]),
    );
    return {
      mfaPolicy:
        'Code par courriel obligatoire pour tous les conseillers et clients (appareil de confiance 90 jours).',
      loginFailed24h: platformFailed24 + clientFailed24,
      platformLoginFailed24h: platformFailed24,
      clientLoginFailed24h: clientFailed24,
      /** Adresses inconnues ou comptes inactifs (bruit, balayage); les sondes de déploiement ne sont pas comptées. */
      unknownAccountFailed24h: unknownAccountFailed24,
      mfaFailed24h: mfaFailed24 + clientMfaFailed24,
      peakFailuresPerHour48h: peakHour,
      trustedDevicesNew7d: trustedNew7 + clientTrustedNew7,
      superAdmins: superAdmins.map((u) => ({
        name: `${u.firstName} ${u.lastName}`.trim(),
        isActive: u.isActive,
        lastSessionAt: lastByUser.get(u.id) ?? null,
      })),
      recentAdminActions: recentAdmin,
      series48h,
    };
  }

  // ── 1. À faire maintenant ────────────────────────────────────────────────
  buildTodos(input: {
    alerts: Awaited<ReturnType<ControlCenterCockpitService['alerts']>>;
    money: Awaited<ReturnType<ControlCenterCockpitService['money']>>;
    clients: Awaited<ReturnType<ControlCenterCockpitService['clients']>>;
    support: Awaited<ReturnType<ControlCenterCockpitService['support']>>;
    platform: Awaited<ReturnType<ControlCenterCockpitService['platform']>>;
    security: Awaited<ReturnType<ControlCenterCockpitService['security']>>;
  }): TodoItem[] {
    const { alerts, money, clients, support, platform, security } = input;
    const todos: TodoItem[] = [];
    const push = (item: TodoItem) => todos.push(item);
    const d = alerts.deliveries;
    if (d.realIncidentFailed24h)
      push({
        key: 'alerts.real-failed',
        severity: 'CRITICAL',
        category: 'ALERTES',
        title: `${d.realIncidentFailed24h} alerte(s) d’incident réel non livrée(s) en 24 h`,
        detail: 'SMS ou courriels d’urgence en échec pendant un vrai incident.',
        count: d.realIncidentFailed24h,
      });
    if (d.stuck)
      push({
        key: 'alerts.stuck',
        severity: 'CRITICAL',
        category: 'ALERTES',
        title: `${d.stuck} alerte(s) bloquée(s) en file d’envoi`,
        detail:
          'En attente depuis plus de 3 minutes : l’envoi automatique ne progresse pas.',
        count: d.stuck,
      });
    for (const job of alerts.jobs.filter(
      (j) => j.critical && (j.status === 'LATE' || j.status === 'FAILING'),
    ))
      push({
        key: `job.${job.key}`,
        severity: 'CRITICAL',
        category: 'PLATEFORME',
        title: `Tâche critique ${job.status === 'FAILING' ? 'en échec' : 'en retard'} : ${job.label}`,
        detail: job.lastError ?? undefined,
      });
    if (d.populationFailed24h)
      push({
        key: 'alerts.population-failed',
        severity: 'HIGH',
        category: 'ALERTES',
        title: `${d.populationFailed24h} alerte(s) à la population en échec en 24 h`,
        count: d.populationFailed24h,
      });
    if (alerts.kiosks.offline)
      push({
        key: 'alerts.kiosks',
        severity: 'HIGH',
        category: 'ALERTES',
        title: `${alerts.kiosks.offline} borne(s) Sentinelle hors ligne`,
        detail: alerts.kiosks.offlineList
          .map((k) => `${k.building} (${k.organization})`)
          .join(', '),
        count: alerts.kiosks.offline,
      });
    if (alerts.displays.offline)
      push({
        key: 'alerts.displays',
        severity: 'HIGH',
        category: 'ALERTES',
        title: `${alerts.displays.offline} écran(s) CORO Display hors ligne`,
        count: alerts.displays.offline,
      });
    for (const job of alerts.jobs.filter(
      (j) => !j.critical && (j.status === 'LATE' || j.status === 'FAILING'),
    ))
      push({
        key: `job.${job.key}`,
        severity: 'MEDIUM',
        category: 'PLATEFORME',
        title: `Tâche automatique ${job.status === 'FAILING' ? 'en échec' : 'en retard'} : ${job.label}`,
        detail: job.lastError ?? undefined,
      });
    if (alerts.invitations.failed30d || alerts.invitations.stuck)
      push({
        key: 'alerts.invitations',
        severity: 'MEDIUM',
        category: 'ALERTES',
        title: `Invitations : ${alerts.invitations.failed30d} en échec, ${alerts.invitations.stuck} bloquée(s)`,
        href: '/admin/organizations',
      });
    if (d.exerciseFailed24h)
      push({
        key: 'alerts.exercise-failed',
        severity: 'LOW',
        category: 'ALERTES',
        title: `${d.exerciseFailed24h} envoi(s) en échec pendant un exercice (24 h)`,
      });

    if (money.invoices.overdueCount)
      push({
        key: 'money.overdue',
        severity: 'HIGH',
        category: 'ARGENT',
        title: `${money.invoices.overdueCount} facture(s) en retard`,
        detail: `${(money.invoices.overdueMinor / 100).toLocaleString('fr-CA', { style: 'currency', currency: 'CAD' })} à recevoir`,
        href: '/admin/commercial/billing',
        count: money.invoices.overdueCount,
      });
    if (money.pastDueSubscriptions)
      push({
        key: 'money.past-due-subscriptions',
        severity: 'HIGH',
        category: 'ARGENT',
        title: `${money.pastDueSubscriptions} abonnement(s) en défaut de paiement`,
        href: '/admin/commercial',
      });
    for (const site of money.siteCompliance.filter((x) => x.overage > 0))
      push({
        key: `money.sites.${site.organizationId}`,
        severity: 'HIGH',
        category: 'ARGENT',
        title: `${site.organization} : ${site.overage} bâtiment(s) au-delà du contrat`,
        detail: `${site.activeBuildings} bâtiments actifs pour ${site.contractedSites} prévus au contrat ${site.reference}. À facturer en sites additionnels ou au palier supérieur.`,
        href: `/admin/organizations/${site.organizationId}`,
        count: site.overage,
      });
    if (money.invoices.toIssueCount)
      push({
        key: 'money.to-issue',
        severity: 'MEDIUM',
        category: 'ARGENT',
        title: `${money.invoices.toIssueCount} facture(s) à émettre`,
        href: '/admin/commercial/billing',
        count: money.invoices.toIssueCount,
      });
    for (const p of money.pipeline.expiringSoon)
      push({
        key: `money.proposal.${p.id}`,
        severity: 'MEDIUM',
        category: 'ARGENT',
        title: `Offre ${p.reference} échoit bientôt`,
        detail: p.title,
        href: '/admin/commercial/proposals',
      });
    for (const r of money.renewals90d.filter(
      (x) => x.at && x.at.getTime() - Date.now() <= 30 * DAY,
    ))
      push({
        key: `money.renewal.${r.organizationId}`,
        severity: 'MEDIUM',
        category: 'ARGENT',
        title: `Renouvellement de ${r.organization} dans moins de 30 jours`,
        href: `/admin/organizations/${r.organizationId}`,
      });

    for (const o of clients.organizations.filter(
      (x) => x.status === 'DÉCROCHE' && x.relationship !== 'INTERNAL',
    ))
      push({
        key: `clients.idle.${o.id}`,
        severity: 'MEDIUM',
        category: 'CLIENTS',
        title: `${o.name} décroche`,
        detail:
          o.idleDays !== null
            ? `Aucune activité depuis ${o.idleDays} jours`
            : 'Jamais utilisé',
        href: `/admin/organizations/${o.id}`,
      });

    if (support.overdueFirstResponse)
      push({
        key: 'support.overdue',
        severity: 'HIGH',
        category: 'SUPPORT',
        title: `${support.overdueFirstResponse} billet(s) sans première réponse dans le délai`,
        href: '/support/console',
        count: support.overdueFirstResponse,
      });
    if (support.waitingOnUs24h)
      push({
        key: 'support.waiting',
        severity: 'MEDIUM',
        category: 'SUPPORT',
        title: `${support.waitingOnUs24h} billet(s) attendent une réponse depuis plus de 24 h`,
        href: '/support/console',
      });
    if (support.webLeads7d)
      push({
        key: 'support.web-leads',
        severity: 'HIGH',
        category: 'ARGENT',
        title: `${support.webLeads7d} demande(s) commerciale(s) reçue(s) par Sophie en 7 jours`,
        detail: 'Prospects créés depuis l’assistant du site : à rappeler.',
        href: '/admin/commercial/prospects',
        count: support.webLeads7d,
      });
    if (support.newFeedback)
      push({
        key: 'support.feedback',
        severity: 'LOW',
        category: 'SUPPORT',
        title: `${support.newFeedback} retour(s) d’utilisateurs non lu(s)`,
        href: '/admin/feedback',
      });

    const storage = platform.storage;
    if (storage.available && storage.usedBytes / storage.limitBytes >= 0.8)
      push({
        key: 'platform.storage',
        severity:
          storage.usedBytes / storage.limitBytes >= 0.95 ? 'CRITICAL' : 'HIGH',
        category: 'PLATEFORME',
        title: `Stockage utilisé à ${Math.round((storage.usedBytes / storage.limitBytes) * 100)} %`,
      });
    const brevo = platform.brevo;
    if (brevo.available && brevo.smsCredits !== null && brevo.smsCredits < 200)
      push({
        key: 'platform.sms-credits',
        severity: brevo.smsCredits < 50 ? 'CRITICAL' : 'HIGH',
        category: 'PLATEFORME',
        title: `Crédit SMS Brevo bas : ${brevo.smsCredits} SMS restants`,
        detail: 'Les alertes d’urgence par SMS s’arrêteront à zéro.',
      });
    const backups = platform.backups;
    if (
      backups.available &&
      backups.lastBackupAt &&
      Date.now() - Date.parse(backups.lastBackupAt) > 26 * 3_600_000
    )
      push({
        key: 'platform.backup',
        severity: 'HIGH',
        category: 'PLATEFORME',
        title: 'Aucune sauvegarde de la base depuis plus de 26 h',
      });
    for (const cert of platform.certificates ?? []) {
      if (!cert.available || cert.daysLeft > CERTIFICATE_WARN_DAYS) continue;
      const when = new Date(cert.notAfter).toLocaleDateString('fr-CA', {
        timeZone: 'America/Toronto',
        dateStyle: 'long',
      });
      push({
        key: `platform.certificate.${cert.key}`,
        severity: cert.daysLeft <= CERTIFICATE_CRITICAL_DAYS ? 'CRITICAL' : 'HIGH',
        category: 'PLATEFORME',
        title:
          cert.daysLeft < 0
            ? `${cert.label} expiré depuis le ${when}`
            : `${cert.label} expire dans ${cert.daysLeft} jour(s) (${when})`,
        detail:
          'CORO AI (import du PUE, recherche sourcée) s’arrêtera à l’expiration. Signer un nouveau certificat avec la clé de l’autorité et le déposer dans /etc/coro-ai/pki.',
      });
    }
    if (platform.ai.failures30d > 10)
      push({
        key: 'platform.ai',
        severity: 'LOW',
        category: 'PLATEFORME',
        title: `${platform.ai.failures30d} échecs de l’IA sur 30 jours`,
      });

    if (security.peakFailuresPerHour48h >= 20)
      push({
        key: 'security.burst',
        severity: 'HIGH',
        category: 'SÉCURITÉ',
        title: `Pic de ${security.peakFailuresPerHour48h} connexions échouées en une heure`,
        detail: 'Possible tentative de force brute (48 dernières heures).',
      });
    else if (security.loginFailed24h >= 10)
      push({
        key: 'security.failed',
        severity: 'MEDIUM',
        category: 'SÉCURITÉ',
        title: `${security.loginFailed24h} connexions échouées en 24 h`,
        detail: 'Mauvais mot de passe sur des comptes existants (les sondes de déploiement ne sont pas comptées).',
      });
    if ((security.unknownAccountFailed24h ?? 0) >= 50)
      push({
        key: 'security.unknown-accounts',
        severity: 'MEDIUM',
        category: 'SÉCURITÉ',
        title: `${security.unknownAccountFailed24h} tentatives sur des adresses inconnues en 24 h`,
        detail: 'Possible balayage d’adresses courriel. La double authentification bloque l’accès même avec un mot de passe trouvé.',
      });

    return sortTodos(todos);
  }

  async cockpit(now = new Date(), force = false) {
    const [alerts, money, clients, support, platform, security] =
      await Promise.all([
        this.alerts(now),
        this.money(now),
        this.clients(now),
        this.support(now),
        this.platform(now, force),
        this.security(now),
      ]);
    const todos = this.buildTodos({
      alerts,
      money,
      clients,
      support,
      platform,
      security,
    });
    return {
      asOf: now,
      todos,
      alerts,
      money,
      clients,
      support,
      platform,
      security,
    };
  }
}
