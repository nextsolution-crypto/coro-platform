import {
  assertCustomerSafeProjection,
  customerSafeInputs,
  CUSTOMER_SAFE_INPUT_CODES,
} from './customer-safe-commercial-projection';

describe('customer-safe commercial projection', () => {
  it('uses an explicit customer input allowlist', () => {
    expect(CUSTOMER_SAFE_INPUT_CODES).toEqual([
      'PROFESSIONALS',
      'CLIENTS',
      'SITES',
      'ACTIVE_SITES',
      'ANNUAL_MANDATES',
      'FOUNDER_DISCOUNT_PERCENT',
      'POPULATION_INSTALLATIONS',
    ]);
    expect(
      customerSafeInputs([
        { code: 'PROFESSIONALS', labelFr: 'Professionnels', integerValue: 12n },
        {
          code: 'ACTIVE_SITES',
          labelFr: 'Capacité de sites actifs',
          labelEn: 'Active-site capacity',
          integerValue: 125n,
          unit: 'active site',
        },
        { code: 'BILLABLE_RATE', labelFr: 'Taux', moneyMinorValue: 25000n },
        { code: 'PRODUCTIVITY_GAIN', labelFr: 'Gain', decimalValue: '0.25' },
        { code: 'POPULATION_SITE', labelFr: 'Population', integerValue: 100n },
      ]),
    ).toEqual([
      { labelFr: 'Professionnels', labelEn: null, value: '12', unit: null },
      {
        labelFr: 'Capacité — jusqu’à',
        labelEn: 'Capacity — up to',
        value: '125',
        unit: 'sites actifs / active sites',
      },
    ]);
  });

  it('rejects internal fields by construction', () => {
    expect(() =>
      assertCustomerSafeProjection({ contribution: '10' } as never),
    ).toThrow('CUSTOMER_SAFE_PROJECTION_LEAK:contribution');
  });
});
