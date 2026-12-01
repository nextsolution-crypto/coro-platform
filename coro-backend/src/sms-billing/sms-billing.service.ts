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
    return {
      settings,
      currentPeriod: billingPeriodOf(curStart),
      previousPeriod: billingPeriodOf(prevStart),
      organizations: orgs
        .map((o) => {
          const c = current.get(o.id) ?? { segments: 0, credits: 0, messages: 0 };
          const p = previous.get(o.id) ?? { segments: 0, credits: 0, messages: 0 };
          const older = unbilledOlder.find((r) => r.organizationId === o.id);
          return {
            organizationId: o.id,
            name: o.name,
            internal: o.commercialRelationship === 'INTERNAL',
            current: { ...c, estimatedMinor: price(c.credits || c.segments) },
            previous: { ...p, estimatedMinor: price(p.credits || p.segments) },
            unbilledOlderSegments: older?._sum.segments ?? 0,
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

  private async periodTotals(from: Date, to: Date | null) {
    const rows = await this.prisma.smsUsageEvent.groupBy({
      by: ['organizationId'],
      where: { sentAt: { gte: from, ...(to ? { lt: to } : {}) } },
      _sum: { segments: true, credits: true },
      _count: { _all: true },
    });
    return new Map(
      rows.map((r) => [
        r.organizationId,
        { segments: r._sum.segments ?? 0, credits: Number(r._sum.credits ?? 0), messages: r._count._all },
      ]),
    );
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
      select: { id: true, organizationId: true, segments: true, credits: true, sentAt: true },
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
      const amountMinor = smsAmountMinor(credits, settings.creditCostMicros, settings.markupPercent);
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
        outcomes.push(await this.draftInvoice(base, list.map((e) => e.id), settings.markupPercent, actorUserId));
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
    eventIds: string[],
    markupPercent: number,
    actorUserId: string,
  ): Promise<SmsBillingOutcome> {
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
    const fmt = (n: number) => n.toLocaleString('fr-CA', { maximumFractionDigits: 2 });
    const invoice = await this.billing.createInvoice(
      base.organizationId,
      {
        subscriptionId: subscription.id,
        taxConfigurationId: tax.id,
        periodStart: startDate,
        periodEnd: isoDate(new Date(Date.UTC(year, month, 0))),
        idempotencyKey: `sms-usage:${base.organizationId}:${base.period}`,
        reason: `Refacturation automatique des SMS de ${monthLabel}.`,
        lines: [
          {
            description: `SMS envoyés en ${monthLabel} : ${fmt(base.segments)} SMS (${fmt(base.credits)} crédits), coût majoré de ${markupPercent} %`,
            quantity: '1',
            unitAmountMinor: String(base.amountMinor),
            taxable: true,
            displayOrder: 1,
          },
        ],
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
}
