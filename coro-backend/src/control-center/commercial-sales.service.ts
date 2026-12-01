import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { contractsPortfolio } from './commercial-contracts-portfolio';

const DAY = 86_400_000;
const num = (value: unknown) => (value === null || value === undefined ? 0 : Number(value));

export type SalesFollowUp = {
  key: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  kind: 'NO_ANSWER' | 'EXPIRING' | 'EXPIRED' | 'WEB_LEAD' | 'TRIAL_ENDING' | 'RENEWAL';
  title: string;
  detail: string;
  href: string;
  at: string | null;
};

type RevisionLite = {
  status: string;
  revisionNumber: number;
  annualRecurringEquivalentMinor: bigint | null;
  oneTimeTotalMinor: bigint | null;
  sentAt: Date | null;
  validUntil: Date | null;
  recipientDisplayName: string;
};

export type SourceKey = 'SOPHIE' | 'SIMULATOR' | 'MANUAL';
export const prospectSource = (reference: string): SourceKey =>
  reference.startsWith('WEB-') ? 'SOPHIE' : reference.startsWith('SIM-') ? 'SIMULATOR' : 'MANUAL';

const PREPARING = new Set(['DRAFT', 'INTERNAL_REVIEW', 'READY']);
const SEVERITY_RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;

export function monthKeys(now: Date, count = 12): string[] {
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  return keys;
}

export function latestRevision<T extends { revisionNumber: number }>(revisions: T[]): T | undefined {
  return revisions.reduce<T | undefined>((best, r) => (!best || r.revisionNumber > best.revisionNumber ? r : best), undefined);
}

/**
 * Tableau de vente du fondateur : entonnoir, relances, évolution sur 12 mois.
 * Lecture seule ; les écarts techniques restent dans `commercialOverview`.
 */
@Injectable()
export class CommercialSalesService {
  constructor(private readonly prisma: PrismaService) {}

  contractsPortfolio(now = new Date()) {
    return contractsPortfolio(this.prisma, now);
  }

  async sales(now = new Date()) {
    const since12m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
    const [prospects, proposals, activeContracts, trials, renewals] = await Promise.all([
      this.prisma.commercialProspect.findMany({
        select: { id: true, reference: true, displayName: true, status: true, createdAt: true, convertedAt: true, _count: { select: { proposals: true } } },
        orderBy: { createdAt: 'desc' },
        take: 2000,
      }),
      this.prisma.commercialProposal.findMany({
        select: {
          id: true,
          reference: true,
          title: true,
          status: true,
          acceptedAt: true,
          rejectedAt: true,
          createdAt: true,
          prospect: { select: { displayName: true } },
          organization: { select: { name: true } },
          revisions: {
            select: { status: true, revisionNumber: true, annualRecurringEquivalentMinor: true, oneTimeTotalMinor: true, sentAt: true, validUntil: true, recipientDisplayName: true },
          },
        },
        take: 2000,
      }),
      this.prisma.organizationContract.count({ where: { status: 'ACTIVE' } }),
      this.prisma.capabilityEntitlementRevision.findMany({
        where: {
          lifecycle: 'GRANTED',
          effectiveUntil: { gt: now, lte: new Date(now.getTime() + 30 * DAY) },
          entitlement: { source: 'TRIAL' },
        },
        select: {
          effectiveUntil: true,
          entitlement: { select: { organizationId: true, organization: { select: { name: true } } } },
        },
        take: 500,
      }),
      this.prisma.organizationContractRevision.findMany({
        where: {
          status: 'SIGNED',
          effectiveUntil: { gt: now, lte: new Date(now.getTime() + 90 * DAY) },
          contract: { status: 'ACTIVE' },
        },
        select: {
          effectiveUntil: true,
          contract: { select: { id: true, title: true, organizationId: true, organization: { select: { name: true } } } },
        },
        take: 500,
      }),
    ]);

    // ── A. Entonnoir ─────────────────────────────────────────────────────
    const withLatest = proposals.map((p) => ({ p, rev: latestRevision<RevisionLite>(p.revisions) }));
    const annual = (r?: RevisionLite) => num(r?.annualRecurringEquivalentMinor);
    const open = withLatest.filter((x) => x.p.status === 'OPEN');
    const preparing = open.filter((x) => x.rev && PREPARING.has(x.rev.status));
    const sent = open.filter((x) => x.rev?.status === 'SENT');
    const accepted12 = withLatest.filter((x) => x.p.status === 'ACCEPTED' && x.p.acceptedAt && x.p.acceptedAt >= since12m);
    const rejected12 = withLatest.filter((x) => x.p.status === 'REJECTED' && x.p.rejectedAt && x.p.rejectedAt >= since12m);
    const acceptedAnnual = (x: (typeof withLatest)[number]) =>
      num(x.p.revisions.find((r) => r.status === 'ACCEPTED')?.annualRecurringEquivalentMinor ?? x.rev?.annualRecurringEquivalentMinor);
    const activeProspects = prospects.filter((p) => p.status === 'ACTIVE');
    const decided = accepted12.length + rejected12.length;
    const funnel = {
      prospects: { count: activeProspects.length },
      preparing: { count: preparing.length, annualMinor: preparing.reduce((s, x) => s + annual(x.rev), 0) },
      sent: { count: sent.length, annualMinor: sent.reduce((s, x) => s + annual(x.rev), 0) },
      accepted12m: { count: accepted12.length, annualMinor: accepted12.reduce((s, x) => s + acceptedAnnual(x), 0) },
      activeContracts: { count: activeContracts },
      winRate12m: decided ? accepted12.length / decided : null,
      rejected12m: rejected12.length,
      prospectConversion: prospects.length ? prospects.filter((p) => p.status === 'CONVERTED').length / prospects.length : null,
    };

    // ── B. À relancer ────────────────────────────────────────────────────
    const followUps: SalesFollowUp[] = [];
    const nameOf = (x: (typeof withLatest)[number]) =>
      x.rev?.recipientDisplayName || x.p.prospect?.displayName || x.p.organization?.name || x.p.title;
    for (const x of sent) {
      const sentAt = x.rev?.sentAt;
      if (sentAt && now.getTime() - sentAt.getTime() > 14 * DAY)
        followUps.push({
          key: `no-answer:${x.p.id}`,
          severity: 'HIGH',
          kind: 'NO_ANSWER',
          title: `Relancer ${nameOf(x)}`,
          detail: `Proposition ${x.p.reference} envoyée il y a ${Math.floor((now.getTime() - sentAt.getTime()) / DAY)} jours, sans réponse.`,
          href: `/admin/commercial/proposals/${x.p.id}`,
          at: sentAt.toISOString(),
        });
    }
    for (const x of open) {
      const until = x.rev?.validUntil;
      if (!until || !x.rev || !['READY', 'SENT'].includes(x.rev.status)) continue;
      const days = Math.ceil((until.getTime() - now.getTime()) / DAY);
      if (days < 0 && days >= -60)
        followUps.push({
          key: `expired:${x.p.id}`,
          severity: 'MEDIUM',
          kind: 'EXPIRED',
          title: `Proposition expirée : ${nameOf(x)}`,
          detail: `${x.p.reference} n’est plus valide depuis ${-days} jour(s) : la réviser ou la fermer.`,
          href: `/admin/commercial/proposals/${x.p.id}`,
          at: until.toISOString(),
        });
      else if (days >= 0 && days <= 14)
        followUps.push({
          key: `expiring:${x.p.id}`,
          severity: 'HIGH',
          kind: 'EXPIRING',
          title: `Proposition qui expire bientôt : ${nameOf(x)}`,
          detail: `${x.p.reference} reste valide ${days} jour(s).`,
          href: `/admin/commercial/proposals/${x.p.id}`,
          at: until.toISOString(),
        });
    }
    for (const p of activeProspects)
      if (prospectSource(p.reference) === 'SOPHIE' && p._count.proposals === 0)
        followUps.push({
          key: `web-lead:${p.id}`,
          severity: 'HIGH',
          kind: 'WEB_LEAD',
          title: `Rappeler ${p.displayName}`,
          detail: `Demande reçue par Sophie le ${p.createdAt.toLocaleDateString('fr-CA')}, aucune proposition encore.`,
          href: `/admin/commercial/dossier/PROSPECT/${p.id}`,
          at: p.createdAt.toISOString(),
        });
    const trialByOrg = new Map<string, { name: string; until: Date; count: number }>();
    for (const t of trials) {
      const id = t.entitlement.organizationId;
      const cur = trialByOrg.get(id);
      if (!cur) trialByOrg.set(id, { name: t.entitlement.organization.name, until: t.effectiveUntil!, count: 1 });
      else {
        cur.count += 1;
        if (t.effectiveUntil! < cur.until) cur.until = t.effectiveUntil!;
      }
    }
    for (const [orgId, t] of trialByOrg)
      followUps.push({
        key: `trial:${orgId}`,
        severity: 'MEDIUM',
        kind: 'TRIAL_ENDING',
        title: `Essai qui se termine : ${t.name}`,
        detail: `${t.count} accès d’essai prennent fin le ${t.until.toLocaleDateString('fr-CA')} : occasion de proposer un contrat.`,
        href: `/admin/commercial/entitlements/${orgId}`,
        at: t.until.toISOString(),
      });
    const renewalByContract = new Map<string, (typeof renewals)[number]>();
    for (const r of renewals) if (!renewalByContract.has(r.contract.id)) renewalByContract.set(r.contract.id, r);
    for (const r of renewalByContract.values())
      followUps.push({
        key: `renewal:${r.contract.id}`,
        severity: Math.ceil((r.effectiveUntil!.getTime() - now.getTime()) / DAY) <= 30 ? 'HIGH' : 'MEDIUM',
        kind: 'RENEWAL',
        title: `Renouvellement : ${r.contract.organization.name}`,
        detail: `${r.contract.title} se termine le ${r.effectiveUntil!.toLocaleDateString('fr-CA')}.`,
        href: `/admin/organizations/${r.contract.organizationId}`,
        at: r.effectiveUntil!.toISOString(),
      });
    followUps.sort(
      (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || (a.at ?? '').localeCompare(b.at ?? ''),
    );

    // ── C. Évolution sur 12 mois ─────────────────────────────────────────
    const months = monthKeys(now);
    const row = () => ({ prospects: 0, sent: 0, accepted: 0, acceptedAnnualMinor: 0 });
    const byMonth = new Map(months.map((m) => [m, row()]));
    const bump = (d: Date | null | undefined, f: (r: ReturnType<typeof row>) => void) => {
      const r = d ? byMonth.get(d.toISOString().slice(0, 7)) : undefined;
      if (r) f(r);
    };
    for (const p of prospects) bump(p.createdAt, (r) => (r.prospects += 1));
    for (const x of withLatest) {
      const firstSent = x.p.revisions
        .map((r) => r.sentAt)
        .filter((d): d is Date => Boolean(d))
        .sort((a, b) => a.getTime() - b.getTime())[0];
      bump(firstSent, (r) => (r.sent += 1));
      if (x.p.status === 'ACCEPTED')
        bump(x.p.acceptedAt, (r) => {
          r.accepted += 1;
          r.acceptedAnnualMinor += acceptedAnnual(x);
        });
    }
    const sources: Record<SourceKey, { active: number; total: number }> = {
      SOPHIE: { active: 0, total: 0 },
      SIMULATOR: { active: 0, total: 0 },
      MANUAL: { active: 0, total: 0 },
    };
    for (const p of prospects) {
      const s = sources[prospectSource(p.reference)];
      s.total += 1;
      if (p.status === 'ACTIVE') s.active += 1;
    }

    return {
      asOf: now.toISOString(),
      currency: 'CAD',
      funnel,
      followUps,
      monthly: months.map((month) => ({ month, ...byMonth.get(month)! })),
      sources,
      openProposals: open
        .map((x) => ({
          id: x.p.id,
          reference: x.p.reference,
          name: nameOf(x),
          stage: x.rev?.status ?? 'DRAFT',
          annualMinor: annual(x.rev),
          oneTimeMinor: num(x.rev?.oneTimeTotalMinor),
          sentAt: x.rev?.sentAt?.toISOString() ?? null,
          validUntil: x.rev?.validUntil?.toISOString() ?? null,
        }))
        .sort((a, b) => b.annualMinor - a.annualMinor)
        .slice(0, 20),
    };
  }
}
