import { PrismaService } from '../prisma/prisma.service';

const DAY = 86_400_000;

type RevisionLite = {
  revisionNumber: number;
  status: string;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
  termEndAt: Date | null;
  renewalMode: string;
  renewalNoticeDays: number | null;
  signedAt: Date | null;
  sourceProposalRevision: { annualRecurringEquivalentMinor: bigint | null; proposalId: string } | null;
};

export function contractAttention(
  status: string,
  revision: RevisionLite | undefined,
  now: Date,
): { level: 'OK' | 'WATCH' | 'ACTION'; reason: string | null } {
  if (status === 'DRAFT') return { level: 'ACTION', reason: 'Brouillon : à faire approuver' };
  if (status === 'APPROVED' && !revision?.signedAt) return { level: 'ACTION', reason: 'Approuvé : signature à enregistrer' };
  if (status === 'APPROVED' || status === 'SCHEDULED') return { level: 'ACTION', reason: 'Signé : à activer' };
  if (status !== 'ACTIVE') return { level: 'OK', reason: null };
  const end = revision?.termEndAt ?? revision?.effectiveUntil;
  if (!end) return { level: 'OK', reason: null };
  const days = Math.ceil((end.getTime() - now.getTime()) / DAY);
  const notice = revision?.renewalNoticeDays ?? 0;
  if (days <= Math.max(30, notice)) return { level: 'ACTION', reason: `Fin du terme dans ${days} j` };
  if (days <= 90) return { level: 'WATCH', reason: `Fin du terme dans ${days} j` };
  return { level: 'OK', reason: null };
}

/** Portefeuille de contrats de toutes les organisations (lecture seule). */
export async function contractsPortfolio(prisma: PrismaService, now = new Date()) {
  const [contracts, organizations] = await Promise.all([
    prisma.organizationContract.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 1000,
      select: {
        id: true,
        reference: true,
        title: true,
        status: true,
        isPrimary: true,
        activatedAt: true,
        createdAt: true,
        organization: { select: { id: true, name: true } },
        revisions: {
          orderBy: { revisionNumber: 'desc' },
          take: 1,
          select: {
            revisionNumber: true,
            status: true,
            effectiveFrom: true,
            effectiveUntil: true,
            termEndAt: true,
            renewalMode: true,
            renewalNoticeDays: true,
            signedAt: true,
            sourceProposalRevision: { select: { annualRecurringEquivalentMinor: true, proposalId: true } },
          },
        },
      },
    }),
    prisma.organization.findMany({
      where: { isActive: true },
      select: { id: true, name: true, commercialRelationship: true, _count: { select: { contracts: true } } },
      orderBy: { name: 'asc' },
      take: 1000,
    }),
  ]);
  const rows = contracts.map((c) => {
    const r = c.revisions[0] as RevisionLite | undefined;
    const attention = contractAttention(c.status, r, now);
    return {
      id: c.id,
      reference: c.reference,
      title: c.title,
      status: c.status,
      isPrimary: c.isPrimary,
      organization: c.organization,
      revisionNumber: r?.revisionNumber ?? null,
      revisionStatus: r?.status ?? null,
      startsAt: r?.effectiveFrom?.toISOString() ?? null,
      endsAt: (r?.termEndAt ?? r?.effectiveUntil)?.toISOString() ?? null,
      renewalMode: r?.renewalMode ?? null,
      signedAt: r?.signedAt?.toISOString() ?? null,
      activatedAt: c.activatedAt?.toISOString() ?? null,
      annualMinor: r?.sourceProposalRevision?.annualRecurringEquivalentMinor?.toString() ?? null,
      proposalId: r?.sourceProposalRevision?.proposalId ?? null,
      attention,
    };
  });
  const active = rows.filter((r) => r.status === 'ACTIVE');
  return {
    asOf: now.toISOString(),
    summary: {
      active: active.length,
      inProgress: rows.filter((r) => ['DRAFT', 'APPROVED', 'SCHEDULED'].includes(r.status)).length,
      ended: rows.filter((r) => ['EXPIRED', 'TERMINATED', 'CANCELLED'].includes(r.status)).length,
      activeAnnualMinor: String(active.reduce((s, r) => s + Number(r.annualMinor ?? 0), 0)),
      needsAction: rows.filter((r) => r.attention.level === 'ACTION').length,
    },
    contracts: rows,
    organizationsWithoutContract: organizations
      .filter((o) => o._count.contracts === 0)
      .map((o) => ({ id: o.id, name: o.name, relationship: o.commercialRelationship })),
  };
}
