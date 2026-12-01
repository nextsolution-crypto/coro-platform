import { CommercialSalesService, monthKeys, prospectSource } from './commercial-sales.service';

const DAY = 86_400_000;
const now = new Date('2026-12-15T12:00:00Z');

function service(data: { prospects?: unknown[]; proposals?: unknown[]; trials?: unknown[]; renewals?: unknown[]; contracts?: number }) {
  const prisma = {
    commercialProspect: { findMany: jest.fn().mockResolvedValue(data.prospects ?? []) },
    commercialProposal: { findMany: jest.fn().mockResolvedValue(data.proposals ?? []) },
    organizationContract: { count: jest.fn().mockResolvedValue(data.contracts ?? 0) },
    capabilityEntitlementRevision: { findMany: jest.fn().mockResolvedValue(data.trials ?? []) },
    organizationContractRevision: { findMany: jest.fn().mockResolvedValue(data.renewals ?? []) },
  };
  return new CommercialSalesService(prisma as never);
}

const rev = (o: Record<string, unknown>) => ({ status: 'SENT', revisionNumber: 1, annualRecurringEquivalentMinor: 1_200_000n, oneTimeTotalMinor: 0n, sentAt: null, validUntil: null, recipientDisplayName: 'Client A', ...o });

describe('CommercialSalesService', () => {
  it('classe la provenance des prospects', () => {
    expect(prospectSource('WEB-20261201-ABC')).toBe('SOPHIE');
    expect(prospectSource('SIM-X')).toBe('SIMULATOR');
    expect(prospectSource('P-1')).toBe('MANUAL');
    expect(monthKeys(now)).toHaveLength(12);
    expect(monthKeys(now)[11]).toBe('2026-12');
  });

  it('construit l’entonnoir, les relances et l’évolution', async () => {
    const result = await service({
      contracts: 2,
      prospects: [
        { id: 'p1', reference: 'WEB-1', displayName: 'Lead Sophie', status: 'ACTIVE', createdAt: new Date(now.getTime() - 2 * DAY), _count: { proposals: 0 } },
        { id: 'p2', reference: 'P-2', displayName: 'Manuel', status: 'CONVERTED', createdAt: new Date(now.getTime() - 40 * DAY), _count: { proposals: 1 } },
      ],
      proposals: [
        { id: 'a', reference: 'PR-A', title: 'A', status: 'OPEN', acceptedAt: null, rejectedAt: null, createdAt: now, prospect: null, organization: null, revisions: [rev({ sentAt: new Date(now.getTime() - 20 * DAY), validUntil: new Date(now.getTime() + 5 * DAY) })] },
        { id: 'b', reference: 'PR-B', title: 'B', status: 'OPEN', acceptedAt: null, rejectedAt: null, createdAt: now, prospect: null, organization: null, revisions: [rev({ status: 'DRAFT', annualRecurringEquivalentMinor: 500_000n })] },
        { id: 'c', reference: 'PR-C', title: 'C', status: 'ACCEPTED', acceptedAt: new Date(now.getTime() - 3 * DAY), rejectedAt: null, createdAt: now, prospect: null, organization: null, revisions: [rev({ status: 'ACCEPTED', sentAt: new Date(now.getTime() - 10 * DAY) })] },
        { id: 'd', reference: 'PR-D', title: 'D', status: 'REJECTED', acceptedAt: null, rejectedAt: new Date(now.getTime() - 3 * DAY), createdAt: now, prospect: null, organization: null, revisions: [rev({ status: 'REJECTED' })] },
      ],
      trials: [{ effectiveUntil: new Date(now.getTime() + 10 * DAY), entitlement: { organizationId: 'o1', organization: { name: 'Org essai' } } }],
    }).sales(now);
    expect(result.funnel.preparing).toEqual({ count: 1, annualMinor: 500_000 });
    expect(result.funnel.sent).toEqual({ count: 1, annualMinor: 1_200_000 });
    expect(result.funnel.accepted12m.count).toBe(1);
    expect(result.funnel.winRate12m).toBe(0.5);
    expect(result.funnel.activeContracts.count).toBe(2);
    expect(result.followUps.map((f) => f.kind).sort()).toEqual(['EXPIRING', 'NO_ANSWER', 'TRIAL_ENDING', 'WEB_LEAD']);
    expect(result.followUps[result.followUps.length - 1].kind).toBe('TRIAL_ENDING');
    const dec = result.monthly.find((m) => m.month === '2026-12')!;
    expect(dec).toMatchObject({ prospects: 1, accepted: 1, acceptedAnnualMinor: 1_200_000 });
    expect(result.sources.SOPHIE).toEqual({ active: 1, total: 1 });
  });
});
