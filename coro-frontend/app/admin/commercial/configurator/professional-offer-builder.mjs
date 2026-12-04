export const PROFESSIONAL_COMPONENTS = Object.freeze({
  annual: "CORO_PROFESSIONAL_ANNUAL",
  standard: "CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD",
  advanced: "CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED",
  delivery: "DOCUMENT_COMPLIANCE_DELIVERY_HOUR",
  senior: "DOCUMENT_COMPLIANCE_SENIOR_REVIEW_HOUR",
  additionalSite: "CORO_PROFESSIONAL_ADDITIONAL_SITE",
  exclusivity: "CORO_EXCLUSIVITY_ANNUAL",
  sentinelle: "CORO_SENTINELLE_SITE_ANNUAL",
  sentinelleActivation: "CORO_SENTINELLE_ACTIVATION",
  sentinelleExtraKiosk: "CORO_SENTINELLE_ADDITIONAL_KIOSK",
  travelKm: "CORO_TRAVEL_KM",
  firmAnnual: "CORO_FIRM_ANNUAL",
  additionalMandate: "CORO_FIRM_ADDITIONAL_MANDATE",
});

/** Propriétaire : prix selon les sites ; firme-conseil : selon les mandats. */
export const CUSTOMER_TYPES = Object.freeze({
  OWNER: {
    family: "PROFESSIONAL",
    annual: PROFESSIONAL_COMPONENTS.annual,
    additional: PROFESSIONAL_COMPONENTS.additionalSite,
    driver: "ACTIVE_SITES",
  },
  FIRM: {
    family: "PROFESSIONAL_FIRM",
    annual: PROFESSIONAL_COMPONENTS.firmAnnual,
    additional: PROFESSIONAL_COMPONENTS.additionalMandate,
    driver: "ANNUAL_MANDATES",
  },
});

export const FOUNDER_DISCOUNT_MAX_PERCENT = 50;

/** Remise valide : entier de 1 à 50 (vide = aucune remise). */
export function validFounderPercent(value) {
  if (value === "" || value == null) return true;
  return (
    /^\d+$/.test(String(value)) &&
    Number(value) >= 1 &&
    Number(value) <= FOUNDER_DISCOUNT_MAX_PERCENT
  );
}

/**
 * Unités incluses au forfait : le palier ouvert commence juste après (200).
 * @param {Array<{code: string, tiers?: Array<{minimumQuantity: string, maximumQuantity?: string | null}>}>} catalog
 * @param {string} [annualCode]
 */
export function includedSiteLimit(catalog, annualCode) {
  const code = annualCode ?? PROFESSIONAL_COMPONENTS.annual;
  const annual = catalog.find((item) => item.code === code);
  const open = annual?.tiers?.find((tier) => tier.maximumQuantity == null);
  return open ? Number(open.minimumQuantity) - 1 : null;
}

/** Sites au-delà du forfait, facturés à l'unité (0 s'il n'y en a pas). */
/**
 * @param {Array<{code: string, tiers?: Array<{minimumQuantity: string, maximumQuantity?: string | null}>}>} catalog
 * @param {string} capacity
 * @param {string} [annualCode]
 */
export function additionalSites(catalog, capacity, annualCode) {
  const limit = includedSiteLimit(catalog, annualCode);
  const sites = Number(capacity);
  if (limit == null || !Number.isInteger(sites)) return 0;
  return Math.max(0, sites - limit);
}

export const hasComponent = (catalog, code) =>
  catalog.some((item) => item.code === code);

export function capacityBusinessBounds(tier) {
  const minimum = Number(tier.minimumQuantity);
  const maximum =
    tier.maximumQuantity == null ? null : Number(tier.maximumQuantity) - 1;
  return maximum == null ? `${minimum}+` : `${minimum}–${maximum}`;
}

export function professionalDraftFromScenario(scenario, catalog) {
  const lineByComponent = (code) =>
    scenario.lines.find(
      (line) =>
        line.priceComponentId ===
        catalog.find((item) => item.code === code)?.id,
    );
  const customerType = lineByComponent(PROFESSIONAL_COMPONENTS.firmAnnual)
    ? "FIRM"
    : "OWNER";
  const type = CUSTOMER_TYPES[customerType];
  const capacity =
    scenario.drivers.find((driver) => driver.code === type.driver)?.value ??
    lineByComponent(type.annual)?.quantity ??
    "";
  const founder = scenario.drivers.find(
    (driver) => driver.code === "FOUNDER_DISCOUNT_PERCENT",
  )?.value;
  return {
    customerType,
    capacity,
    founder: Boolean(founder),
    founderPercent: founder ? String(Number(founder)) : "15",
    implementation: lineByComponent(PROFESSIONAL_COMPONENTS.standard)
      ? "STANDARD"
      : "ADVANCED",
    deliveryHours:
      lineByComponent(PROFESSIONAL_COMPONENTS.delivery)?.quantity ?? "0",
    seniorHours:
      lineByComponent(PROFESSIONAL_COMPONENTS.senior)?.quantity ?? "0",
    exclusivity: Boolean(lineByComponent(PROFESSIONAL_COMPONENTS.exclusivity)),
    ...exclusivityScopeFromToken(
      lineByComponent(PROFESSIONAL_COMPONENTS.exclusivity)?.exclusivityToken,
    ),
    sentinelleSites: String(
      Number(lineByComponent(PROFESSIONAL_COMPONENTS.sentinelle)?.quantity ?? 0),
    ),
    sentinelleActivation: lineByComponent(PROFESSIONAL_COMPONENTS.sentinelle)
      ? Boolean(lineByComponent(PROFESSIONAL_COMPONENTS.sentinelleActivation))
      : true,
    sentinelleExtraKiosks: String(
      Number(
        lineByComponent(PROFESSIONAL_COMPONENTS.sentinelleExtraKiosk)
          ?.quantity ?? 0,
      ),
    ),
    travelKm: String(
      Number(lineByComponent(PROFESSIONAL_COMPONENTS.travelKm)?.quantity ?? 0),
    ),
  };
}

export function buildProfessionalDraftRequest({
  scenario,
  catalog,
  state,
  costAssumptionVersionId,
  valuationAssumptionVersionIds,
}) {
  const component = (code) => {
    const found = catalog.find((item) => item.code === code);
    if (!found) throw new Error(`CATALOG_COMPONENT_MISSING:${code}`);
    return found;
  };
  const existing = (code) =>
    scenario.lines.find(
      (line) =>
        line.priceComponentId ===
        catalog.find((item) => item.code === code)?.id,
    );
  const line = (code, quantity) => {
    const current = existing(code);
    return {
      priceComponentId: component(code).id,
      quantity,
      commercialQuantityBasis: "DECLARED",
      proposedUnitAmountCad: current?.proposedUnitAmountCad || undefined,
      justification: current?.justification || undefined,
      costEfforts: current?.costEfforts ?? [],
    };
  };
  const implementationCode =
    state.implementation === "STANDARD"
      ? PROFESSIONAL_COMPONENTS.standard
      : PROFESSIONAL_COMPONENTS.advanced;
  const type = CUSTOMER_TYPES[state.customerType ?? "OWNER"];
  const extraUnits = additionalSites(catalog, state.capacity, type.annual);
  // Sentinelle se vend au propriétaire (par site) ; pas dans l'offre firme.
  const sentinelleSites =
    state.customerType === "FIRM" ? 0 : Number(state.sentinelleSites ?? 0);
  const founderPercent =
    state.founder && validFounderPercent(state.founderPercent)
      ? Number(state.founderPercent)
      : 0;
  return {
    scenarioId: scenario.id,
    familyCodes:
      sentinelleSites > 0 ? [type.family, "SENTINELLE"] : [type.family],
    catalogLines: [
      line(type.annual, state.capacity),
      // Quantité recalculée par le serveur ; présente seulement au-delà
      // du forfait.
      ...(extraUnits > 0 ? [line(type.additional, String(extraUnits))] : []),
      line(implementationCode, "1"),
      ...(state.exclusivity
        ? [
            {
              ...line(PROFESSIONAL_COMPONENTS.exclusivity, "1"),
              // Prix et libellé calculés par le serveur selon la grille.
              proposedUnitAmountCad: undefined,
              justification: undefined,
              exclusivityScope: {
                domains: state.exclusivityDomains,
                territory: state.exclusivityTerritory,
                termYears: Number(state.exclusivityTermYears),
              },
            },
          ]
        : []),
      ...(sentinelleSites > 0
        ? [
            line(PROFESSIONAL_COMPONENTS.sentinelle, String(sentinelleSites)),
            ...(state.sentinelleActivation
              ? [
                  line(
                    PROFESSIONAL_COMPONENTS.sentinelleActivation,
                    String(sentinelleSites),
                  ),
                  // Bornes au-delà de la première de chaque site et
                  // déplacement, seulement si le catalogue les vend.
                  ...(Number(state.sentinelleExtraKiosks ?? 0) > 0 &&
                  catalog.some(
                    (item) =>
                      item.code === PROFESSIONAL_COMPONENTS.sentinelleExtraKiosk,
                  )
                    ? [
                        line(
                          PROFESSIONAL_COMPONENTS.sentinelleExtraKiosk,
                          String(Number(state.sentinelleExtraKiosks)),
                        ),
                      ]
                    : []),
                  ...(Number(state.travelKm ?? 0) > 0 &&
                  catalog.some(
                    (item) => item.code === PROFESSIONAL_COMPONENTS.travelKm,
                  )
                    ? [
                        line(
                          PROFESSIONAL_COMPONENTS.travelKm,
                          String(Number(state.travelKm)),
                        ),
                      ]
                    : []),
                ]
              : []),
          ]
        : []),
      ...(Number(state.deliveryHours) > 0
        ? [line(PROFESSIONAL_COMPONENTS.delivery, state.deliveryHours)]
        : []),
      ...(Number(state.seniorHours) > 0
        ? [line(PROFESSIONAL_COMPONENTS.senior, state.seniorHours)]
        : []),
    ],
    customLines: scenario.lines
      .filter((item) => item.source !== "CATALOG_COMPONENT")
      .map((item) => ({
        lineId: item.id,
        name: item.name,
        source: item.source,
        pricingModel: item.pricingModel,
        chargeType: item.chargeType,
        revenueCategory: item.revenueCategory,
        billingPeriod: item.billingPeriod || undefined,
        metric: item.metric || undefined,
        quantity: item.quantity || undefined,
        commercialQuantityBasis: item.commercialQuantityBasis || undefined,
        unitAmountCad: item.proposedUnitAmountCad,
        justification: item.justification,
        costEfforts: item.costEfforts,
      })),
    driverValues: [
      { driverCode: type.driver, value: state.capacity },
      ...(founderPercent > 0
        ? [
            {
              driverCode: "FOUNDER_DISCOUNT_PERCENT",
              value: String(founderPercent),
              justification: "Tarif client fondateur",
            },
          ]
        : []),
    ],
    costAssumptionVersionId: costAssumptionVersionId || undefined,
    valuationAssumptionVersionIds: valuationAssumptionVersionIds?.length
      ? valuationAssumptionVersionIds
      : undefined,
  };
}

/** Portée par défaut : sécurité — immobilier commercial, Québec, 3 ans. */
export function exclusivityScopeFromToken(token) {
  const [version, domains, territory, years] = (token ?? "").split("|");
  if (version !== "v1" || !domains)
    return {
      exclusivityDomains: ["SEC_COM"],
      exclusivityTerritory: "QC",
      exclusivityTermYears: "3",
    };
  return {
    exclusivityDomains: domains.split("+"),
    exclusivityTerritory: territory,
    exclusivityTermYears: years,
  };
}

/** Estimation affichée ; le serveur recalcule toujours le prix. */
export function exclusivityEstimateCad(grid, state) {
  if (!grid) return null;
  const term = grid.terms.find(
    (item) => item.years === Number(state.exclusivityTermYears),
  );
  const domains = grid.domains.filter((domain) =>
    state.exclusivityDomains.includes(domain.code),
  );
  if (!term || !domains.length) return null;
  const base = domains.reduce(
    (sum, domain) => sum + (domain.annualCad[state.exclusivityTerritory] ?? 0),
    0,
  );
  return Math.floor((base * term.factorPercent) / 100);
}
