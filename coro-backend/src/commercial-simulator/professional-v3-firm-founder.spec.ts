import { ProposalPricingEngine } from '../commercial-proposals/proposal-pricing-engine';
import { PROFESSIONAL_DIRECT_V3 } from '../commercial-configuration/commercial-configuration.registry';
import { validatePackagingSelection } from './commercial-packaging';
import {
  additionalSiteQuantity,
  capacityPlanForAnnual,
  founderAdjustments,
  founderDiscountBasisPoints,
} from './professional-capacity';

const tiersOf = (code: string) => {
  const component = PROFESSIONAL_DIRECT_V3.components.find(
    (c) => c.code === code,
  )!;
  return ('tiers' in component ? component.tiers : []).map(
    ([min, max, amount]) => ({
      minimumQuantity: String(min),
      maximumQuantity: max === null ? undefined : String(max),
      amountMinor: String(amount),
    }),
  );
};
const engine = new ProposalPricingEngine();
const band = (code: string, metric: 'SITE' | 'MANDATE', quantity: number) =>
  engine.calculate({
    currency: 'CAD',
    calculationVersion: 'proposal-pricing/v2',
    lines: [
      {
        code,
        pricingModel: 'CAPACITY_BAND',
        chargeType: 'RECURRING',
        billingPeriod: 'YEAR',
        metric,
        quantity: String(quantity),
        tiers: tiersOf(code),
      },
    ],
  }).lines[0].catalogExtendedAmountMinor;

describe('CORO Professional v3 — grille directe', () => {
  it.each([
    [3, '240000'],
    [10, '450000'],
    [20, '650000'],
    [21, '800000'],
    [30, '800000'],
    [45, '1100000'],
    [60, '1400000'],
    [75, '1650000'],
    [100, '2050000'],
    [125, '2400000'],
    [150, '2700000'],
    [175, '3000000'],
    [200, '3300000'],
  ])('%i sites → %s', (sites, amount) => {
    expect(band('CORO_PROFESSIONAL_ANNUAL', 'SITE', sites)).toBe(amount);
  });

  it('fait payer chaque site au-delà de 200 à 150 $', () => {
    expect(
      PROFESSIONAL_DIRECT_V3.components.find(
        (c) => c.code === 'CORO_PROFESSIONAL_ADDITIONAL_SITE',
      ),
    ).toMatchObject({ amountMinor: '15000' });
    expect(
      additionalSiteQuantity('230', tiersOf('CORO_PROFESSIONAL_ANNUAL')),
    ).toBe(30n);
  });

  it('ne fait jamais baisser le prix quand le portefeuille grandit', () => {
    let previous = 0;
    for (let sites = 1; sites <= 200; sites++) {
      const amount = Number(band('CORO_PROFESSIONAL_ANNUAL', 'SITE', sites));
      expect(amount).toBeGreaterThanOrEqual(previous);
      previous = amount;
    }
  });
});

describe('CORO Professional v3 — firmes-conseils par mandat', () => {
  it.each([
    [1, '950000'],
    [50, '950000'],
    [51, '1600000'],
    [100, '1600000'],
    [150, '2500000'],
    [200, '2500000'],
  ])('%i mandats → %s', (mandates, amount) => {
    expect(band('CORO_FIRM_ANNUAL', 'MANDATE', mandates)).toBe(amount);
  });

  it('facture 125 $ par mandat au-delà de 200', () => {
    const extra = additionalSiteQuantity('240', tiersOf('CORO_FIRM_ANNUAL'));
    expect(extra).toBe(40n);
    const line = engine.calculate({
      currency: 'CAD',
      calculationVersion: 'proposal-pricing/v2',
      lines: [
        {
          code: 'CORO_FIRM_ADDITIONAL_MANDATE',
          pricingModel: 'PER_MANDATE',
          chargeType: 'RECURRING',
          billingPeriod: 'YEAR',
          metric: 'MANDATE',
          quantity: extra.toString(),
          amountMinor: '12500',
        },
      ],
    }).lines[0];
    expect(line.catalogExtendedAmountMinor).toBe('500000');
  });

  it('refuse le prix par mandat sur une autre unité', () => {
    expect(() =>
      engine.calculate({
        currency: 'CAD',
        calculationVersion: 'proposal-pricing/v2',
        lines: [
          {
            code: 'X',
            pricingModel: 'PER_MANDATE',
            chargeType: 'RECURRING',
            billingPeriod: 'YEAR',
            metric: 'SITE',
            quantity: '2',
            amountMinor: '12500',
          },
        ],
      }),
    ).toThrow('PER_MANDATE requires the MANDATE metric');
  });

  it('associe chaque forfait à son driver de capacité', () => {
    expect(capacityPlanForAnnual('CORO_PROFESSIONAL_ANNUAL')?.driverCode).toBe(
      'ACTIVE_SITES',
    );
    expect(capacityPlanForAnnual('CORO_FIRM_ANNUAL')?.driverCode).toBe(
      'ANNUAL_MANDATES',
    );
  });

  it('vend la firme avec implantation et exclusivité, jamais avec le forfait propriétaire', () => {
    const ready = validatePackagingSelection({
      familyCodes: ['PROFESSIONAL_FIRM'],
      components: [
        { componentCode: 'CORO_FIRM_ANNUAL', revenueCategory: 'SAAS' },
        {
          componentCode: 'CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD',
          revenueCategory: 'IMPLEMENTATION',
        },
        {
          componentCode: 'CORO_EXCLUSIVITY_ANNUAL',
          revenueCategory: 'OTHER_RECURRING',
        },
      ],
    });
    expect(ready.status).toBe('READY');
    const mixed = validatePackagingSelection({
      familyCodes: ['PROFESSIONAL', 'PROFESSIONAL_FIRM'],
      components: [
        { componentCode: 'CORO_FIRM_ANNUAL', revenueCategory: 'SAAS' },
        { componentCode: 'CORO_PROFESSIONAL_ANNUAL', revenueCategory: 'SAAS' },
        {
          componentCode: 'CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD',
          revenueCategory: 'IMPLEMENTATION',
        },
      ],
    });
    expect(mixed.status).toBe('BLOCKED');
  });
});

describe('Remise client fondateur', () => {
  it('accepte un entier de 1 à 50 %', () => {
    expect(founderDiscountBasisPoints(undefined)).toBeNull();
    expect(founderDiscountBasisPoints('0')).toBeNull();
    expect(founderDiscountBasisPoints(15n)).toBe(1500);
    expect(() => founderDiscountBasisPoints('51')).toThrow();
    expect(() => founderDiscountBasisPoints('12.5')).toThrow();
  });

  it('remet 20 % sur les abonnements et laisse l’implantation au tarif', () => {
    const bp = founderDiscountBasisPoints('20');
    const priced = engine.calculate({
      currency: 'CAD',
      calculationVersion: 'proposal-pricing/v2',
      lines: [
        {
          code: 'CORO_FIRM_ANNUAL',
          pricingModel: 'CAPACITY_BAND',
          chargeType: 'RECURRING',
          billingPeriod: 'YEAR',
          metric: 'MANDATE',
          quantity: '150',
          tiers: tiersOf('CORO_FIRM_ANNUAL'),
          adjustments: founderAdjustments({ chargeType: 'RECURRING' }, bp),
        },
        {
          code: 'CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD',
          pricingModel: 'FLAT',
          chargeType: 'ONE_TIME',
          metric: 'FIXED',
          amountMinor: '250000',
          adjustments: founderAdjustments({ chargeType: 'ONE_TIME' }, bp),
        },
      ],
    });
    expect(priced.lines[0].catalogExtendedAmountMinor).toBe('2500000');
    expect(priced.lines[0].proposedExtendedAmountMinor).toBe('2000000');
    expect(priced.lines[1].proposedExtendedAmountMinor).toBe('250000');
    expect(priced.totals.firstYearCommitmentMinor).toBe('2250000');
  });
});
