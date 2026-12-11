import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';
import { PrismaService } from '../prisma/prisma.service';
import { CommercialBillingService } from './commercial-billing.service';
import { InvoiceDeliveryService } from './invoice-delivery.service';
import {
  Cadence,
  ContractLine,
  duePeriods,
  periodLabel,
  planSubscriptionInvoiceLines,
} from './subscription-invoice-plan';

type Actor = { userId: string };
const SETTINGS_ID = 'platform';
const TIME_ZONE = 'America/Toronto';

export type SubscriptionBillingOutcome = {
  organizationId: string;
  organizationName: string;
  subscriptionReference: string;
  period: string;
  status: 'INVOICE_DRAFTED' | 'ALREADY_INVOICED' | 'NO_TAX_CONFIGURATION' | 'NOTHING_TO_BILL' | 'ERROR';
  invoiceId?: string;
  totalMinor?: string;
  detail?: string;
};

/** Date du jour (AAAA-MM-JJ) dans le fuseau de facturation. */
export function todayIn(now: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * Facturation automatique des abonnements : chaque jour, un brouillon est
 * préparé pour chaque période d'abonnement commencée et pas encore facturée.
 * Le fondateur approuve et émet ; l'émission dépose la facture dans l'espace
 * de l'organisation et l'en avise. Rien n'est envoyé sans approbation.
 * Les factures émises dont l'échéance est passée sont marquées en retard
 * (sans suspension de service).
 */
@Injectable()
export class SubscriptionBillingService {
  private readonly logger = new Logger(SubscriptionBillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: CommercialBillingService,
    private readonly delivery: InvoiceDeliveryService,
    private readonly audit: AdminAuditService,
  ) {}

  async settings() {
    const row = await this.prisma.platformControlCenterSetting.findUnique({ where: { id: SETTINGS_ID } });
    return {
      subscriptionBillingEnabled: row?.subscriptionBillingEnabled ?? false,
      subscriptionBillingEnabledAt: row?.subscriptionBillingEnabledAt ?? null,
      actorUserId: row?.subscriptionBillingActorUserId ?? null,
      invoicePaymentInstructions: row?.invoicePaymentInstructions ?? '',
    };
  }

  async updateSettings(
    input: { subscriptionBillingEnabled: boolean; invoicePaymentInstructions?: string; reason: string },
    actor: Actor,
  ) {
    const reason = this.audit.normalizeReason(input.reason, true)!;
    const before = await this.settings();
    const turningOn = input.subscriptionBillingEnabled && !before.subscriptionBillingEnabled;
    const data = {
      subscriptionBillingEnabled: input.subscriptionBillingEnabled,
      subscriptionBillingEnabledAt: turningOn ? new Date() : before.subscriptionBillingEnabledAt,
      subscriptionBillingActorUserId: input.subscriptionBillingEnabled ? actor.userId : before.actorUserId,
      ...(input.invoicePaymentInstructions !== undefined
        ? { invoicePaymentInstructions: input.invoicePaymentInstructions.trim() || null }
        : {}),
      updatedByUserId: actor.userId,
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.platformControlCenterSetting.upsert({ where: { id: SETTINGS_ID }, create: { id: SETTINGS_ID, ...data }, update: data });
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'SUBSCRIPTION_BILLING_SETTINGS_CHANGED',
        targetType: 'PlatformControlCenterSetting',
        targetId: SETTINGS_ID,
        reason,
        beforeData: { enabled: before.subscriptionBillingEnabled, paymentInstructions: before.invoicePaymentInstructions },
        afterData: { enabled: input.subscriptionBillingEnabled, paymentInstructions: input.invoicePaymentInstructions ?? before.invoicePaymentInstructions },
      });
    });
    return this.settings();
  }

  /** Vue du fondateur : réglages, brouillons à approuver, factures récentes, émetteur. */
  async overview() {
    const [settings, drafts, recent, issuer, organizationsWithoutTax] = await Promise.all([
      this.settings(),
      this.prisma.commercialInvoice.findMany({
        where: { status: { in: ['DRAFT', 'APPROVED'] } },
        include: {
          organization: { select: { id: true, name: true } },
          subscription: { select: { reference: true } },
          lines: { orderBy: { displayOrder: 'asc' }, select: { description: true, subtotalMinor: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.commercialInvoice.findMany({
        where: { issuedAt: { not: null } },
        include: { organization: { select: { id: true, name: true } } },
        orderBy: { issuedAt: 'desc' },
        take: 50,
      }),
      this.prisma.commercialLegalIssuer.findUnique({
        where: { code: 'CORO' },
        include: { versions: { where: { status: 'VERIFIED' }, orderBy: { versionNumber: 'desc' }, take: 1 } },
      }),
      this.organizationsMissingTax(),
    ]);
    const version = issuer?.versions[0];
    const money = (v: bigint) => v.toString();
    return {
      settings: {
        subscriptionBillingEnabled: settings.subscriptionBillingEnabled,
        subscriptionBillingEnabledAt: settings.subscriptionBillingEnabledAt,
        invoicePaymentInstructions: settings.invoicePaymentInstructions,
      },
      issuer: version
        ? {
            ready: true,
            legalName: version.legalName,
            federalTaxNumber: version.federalTaxNumber,
            provincialTaxNumber: version.provincialTaxNumber,
            versionNumber: version.versionNumber,
          }
        : { ready: false },
      organizationsWithoutTax,
      drafts: drafts.map((invoice) => ({
        id: invoice.id,
        organizationId: invoice.organizationId,
        organizationName: invoice.organization.name,
        status: invoice.status,
        kind: invoice.kind,
        lockVersion: invoice.lockVersion,
        subscription: invoice.subscription?.reference ?? null,
        periodStart: invoice.periodStart,
        periodEnd: invoice.periodEnd,
        subtotalMinor: money(invoice.subtotalMinor),
        totalMinor: money(invoice.totalMinor),
        lines: invoice.lines.map((line) => ({ description: line.description, subtotalMinor: money(line.subtotalMinor) })),
        createdAt: invoice.createdAt,
      })),
      recent: recent.map((invoice) => ({
        id: invoice.id,
        organizationId: invoice.organizationId,
        organizationName: invoice.organization.name,
        number: invoice.number,
        status: invoice.status,
        issuedAt: invoice.issuedAt,
        dueDate: invoice.dueDate,
        totalMinor: money(invoice.totalMinor),
        paidMinor: money(invoice.paidMinor),
        deliveredAt: invoice.deliveredAt,
        deliveryRecipients: invoice.deliveryRecipients,
      })),
    };
  }

  /** Organisations avec un abonnement facturable mais sans taxes approuvées. */
  private async organizationsMissingTax() {
    const subscriptions = await this.prisma.commercialSubscription.findMany({
      where: { status: { in: ['ACTIVE', 'PAST_DUE'] }, organization: { isInternal: false } },
      select: { organizationId: true, organization: { select: { name: true } } },
    });
    const ids = Array.from(new Set(subscriptions.map((s) => s.organizationId)));
    if (!ids.length) return [];
    const taxed = await this.prisma.commercialTaxConfiguration.findMany({
      where: { organizationId: { in: ids }, status: 'APPROVED' },
      select: { organizationId: true },
    });
    const withTax = new Set(taxed.map((t) => t.organizationId));
    return ids
      .filter((id) => !withTax.has(id))
      .map((id) => ({ organizationId: id, organizationName: subscriptions.find((s) => s.organizationId === id)?.organization.name ?? id }));
  }

  /** Crée et approuve d'office la TPS (5 %) et la TVQ (9,975 %) du Québec pour une organisation. */
  async createQuebecTaxes(organizationId: string, reason: string, actor: Actor) {
    const existing = await this.prisma.commercialTaxConfiguration.findFirst({
      where: { organizationId, jurisdictionCode: 'CA-QC', status: 'APPROVED' },
    });
    if (existing) return existing;
    const draft = await this.prisma.commercialTaxConfiguration.findFirst({
      where: { organizationId, jurisdictionCode: 'CA-QC', status: 'DRAFT' },
    });
    const created =
      draft ??
      (await this.billing.createTaxConfiguration(
        organizationId,
        {
          jurisdictionCode: 'CA-QC',
          name: 'TPS 5 % + TVQ 9,975 % (Québec)',
          federalRatePartsPerMillion: 50_000,
          provincialRatePartsPerMillion: 99_750,
          effectiveFrom: '2020-01-01',
          reason,
        },
        actor,
      ));
    return this.billing.approveTaxConfiguration(
      organizationId,
      (created as { id: string }).id,
      { lockVersion: (created as { lockVersion: number }).lockVersion, reason },
      actor,
    );
  }

  @Cron('0 5 6 * * *', { timeZone: TIME_ZONE })
  async daily() {
    await PlatformMonitor.track('commercial.subscription-billing', async () => {
      await this.markPastDue(new Date());
      const settings = await this.settings();
      if (!settings.subscriptionBillingEnabled) return [];
      return this.run(new Date());
    });
  }

  /** Factures émises dont l'échéance est passée : marquées en retard (aucune suspension). */
  async markPastDue(now: Date) {
    const due = await this.prisma.commercialInvoice.findMany({
      where: { status: { in: ['ISSUED', 'PARTIAL'] }, dueDate: { lt: new Date(`${todayIn(now)}T00:00:00Z`) } },
      select: { id: true, organizationId: true, lockVersion: true },
    });
    const actorUserId = (await this.settings()).actorUserId;
    if (!actorUserId) return 0;
    let marked = 0;
    for (const invoice of due) {
      try {
        await this.billing.transition(
          invoice.organizationId,
          invoice.id,
          'past-due',
          { lockVersion: invoice.lockVersion, reason: 'Échéance dépassée : facture marquée en retard automatiquement.' },
          { userId: actorUserId },
        );
        marked++;
      } catch (error) {
        this.logger.warn(`Facture ${invoice.id} non marquée en retard : ${error instanceof Error ? error.message : 'erreur'}`);
      }
    }
    return marked;
  }

  /** Prépare les brouillons des périodes commencées et pas encore facturées. */
  async run(now: Date, actorOverride?: Actor): Promise<SubscriptionBillingOutcome[]> {
    const settings = await this.settings();
    const actorUserId = actorOverride?.userId ?? settings.actorUserId;
    if (!actorUserId) throw new BadRequestException('SUBSCRIPTION_BILLING_ACTOR_REQUIRED');
    const today = todayIn(now);
    const enabledOn = settings.subscriptionBillingEnabledAt ? todayIn(settings.subscriptionBillingEnabledAt) : today;
    const subscriptions = await this.prisma.commercialSubscription.findMany({
      where: {
        status: { in: ['ACTIVE', 'PAST_DUE'] },
        organization: { isInternal: false, isActive: true, OR: [{ commercialRelationship: null }, { commercialRelationship: { not: 'INTERNAL' } }] },
      },
      include: {
        organization: { select: { name: true } },
        items: { select: { contractSnapshotLineId: true, active: true } },
        contractRevision: {
          select: {
            priceLines: {
              select: {
                id: true, capabilityId: true, componentName: true, description: true, chargeType: true,
                billingPeriod: true, quantity: true, quantityUnit: true,
                contractAmountMinor: true, contractExtendedAmountMinor: true, displayOrder: true,
              },
            },
          },
        },
      },
    });
    const outcomes: SubscriptionBillingOutcome[] = [];
    for (const subscription of subscriptions) {
      const periods = duePeriods({
        effectiveFrom: subscription.effectiveFrom.toISOString().slice(0, 10),
        effectiveUntil: subscription.effectiveUntil?.toISOString().slice(0, 10) ?? null,
        cadence: subscription.billingCadence as Cadence,
        today,
        billingEnabledOn: enabledOn,
      });
      for (const period of periods) {
        const base = {
          organizationId: subscription.organizationId,
          organizationName: subscription.organization.name,
          subscriptionReference: subscription.reference,
          period: `${period.start} → ${period.end}`,
        };
        const idempotencyKey = `subscription:${subscription.id}:${period.start}`;
        try {
          const existing = await this.prisma.commercialInvoice.findUnique({ where: { idempotencyKey }, select: { id: true } });
          if (existing) {
            outcomes.push({ ...base, status: 'ALREADY_INVOICED', invoiceId: existing.id });
            continue;
          }
          const tax = await this.prisma.commercialTaxConfiguration.findFirst({
            where: {
              organizationId: subscription.organizationId,
              status: 'APPROVED',
              effectiveFrom: { lte: new Date(period.start) },
              OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: new Date(period.start) } }],
            },
            orderBy: { effectiveFrom: 'desc' },
            select: { id: true },
          });
          if (!tax) {
            outcomes.push({ ...base, status: 'NO_TAX_CONFIGURATION' });
            continue;
          }
          const oneTimeInvoiced = await this.prisma.commercialInvoiceLine.findMany({
            where: {
              sourceSnapshotLineId: { in: subscription.contractRevision.priceLines.filter((l) => l.chargeType === 'ONE_TIME').map((l) => l.id) },
              invoice: { status: { not: 'CANCELLED' } },
            },
            select: { sourceSnapshotLineId: true },
          });
          const lines = planSubscriptionInvoiceLines({
            lines: subscription.contractRevision.priceLines.map(
              (line): ContractLine => ({
                id: line.id,
                capabilityId: line.capabilityId,
                componentName: line.componentName,
                description: line.description,
                chargeType: line.chargeType,
                billingPeriod: line.billingPeriod,
                quantity: line.quantity?.toString() ?? null,
                quantityUnit: line.quantityUnit,
                amountMinor: line.contractExtendedAmountMinor ?? line.contractAmountMinor,
                displayOrder: line.displayOrder,
              }),
            ),
            activeCapabilityLineIds: new Set(subscription.items.filter((i) => i.active).map((i) => i.contractSnapshotLineId)),
            alreadyInvoicedOneTimeLineIds: new Set(oneTimeInvoiced.map((l) => l.sourceSnapshotLineId!).filter(Boolean)),
            isFirstPeriod: period.start === subscription.effectiveFrom.toISOString().slice(0, 10),
            cadence: subscription.billingCadence as Cadence,
            period,
          });
          if (!lines.length) {
            outcomes.push({ ...base, status: 'NOTHING_TO_BILL' });
            continue;
          }
          const invoice = (await this.billing.createInvoice(
            subscription.organizationId,
            {
              subscriptionId: subscription.id,
              taxConfigurationId: tax.id,
              periodStart: period.start,
              periodEnd: period.end,
              idempotencyKey,
              kind: 'SUBSCRIPTION',
              reason: `Facturation automatique de l'abonnement ${subscription.reference}, période ${periodLabel(period)}.`,
              lines,
            },
            { userId: actorUserId },
          )) as unknown as { id: string; totalMinor: string };
          outcomes.push({ ...base, status: 'INVOICE_DRAFTED', invoiceId: invoice.id, totalMinor: invoice.totalMinor });
        } catch (error) {
          const detail = error instanceof Error ? error.message : 'erreur';
          this.logger.warn(`Brouillon non créé pour ${subscription.reference} (${period.start}) : ${detail}`);
          outcomes.push({ ...base, status: 'ERROR', detail });
        }
      }
    }
    return outcomes;
  }

  /** Approuve (si besoin) puis émet : numéro, dépôt dans l'espace de l'organisation, avis par courriel. */
  async approveAndIssue(organizationId: string, invoiceId: string, lockVersion: number, reason: string, actor: Actor) {
    let current = lockVersion;
    const invoice = await this.prisma.commercialInvoice.findFirst({ where: { id: invoiceId, organizationId }, select: { status: true } });
    if (!invoice) throw new BadRequestException('INVOICE_NOT_FOUND');
    if (invoice.status === 'DRAFT') {
      const approved = (await this.billing.transition(organizationId, invoiceId, 'approve', { lockVersion: current, reason }, actor)) as { lockVersion: number };
      current = approved.lockVersion;
    }
    const issued = await this.billing.transition(organizationId, invoiceId, 'issue', { lockVersion: current, reason }, actor);
    const delivery = await this.delivery.deliver(invoiceId);
    return { invoice: issued, delivery };
  }
}
