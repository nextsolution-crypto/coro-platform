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
});

/** Sites inclus au forfait : le palier ouvert commence juste après (200). */
export function includedSiteLimit(catalog) {
  const annual = catalog.find(
    (item) => item.code === PROFESSIONAL_COMPONENTS.annual,
  );
  const open = annual?.tiers?.find((tier) => tier.maximumQuantity == null);
  return open ? Number(open.minimumQuantity) - 1 : null;
}

/** Sites au-delà du forfait, facturés à l'unité (0 s'il n'y en a pas). */
export function additionalSites(catalog, capacity) {
  const limit = includedSiteLimit(catalog);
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
  const activeSites =
    scenario.drivers.find((driver) => driver.code === "ACTIVE_SITES")?.value ??
    lineByComponent(PROFESSIONAL_COMPONENTS.annual)?.quantity ??
    "";
  return {
    capacity: activeSites,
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
  const extraSites = additionalSites(catalog, state.capacity);
  const sentinelleSites = Number(state.sentinelleSites ?? 0);
  return {
    scenarioId: scenario.id,
    familyCodes:
      sentinelleSites > 0 ? ["PROFESSIONAL", "SENTINELLE"] : ["PROFESSIONAL"],
    catalogLines: [
      line(PROFESSIONAL_COMPONENTS.annual, state.capacity),
      // Quantité recalculée par le serveur ; présente seulement au-delà
      // du forfait.
      ...(extraSites > 0
        ? [line(PROFESSIONAL_COMPONENTS.additionalSite, String(extraSites))]
        : []),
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
    driverValues: [{ driverCode: "ACTIVE_SITES", value: state.capacity }],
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
