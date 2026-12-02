jest.mock('@prisma/client', () => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const actual = jest.requireActual('@prisma/client');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const { Decimal } = jest.requireActual('@prisma/client/runtime/library');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return
  return {
    ...actual,
    PrismaClient: actual.PrismaClient ?? class {},
    Prisma: { ...(actual.Prisma ?? {}), Decimal, TransactionIsolationLevel: { Serializable: 'Serializable' } },
  };
});

import { CommercialBillingService } from './commercial-billing.service';

function harness(credits: unknown[]) {
  const created: { data?: Record<string, unknown> } = {};
  const referralCredit = {
    findMany: jest.fn().mockResolvedValue(credits),
    updateMany: jest.fn().mockImplementation(({ where }: { where: { id?: { in: string[] } } }) => Promise.resolve({ count: where.id?.in.length ?? 0 })),
  };
  const tx = {
    $executeRaw: jest.fn(),
    commercialInvoice: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((args: { data: Record<string, unknown> }) => {
        created.data = args.data;
        return Promise.resolve({ id: 'inv-1', status: 'DRAFT', totalMinor: args.data.totalMinor, currency: 'CAD', lines: [] });
      }),
    },
    commercialSubscription: { findFirst: jest.fn().mockResolvedValue({ id: 'sub', items: [] }) },
    commercialTaxConfiguration: { findFirst: jest.fn().mockResolvedValue({ id: 'tax', federalRatePartsPerMillion: 50000, provincialRatePartsPerMillion: 99750 }) },
    referralCredit,
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
  const audit = { normalizeReason: (r: string) => r, record: jest.fn() };
  const service = new CommercialBillingService(prisma as never, audit as never);
  return { service, created, referralCredit };
}

const dto = (amountMinor: string, extra: Record<string, unknown> = {}) => ({
  subscriptionId: 'sub', taxConfigurationId: 'tax', periodStart: '2027-01-01', periodEnd: '2027-12-31', idempotencyKey: 'k', reason: 'Facture annuelle',
  lines: [{ description: 'CORO Professional', quantity: '1', unitAmountMinor: amountMinor, taxable: true, displayOrder: 1 }],
  ...extra,
});
const credit = (id: string, amountCents = 25000) => ({ id, amountCents, referral: { referredOrganization: { name: 'Firme B' }, prospectCompanyName: null } });

describe('Facturation : crédits de recommandation', () => {
  it('déduit le crédit avant taxes et le marque appliqué', async () => {
    const { service, created, referralCredit } = harness([credit('c1')]);
    await service.createInvoice('org', dto('750000') as never, { userId: 'u' });
    // 7 500 $ − 250 $ = 7 250 $ ; TPS 5 % = 362,50 $ ; TVQ 9,975 % = 723,19 $
    expect(created.data?.subtotalMinor).toBe(725000n);
    expect(created.data?.federalTaxMinor).toBe(36250n);
    expect(created.data?.provincialTaxMinor).toBe(72319n);
    const lines = (created.data?.lines as { create: { description: string; subtotalMinor: bigint }[] }).create;
    expect(lines[1]).toEqual(expect.objectContaining({ subtotalMinor: -25000n }));
    expect(lines[1].description).toContain('Crédit de recommandation — Firme B');
    expect(referralCredit.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'APPLIED', appliedInvoiceId: 'inv-1' }) }));
  });

  it('ne déduit jamais plus que la facture : le crédit attend la suivante', async () => {
    const { service, created, referralCredit } = harness([credit('c1')]);
    await service.createInvoice('org', dto('10000') as never, { userId: 'u' });
    expect(created.data?.subtotalMinor).toBe(10000n);
    expect(referralCredit.updateMany).not.toHaveBeenCalled();
  });

  it('peut être désactivé pour une facture', async () => {
    const { service, referralCredit } = harness([credit('c1')]);
    await service.createInvoice('org', dto('750000', { applyReferralCredits: false }) as never, { userId: 'u' });
    expect(referralCredit.findMany).not.toHaveBeenCalled();
  });
});
