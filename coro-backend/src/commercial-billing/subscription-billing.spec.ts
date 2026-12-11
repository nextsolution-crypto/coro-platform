jest.mock('@prisma/client', () => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const { Decimal } = jest.requireActual('@prisma/client/runtime/library');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return
  return { Prisma: { Decimal, TransactionIsolationLevel: { Serializable: 'Serializable' } } };
});
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('./invoice-delivery.service', () => ({ InvoiceDeliveryService: class {} }));
jest.mock('../pdf-engine/hardened-pdf-browser', () => ({}));

import { CommercialBillingService } from './commercial-billing.service';
import { SubscriptionBillingService } from './subscription-billing.service';

const audit = { normalizeReason: (r: string) => r, record: jest.fn() };

describe('émission d’une facture', () => {
  function harness(opts: { issuer?: boolean; takenNumbers?: string[] } = {}) {
    const updates: Record<string, unknown>[] = [];
    const counter = { lastNumber: 0 };
    const tx = {
      $executeRaw: jest.fn(),
      commercialInvoice: {
        findFirst: jest.fn().mockResolvedValue({ id: 'inv', organizationId: 'org', status: 'APPROVED', subscriptionId: 'sub' }),
        findUnique: jest.fn().mockImplementation(({ where }: { where: { number?: string } }) =>
          Promise.resolve(where.number && opts.takenNumbers?.includes(where.number) ? { id: 'other' } : null)),
        updateMany: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => {
          updates.push(data);
          return Promise.resolve({ count: 1 });
        }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'inv', status: 'ISSUED', number: 'X' }),
      },
      commercialInvoiceNumberCounter: {
        upsert: jest.fn().mockResolvedValue(counter),
        update: jest.fn().mockImplementation(({ data }: { data: { lastNumber: number } }) => {
          counter.lastNumber = data.lastNumber;
          return Promise.resolve(counter);
        }),
      },
      commercialLegalIssuer: {
        findUnique: jest.fn().mockResolvedValue(
          opts.issuer === false ? { versions: [] } : { versions: [{ legalName: 'CORO Inc.', federalTaxNumber: 'RT', provincialTaxNumber: 'TQ', versionNumber: 2 }] },
        ),
      },
      organization: { findUnique: jest.fn().mockResolvedValue({ name: 'Org', companyName: 'Firme Inc.', companyEmail: 'a@b.ca' }) },
      commercialSubscription: { findFirst: jest.fn().mockResolvedValue({ paymentTermsDays: 45 }) },
      platformControlCenterSetting: { findUnique: jest.fn().mockResolvedValue({ invoicePaymentInstructions: 'Virement' }) },
      referralCredit: { updateMany: jest.fn() },
    };
    const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
    return { service: new CommercialBillingService(prisma as never, audit as never), updates };
  }

  it('attribue le numéro suivant, fige l’émetteur et le client, échéance selon le contrat', async () => {
    const { service, updates } = harness({ takenNumbers: ['CORO-2027-0001'] });
    jest.useFakeTimers().setSystemTime(new Date('2027-01-05T15:00:00Z'));
    await service.transition('org', 'inv', 'issue', { lockVersion: 1, reason: 'ok' }, { userId: 'u' });
    jest.useRealTimers();
    const data = updates[0];
    expect(data.number).toBe('CORO-2027-0002');
    expect(data.issuerSnapshot).toMatchObject({ legalName: 'CORO Inc.', federalTaxNumber: 'RT', paymentInstructions: 'Virement' });
    expect(data.billToSnapshot).toMatchObject({ name: 'Firme Inc.', email: 'a@b.ca' });
    expect((data.dueDate as Date).toISOString().slice(0, 10)).toBe('2027-02-19');
  });

  it('refuse d’émettre sans émetteur CORO vérifié', async () => {
    const { service } = harness({ issuer: false });
    await expect(service.transition('org', 'inv', 'issue', { lockVersion: 1, reason: 'ok' }, { userId: 'u' })).rejects.toThrow('LEGAL_ISSUER_REQUIRED');
  });

  it('garde un numéro saisi à la main', async () => {
    const { service, updates } = harness();
    await service.transition('org', 'inv', 'issue', { lockVersion: 1, reason: 'ok', invoiceNumber: 'MAN-7' }, { userId: 'u' });
    expect(updates[0].number).toBe('MAN-7');
  });
});

describe('brouillons automatiques des abonnements', () => {
  function harness(opts: { existing?: boolean; tax?: boolean } = {}) {
    const created: Record<string, unknown>[] = [];
    const prisma = {
      platformControlCenterSetting: {
        findUnique: jest.fn().mockResolvedValue({ subscriptionBillingEnabled: true, subscriptionBillingEnabledAt: new Date('2027-01-01T12:00:00Z'), subscriptionBillingActorUserId: 'founder' }),
      },
      commercialSubscription: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sub',
            reference: 'SUB-1',
            organizationId: 'org',
            organization: { name: 'Firme' },
            billingCadence: 'QUARTERLY',
            effectiveFrom: new Date('2027-01-01T00:00:00Z'),
            effectiveUntil: null,
            items: [{ contractSnapshotLineId: 'saas', active: true }],
            contractRevision: {
              priceLines: [
                { id: 'saas', capabilityId: 'c', componentName: 'CORO Professional', description: null, chargeType: 'RECURRING', billingPeriod: 'YEAR', quantity: null, quantityUnit: null, contractAmountMinor: 1_200_000n, contractExtendedAmountMinor: null, displayOrder: 1 },
                { id: 'setup', capabilityId: null, componentName: 'Implantation', description: null, chargeType: 'ONE_TIME', billingPeriod: null, quantity: null, quantityUnit: null, contractAmountMinor: 300_000n, contractExtendedAmountMinor: null, displayOrder: 2 },
              ],
            },
          },
        ]),
      },
      commercialInvoice: { findUnique: jest.fn().mockResolvedValue(opts.existing ? { id: 'old' } : null) },
      commercialTaxConfiguration: { findFirst: jest.fn().mockResolvedValue(opts.tax === false ? null : { id: 'tax' }) },
      commercialInvoiceLine: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const billing = {
      createInvoice: jest.fn().mockImplementation((_org: string, dto: Record<string, unknown>) => {
        created.push(dto);
        return Promise.resolve({ id: 'new', totalMinor: '1' });
      }),
    };
    const service = new SubscriptionBillingService(prisma as never, billing as never, {} as never, audit as never);
    return { service, created };
  }

  it('prépare un brouillon par période commencée, avec les frais uniques sur la première', async () => {
    const { service, created } = harness();
    const outcomes = await service.run(new Date('2027-01-10T15:00:00Z'));
    expect(outcomes.map((o) => o.status)).toEqual(['INVOICE_DRAFTED']);
    expect(created[0]).toMatchObject({ idempotencyKey: 'subscription:sub:2027-01-01', kind: 'SUBSCRIPTION', periodStart: '2027-01-01', periodEnd: '2027-03-31', taxConfigurationId: 'tax' });
    expect((created[0].lines as { unitAmountMinor: string }[]).map((l) => l.unitAmountMinor)).toEqual(['300000', '300000']);
  });

  it('ne refait pas une période déjà facturée', async () => {
    const { service, created } = harness({ existing: true });
    const outcomes = await service.run(new Date('2027-01-10T15:00:00Z'));
    expect(outcomes[0].status).toBe('ALREADY_INVOICED');
    expect(created).toHaveLength(0);
  });

  it('signale l’absence de taxes approuvées sans rien créer', async () => {
    const { service, created } = harness({ tax: false });
    const outcomes = await service.run(new Date('2027-01-10T15:00:00Z'));
    expect(outcomes[0].status).toBe('NO_TAX_CONFIGURATION');
    expect(created).toHaveLength(0);
  });
});
