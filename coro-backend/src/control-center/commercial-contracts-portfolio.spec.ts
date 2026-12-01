import { contractAttention, contractsPortfolio } from './commercial-contracts-portfolio';

const now = new Date('2026-12-01T12:00:00Z');
const DAY = 86_400_000;
const rev = (o: Record<string, unknown> = {}) => ({ revisionNumber: 1, status: 'SIGNED', effectiveFrom: now, effectiveUntil: null, termEndAt: null, renewalMode: 'NONE', renewalNoticeDays: null, signedAt: now, sourceProposalRevision: null, ...o });

describe('portefeuille de contrats', () => {
  it('signale ce qui demande une action', () => {
    expect(contractAttention('DRAFT', undefined, now).level).toBe('ACTION');
    expect(contractAttention('APPROVED', rev({ signedAt: null }), now).reason).toContain('signature');
    expect(contractAttention('SCHEDULED', rev(), now).reason).toContain('activer');
    expect(contractAttention('ACTIVE', rev({ termEndAt: new Date(now.getTime() + 20 * DAY) }), now).level).toBe('ACTION');
    expect(contractAttention('ACTIVE', rev({ termEndAt: new Date(now.getTime() + 60 * DAY) }), now).level).toBe('WATCH');
    expect(contractAttention('ACTIVE', rev({ termEndAt: new Date(now.getTime() + 300 * DAY) }), now).level).toBe('OK');
  });
  it('résume les contrats actifs et les organisations sans contrat', async () => {
    const prisma = {
      organizationContract: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'c1', reference: 'C-1', title: 'Contrat', status: 'ACTIVE', isPrimary: true, activatedAt: now, createdAt: now, organization: { id: 'o1', name: 'Org' }, revisions: [rev({ sourceProposalRevision: { annualRecurringEquivalentMinor: 1_200_000n, proposalId: 'p1' } })] },
          { id: 'c2', reference: 'C-2', title: 'Brouillon', status: 'DRAFT', isPrimary: false, activatedAt: null, createdAt: now, organization: { id: 'o1', name: 'Org' }, revisions: [] },
        ]),
      },
      organization: { findMany: jest.fn().mockResolvedValue([{ id: 'o1', name: 'Org', commercialRelationship: 'DIRECT', _count: { contracts: 2 } }, { id: 'o2', name: 'Essai', commercialRelationship: null, _count: { contracts: 0 } }]) },
    };
    const out = await contractsPortfolio(prisma as never, now);
    expect(out.summary).toMatchObject({ active: 1, inProgress: 1, activeAnnualMinor: '1200000', needsAction: 1 });
    expect(out.organizationsWithoutContract.map((o) => o.name)).toEqual(['Essai']);
  });
});
