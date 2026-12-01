import { estimateSmsSegments, SmsUsageLedger, SMS_UNBILLED_OPERATIONS } from './sms-usage-ledger';
import { billingPeriodOf, smsAmountMinor, SmsBillingService } from './sms-billing.service';

describe('SMS : journal d’usage', () => {
  it('compte les segments GSM et Unicode', () => {
    expect(estimateSmsSegments('Alerte incendie')).toBe(1);
    expect(estimateSmsSegments('a'.repeat(160))).toBe(1);
    expect(estimateSmsSegments('a'.repeat(161))).toBe(2);
    expect(estimateSmsSegments('é'.repeat(160))).toBe(1); // é fait partie de l'alphabet GSM
    expect(estimateSmsSegments('Évacuez — maintenant'.repeat(4))).toBe(2); // tiret long : Unicode
  });

  it('enregistre les crédits fournis par Brevo sans jamais bloquer l’envoi', async () => {
    const create = jest.fn().mockRejectedValue(new Error('panne'));
    SmsUsageLedger.attach({
      smsUsageEvent: { create },
      incidentEvent: { findUnique: jest.fn().mockResolvedValue({ buildingId: 'b1' }) },
      building: { findFirst: jest.fn().mockResolvedValue({ id: 'b1', clientId: 'c1' }) },
    } as never);
    expect(() =>
      SmsUsageLedger.record({ organizationId: 'org', operation: 'INCIDENT_NOTIFICATION', content: 'x', providerBody: { smsCount: 2, usedCredits: 3.5, messageId: 77 }, context: { incidentEventId: 'i1' } }),
    ).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ organizationId: 'org', buildingId: 'b1', clientId: 'c1', incidentEventId: 'i1', segments: 2, credits: '3.5000', providerMessageId: '77' }) });
    SmsUsageLedger.detach();
  });

  it('ignore les envois sans organisation et les tests contrôlés', () => {
    const create = jest.fn().mockResolvedValue({});
    SmsUsageLedger.attach({ smsUsageEvent: { create } } as never);
    SmsUsageLedger.record({ organizationId: null, operation: 'X', content: 'x' });
    expect(create).not.toHaveBeenCalled();
    expect(SMS_UNBILLED_OPERATIONS.has('POPULATION_CONTROLLED_LIVE_TEST')).toBe(true);
    SmsUsageLedger.detach();
  });
});

describe('SMS : refacturation', () => {
  it('applique coût × crédits × (1 + majoration)', () => {
    // 1000 crédits à 0,0350 $ + 15 % = 40,25 $
    expect(smsAmountMinor(1000, 35_000, 15)).toBe(4025);
    expect(smsAmountMinor(0, 35_000, 15)).toBe(0);
  });

  it('range un envoi dans le mois de Toronto', () => {
    expect(billingPeriodOf(new Date('2026-12-01T03:00:00Z'))).toBe('2026-11');
    expect(billingPeriodOf(new Date('2026-12-01T06:00:00Z'))).toBe('2026-12');
  });

  function service(events: unknown[], org: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    const createInvoice = jest.fn().mockResolvedValue({ id: 'inv-1' });
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      platformControlCenterSetting: { findUnique: jest.fn().mockResolvedValue({ smsBillingEnabled: true, smsCreditCostMicros: 35_000, smsMarkupPercent: 15, smsBillingActorUserId: 'founder' }) },
      smsUsageEvent: { findMany: jest.fn().mockResolvedValue(events), updateMany },
      organization: { findMany: jest.fn().mockResolvedValue([org]) },
      commercialSubscription: { findFirst: jest.fn().mockResolvedValue({ id: 'sub' }) },
      commercialTaxConfiguration: { findFirst: jest.fn().mockResolvedValue({ id: 'tax' }) },
      building: { findMany: jest.fn().mockResolvedValue([{ id: 'b1', name: '1800 McGill', client: { name: 'Client A' } }, { id: 'b2', name: 'Tour Nord', client: { name: 'Client A' } }]) },
      ...extra,
    };
    return { svc: new SmsBillingService(prisma as never, { createInvoice } as never, {} as never), createInvoice, updateMany };
  }

  it('crée un brouillon par mois avec une ligne par bâtiment, puis marque l’usage facturé', async () => {
    const events = [
      { id: 'e1', organizationId: 'org', buildingId: 'b2', clientId: 'c', incidentEventId: 'i1', segments: 2, credits: '600', sentAt: new Date('2026-11-10T15:00:00Z') },
      { id: 'e2', organizationId: 'org', buildingId: 'b1', clientId: 'c', incidentEventId: 'i2', segments: 1, credits: null, sentAt: new Date('2026-11-20T15:00:00Z') },
      { id: 'e3', organizationId: 'org', buildingId: 'b1', clientId: 'c', incidentEventId: 'i2', segments: 1, credits: '2', sentAt: new Date('2026-11-20T15:01:00Z') },
      { id: 'e4', organizationId: 'org', buildingId: null, clientId: null, incidentEventId: null, segments: 1, credits: null, sentAt: new Date('2026-11-21T15:00:00Z') },
    ];
    const { svc, createInvoice, updateMany } = service(events, { id: 'org', name: 'Firme', commercialRelationship: 'DIRECT' });
    const out = await svc.run(new Date('2026-12-01T12:00:00Z'));
    const expected = smsAmountMinor(3, 35_000, 15) + smsAmountMinor(600, 35_000, 15) + smsAmountMinor(1, 35_000, 15);
    expect(out).toEqual([expect.objectContaining({ status: 'INVOICE_DRAFTED', period: '2026-11', segments: 5, amountMinor: expected })]);
    const [, dto] = createInvoice.mock.calls[0];
    expect(dto).toMatchObject({ periodStart: '2026-11-01', periodEnd: '2026-11-30', idempotencyKey: 'sms-usage:org:2026-11' });
    expect(dto.lines.map((l: { description: string }) => l.description)).toEqual([
      expect.stringContaining('1800 McGill (Client A) : 2 SMS (3 crédits, 1 incident)'),
      expect.stringContaining('Tour Nord (Client A) : 2 SMS (600 crédits, 1 incident)'),
      expect.stringContaining('Sans bâtiment rattaché : 1 SMS'),
    ]);
    expect(dto.lines[0].description).toContain('novembre 2026');
    const sum = dto.lines.reduce((t: number, l: { unitAmountMinor: string }) => t + Number(l.unitAmountMinor), 0);
    expect(sum).toBe(expected);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ billedInvoiceId: 'inv-1', billingPeriod: '2026-11' }) }));
  });

  it('ne facture pas les organisations internes et signale l’absence d’abonnement', async () => {
    const ev = [{ id: 'e1', organizationId: 'org', buildingId: null, clientId: null, incidentEventId: null, segments: 5, credits: null, sentAt: new Date('2026-11-10T15:00:00Z') }];
    const internal = service(ev, { id: 'org', name: 'CORO', commercialRelationship: 'INTERNAL' });
    expect((await internal.svc.run(new Date('2026-12-01T12:00:00Z')))[0].status).toBe('SKIPPED_INTERNAL');
    expect(internal.createInvoice).not.toHaveBeenCalled();
    const noSub = service(ev, { id: 'org', name: 'Firme', commercialRelationship: 'DIRECT' }, { commercialSubscription: { findFirst: jest.fn().mockResolvedValue(null) } });
    expect((await noSub.svc.run(new Date('2026-12-01T12:00:00Z')))[0].status).toBe('NO_SUBSCRIPTION');
    expect(noSub.updateMany).not.toHaveBeenCalled();
  });
});
