import { createHash } from 'crypto';

export const PROFESSIONAL_DIRECT_V1 = Object.freeze({
  code: 'professional-direct',
  version: 'v1',
  labelFr: 'CORO Professional — DIRECT — CAD',
  labelEn: 'CORO Professional — DIRECT — CAD',
  priceBook: Object.freeze({
    code: 'CORO_PROFESSIONAL_DIRECT_CAD',
    name: 'CORO Professional — DIRECT — CAD',
    audience: 'DIRECT' as const,
    currency: 'CAD',
  }),
  components: Object.freeze([
    Object.freeze({
      code: 'CORO_PROFESSIONAL_ANNUAL',
      nameFr: 'CORO Professional',
      nameEn: 'CORO Professional',
      pricingModel: 'CAPACITY_BAND' as const,
      chargeType: 'RECURRING' as const,
      revenueCategory: 'SAAS' as const,
      billingPeriod: 'YEAR' as const,
      metric: 'SITE' as const,
      displayOrder: 10,
      tiers: Object.freeze([
        [1, 11, 450000],
        [11, 31, 750000],
        [31, 46, 950000],
        [46, 61, 1150000],
        [61, 76, 1350000],
        [76, 101, 1550000],
        [101, 126, 1750000],
        [126, 151, 1900000],
        [151, 176, 2100000],
        [176, 201, 2250000],
      ] as const),
    }),
    Object.freeze({
      code: 'CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD',
      nameFr: 'Implantation Standard',
      nameEn: 'Standard Implementation',
      pricingModel: 'FLAT' as const,
      chargeType: 'ONE_TIME' as const,
      revenueCategory: 'IMPLEMENTATION' as const,
      metric: 'FIXED' as const,
      amountMinor: '250000',
      displayOrder: 20,
    }),
    Object.freeze({
      code: 'CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED',
      nameFr: 'Implantation avancée',
      nameEn: 'Advanced Implementation',
      pricingModel: 'FLAT' as const,
      chargeType: 'ONE_TIME' as const,
      revenueCategory: 'IMPLEMENTATION' as const,
      metric: 'FIXED' as const,
      amountMinor: '500000',
      displayOrder: 30,
    }),
    Object.freeze({
      code: 'DOCUMENT_COMPLIANCE_DELIVERY_HOUR',
      nameFr: 'Service professionnel Delivery',
      nameEn: 'Delivery Professional Service',
      pricingModel: 'PER_UNIT' as const,
      chargeType: 'ONE_TIME' as const,
      revenueCategory: 'PROFESSIONAL_SERVICE' as const,
      metric: 'HOUR' as const,
      amountMinor: '17500',
      displayOrder: 40,
    }),
    Object.freeze({
      code: 'DOCUMENT_COMPLIANCE_SENIOR_REVIEW_HOUR',
      nameFr: 'Service professionnel senior / technique',
      nameEn: 'Senior / Technical Professional Service',
      pricingModel: 'PER_UNIT' as const,
      chargeType: 'ONE_TIME' as const,
      revenueCategory: 'PROFESSIONAL_SERVICE' as const,
      metric: 'HOUR' as const,
      amountMinor: '22500',
      displayOrder: 50,
    }),
  ]),
  cost: Object.freeze({
    code: 'CORO_PROFESSIONAL_DIRECT_COST',
    name: 'CORO Professional — DIRECT — coûts',
    currency: 'CAD',
    methodologyCode: 'direct-cost',
    methodologyVersion: 'v2',
    values: Object.freeze([
      Object.freeze({
        assumptionCode: 'LOADED_DIRECT_DELIVERY_COST',
        assumptionVersion: 'v1',
        scopeKey: 'ROLE:DELIVERY_PROFESSIONAL',
        valueType: 'MONEY' as const,
        moneyMinorValue: '5000',
        currency: 'CAD',
        unit: 'minor/hour',
      }),
      Object.freeze({
        assumptionCode: 'LOADED_DIRECT_DELIVERY_COST',
        assumptionVersion: 'v1',
        scopeKey: 'ROLE:SENIOR_REVIEWER',
        valueType: 'MONEY' as const,
        moneyMinorValue: '7000',
        currency: 'CAD',
        unit: 'minor/hour',
      }),
      Object.freeze({
        assumptionCode: 'STANDARD_DELIVERY_EFFORT',
        assumptionVersion: 'v1',
        scopeKey: 'COMPONENT:CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD',
        valueType: 'DECIMAL' as const,
        decimalValue: '16',
        unit: 'hour',
      }),
      Object.freeze({
        assumptionCode: 'STANDARD_DELIVERY_EFFORT',
        assumptionVersion: 'v1',
        scopeKey: 'COMPONENT:CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED',
        valueType: 'DECIMAL' as const,
        decimalValue: '24',
        unit: 'hour',
      }),
      Object.freeze({
        assumptionCode: 'STANDARD_SENIOR_REVIEW_EFFORT',
        assumptionVersion: 'v1',
        scopeKey: 'COMPONENT:CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED',
        valueType: 'DECIMAL' as const,
        decimalValue: '4',
        unit: 'hour',
      }),
    ]),
  }),
  policies: Object.freeze({
    valueAnalysis: false,
    partner: false,
    sentinelle: false,
    population: false,
    incidentOps: false,
    standardAbove200: false,
    exactlyOneImplementation: true,
  }),
});

// v2 (novembre 2026) : palier d'entrée 1 à 3 sites, sites additionnels
// au-delà de 200, exclusivité optionnelle et CORO Sentinelle par site.
// Mêmes coûts directs que la v1 ; la publication remplace la version
// tarifaire active de la v1.
export const PROFESSIONAL_DIRECT_V2 = Object.freeze({
  code: 'professional-direct',
  version: 'v2',
  labelFr: 'CORO Professional — DIRECT — CAD',
  labelEn: 'CORO Professional — DIRECT — CAD',
  priceBook: PROFESSIONAL_DIRECT_V1.priceBook,
  components: Object.freeze([
    Object.freeze({
      ...PROFESSIONAL_DIRECT_V1.components[0],
      tiers: Object.freeze([
        [1, 4, 240000],
        [4, 11, 450000],
        [11, 31, 750000],
        [31, 46, 950000],
        [46, 61, 1150000],
        [61, 76, 1350000],
        [76, 101, 1550000],
        [101, 126, 1750000],
        [126, 151, 1900000],
        [151, 176, 2100000],
        [176, 201, 2250000],
        // Au-delà de 200 sites : le forfait 200 sites, plus chaque site
        // additionnel (CORO_PROFESSIONAL_ADDITIONAL_SITE).
        [201, null, 2250000],
      ] as const),
    }),
    Object.freeze({
      code: 'CORO_PROFESSIONAL_ADDITIONAL_SITE',
      nameFr: 'Site additionnel au-delà de 200',
      nameEn: 'Additional site beyond 200',
      pricingModel: 'PER_SITE' as const,
      chargeType: 'RECURRING' as const,
      revenueCategory: 'SAAS' as const,
      billingPeriod: 'YEAR' as const,
      metric: 'SITE' as const,
      amountMinor: '10000',
      displayOrder: 15,
    }),
    ...PROFESSIONAL_DIRECT_V1.components.slice(1),
    Object.freeze({
      code: 'CORO_EXCLUSIVITY_ANNUAL',
      nameFr: 'Exclusivité sectorielle et territoriale',
      nameEn: 'Sector and territory exclusivity',
      pricingModel: 'FLAT' as const,
      chargeType: 'RECURRING' as const,
      revenueCategory: 'OTHER_RECURRING' as const,
      billingPeriod: 'YEAR' as const,
      metric: 'FIXED' as const,
      amountMinor: '5000000',
      displayOrder: 60,
    }),
    Object.freeze({
      code: 'CORO_SENTINELLE_SITE_ANNUAL',
      capabilityCode: 'SENTINELLE' as const,
      nameFr: 'CORO Sentinelle — par site',
      nameEn: 'CORO Sentinelle — per site',
      pricingModel: 'TIERED' as const,
      tierMode: 'VOLUME' as const,
      chargeType: 'RECURRING' as const,
      revenueCategory: 'SAAS' as const,
      billingPeriod: 'YEAR' as const,
      metric: 'SITE' as const,
      displayOrder: 70,
      // 99 $, 79 $ et 59 $ par site et par mois, facturés à l'année.
      tiers: Object.freeze([
        [1, 11, 118800],
        [11, 51, 94800],
        [51, null, 70800],
      ] as const),
    }),
    Object.freeze({
      code: 'CORO_SENTINELLE_ACTIVATION',
      capabilityCode: 'SENTINELLE' as const,
      nameFr: 'Mise en service Sentinelle — par site',
      nameEn: 'Sentinelle activation — per site',
      pricingModel: 'PER_SITE' as const,
      chargeType: 'ONE_TIME' as const,
      revenueCategory: 'IMPLEMENTATION' as const,
      metric: 'SITE' as const,
      amountMinor: '40000',
      displayOrder: 80,
    }),
  ]),
  cost: PROFESSIONAL_DIRECT_V1.cost,
  policies: Object.freeze({
    ...PROFESSIONAL_DIRECT_V1.policies,
    sentinelle: true,
    standardAbove200: true,
    exclusivity: true,
  }),
});

// v3 (décembre 2026) : tranches resserrées (11-20 et 21-30), hausse
// progressive des grands portefeuilles, site additionnel à 150 $ et grille
// firmes-conseils selon le nombre de mandats créés dans l'année. Les autres
// composants (implantation, services, exclusivité, Sentinelle) sont repris
// tels quels de la v2.
export const PROFESSIONAL_DIRECT_V3 = Object.freeze({
  code: 'professional-direct',
  version: 'v3',
  labelFr: 'CORO Professional — DIRECT — CAD',
  labelEn: 'CORO Professional — DIRECT — CAD',
  priceBook: PROFESSIONAL_DIRECT_V1.priceBook,
  components: Object.freeze([
    Object.freeze({
      ...PROFESSIONAL_DIRECT_V1.components[0],
      tiers: Object.freeze([
        [1, 4, 240000],
        [4, 11, 450000],
        [11, 21, 650000],
        [21, 31, 800000],
        [31, 46, 1100000],
        [46, 61, 1400000],
        [61, 76, 1650000],
        [76, 101, 2050000],
        [101, 126, 2400000],
        [126, 151, 2700000],
        [151, 176, 3000000],
        [176, 201, 3300000],
        // Au-delà de 200 sites : le forfait 200 sites, plus chaque site
        // additionnel (CORO_PROFESSIONAL_ADDITIONAL_SITE).
        [201, null, 3300000],
      ] as const),
    }),
    Object.freeze({
      ...PROFESSIONAL_DIRECT_V2.components[1],
      amountMinor: '15000',
    }),
    Object.freeze({
      code: 'CORO_FIRM_ANNUAL',
      nameFr: 'CORO Professional — Firme-conseil',
      nameEn: 'CORO Professional — Consulting firm',
      pricingModel: 'CAPACITY_BAND' as const,
      chargeType: 'RECURRING' as const,
      revenueCategory: 'SAAS' as const,
      billingPeriod: 'YEAR' as const,
      metric: 'MANDATE' as const,
      displayOrder: 12,
      // Selon le nombre de mandats (projets) créés dans l'année.
      tiers: Object.freeze([
        [1, 51, 950000],
        [51, 101, 1600000],
        [101, 201, 2500000],
        // Au-delà de 200 mandats : le forfait 200 mandats, plus chaque
        // mandat additionnel (CORO_FIRM_ADDITIONAL_MANDATE).
        [201, null, 2500000],
      ] as const),
    }),
    Object.freeze({
      code: 'CORO_FIRM_ADDITIONAL_MANDATE',
      nameFr: 'Mandat additionnel au-delà de 200',
      nameEn: 'Additional mandate beyond 200',
      pricingModel: 'PER_MANDATE' as const,
      chargeType: 'RECURRING' as const,
      revenueCategory: 'SAAS' as const,
      billingPeriod: 'YEAR' as const,
      metric: 'MANDATE' as const,
      amountMinor: '12500',
      displayOrder: 16,
    }),
    ...PROFESSIONAL_DIRECT_V2.components.slice(2),
  ]),
  cost: PROFESSIONAL_DIRECT_V1.cost,
  policies: Object.freeze({
    ...PROFESSIONAL_DIRECT_V2.policies,
    firm: true,
  }),
});

// v4 (décembre 2026) : tranche firmes-conseils 101 à 200 mandats portée à
// 29 500 $ (prix de base pour toutes les firmes ; la remise « client
// fondateur » s'applique ensuite). Tous les autres composants sont repris
// tels quels de la v3.
export const PROFESSIONAL_DIRECT_V4 = Object.freeze({
  ...PROFESSIONAL_DIRECT_V3,
  version: 'v4',
  components: Object.freeze(
    PROFESSIONAL_DIRECT_V3.components.map((component) =>
      component.code === 'CORO_FIRM_ANNUAL'
        ? Object.freeze({
            ...component,
            tiers: Object.freeze([
              [1, 51, 950000],
              [51, 101, 1600000],
              [101, 201, 2950000],
              // Au-delà de 200 mandats : le forfait 200 mandats, plus chaque
              // mandat additionnel (CORO_FIRM_ADDITIONAL_MANDATE).
              [201, null, 2950000],
            ] as const),
          })
        : component,
    ),
  ),
});

// v5 (décembre 2026) : Sentinelle au prix public (99 / 79 / 59 $ par site et
// par mois + 20 %, arrondis : 119 / 95 / 71 $ ; les 99 / 79 / 59 $ deviennent
// le prix partenaire revendeur), implantation standard à 3 000 $ (16 h),
// borne Sentinelle additionnelle à 250 $ et déplacement à 0,73 $/km
// (barème ARC 2026). Tous les autres composants sont repris de la v4.
const V5_SENTINELLE_TIERS = Object.freeze([
  [1, 11, 142800],
  [11, 51, 114000],
  [51, null, 85200],
] as const);
export const PROFESSIONAL_DIRECT_V5 = Object.freeze({
  ...PROFESSIONAL_DIRECT_V4,
  version: 'v5',
  components: Object.freeze([
    ...PROFESSIONAL_DIRECT_V4.components.map((component) =>
      component.code === 'CORO_SENTINELLE_SITE_ANNUAL'
        ? Object.freeze({ ...component, tiers: V5_SENTINELLE_TIERS })
        : component.code === 'CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD'
          ? Object.freeze({ ...component, amountMinor: '300000' })
          : component,
    ),
    Object.freeze({
      code: 'CORO_SENTINELLE_ADDITIONAL_KIOSK',
      capabilityCode: 'SENTINELLE' as const,
      nameFr: 'Borne Sentinelle additionnelle — installation',
      nameEn: 'Additional Sentinelle kiosk — installation',
      // Quantité estimée à l'offre, facturée selon le réel.
      pricingModel: 'USAGE' as const,
      chargeType: 'ONE_TIME' as const,
      revenueCategory: 'IMPLEMENTATION' as const,
      metric: 'USAGE_UNIT' as const,
      amountMinor: '25000',
      displayOrder: 85,
    }),
    Object.freeze({
      code: 'CORO_TRAVEL_KM',
      capabilityCode: 'SENTINELLE' as const,
      nameFr: 'Frais de déplacement — par kilomètre',
      nameEn: 'Travel expenses — per kilometre',
      // Quantité estimée à l'offre, facturée selon le réel.
      pricingModel: 'USAGE' as const,
      chargeType: 'ONE_TIME' as const,
      revenueCategory: 'OTHER_ONE_TIME' as const,
      metric: 'USAGE_UNIT' as const,
      amountMinor: '73',
      displayOrder: 90,
    }),
  ]),
});

export const COMMERCIAL_CONFIGURATION_DEFINITIONS = Object.freeze([
  PROFESSIONAL_DIRECT_V5,
]);
export const CURRENT_PROFESSIONAL_DIRECT = PROFESSIONAL_DIRECT_V5;
export type CommercialConfigurationDefinition =
  (typeof COMMERCIAL_CONFIGURATION_DEFINITIONS)[number];
export type CommercialConfigurationComponent =
  CommercialConfigurationDefinition['components'][number];
export const stableHash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const definitionFingerprint = (
  definition: { code: string } = CURRENT_PROFESSIONAL_DIRECT,
) => stableHash(definition);
