import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { CommercialBillingService } from '../commercial-billing/commercial-billing.service';
import {
  METERING_TIME_ZONE,
  previousMonthRange,
} from '../metering/metering-schedule.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';
import { PrismaService } from '../prisma/prisma.service';
import { SmsUsageLedger } from './sms-usage-ledger';

type Actor = { userId: string };
const SETTINGS_ID = 'platform';
const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export type SmsBillingOutcome = {
  organizationId: string;
  organizationName: string;
  period: string;
  segments: number;
  credits: number;
  amountMinor: number;
  status: 'INVOICE_DRAFTED' | 'SKIPPED_INTERNAL' | 'NO_SUBSCRIPTION' | 'NO_TAX_CONFIGURATION' | 'ZERO_AMOUNT' | 'ERROR';
  invoiceId?: string;
  detail?: string;
};

/** Mois (AAAA-MM) d'un instant, dans le fuseau de facturation. */
export function billingPeriodOf(instant: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: METERING_TIME_ZONE, year: 'numeric', month: '2-digit' }).formatToParts(instant);
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}`;
}

/** Montant facturé (cents) : crédits × coût × (1 + majoration). */
export function smsAmountMinor(credits: number, costMicros: number, markupPercent: number) {
  // cents = crédits × micro$ × (100 + m) / 100 / 10 000
  return Math.round((credits * costMicros * (100 + markupPercent)) / 1_000_000);
}

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

/**
 * Refacturation automatique des SMS : le 1er de chaque mois, un brouillon de
 * facture est créé pour chaque organisation ayant envoyé des SMS le mois
 * précédent (coût Brevo + majoration). Le fondateur approuve et émet.
 * L'envoi des SMS n'est jamais limité.
 */
@Injectable()
export class SmsBillingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SmsBillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: CommercialBillingService,
    private readonly audit: AdminAuditService,
  ) {}

  onModuleInit() {
    SmsUsageLedger.attach(this.prisma);
  }

  onModuleDestroy() {
    SmsUsageLedger.detach();
  }

  async settings() {
    const row = await this.prisma.platformControlCenterSetting.findUnique({ where: { id: SETTINGS_ID } });
    return {
      enabled: row?.smsBillingEnabled ?? false,
      creditCostMicros: row?.smsCreditCostMicros ?? null,
      markupPercent: row?.smsMarkupPercent ?? 15,
      actorUserId: row?.smsBillingActorUserId ?? null,
    };
  }

  async updateSettings(
    input: { enabled: boolean; creditCostMicros: number | null; markupPercent: number; reason: string },
    actor: Actor,
  ) {
    const reason = this.audit.normalizeReason(input.reason, true)!;
    if (input.markupPercent < 0 || input.markupPercent > 500) throw new BadRequestException('SMS_MARKUP_INVALID');
    if (input.creditCostMicros !== null && (input.creditCostMicros <= 0 || input.creditCostMicros > 10_000_000))
      throw new BadRequestException('SMS_CREDIT_COST_INVALID');
    if (input.enabled && !input.creditCostMicros) throw new BadRequestException('SMS_CREDIT_COST_REQUIRED');
    const before = await this.settings();
    const data = {
      smsBillingEnabled: input.enabled,
      smsCreditCostMicros: input.creditCostMicros,
      smsMarkupPercent: input.markupPercent,
      smsBillingActorUserId: input.enabled ? actor.userId : before.actorUserId,
      updatedByUserId: actor.userId,
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.platformControlCenterSetting.upsert({ where: { id: SETTINGS_ID }, create: { id: SETTINGS_ID, ...data }, update: data });
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'SMS_BILLING_SETTINGS_CHANGED',
        targetType: 'PlatformControlCenterSetting',
        targetId: SETTINGS_ID,
        reason,
        beforeData: { enabled: before.enabled, creditCostMicros: before.creditCostMicros, markupPercent: before.markupPercent },
        afterData: { enabled: input.enabled, creditCostMicros: input.creditCostMicros, markupPercent: input.markupPercent },
      });
    });
    return this.settings();
  }

  /** Usage par organisation : mois en cours et mois précédent, et dernières factures SMS. */
  async overview(now = new Date()) {
    const settings = await this.settings();
    const { periodStart: prevStart, periodEnd: curStart } = previousMonthRange(now);
    const rows = await this.prisma.smsUsageEvent.groupBy({
      by: ['organizationId', 'billedInvoiceId'],
      where: { sentAt: { gte: prevStart } },
      _sum: { segments: true, credits: true },
      _count: { _all: true },
      _min: { sentAt: true },
    });
    const unbilledOlder = await this.prisma.smsUsageEvent.groupBy({
      by: ['organizationId'],
      where: { sentAt: { lt: prevStart }, billedInvoiceId: null },
      _sum: { segments: true, credits: true },
    });
    const orgIds = Array.from(new Set([...rows.map((r) => r.organizationId), ...unbilledOlder.map((r) => r.organizationId)]));
    const [orgs, current, previous] = await Promise.all([
      this.prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, commercialRelationship: true } }),
      this.periodTotals(curStart, null),
      this.periodTotals(prevStart, curStart),
    ]);
    const invoices = await this.prisma.commercialInvoice.findMany({
      where: { idempotencyKey: { startsWith: 'sms-usage:' } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, organizationId: true, status: true, totalMinor: true, periodStart: true, createdAt: true, number: true },
    });
    const cost = settings.creditCostMicros;
    const price = (credits: number) => (cost ? smsAmountMinor(credits, cost, settings.markupPercent) : null);
    const buildingIds = Array.from(
      new Set(
        [...current.values(), ...previous.values()].flatMap((o) => Array.from(o.buildings.keys())).filter((id): id is string => id !== null),
      ),
    );
    const buildings = buildingIds.length
      ? await this.prisma.building.findMany({ where: { id: { in: buildingIds } }, select: { id: true, name: true, client: { select: { name: true } } } })
      : [];
    const empty = { segments: 0, credits: 0, messages: 0 };
    return {
      settings,
      currentPeriod: billingPeriodOf(curStart),
      previousPeriod: billingPeriodOf(prevStart),
      organizations: orgs
        .map((o) => {
          const c = current.get(o.id);
          const p = previous.get(o.id);
          const older = unbilledOlder.find((r) => r.organizationId === o.id);
          const ids = Array.from(new Set([...(c?.buildings.keys() ?? []), ...(p?.buildings.keys() ?? [])]));
          return {
            organizationId: o.id,
            name: o.name,
            internal: o.commercialRelationship === 'INTERNAL',
            current: { segments: c?.segments ?? 0, credits: c?.credits ?? 0, messages: c?.messages ?? 0, estimatedMinor: c ? price(c.credits) : price(0) },
            previous: { segments: p?.segments ?? 0, credits: p?.credits ?? 0, messages: p?.messages ?? 0, estimatedMinor: p ? price(p.credits) : price(0) },
            unbilledOlderSegments: older?._sum.segments ?? 0,
            buildings: ids
              .map((id) => {
                const b = id ? buildings.find((x) => x.id === id) : null;
                const cb = c?.buildings.get(id) ?? empty;
                const pb = p?.buildings.get(id) ?? empty;
                return {
                  buildingId: id,
                  name: id ? (b?.name ?? 'Bâtiment retiré') : 'Sans bâtiment rattaché',
                  clientName: b?.client?.name ?? null,
                  current: { ...cb, estimatedMinor: price(cb.credits) },
                  previous: { ...pb, estimatedMinor: price(pb.credits) },
                };
              })
              .sort((a, b) => (a.buildingId === null ? 1 : b.buildingId === null ? -1 : a.name.localeCompare(b.name, 'fr'))),
          };
        })
        .sort((a, b) => b.current.segments + b.previous.segments - (a.current.segments + a.previous.segments)),
      invoices: invoices.map((i) => ({
        ...i,
        totalMinor: Number(i.totalMinor),
        organizationName: orgs.find((o) => o.id === i.organizationId)?.name ?? null,
      })),
    };
  }

  /**
   * Totaux par organisation et par bâtiment sur une période. Les crédits
   * débités par Brevo font foi ; à défaut, le nombre de segments.
   */
  private async periodTotals(from: Date, to: Date | null) {
    const where = { sentAt: { gte: from, ...(to ? { lt: to } : {}) } };
    const [withCredits, withoutCredits] = await Promise.all([
      this.prisma.smsUsageEvent.groupBy({
        by: ['organizationId', 'buildingId'],
        where: { ...where, credits: { not: null } },
        _sum: { segments: true, credits: true },
        _count: { _all: true },
      }),
      this.prisma.smsUsageEvent.groupBy({
        by: ['organizationId', 'buildingId'],
        where: { ...where, credits: null },
        _sum: { segments: true },
        _count: { _all: true },
      }),
    ]);
    type Totals = { segments: number; credits: number; messages: number };
    const byOrg = new Map<string, Totals & { buildings: Map<string | null, Totals> }>();
    const add = (organizationId: string, buildingId: string | null, segments: number, credits: number, messages: number) => {
      const org = byOrg.get(organizationId) ?? { segments: 0, credits: 0, messages: 0, buildings: new Map() };
      const b = org.buildings.get(buildingId) ?? { segments: 0, credits: 0, messages: 0 };
      for (const t of [org, b]) {
        t.segments += segments;
        t.credits = Math.round((t.credits + credits) * 10_000) / 10_000;
        t.messages += messages;
      }
      org.buildings.set(buildingId, b);
      byOrg.set(organizationId, org);
    };
    for (const r of withCredits) add(r.organizationId, r.buildingId, r._sum.segments ?? 0, Number(r._sum.credits ?? 0), r._count._all);
    for (const r of withoutCredits) add(r.organizationId, r.buildingId, r._sum.segments ?? 0, r._sum.segments ?? 0, r._count._all);
    return byOrg;
  }

  @Cron('0 0 7 1 * *', { timeZone: METERING_TIME_ZONE })
  async monthlyCron() {
    return PlatformMonitor.track('sms.billing-monthly', async () => {
      const settings = await this.settings();
      if (!settings.enabled) return [];
      return this.run(new Date());
    });
  }

  /**
   * Crée les brouillons de facture pour tout l'usage non facturé avant le
   * début du mois en cours (un brouillon par organisation et par mois).
   * Idempotent : la clé `sms-usage:<organisation>:<mois>` empêche les doublons.
   */
  async run(now: Date, actorOverride?: Actor): Promise<SmsBillingOutcome[]> {
    const settings = await this.settings();
    const actorUserId = actorOverride?.userId ?? settings.actorUserId;
    if (!settings.creditCostMicros) throw new BadRequestException('SMS_CREDIT_COST_REQUIRED');
    if (!actorUserId) throw new BadRequestException('SMS_BILLING_ACTOR_REQUIRED');
    const { periodEnd: boundary } = previousMonthRange(now);
    const events = await this.prisma.smsUsageEvent.findMany({
      where: { billedInvoiceId: null, sentAt: { lt: boundary } },
      select: { id: true, organizationId: true, buildingId: true, clientId: true, incidentEventId: true, segments: true, credits: true, sentAt: true },
    });
    const groups = new Map<string, typeof events>();
    for (const e of events) {
      const key = `${e.organizationId}|${billingPeriodOf(e.sentAt)}`;
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    const orgs = await this.prisma.organization.findMany({
      where: { id: { in: Array.from(new Set(events.map((e) => e.organizationId))) } },
      select: { id: true, name: true, commercialRelationship: true },
    });
    const outcomes: SmsBillingOutcome[] = [];
    for (const [key, list] of groups) {
      const [organizationId, period] = key.split('|');
      const org = orgs.find((o) => o.id === organizationId);
      const segments = list.reduce((s, e) => s + e.segments, 0);
      const knownCredits = list.reduce((s, e) => s + (e.credits ? Number(e.credits) : e.segments), 0);
      const credits = Math.round(knownCredits * 10_000) / 10_000;
      const costMicros = settings.creditCostMicros;
      // Somme des lignes par bâtiment (chaque ligne est arrondie au cent).
      const amountMinor = Array.from(groupByBuilding(list).values()).reduce(
        (sum, t) => sum + smsAmountMinor(t.credits, costMicros, settings.markupPercent),
        0,
      );
      const base = { organizationId, organizationName: org?.name ?? organizationId, period, segments, credits, amountMinor };
      if (!org || org.commercialRelationship === 'INTERNAL') {
        outcomes.push({ ...base, status: 'SKIPPED_INTERNAL' });
        continue;
      }
      if (amountMinor <= 0) {
        outcomes.push({ ...base, status: 'ZERO_AMOUNT' });
        continue;
      }
      try {
        outcomes.push(await this.draftInvoice(base, list, settings, actorUserId));
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'erreur';
        this.logger.warn(`Facture SMS non créée (${period}) : ${detail}`);
        outcomes.push({ ...base, status: 'ERROR', detail });
      }
    }
    return outcomes;
  }

  private async draftInvoice(
    base: Omit<SmsBillingOutcome, 'status'>,
    events: SmsEventRow[],
    settings: { creditCostMicros: number | null; markupPercent: number },
    actorUserId: string,
  ): Promise<SmsBillingOutcome> {
    const eventIds = events.map((e) => e.id);
    const markupPercent = settings.markupPercent;
    const [year, month] = base.period.split('-').map(Number);
    const subscription = await this.prisma.commercialSubscription.findFirst({
      where: { organizationId: base.organizationId, status: { in: ['ACTIVE', 'PAST_DUE'] } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (!subscription) return { ...base, status: 'NO_SUBSCRIPTION' };
    const startDate = `${base.period}-01`;
    const tax = await this.prisma.commercialTaxConfiguration.findFirst({
      where: {
        organizationId: base.organizationId,
        status: 'APPROVED',
        effectiveFrom: { lte: new Date(startDate) },
        OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: new Date(startDate) } }],
      },
      orderBy: { effectiveFrom: 'desc' },
      select: { id: true },
    });
    if (!tax) return { ...base, status: 'NO_TAX_CONFIGURATION' };
    const monthLabel = `${MONTHS_FR[month - 1]} ${year}`;
    const invoice = await this.billing.createInvoice(
      base.organizationId,
      {
        subscriptionId: subscription.id,
        taxConfigurationId: tax.id,
        periodStart: startDate,
        periodEnd: isoDate(new Date(Date.UTC(year, month, 0))),
        idempotencyKey: `sms-usage:${base.organizationId}:${base.period}`,
        kind: 'SMS_USAGE',
        reason: `Refacturation automatique des SMS de ${monthLabel}.`,
        lines: await this.buildingLines(events, monthLabel, settings),
      },
      { userId: actorUserId },
    );
    const invoiceId = (invoice as { id: string }).id;
    await this.prisma.smsUsageEvent.updateMany({
      where: { id: { in: eventIds }, billedInvoiceId: null },
      data: { billedInvoiceId: invoiceId, billingPeriod: base.period, billedAt: new Date() },
    });
    return { ...base, status: 'INVOICE_DRAFTED', invoiceId };
  }

  /**
   * Une ligne de facture par bâtiment (les budgets clients sont par bâtiment).
   * Les SMS sans bâtiment connu sont regroupés sur une dernière ligne.
   */
  private async buildingLines(
    events: SmsEventRow[],
    monthLabel: string,
    settings: { creditCostMicros: number | null; markupPercent: number },
  ) {
    const byBuilding = groupByBuilding(events);
    const ids = Array.from(byBuilding.keys()).filter((id): id is string => id !== null);
    const buildings = ids.length
      ? await this.prisma.building.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, client: { select: { name: true } } } })
      : [];
    const label = (id: string | null) => {
      if (!id) return 'Sans bâtiment rattaché';
      const b = buildings.find((x) => x.id === id);
      return b ? `${b.name}${b.client?.name ? ` (${b.client.name})` : ''}` : 'Bâtiment retiré';
    };
    const fmt = (n: number) => n.toLocaleString('fr-CA', { maximumFractionDigits: 2 });
    return Array.from(byBuilding.entries())
      .map(([id, t]) => ({ id, name: label(id), ...t }))
      .sort((a, b) => (a.id === null ? 1 : b.id === null ? -1 : a.name.localeCompare(b.name, 'fr')))
      .map((t, index) => {
        const incidents = t.incidents.size ? `, ${t.incidents.size} incident${t.incidents.size > 1 ? 's' : ''}` : '';
        const description = `SMS de ${monthLabel} — ${t.name} : ${fmt(t.segments)} SMS (${fmt(t.credits)} crédits${incidents}), coût majoré de ${settings.markupPercent} %`;
        return {
          description: description.length > 300 ? `${description.slice(0, 297)}…` : description,
          quantity: '1',
          unitAmountMinor: String(smsAmountMinor(t.credits, settings.creditCostMicros ?? 0, settings.markupPercent)),
          taxable: true,
          displayOrder: index + 1,
        };
      })
      .filter((line) => line.unitAmountMinor !== '0');
  }
}

type SmsEventRow = {
  id: string;
  organizationId: string;
  buildingId: string | null;
  clientId: string | null;
  incidentEventId: string | null;
  segments: number;
  credits: unknown;
  sentAt: Date;
};

/** Totaux par bâtiment (null = sans bâtiment). Crédits Brevo, sinon segments. */
export function groupByBuilding(events: Pick<SmsEventRow, 'buildingId' | 'incidentEventId' | 'segments' | 'credits'>[]) {
  const map = new Map<string | null, { segments: number; credits: number; messages: number; incidents: Set<string> }>();
  for (const e of events) {
    const key = e.buildingId ?? null;
    const t = map.get(key) ?? { segments: 0, credits: 0, messages: 0, incidents: new Set<string>() };
    t.segments += e.segments;
    t.credits = Math.round((t.credits + (e.credits !== null && e.credits !== undefined ? Number(e.credits) : e.segments)) * 10_000) / 10_000;
    t.messages += 1;
    if (e.incidentEventId) t.incidents.add(e.incidentEventId);
    map.set(key, t);
  }
  return map;
}
