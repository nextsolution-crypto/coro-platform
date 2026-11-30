import { ProposalPricingEngine } from '../commercial-proposals/proposal-pricing-engine';
import { PROFESSIONAL_DIRECT_V2 } from '../commercial-configuration/commercial-configuration.registry';
import { validatePackagingSelection } from './commercial-packaging';
import {
  additionalSiteQuantity,
  assertAdditionalSites,
  includedSiteLimit,
} from './professional-capacity';

const annual = PROFESSIONAL_DIRECT_V2.components[0];
const annualTiers = ('tiers' in annual ? annual.tiers : []).map(
  ([min, max, amount]) => ({
    minimumQuantity: String(min),
    maximumQuantity: max === null ? null : String(max),
    amountMinor: String(amount),
  }),
);
const sentinelle = PROFESSIONAL_DIRECT_V2.components.find(
  (c) => c.code === 'CORO_SENTINELLE_SITE_ANNUAL',
)!;
const sentinelleTiers = ('tiers' in sentinelle ? sentinelle.tiers : []).map(
  ([min, max, amount]) => ({
    minimumQuantity: String(min),
    maximumQuantity: max === null ? undefined : String(max),
    amountMinor: String(amount),
  }),
);

const priceAnnual = (sites: number) =>
  new ProposalPricingEngine().calculate({
    currency: 'CAD',
    lines: [
      {
        code: 'CORO_PROFESSIONAL_ANNUAL',
        pricingModel: 'CAPACITY_BAND',
        chargeType: 'RECURRING',
        billingPeriod: 'YEAR',
        metric: 'SITE',
        quantity: String(sites),
        tiers: annualTiers.map((t) => ({
          ...t,
          maximumQuantity: t.maximumQuantity ?? undefined,
        })),
      },
    ],
  } as never).lines[0];

describe('CORO Professional v2 — capacité', () => {
  it('ajoute un palier d’entrée de 1 à 3 sites à 2 400 $', () => {
    expect(priceAnnual(1).catalogExtendedAmountMinor).toBe('240000');
    expect(priceAnnual(3).catalogExtendedAmountMinor).toBe('240000');
    expect(priceAnnual(4).catalogExtendedAmountMinor).toBe('450000');
    expect(priceAnnual(200).catalogExtendedAmountMinor).toBe('2250000');
  });

  it('inclut 200 sites au forfait et calcule les sites additionnels', () => {
    expect(includedSiteLimit(annualTiers)).toBe(200n);
    expect(priceAnnual(250).catalogExtendedAmountMinor).toBe('2250000');
    expect(additionalSiteQuantity('200', annualTiers)).toBe(0n);
    expect(additionalSiteQuantity('250', annualTiers)).toBe(50n);
    // Grille v1 (sans palier ouvert) : aucun site additionnel possible.
    expect(
      additionalSiteQuantity('250', [
        { minimumQuantity: '1', maximumQuantity: '201' },
      ]),
    ).toBe(0n);
  });

  it('exige la ligne de sites additionnels exactement au-delà de 200', () => {
    const base = { annualSelected: true, annualTiers };
    expect(() =>
      assertAdditionalSites({
        ...base,
        activeSites: '250',
        additionalSelected: false,
        additionalQuantity: null,
      }),
    ).toThrow('ADDITIONAL_SITES_REQUIRED');
    expect(() =>
      assertAdditionalSites({
        ...base,
        activeSites: '150',
        additionalSelected: true,
        additionalQuantity: '0',
      }),
    ).toThrow('ADDITIONAL_SITES_NOT_APPLICABLE');
    expect(() =>
      assertAdditionalSites({
        ...base,
        activeSites: '250',
        additionalSelected: true,
        additionalQuantity: '40',
      }),
    ).toThrow('ADDITIONAL_SITES_QUANTITY_MISMATCH');
    expect(() =>
      assertAdditionalSites({
        ...base,
        activeSites: '250',
        additionalSelected: true,
        additionalQuantity: '50.000000',
      }),
    ).not.toThrow();
  });

  it('tarifie Sentinelle par site selon le volume (99, 79 et 59 $/mois)', () => {
    const price = (sites: number) =>
      new ProposalPricingEngine().calculate({
        currency: 'CAD',
        lines: [
          {
            code: 'CORO_SENTINELLE_SITE_ANNUAL',
            pricingModel: 'TIERED',
            tierMode: 'VOLUME',
            chargeType: 'RECURRING',
            billingPeriod: 'YEAR',
            metric: 'SITE',
            quantity: String(sites),
            tiers: sentinelleTiers,
          },
        ],
      } as never).lines[0].catalogExtendedAmountMinor;
    expect(price(10)).toBe(String(10 * 118800));
    expect(price(30)).toBe(String(30 * 94800));
    expect(price(60)).toBe(String(60 * 70800));
  });

  it('rend Sentinelle vendable avec sa mise en service et l’exclusivité avec Professional', () => {
    expect(
      validatePackagingSelection({
        familyCodes: ['PROFESSIONAL', 'SENTINELLE'],
        components: [
          { componentCode: 'CORO_PROFESSIONAL_ANNUAL', revenueCategory: 'SAAS' },
          {
            componentCode: 'CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED',
            revenueCategory: 'IMPLEMENTATION',
          },
          {
            componentCode: 'CORO_PROFESSIONAL_ADDITIONAL_SITE',
            revenueCategory: 'SAAS',
          },
          {
            componentCode: 'CORO_EXCLUSIVITY_ANNUAL',
            revenueCategory: 'OTHER_RECURRING',
          },
          {
            componentCode: 'CORO_SENTINELLE_SITE_ANNUAL',
            revenueCategory: 'SAAS',
          },
          {
            componentCode: 'CORO_SENTINELLE_ACTIVATION',
            revenueCategory: 'IMPLEMENTATION',
          },
        ],
      }).status,
    ).toBe('READY');
    expect(
      validatePackagingSelection({
        familyCodes: ['SENTINELLE'],
        components: [
          {
            componentCode: 'CORO_SENTINELLE_ACTIVATION',
            revenueCategory: 'IMPLEMENTATION',
          },
        ],
      }).blockers,
    ).toEqual(
      expect.arrayContaining([
        'MISSING_REQUIRED_COMPONENT:CORO_SENTINELLE_SITE_ANNUAL',
      ]),
    );
  });
});
