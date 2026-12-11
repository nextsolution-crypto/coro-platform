import { addMonths, duePeriods, planSubscriptionInvoiceLines, recurringAmountForPeriod, ContractLine } from './subscription-invoice-plan';

describe('facturation des abonnements — périodes', () => {
  it('ajoute des mois en gardant la fin du mois', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2027-01-15', 12)).toBe('2028-01-15');
  });

  it('facture chaque période commencée, au début de la période', () => {
    expect(duePeriods({ effectiveFrom: '2027-01-01', cadence: 'QUARTERLY', today: '2027-04-01' })).toEqual([
      { start: '2027-01-01', end: '2027-03-31' },
      { start: '2027-04-01', end: '2027-06-30' },
    ]);
    expect(duePeriods({ effectiveFrom: '2027-01-01', cadence: 'ANNUAL', today: '2026-12-31' })).toEqual([]);
  });

  it('ne refacture pas les périodes terminées avant l’activation, mais facture la période en cours', () => {
    const periods = duePeriods({ effectiveFrom: '2026-01-01', cadence: 'MONTHLY', today: '2026-12-11', billingEnabledOn: '2026-12-11' });
    expect(periods).toEqual([{ start: '2026-12-01', end: '2026-12-31' }]);
  });

  it('s’arrête à la fin de l’abonnement', () => {
    const periods = duePeriods({ effectiveFrom: '2027-01-01', effectiveUntil: '2027-02-15', cadence: 'MONTHLY', today: '2027-06-01' });
    expect(periods).toEqual([
      { start: '2027-01-01', end: '2027-01-31' },
      { start: '2027-02-01', end: '2027-02-15' },
    ]);
  });
});

describe('facturation des abonnements — lignes', () => {
  const lines: ContractLine[] = [
    { id: 'saas', capabilityId: 'cap-core', componentName: 'CORO Professional', chargeType: 'RECURRING', billingPeriod: 'YEAR', amountMinor: 950_000n, displayOrder: 1 },
    { id: 'sent', capabilityId: 'cap-sentinelle', componentName: 'Sentinelle', chargeType: 'RECURRING', billingPeriod: 'MONTH', quantity: '3', quantityUnit: 'sites', amountMinor: 35_700n, displayOrder: 2 },
    { id: 'display', capabilityId: 'cap-display', componentName: 'Display', chargeType: 'RECURRING', billingPeriod: 'MONTH', amountMinor: 10_000n, displayOrder: 3 },
    { id: 'excl', capabilityId: null, componentName: 'Exclusivité', chargeType: 'RECURRING', billingPeriod: 'YEAR', amountMinor: 5_000_000n, displayOrder: 4 },
    { id: 'setup', capabilityId: null, componentName: 'Implantation standard', chargeType: 'ONE_TIME', billingPeriod: null, amountMinor: 300_000n, displayOrder: 5 },
  ];
  const period = { start: '2027-01-01', end: '2027-03-31' };

  it('ramène les prix à la période et ne facture que les fonctions actives', () => {
    const planned = planSubscriptionInvoiceLines({
      lines,
      activeCapabilityLineIds: new Set(['saas', 'sent']),
      alreadyInvoicedOneTimeLineIds: new Set(),
      isFirstPeriod: true,
      cadence: 'QUARTERLY',
      period,
    });
    expect(planned.map((l) => [l.sourceSnapshotLineId, l.unitAmountMinor])).toEqual([
      ['saas', '237500'],
      ['sent', '107100'],
      ['excl', '1250000'],
      ['setup', '300000'],
    ]);
    expect(planned[1].description).toContain('3 sites');
    expect(planned[0].description).toContain('du 1er janvier 2027 au 31 mars 2027');
    expect(planned.map((l) => l.displayOrder)).toEqual([1, 2, 3, 4]);
  });

  it('ne facture les frais uniques que sur la première période, une seule fois', () => {
    const later = planSubscriptionInvoiceLines({ lines, activeCapabilityLineIds: new Set(['saas']), alreadyInvoicedOneTimeLineIds: new Set(), isFirstPeriod: false, cadence: 'ANNUAL', period });
    expect(later.some((l) => l.sourceSnapshotLineId === 'setup')).toBe(false);
    const again = planSubscriptionInvoiceLines({ lines, activeCapabilityLineIds: new Set(['saas']), alreadyInvoicedOneTimeLineIds: new Set(['setup']), isFirstPeriod: true, cadence: 'ANNUAL', period });
    expect(again.some((l) => l.sourceSnapshotLineId === 'setup')).toBe(false);
  });

  it('arrondit au cent le prix annuel ramené au mois', () => {
    expect(recurringAmountForPeriod(100_001n, 'YEAR', 1)).toBe(8_333n);
    expect(recurringAmountForPeriod(100_000n, 'YEAR', 12)).toBe(100_000n);
    expect(recurringAmountForPeriod(11_900n, 'MONTH', 12)).toBe(142_800n);
  });
});
