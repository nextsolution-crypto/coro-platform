/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

(async () => {
  const contract = await import("./configurator-contract.mjs");
  const { applyFamilySelection } =
    await import("./scenario-family-selection.mjs");
  const {
    PROFESSIONAL_COMPONENTS,
    validFounderPercent,
    buildProfessionalDraftRequest,
    capacityBusinessBounds,
    professionalDraftFromScenario,
  } = await import("./professional-offer-builder.mjs");
  const page = fs.readFileSync(path.join(__dirname, "page.tsx"), "utf8");
  const layout = fs.readFileSync(
    path.join(__dirname, "../../../../components/layout/AppLayout.tsx"),
    "utf8",
  );
  const legacy = fs.readFileSync(
    path.join(__dirname, "../simulator/page.tsx"),
    "utf8",
  );
  const guided = [
    "GuidedWorkspace.tsx",
    "ScenarioEditor.tsx",
    "ScenarioSidebar.tsx",
    "ScenarioResults.tsx",
    "ScenarioComparison.tsx",
    "CustomerSafeReview.tsx",
    "ProfessionalOfferBuilder.tsx",
    "ScenarioCreationDialog.tsx",
  ]
    .map((file) => fs.readFileSync(path.join(__dirname, file), "utf8"))
    .join("\n");
  const customerReview = fs.readFileSync(
    path.join(__dirname, "CustomerSafeReview.tsx"),
    "utf8",
  );
  const scenarioEditor = fs.readFileSync(
    path.join(__dirname, "ScenarioEditor.tsx"),
    "utf8",
  );
  const guidedWorkspace = fs.readFileSync(
    path.join(__dirname, "GuidedWorkspace.tsx"),
    "utf8",
  );
  const scenarioCreationDialog = fs.readFileSync(
    path.join(__dirname, "ScenarioCreationDialog.tsx"),
    "utf8",
  );
  const professionalBuilder = fs.readFileSync(
    path.join(__dirname, "ProfessionalOfferBuilder.tsx"),
    "utf8",
  );
  const scenarioResults = fs.readFileSync(
    path.join(__dirname, "ScenarioResults.tsx"),
    "utf8",
  );
  const professionalCatalog = Object.values(PROFESSIONAL_COMPONENTS).map(
    (code) => ({ id: `id-${code}`, code }),
  );
  const professionalScenario = {
    id: "scenario-professional",
    lines: [
      {
        id: "annual",
        source: "CATALOG_COMPONENT",
        priceComponentId: `id-${PROFESSIONAL_COMPONENTS.annual}`,
        quantity: "125",
        costEfforts: [],
      },
      {
        id: "advanced",
        source: "CATALOG_COMPONENT",
        priceComponentId: `id-${PROFESSIONAL_COMPONENTS.advanced}`,
        quantity: "1",
        costEfforts: [],
      },
      {
        id: "delivery",
        source: "CATALOG_COMPONENT",
        priceComponentId: `id-${PROFESSIONAL_COMPONENTS.delivery}`,
        quantity: "10",
        costEfforts: [],
      },
      {
        id: "senior",
        source: "CATALOG_COMPONENT",
        priceComponentId: `id-${PROFESSIONAL_COMPONENTS.senior}`,
        quantity: "3",
        costEfforts: [],
      },
    ],
    drivers: [{ code: "ACTIVE_SITES", value: "125" }],
  };
  assert.deepEqual(
    professionalDraftFromScenario(professionalScenario, professionalCatalog),
    {
      customerType: "OWNER",
      founder: false,
      founderPercent: "15",
      capacity: "125",
      implementation: "ADVANCED",
      deliveryHours: "10",
      seniorHours: "3",
      exclusivity: false,
      sentinelleSites: "0",
      sentinelleActivation: true,
      sentinelleExtraKiosks: "0",
      travelKm: "0",
      exclusivityDomains: ["SEC_COM"],
      exclusivityTerritory: "QC",
      exclusivityTermYears: "3",
    },
  );
  // Grille v2 : 200 sites inclus, sites additionnels, exclusivité et
  // Sentinelle par site.
  const v2Catalog = professionalCatalog.map((item) =>
    item.code === PROFESSIONAL_COMPONENTS.annual
      ? {
          ...item,
          tiers: [
            { minimumQuantity: "176", maximumQuantity: "201" },
            { minimumQuantity: "201", maximumQuantity: null },
          ],
        }
      : item,
  );
  const gardaLikeRequest = buildProfessionalDraftRequest({
    scenario: professionalScenario,
    catalog: v2Catalog,
    state: {
      capacity: "250",
      implementation: "ADVANCED",
      deliveryHours: "0",
      seniorHours: "0",
      exclusivity: true,
      sentinelleSites: "30",
      sentinelleActivation: true,
      exclusivityDomains: ["SEC_COM", "RES"],
      exclusivityTerritory: "QC",
      exclusivityTermYears: "1",
    },
  });
  assert.deepEqual(
    gardaLikeRequest.catalogLines.find(
      (line) => line.priceComponentId === `id-${PROFESSIONAL_COMPONENTS.exclusivity}`,
    ).exclusivityScope,
    { domains: ["SEC_COM", "RES"], territory: "QC", termYears: 1 },
  );
  assert.deepEqual(gardaLikeRequest.familyCodes, ["PROFESSIONAL", "SENTINELLE"]);
  assert.deepEqual(
    gardaLikeRequest.catalogLines.map((line) => [
      line.priceComponentId.replace("id-", ""),
      line.quantity,
    ]),
    [
      [PROFESSIONAL_COMPONENTS.annual, "250"],
      [PROFESSIONAL_COMPONENTS.additionalSite, "50"],
      [PROFESSIONAL_COMPONENTS.advanced, "1"],
      [PROFESSIONAL_COMPONENTS.exclusivity, "1"],
      [PROFESSIONAL_COMPONENTS.sentinelle, "30"],
      [PROFESSIONAL_COMPONENTS.sentinelleActivation, "30"],
    ],
  );
  // Grille v5 : bornes additionnelles et déplacement avec la mise en service.
  const kioskRequest = buildProfessionalDraftRequest({
    scenario: professionalScenario,
    catalog: v2Catalog,
    state: {
      capacity: "250",
      implementation: "STANDARD",
      deliveryHours: "0",
      seniorHours: "0",
      exclusivity: false,
      sentinelleSites: "30",
      sentinelleActivation: true,
      sentinelleExtraKiosks: "12",
      travelKm: "180",
    },
  });
  assert.deepEqual(
    kioskRequest.catalogLines
      .map((line) => [line.priceComponentId.replace("id-", ""), line.quantity])
      .slice(-4),
    [
      [PROFESSIONAL_COMPONENTS.sentinelle, "30"],
      [PROFESSIONAL_COMPONENTS.sentinelleActivation, "30"],
      [PROFESSIONAL_COMPONENTS.sentinelleExtraKiosk, "12"],
      [PROFESSIONAL_COMPONENTS.travelKm, "180"],
    ],
  );
  const professionalRequest = buildProfessionalDraftRequest({
    scenario: professionalScenario,
    catalog: professionalCatalog,
    state: {
      capacity: "150",
      implementation: "STANDARD",
      deliveryHours: "15",
      seniorHours: "3",
    },
  });
  assert.deepEqual(professionalRequest.familyCodes, ["PROFESSIONAL"]);
  // Firme-conseil : forfait selon les mandats, sans Sentinelle, remise
  // client fondateur transmise comme driver.
  const firmCatalog = [
    ...professionalCatalog.filter(
      (item) => item.code !== PROFESSIONAL_COMPONENTS.firmAnnual,
    ),
    {
      id: `id-${PROFESSIONAL_COMPONENTS.firmAnnual}`,
      code: PROFESSIONAL_COMPONENTS.firmAnnual,
      tiers: [
        { minimumQuantity: "101", maximumQuantity: "201" },
        { minimumQuantity: "201", maximumQuantity: null },
      ],
    },
  ];
  const firmRequest = buildProfessionalDraftRequest({
    scenario: professionalScenario,
    catalog: firmCatalog,
    state: {
      customerType: "FIRM",
      founder: true,
      founderPercent: "20",
      capacity: "230",
      implementation: "STANDARD",
      deliveryHours: "0",
      seniorHours: "0",
      sentinelleSites: "12",
      exclusivity: false,
    },
  });
  assert.deepEqual(firmRequest.familyCodes, ["PROFESSIONAL_FIRM"]);
  assert.deepEqual(
    firmRequest.catalogLines.map((line) => [
      line.priceComponentId.replace("id-", ""),
      line.quantity,
    ]),
    [
      [PROFESSIONAL_COMPONENTS.firmAnnual, "230"],
      [PROFESSIONAL_COMPONENTS.additionalMandate, "30"],
      [PROFESSIONAL_COMPONENTS.standard, "1"],
    ],
  );
  assert.deepEqual(firmRequest.driverValues, [
    { driverCode: "ANNUAL_MANDATES", value: "230" },
    {
      driverCode: "FOUNDER_DISCOUNT_PERCENT",
      value: "20",
      justification: "Tarif client fondateur",
    },
  ]);
  assert.equal(validFounderPercent("51"), false);
  assert.equal(validFounderPercent("15"), true);
  assert.deepEqual(professionalRequest.driverValues, [
    { driverCode: "ACTIVE_SITES", value: "150" },
  ]);
  assert.deepEqual(
    professionalRequest.catalogLines.map((line) => line.quantity),
    ["150", "1", "15", "3"],
  );
  assert.equal(
    professionalRequest.catalogLines.every(
      (line) => line.commercialQuantityBasis === "DECLARED",
    ),
    true,
  );
  assert.equal("catalogAmountCad" in professionalRequest, false);
  assert.equal("price" in professionalRequest, false);
  const noServicesRequest = buildProfessionalDraftRequest({
    scenario: professionalScenario,
    catalog: professionalCatalog,
    state: {
      capacity: "125",
      implementation: "ADVANCED",
      deliveryHours: "0",
      seniorHours: "0",
    },
  });
  assert.equal(noServicesRequest.catalogLines.length, 2);
  assert.equal(
    capacityBusinessBounds({ minimumQuantity: "101", maximumQuantity: "126" }),
    "101–125",
  );
  assert.equal(
    contract.CONFIGURATOR_API_BASE,
    "/admin/v1/commercial/simulator/configurator",
  );
  assert.equal(contract.COMMERCIAL_FAMILY_CODES.length, 9);
  const professionalSelected = applyFamilySelection([], "PROFESSIONAL", true);
  assert.deepEqual(professionalSelected, ["PROFESSIONAL"]);
  assert.equal(professionalSelected.includes("PROFESSIONAL"), true);
  assert.deepEqual(
    applyFamilySelection(professionalSelected, "PROFESSIONAL", true),
    ["PROFESSIONAL"],
  );
  assert.deepEqual(
    applyFamilySelection(professionalSelected, "PROFESSIONAL_SERVICES", true),
    ["PROFESSIONAL", "PROFESSIONAL_SERVICES"],
  );
  assert.deepEqual(
    applyFamilySelection(
      ["PROFESSIONAL", "PROFESSIONAL_SERVICES"],
      "PROFESSIONAL",
      false,
    ),
    ["PROFESSIONAL_SERVICES"],
  );
  assert.match(guided, /CAPACITY_BAND/);
  assert.match(guided, /Prix total pour la tranche de capacité déclarée/);
  assert.deepEqual(contract.GUIDED_SCENARIO_ACTIONS, [
    "create",
    "edit",
    "duplicate",
    "archive",
    "select",
    "calculate",
  ]);
  assert.match(page, /"organizations"/);
  assert.match(page, /"prospects"/);
  assert.match(page, /targets\/\$\{resource\}/);
  assert.match(page, /price-books/);
  assert.match(page, /api\.post\(`\$\{CONFIGURATOR_API_BASE\}\/workspaces`/);
  assert.doesNotMatch(
    page,
    /placeholder=["'](?:Target|PriceBookVersion).*UUID/i,
  );
  assert.doesNotMatch(page, /<textarea[^>]+JSON/i);
  assert.doesNotMatch(page, /revenueCategory/);
  assert.match(page, /availability === "FUTURE"/);
  assert.match(layout, /Préparer une offre/);
  assert.match(layout, /\/admin\/commercial\/journey/);
  assert.match(legacy, /workspace/);
  assert.match(page, /GuidedWorkspace/);
  assert.doesNotMatch(guidedWorkspace, /window\.prompt/);
  assert.match(guidedWorkspace, /ScenarioCreationDialog/);
  assert.match(guidedWorkspace, /setScenarioDialogOpen\(true\)/);
  assert.match(
    guidedWorkspace,
    /if \(busy\) return "Une cr.+ation est d.+j.+ en cours\."/,
  );
  assert.match(guidedWorkspace, /await reload\(response\.data\.id\)/);
  assert.match(guidedWorkspace, /Le sc.+nario n.+a pas pu .+tre cr.+/);
  assert.match(scenarioCreationDialog, /role="dialog"/);
  assert.match(scenarioCreationDialog, /aria-modal="true"/);
  assert.match(scenarioCreationDialog, /Nom du sc.+nario/);
  assert.match(scenarioCreationDialog, /Le nom du sc.+nario est requis/);
  assert.match(scenarioCreationDialog, /MAX_SCENARIO_NAME_LENGTH = 255/);
  assert.match(scenarioCreationDialog, /event\.key === "Escape" && !busy/);
  assert.match(scenarioCreationDialog, /event\.key !== "Tab"/);
  assert.match(scenarioCreationDialog, /previouslyFocused\?\.focus\(\)/);
  assert.match(scenarioCreationDialog, /if \(busy\) return/);
  assert.match(scenarioCreationDialog, /type="submit"/);
  assert.match(scenarioCreationDialog, /disabled=\{busy\}/);
  assert.match(page, /Configurateur d’offres/);
  assert.match(page, /Simulateur avancé \/ historique/);
  assert.match(guidedWorkspace, /Configuration guidée/);
  assert.match(
    guidedWorkspace,
    /\(!professionalScenario \|\| technicalMode\) && \(\s*<ScenarioResults/,
  );
  assert.match(scenarioResults, /Résultats du calcul/);
  assert.match(professionalBuilder, /Dernier calcul officiel/);
  assert.match(
    professionalBuilder,
    /Valeurs enregistrées issues du dernier Run officiel/,
  );
  assert.match(professionalBuilder, /À recalculer/);
  assert.match(professionalBuilder, /À jour/);
  assert.match(professionalBuilder, /Coûts directs connus · interne/);
  assert.match(professionalBuilder, /Diagnostics techniques/);
  assert.match(professionalBuilder, /warningCodes\.join/);
  assert.doesNotMatch(professionalBuilder, /Résultats du calcul/);
  assert.doesNotMatch(professionalBuilder, /Analyse de valeur/);
  assert.doesNotMatch(professionalBuilder, /Contribution\s*Unavailable/);
  assert.match(guided, /Enregistrer la configuration/);
  assert.match(guided, /Recalculate/);
  assert.match(guided, /Contribution/);
  assert.match(guided, /knownModeledDirectCostCad/);
  assert.match(guided, /Coût SaaS récurrent : non configuré/);
  assert.match(guided, /nextAssumptions\.cost\.length === 1/);
  assert.match(guided, /costAssumptionVersionId/);
  assert.match(guided, /duplicate/);
  assert.match(guided, /archive/);
  assert.match(guided, /lockVersion/);
  assert.match(guided, /Le catalogue doit être\s+complété/);
  assert.match(guided, /component\.packaging/);
  assert.match(guided, /Composition incomplète/);
  assert.match(guided, /scenario\.packaging\.status/);
  assert.match(guided, /Comparaison des sc/);
  assert.match(
    guided,
    /CUSTOMER_PREVIEW_RECALCULATION_REQUIRED|customer-preview/,
  );
  assert.match(guided, /runs\/\$\{scenario\.latestResult\.id\}\/convert/);
  assert.match(guided, /Créer la proposition gouvernée/);
  assert.match(guided, /crée explicitement un brouillon de\s+proposition/);
  assert.match(
    guided,
    /\{preview && \([\s\S]*?<CustomerSafeReview[\s\S]*?\)\}\s*<section[\s\S]*?Créer la proposition gouvernée/,
  );
  assert.match(guided, /async function createProposal\(\)/);
  assert.match(guided, /let customerPreview = preview/);
  assert.match(
    guided,
    /Proposition \$\{result\.reference\} prête en brouillon/,
  );
  assert.match(guided, /!scenario\.selected/);
  assert.match(guided, /scenario\.familyAuthoritySource === "REVIEW_REQUIRED"/);
  assert.match(guided, /scenario\.packaging\.status !== "READY"/);
  assert.match(guided, /scenario\.latestResult\.priceStatus !== "COMPLETE"/);
  assert.match(guided, /setProposalResult\(undefined\)/);
  assert.match(
    guided,
    /scenario\?\.latestResult\?\.proposalConversion\?\.proposal/,
  );
  assert.match(
    guided,
    /La proposition \$\{recoveredProposal\.reference\} existe déjà/,
  );
  assert.match(guided, /Ouvrir \{visibleProposal\.reference\}/);
  assert.match(guided, /Retour au prospect/);
  assert.match(guided, /Aperçu client non contractuel/);
  assert.match(guided, /params: \{ scenarioId: scenario\.id \}/);
  assert.match(guided, /L’aperçu client n’a pas pu s’ouvrir/);
  assert.match(guided, /role="dialog"/);
  assert.match(guided, /aria-modal="true"/);
  assert.match(guided, /preview\.inputs\.map/);
  assert.match(customerReview, /hasNonZeroMinor/);
  assert.match(guided, /onClose=\{closePreview\}/);
  assert.match(
    guided,
    /disabled=\{\s*draftDirty \|\|\s*!scenario\?\.latestResult \|\|\s*scenario\.stale \|\|\s*previewBusy/,
  );
  assert.match(guided, /Équivalent annuel récurrent/);
  assert.match(guided, /annualRecurringEquivalentMinor/);
  assert.match(guided, /commercialQuantityBasis/);
  assert.match(guided, /Déclarée par l’opérateur commercial/);
  assert.match(scenarioEditor, /applyFamilySelection/);
  assert.match(scenarioEditor, /event\.currentTarget\.checked/);
  assert.match(scenarioEditor, /data-selected=\{selected\}/);
  assert.match(scenarioEditor, /familyAuthoritySource === "LEGACY_INFERRED"/);
  assert.match(scenarioEditor, /familyAuthoritySource === "REVIEW_REQUIRED"/);
  assert.match(scenarioEditor, /Choisissez et\s+enregistrez la solution voulue/);
  assert.match(guided, /Déclarée par/);
  assert.doesNotMatch(guided, /commercialRuleCode|commercialRuleVersion/);
  assert.doesNotMatch(guided, />METERED</);
  assert.doesNotMatch(customerReview, /costAssumption|catalogUnitAmountMinor/);
  assert.match(customerReview, /Capacité<\/b> — jusqu’à/);
  assert.match(customerReview, /Validité : Non définie/);
  assert.match(
    customerReview,
    /preview\.issuer\.legalName === preview\.issuer\.brandName/,
  );
  assert.match(guided, /simulator\/configurator\/workspaces/);
  assert.match(guided, /\/workspaces\/\$\{workspaceId\}\/evaluate/);
  assert.match(guided, /window\.setTimeout\(async \(\) =>/);
  assert.match(guided, /}, 450\)/);
  assert.match(guided, /AbortController/);
  assert.match(guided, /requestSequence/);
  assert.match(guided, /CORO Professional/);
  assert.match(guided, /Enterprise \/ sur devis/);
  assert.match(guided, /Aperçu en direct/);
  assert.match(guided, /Analyse interne/);
  assert.match(guided, /Options avancées/);
  assert.match(guided, /beforeunload/);
  assert.match(guided, /disabled=\{\s*draftDirty/);
  assert.doesNotMatch(scenarioEditor, /<textarea[^>]*>.*JSON/is);
  assert.doesNotMatch(guided, /UUID|minor units|basis points|scopeKey/i);
  console.log("commercial configurator frontend contract: PASS");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
