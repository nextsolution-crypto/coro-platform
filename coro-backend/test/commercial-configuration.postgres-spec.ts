import { PrismaClient, UserRole } from '@prisma/client';
import { randomUUID } from 'crypto';
import { AdminAuditService } from '../src/admin-audit/admin-audit.service';
import { CommercialCatalogService } from '../src/commercial-catalog/commercial-catalog.service';
import { CommercialConfigurationService } from '../src/commercial-configuration/commercial-configuration.service';
import { CommercialSimulatorService } from '../src/commercial-simulator/commercial-simulator.service';
import { ProposalPricingEngine } from '../src/commercial-proposals/proposal-pricing-engine';
import { CommercialProposalsService } from '../src/commercial-proposals/commercial-proposals.service';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL required');
describe('Governed commercial configuration PostgreSQL acceptance', () => {
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const audit = new AdminAuditService();
  const catalog = new CommercialCatalogService(prisma as never, audit);
  const simulator = new CommercialSimulatorService(
    prisma as never,
    new ProposalPricingEngine(),
    audit,
  );
  const proposals = new CommercialProposalsService(
    prisma as never,
    audit,
    new ProposalPricingEngine(),
  );
  const service = new CommercialConfigurationService(
    prisma as never,
    catalog,
    simulator,
    audit,
  );
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
  const actor = { userId: `bootstrap-${suffix}` };
  let versionId = '';
  beforeAll(async () => {
    await prisma.$connect();
    const organizationId = `bootstrap-org-${suffix}`;
    await prisma.organization.create({
      data: { id: organizationId, name: 'Bootstrap test' },
    });
    await prisma.user.create({
      data: {
        id: actor.userId,
        email: `bootstrap-${suffix}@example.invalid`,
        password: 'unused',
        firstName: 'Bootstrap',
        lastName: 'Admin',
        role: UserRole.SUPER_ADMIN,
        organizationId,
      },
    });
    const book = await catalog.createPriceBook(
      {
        code: 'CORO_PROFESSIONAL_DIRECT_CAD',
        name: 'CORO Professional — DIRECT — CAD',
        audience: 'DIRECT',
        currency: 'CAD',
      },
      actor,
    );
    versionId = (await catalog.createVersion(book.id, {}, actor)).id;
  });
  afterAll(() => prisma.$disconnect());
  it('analyzes without side effects and recognizes empty DRAFT', async () => {
    const before = {
      components: await prisma.priceComponent.count(),
      costs: await prisma.commercialCostAssumptionSet.count(),
      audits: await prisma.adminAuditEvent.count(),
    };
    const a = await service.analyze('professional-direct');
    expect(a.status).toBe('PARTIALLY_CONFIGURED');
    expect(a.target.priceBookVersionId).toBe(versionId);
    expect(a.missingCount).toBeGreaterThan(0);
    expect({
      components: await prisma.priceComponent.count(),
      costs: await prisma.commercialCostAssumptionSet.count(),
      audits: await prisma.adminAuditEvent.count(),
    }).toEqual(before);
  });
  it('reuses existing v1, applies idempotently, and creates no duplicates', async () => {
    const first = await service.apply('professional-direct', actor);
    expect(first.status).toBe('READY_FOR_REVIEW');
    expect(first.target.priceBookVersionId).toBe(versionId);
    expect(
      await prisma.priceBook.count({
        where: { code: 'CORO_PROFESSIONAL_DIRECT_CAD' },
      }),
    ).toBe(1);
    expect(
      await prisma.priceBookVersion.count({
        where: { priceBookId: first.target.priceBookId },
      }),
    ).toBe(1);
    expect(
      await prisma.priceComponent.count({
        where: { priceBookVersionId: versionId },
      }),
    ).toBe(13);
    expect(
      await prisma.priceTier.count({
        where: { priceComponent: { priceBookVersionId: versionId } },
      }),
    ).toBe(20);
    const counts = [
      await prisma.priceBook.count({
        where: { code: 'CORO_PROFESSIONAL_DIRECT_CAD' },
      }),
      await prisma.priceBookVersion.count({
        where: { priceBookId: first.target.priceBookId },
      }),
      await prisma.priceComponent.count({
        where: { priceBookVersionId: versionId },
      }),
      await prisma.priceTier.count({
        where: { priceComponent: { priceBookVersionId: versionId } },
      }),
      await prisma.commercialCostAssumptionSet.count({
        where: { code: 'CORO_PROFESSIONAL_DIRECT_COST' },
      }),
      await prisma.commercialCostAssumptionVersion.count({
        where: { setId: first.target.costAssumptionSetId },
      }),
    ];
    const concurrent = await Promise.all([
      service.apply('professional-direct', actor),
      service.apply('professional-direct', actor),
    ]);
    expect(concurrent.map((result) => result.status)).toEqual([
      'READY_FOR_REVIEW',
      'READY_FOR_REVIEW',
    ]);
    expect([
      await prisma.priceBook.count({
        where: { code: 'CORO_PROFESSIONAL_DIRECT_CAD' },
      }),
      await prisma.priceBookVersion.count({
        where: { priceBookId: first.target.priceBookId },
      }),
      await prisma.priceComponent.count({
        where: { priceBookVersionId: versionId },
      }),
      await prisma.priceTier.count({
        where: { priceComponent: { priceBookVersionId: versionId } },
      }),
      await prisma.commercialCostAssumptionSet.count({
        where: { code: 'CORO_PROFESSIONAL_DIRECT_COST' },
      }),
      await prisma.commercialCostAssumptionVersion.count({
        where: { setId: first.target.costAssumptionSetId },
      }),
    ]).toEqual(counts);
  });
  it('builds founder review from actual configured authorities', async () => {
    const review = await service.review('professional-direct');
    expect(review.subscription).toHaveLength(13);
    expect(review.subscription[0]).toEqual({
      from: '1',
      through: '3',
      amountMinor: '240000',
    });
    expect(review.subscription[12]).toEqual({
      from: '201',
      through: null,
      amountMinor: '3300000',
    });
    expect(review.options?.map((option) => option.code)).toEqual([
      'CORO_FIRM_ANNUAL',
      'CORO_PROFESSIONAL_ADDITIONAL_SITE',
      'CORO_FIRM_ADDITIONAL_MANDATE',
      'CORO_EXCLUSIVITY_ANNUAL',
      'CORO_SENTINELLE_SITE_ANNUAL',
      'CORO_TRAVEL_KM',
    ]);
    expect(review.subscription[8]).toEqual({
      from: '101',
      through: '125',
      amountMinor: '2400000',
    });
    expect(review.internal.warning).toContain('NOT CUSTOMER VISIBLE');
    expect(review.policies).toMatchObject({
      valueAnalysis: false,
      partner: false,
      standardAbove200: true,
      sentinelle: true,
      exclusivity: true,
      exactlyOneImplementation: true,
    });
  });
  it('binds approval to fingerprint, rejects staleness, then publishes Cost before PriceBook', async () => {
    const approval = await service.approve(
      'professional-direct',
      'Founder test approval',
      actor,
    );
    const a = await service.analyze('professional-direct');
    expect(approval.configurationFingerprint).toBe(a.configurationFingerprint);
    const standard = await prisma.priceComponent.findFirstOrThrow({
      where: {
        priceBookVersionId: versionId,
        code: 'CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD',
      },
    });
    await catalog.updateComponent(
      versionId,
      standard.id,
      {
        code: standard.code,
        capabilityCode: 'COMPLIANCE_OPERATIONS',
        nameFr: standard.nameFr,
        nameEn: standard.nameEn,
        pricingModel: standard.pricingModel,
        chargeType: standard.chargeType,
        revenueCategory: standard.revenueCategory!,
        metric: standard.metric!,
        amountMinor: '300001',
        displayOrder: standard.displayOrder,
      },
      actor,
    );
    await expect(
      service.apply('professional-direct', actor),
    ).rejects.toMatchObject({ response: { code: 'CONFIGURATION_CONFLICT' } });
    const entitlementCount = await prisma.capabilityEntitlement.count();
    await expect(
      service.publish(
        'professional-direct',
        new Date(Date.now() - 1000).toISOString(),
        'Must reject stale',
        actor,
      ),
    ).rejects.toMatchObject({ response: { code: 'APPROVAL_STALE' } });
    await catalog.updateComponent(
      versionId,
      standard.id,
      {
        code: standard.code,
        capabilityCode: 'COMPLIANCE_OPERATIONS',
        nameFr: standard.nameFr,
        nameEn: standard.nameEn,
        pricingModel: standard.pricingModel,
        chargeType: standard.chargeType,
        revenueCategory: standard.revenueCategory!,
        metric: standard.metric!,
        amountMinor: '300000',
        displayOrder: standard.displayOrder,
      },
      actor,
    );
    await service.approve('professional-direct', 'Founder reapproval', actor);
    const approved = await service.analyze('professional-direct');
    const targetCostVersionId = approved.target.costAssumptionVersionId;
    const targetCostSetId = approved.target.costAssumptionSetId;
    expect(targetCostVersionId).toBeTruthy();
    expect(targetCostSetId).toBeTruthy();
    await expect(
      service.publish(
        'professional-direct',
        new Date(Date.now() - 1000).toISOString(),
        'Founder publication',
        actor,
      ),
    ).resolves.toMatchObject({ status: 'PUBLISHED' });
    await expect(
      prisma.priceBookVersion.findUniqueOrThrow({ where: { id: versionId } }),
    ).resolves.toMatchObject({ status: 'ACTIVE' });
    await expect(
      prisma.commercialCostAssumptionVersion.findUniqueOrThrow({
        where: { id: targetCostVersionId },
      }),
    ).resolves.toMatchObject({
      id: targetCostVersionId,
      setId: targetCostSetId,
      status: 'PUBLISHED',
      archivedAt: null,
    });
    const deployment =
      await prisma.commercialConfigurationDeployment.findUniqueOrThrow({
        where: {
          definitionCode_definitionVersion_priceBookVersionId: {
            definitionCode: 'professional-direct',
            definitionVersion: 'v5',
            priceBookVersionId: versionId,
          },
        },
      });
    expect(deployment).toMatchObject({
      costAssumptionSetId: targetCostSetId,
      costAssumptionVersionId: targetCostVersionId,
      priceBookVersionId: versionId,
      status: 'PUBLISHED',
    });
    const previousCostVersions =
      await prisma.commercialCostAssumptionVersion.findMany({
        where: { setId: targetCostSetId, id: { not: targetCostVersionId } },
        select: { id: true, status: true },
      });
    expect(
      previousCostVersions.every(({ status }) => status === 'ARCHIVED'),
    ).toBe(true);
    await expect(
      prisma.adminAuditEvent.count({
        where: {
          actorUserId: actor.userId,
          action: 'COMMERCIAL_COST_ASSUMPTION_PUBLISHED',
          targetType: 'CommercialCostAssumptionVersion',
          targetId: targetCostVersionId,
        },
      }),
    ).resolves.toBe(1);
    await expect(
      prisma.adminAuditEvent.count({
        where: {
          actorUserId: actor.userId,
          action: 'PRICE_BOOK_VERSION_PUBLISHED',
          targetType: 'PriceBookVersion',
          targetId: versionId,
        },
      }),
    ).resolves.toBe(1);
    expect(await prisma.capabilityEntitlement.count()).toBe(entitlementCount);
    await expect(
      prisma.adminAuditEvent.count({
        where: {
          actorUserId: actor.userId,
          action: {
            in: [
              'COMMERCIAL_CONFIGURATION_APPLIED',
              'COMMERCIAL_CONFIGURATION_APPROVED',
            ],
          },
        },
      }),
    ).resolves.toBeGreaterThanOrEqual(3);
    const authorityCounts = {
      costVersions: await prisma.commercialCostAssumptionVersion.count({
        where: { setId: targetCostSetId },
      }),
      priceBookVersions: await prisma.priceBookVersion.count({
        where: { priceBookId: deployment.priceBookId },
      }),
    };
    await expect(
      service.apply('professional-direct', actor),
    ).resolves.toMatchObject({ status: 'PUBLISHED' });
    const publishedAnalysis = await service.analyze('professional-direct');
    expect(publishedAnalysis).toMatchObject({
      status: 'PUBLISHED',
      changes: 0,
      blockers: [],
      target: {
        priceBookVersionNumber: 1,
        priceBookVersionStatus: 'ACTIVE',
        costAssumptionVersionStatus: 'PUBLISHED',
      },
      approval: {
        status: 'PUBLISHED',
        current: false,
        approvedByDisplayName: 'Bootstrap Admin',
      },
    });
    expect(typeof publishedAnalysis.approval?.approvedAt).toBe('string');
    expect(typeof publishedAnalysis.approval?.publishedAt).toBe('string');
    expect({
      costVersions: await prisma.commercialCostAssumptionVersion.count({
        where: { setId: targetCostSetId },
      }),
      priceBookVersions: await prisma.priceBookVersion.count({
        where: { priceBookId: deployment.priceBookId },
      }),
    }).toEqual(authorityCounts);
  });

  it('resolves the governed Professional Cost authority for a Prospect calculation without manual effort re-entry', async () => {
    const analysis = await service.analyze('professional-direct');
    const costVersionId = analysis.target.costAssumptionVersionId;
    const prospect = await prisma.commercialProspect.create({
      data: {
        reference: `FIX02B-${suffix}`,
        legalName: 'FIX02B Prospect',
        displayName: 'FIX02B Prospect',
        country: 'CA',
        createdByUserId: actor.userId,
      },
    });
    const workspace = await prisma.commercialSimulationWorkspace.create({
      data: {
        reference: `FIX02B-WS-${suffix}`,
        title: 'FIX02B Professional 125',
        prospectId: prospect.id,
        priceBookVersionId: versionId,
        currency: 'CAD',
        createdByUserId: actor.userId,
      },
    });
    const scenario = await prisma.commercialSimulationScenario.create({
      data: { workspaceId: workspace.id, name: 'Advanced 125' },
    });
    const components = await prisma.priceComponent.findMany({
      where: { priceBookVersionId: versionId },
    });
    const component = (code: string) =>
      components.find((item) => item.code === code)!;

    const guidedDraft = {
      scenarioId: scenario.id,
      familyCodes: ['PROFESSIONAL'],
      catalogLines: [
        ['CORO_PROFESSIONAL_ANNUAL', '125'],
        ['CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED', '1'],
        ['DOCUMENT_COMPLIANCE_DELIVERY_HOUR', '10'],
        ['DOCUMENT_COMPLIANCE_SENIOR_REVIEW_HOUR', '3'],
      ].map(([code, quantity], displayOrder) => ({
        priceComponentId: component(code).id,
        quantity,
        commercialQuantityBasis: 'DECLARED' as const,
        displayOrder,
      })),
      customLines: [],
      driverValues: [{ driverCode: 'ACTIVE_SITES', value: '125' }],
    };
    await simulator.configureGuidedScenario(
      workspace.id,
      scenario.id,
      {
        lockVersion: 0,
        familyCodes: guidedDraft.familyCodes,
        catalogLines: guidedDraft.catalogLines,
        customLines: guidedDraft.customLines,
        driverValues: guidedDraft.driverValues,
      },
      actor,
    );
    await simulator.selectScenario(
      workspace.id,
      { scenarioId: scenario.id, lockVersion: workspace.lockVersion },
      actor,
    );

    const catalogView = await simulator.guidedCatalog(workspace.id);
    expect(catalogView.assumptions.cost).toHaveLength(1);
    expect(catalogView.assumptions.cost[0].id).toBe(costVersionId);
    expect(catalogView.assumptions.cost[0].label).toContain(
      'CORO Professional',
    );

    const sideEffectsBefore = {
      scenarios: await prisma.commercialSimulationScenario.count(),
      lines: await prisma.commercialSimulationScenarioLine.count(),
      runs: await prisma.commercialSimulationCalculationRun.count(),
      proposals: await prisma.commercialProposal.count(),
      contracts: await prisma.organizationContract.count(),
      entitlements: await prisma.capabilityEntitlement.count(),
      audits: await prisma.adminAuditEvent.count(),
    };
    let transient: Awaited<
      ReturnType<typeof simulator.evaluateGuidedDraft>
    > | null = null;
    for (let index = 0; index < 20; index += 1)
      transient = await simulator.evaluateGuidedDraft(
        workspace.id,
        guidedDraft,
      );
    expect(transient!).toMatchObject({
      mode: 'TRANSIENT',
      persisted: false,
      fingerprintVersion: 'simulator-input/v4',
      totals: { firstYearCommitmentMinor: '3142500' },
      cost: {
        completeness: 'PARTIAL',
        knownDirectCostMinor: '219000',
      },
      warningCodes: ['COST_PARTIAL_RECURRING_SAAS_NOT_CONFIGURED'],
    });
    expect({
      scenarios: await prisma.commercialSimulationScenario.count(),
      lines: await prisma.commercialSimulationScenarioLine.count(),
      runs: await prisma.commercialSimulationCalculationRun.count(),
      proposals: await prisma.commercialProposal.count(),
      contracts: await prisma.organizationContract.count(),
      entitlements: await prisma.capabilityEntitlement.count(),
      audits: await prisma.adminAuditEvent.count(),
    }).toEqual(sideEffectsBefore);

    const run = await simulator.calculateGuided(
      workspace.id,
      scenario.id,
      {},
      actor,
    );
    expect(run).toMatchObject({
      costAssumptionVersionId: costVersionId,
      costMethodologyCode: 'direct-cost',
      costMethodologyVersion: 'v2',
      costStatus: 'UNAVAILABLE',
      warningCodes: ['COST_PARTIAL_RECURRING_SAAS_NOT_CONFIGURED'],
    });
    expect(run.priceResult).toMatchObject({
      oneTimeTotalMinor: '742500',
      recurringAnnualCadenceMinor: '2400000',
      monthlyRecurringEquivalentMinor: '200000',
      firstYearCommitmentMinor: '3142500',
    });
    const transientTotals = (
      transient! as unknown as {
        totals: Record<string, string | null | boolean>;
      }
    ).totals;
    const officialPrice = run.priceResult!;
    expect(transientTotals).toMatchObject({
      oneTimeTotalMinor: officialPrice.oneTimeTotalMinor,
      recurringAnnualCadenceMinor: officialPrice.recurringAnnualCadenceMinor,
      annualRecurringEquivalentMinor:
        officialPrice.annualRecurringEquivalentMinor,
      firstYearCommitmentMinor: officialPrice.firstYearCommitmentMinor,
    });
    expect(
      Object.fromEntries(
        run.lines.map((line) => [line.componentCode, line.estimatedCostMinor]),
      ),
    ).toMatchObject({
      CORO_PROFESSIONAL_ANNUAL: null,
      CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED: '148000',
      DOCUMENT_COMPLIANCE_DELIVERY_HOUR: '50000',
      DOCUMENT_COMPLIANCE_SENIOR_REVIEW_HOUR: '21000',
    });

    const reloaded = await simulator.getGuidedWorkspace(workspace.id);
    expect(reloaded.scenarios[0].latestResult).toMatchObject({
      costAssumptionVersionId: costVersionId,
      knownModeledDirectCostCad: '2190.00',
      firstYearCostCad: null,
      contributionCad: null,
    });
    const previewSideEffectsBefore = {
      proposals: await prisma.commercialProposal.count(),
      contracts: await prisma.organizationContract.count(),
      entitlements: await prisma.capabilityEntitlement.count(),
      scenarioLockVersion: (
        await prisma.commercialSimulationScenario.findUniqueOrThrow({
          where: { id: scenario.id },
        })
      ).lockVersion,
    };
    const preview = await simulator.customerPreview(workspace.id, scenario.id);
    expect(preview.customer.displayName).toBe('FIX02B Prospect');
    expect(preview.inputs).toContainEqual({
      labelFr: 'Capacité — jusqu’à',
      labelEn: 'Capacity — up to',
      value: '125',
      unit: 'sites actifs / active sites',
    });
    expect(preview.totals).toMatchObject({
      oneTimeMinor: '742500',
      monthlyRecurringMinor: null,
      annualRecurringEquivalentMinor: '2400000',
      firstYearMinor: '3142500',
    });
    expect(JSON.stringify(preview)).not.toMatch(
      /219000|direct-cost|COST_PARTIAL_RECURRING_SAAS_NOT_CONFIGURED|estimatedCost|contribution|ACTIVE_SITES|CAPACITY_BAND|DECLARED/i,
    );
    expect({
      proposals: await prisma.commercialProposal.count(),
      contracts: await prisma.organizationContract.count(),
      entitlements: await prisma.capabilityEntitlement.count(),
      scenarioLockVersion: (
        await prisma.commercialSimulationScenario.findUniqueOrThrow({
          where: { id: scenario.id },
        })
      ).lockVersion,
    }).toEqual(previewSideEffectsBefore);
    const conversion = await simulator.convertGuided(
      workspace.id,
      scenario.id,
      run.id,
      {
        title: 'Professional 125 Proposal',
        relationship: 'DIRECT',
        preferredLanguage: 'FR',
        recipientLegalName: prospect.legalName,
        recipientDisplayName: prospect.displayName,
        recipientCountry: 'CA',
      },
      actor,
    );
    expect(conversion.proposal).toMatchObject({ prospectId: prospect.id });
    expect(conversion.proposalRevision).toMatchObject({
      oneTimeTotalMinor: '742500',
      recurringAnnualCadenceMinor: '2400000',
      annualRecurringEquivalentMinor: '2400000',
      firstYearCommitmentMinor: '3142500',
    });
    const repeated = await simulator.convertGuided(
      workspace.id,
      scenario.id,
      run.id,
      {
        title: 'Ignored idempotent repeat',
        relationship: 'DIRECT',
        preferredLanguage: 'FR',
        recipientLegalName: prospect.legalName,
        recipientDisplayName: prospect.displayName,
        recipientCountry: 'CA',
      },
      actor,
    );
    expect(repeated.id).toBe(conversion.id);
    expect(
      await prisma.commercialSimulationProposalConversion.count({
        where: { calculationRunId: run.id },
      }),
    ).toBe(1);
    const readCountsBefore = {
      proposals: await prisma.commercialProposal.count(),
      runs: await prisma.commercialSimulationCalculationRun.count(),
      scenarios: await prisma.commercialSimulationScenario.count(),
    };
    const recoveredWorkspace = await simulator.getGuidedWorkspace(workspace.id);
    expect(
      recoveredWorkspace.scenarios[0].latestResult?.proposalConversion,
    ).toMatchObject({
      proposal: {
        id: conversion.proposal.id,
        reference: conversion.proposal.reference,
      },
      revision: { revisionNumber: 1, status: 'DRAFT' },
    });
    const recoveredProspect = await proposals.prospect(prospect.id);
    expect(recoveredProspect.proposals[0]).toMatchObject({
      id: conversion.proposal.id,
      reference: conversion.proposal.reference,
      revisions: [{ revisionNumber: 1, status: 'DRAFT' }],
    });
    expect(recoveredProspect.simulationWorkspaces[0]).toMatchObject({
      id: workspace.id,
      conversions: [
        {
          proposal: {
            id: conversion.proposal.id,
            reference: conversion.proposal.reference,
          },
        },
      ],
    });
    expect({
      proposals: await prisma.commercialProposal.count(),
      runs: await prisma.commercialSimulationCalculationRun.count(),
      scenarios: await prisma.commercialSimulationScenario.count(),
    }).toEqual(readCountsBefore);
    expect(await prisma.organizationContract.count()).toBe(
      previewSideEffectsBefore.contracts,
    );
    expect(await prisma.capabilityEntitlement.count()).toBe(
      previewSideEffectsBefore.entitlements,
    );
    expect(
      await prisma.commercialSimulationScenarioLineCostEffort.count({
        where: { scenarioLine: { scenarioId: scenario.id } },
      }),
    ).toBe(0);
  });

  it('replaces a version published by an earlier definition, then prices 250 sites with exclusivity and Sentinelle', async () => {
    // La version active a été installée par une définition antérieure (v1).
    await prisma.commercialConfigurationDeployment.update({
      where: {
        definitionCode_definitionVersion_priceBookVersionId: {
          definitionCode: 'professional-direct',
          definitionVersion: 'v5',
          priceBookVersionId: versionId,
        },
      },
      data: { definitionVersion: 'v1' },
    });
    const pending = await service.analyze('professional-direct');
    expect(pending).toMatchObject({
      status: 'PARTIALLY_CONFIGURED',
      blockers: [],
      target: {
        priceBookVersionId: null,
        costAssumptionVersionStatus: 'PUBLISHED',
        supersededPriceBookVersionIds: [versionId],
      },
    });
    const applied = await service.apply('professional-direct', actor);
    expect(applied.status).toBe('READY_FOR_REVIEW');
    const v2Id = applied.target.priceBookVersionId!;
    expect(v2Id).not.toBe(versionId);
    expect(applied.target.priceBookVersionNumber).toBe(2);
    await service.approve('professional-direct', 'Grille v2', actor);
    await expect(
      service.publish(
        'professional-direct',
        new Date(Date.now() - 1000).toISOString(),
        'Grille v2',
        actor,
      ),
    ).resolves.toMatchObject({ status: 'PUBLISHED' });
    await expect(
      prisma.priceBookVersion.findUniqueOrThrow({ where: { id: versionId } }),
    ).resolves.toMatchObject({ status: 'ARCHIVED' });
    await expect(
      prisma.priceBookVersion.findUniqueOrThrow({ where: { id: v2Id } }),
    ).resolves.toMatchObject({ status: 'ACTIVE' });
    await expect(service.analyze('professional-direct')).resolves.toMatchObject(
      { status: 'PUBLISHED', blockers: [] },
    );

    const prospect = await prisma.commercialProspect.create({
      data: {
        reference: `GRID2-${suffix}`,
        legalName: 'Grille v2 Prospect',
        displayName: 'Grille v2 Prospect',
        country: 'CA',
        createdByUserId: actor.userId,
      },
    });
    const workspace = await prisma.commercialSimulationWorkspace.create({
      data: {
        reference: `GRID2-WS-${suffix}`,
        title: 'Grille v2 — 250 sites',
        prospectId: prospect.id,
        priceBookVersionId: v2Id,
        currency: 'CAD',
        createdByUserId: actor.userId,
      },
    });
    const scenario = await prisma.commercialSimulationScenario.create({
      data: { workspaceId: workspace.id, name: '250 sites' },
    });
    const components = await prisma.priceComponent.findMany({
      where: { priceBookVersionId: v2Id },
    });
    const id = (code: string) =>
      components.find((item) => item.code === code)!.id;
    const draft = (lines: Array<[string, string]>) => ({
      scenarioId: scenario.id,
      familyCodes: ['PROFESSIONAL', 'SENTINELLE'],
      catalogLines: lines.map(([code, quantity], displayOrder) => ({
        priceComponentId: id(code),
        quantity,
        commercialQuantityBasis: 'DECLARED' as const,
        displayOrder,
        ...(code === 'CORO_EXCLUSIVITY_ANNUAL'
          ? {
              exclusivityScope: {
                domains: ['SEC_COM'],
                territory: 'QC',
                termYears: 3,
              },
            }
          : {}),
      })),
      customLines: [],
      driverValues: [{ driverCode: 'ACTIVE_SITES', value: '250' }],
    });
    const lines: Array<[string, string]> = [
      ['CORO_PROFESSIONAL_ANNUAL', '250'],
      ['CORO_PROFESSIONAL_ADDITIONAL_SITE', '50'],
      ['CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED', '1'],
      ['CORO_EXCLUSIVITY_ANNUAL', '1'],
      ['CORO_SENTINELLE_SITE_ANNUAL', '30'],
      ['CORO_SENTINELLE_ACTIVATION', '30'],
    ];
    // Au-delà de 200 sites, la ligne de sites additionnels est obligatoire.
    await expect(
      simulator.evaluateGuidedDraft(
        workspace.id,
        draft(lines.filter(([code]) => !code.endsWith('ADDITIONAL_SITE'))),
      ),
    ).rejects.toMatchObject({ response: { message: 'ADDITIONAL_SITES_REQUIRED' } });
    // 33 000 + 50 × 150 + 50 000 + 30 × 948 = 118 940 $ par an ;
    // 5 000 + 30 × 400 = 17 000 $ ponctuels.
    const transient = await simulator.evaluateGuidedDraft(
      workspace.id,
      draft(lines),
    );
    expect(transient).toMatchObject({
      totals: {
        oneTimeTotalMinor: '1700000',
        firstYearCommitmentMinor: '14170000',
      },
    });
    await simulator.configureGuidedScenario(
      workspace.id,
      scenario.id,
      { lockVersion: 0, ...draft(lines) },
      actor,
    );
    const run = await simulator.calculateGuided(
      workspace.id,
      scenario.id,
      {},
      actor,
    );
    expect(run.priceResult).toMatchObject({
      oneTimeTotalMinor: '1700000',
      recurringAnnualCadenceMinor: '12470000',
      firstYearCommitmentMinor: '14170000',
    });

    // Exclusivité selon la grille : sécurité + résidentiel, Québec, 1 an
    // = (50 000 + 25 000) × 1,20 = 90 000 $ (au lieu de 50 000 $).
    const wider = draft(lines);
    wider.catalogLines = wider.catalogLines.map((line) =>
      line.priceComponentId === id('CORO_EXCLUSIVITY_ANNUAL')
        ? {
            ...line,
            exclusivityScope: {
              domains: ['SEC_COM', 'RES'],
              territory: 'QC',
              termYears: 1,
            },
          }
        : line,
    );
    await expect(
      simulator.evaluateGuidedDraft(workspace.id, wider),
    ).resolves.toMatchObject({
      totals: { firstYearCommitmentMinor: String(14170000 + 4000000) },
    });
    // Sans portée, l'exclusivité est refusée.
    const missing = draft(lines);
    missing.catalogLines = missing.catalogLines.map((line) => ({
      ...line,
      exclusivityScope: undefined,
    }));
    await expect(
      simulator.evaluateGuidedDraft(workspace.id, missing),
    ).rejects.toMatchObject({
      response: { message: 'EXCLUSIVITY_SCOPE_REQUIRED' },
    });
  });
  it('prices a consulting firm by mandates with a founding-customer discount, then converts it', async () => {
    const active = await prisma.priceBookVersion.findFirstOrThrow({
      where: {
        status: 'ACTIVE',
        priceBook: { code: 'CORO_PROFESSIONAL_DIRECT_CAD' },
      },
    });
    const prospect = await prisma.commercialProspect.create({
      data: {
        reference: `FIRM-${suffix}`,
        legalName: 'Firme Prospect',
        displayName: 'Firme Prospect',
        country: 'CA',
        createdByUserId: actor.userId,
      },
    });
    const workspace = await prisma.commercialSimulationWorkspace.create({
      data: {
        reference: `FIRM-WS-${suffix}`,
        title: 'Firme — 230 mandats',
        prospectId: prospect.id,
        priceBookVersionId: active.id,
        currency: 'CAD',
        createdByUserId: actor.userId,
      },
    });
    const scenario = await prisma.commercialSimulationScenario.create({
      data: { workspaceId: workspace.id, name: 'Firme 230 mandats' },
    });
    const components = await prisma.priceComponent.findMany({
      where: { priceBookVersionId: active.id },
    });
    const id = (code: string) =>
      components.find((item) => item.code === code)!.id;
    const lines: Array<[string, string]> = [
      ['CORO_FIRM_ANNUAL', '230'],
      ['CORO_FIRM_ADDITIONAL_MANDATE', '30'],
      ['CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD', '1'],
      ['CORO_EXCLUSIVITY_ANNUAL', '1'],
    ];
    const draft = (founder?: string) => ({
      scenarioId: scenario.id,
      familyCodes: ['PROFESSIONAL_FIRM'],
      catalogLines: lines.map(([code, quantity], displayOrder) => ({
        priceComponentId: id(code),
        quantity,
        commercialQuantityBasis: 'DECLARED' as const,
        displayOrder,
        ...(code === 'CORO_EXCLUSIVITY_ANNUAL'
          ? {
              exclusivityScope: {
                domains: ['SEC_COM'],
                territory: 'QC',
                termYears: 3,
              },
            }
          : {}),
      })),
      customLines: [],
      driverValues: [
        { driverCode: 'ANNUAL_MANDATES', value: '230' },
        ...(founder
          ? [{ driverCode: 'FOUNDER_DISCOUNT_PERCENT', value: founder }]
          : []),
      ],
    });
    // Sans remise : 29 500 + 30 × 125 + 50 000 = 83 250 $ par an ;
    // implantation standard 3 000 $.
    await expect(
      simulator.evaluateGuidedDraft(workspace.id, draft()),
    ).resolves.toMatchObject({
      totals: {
        recurringAnnualCadenceMinor: '8325000',
        oneTimeTotalMinor: '300000',
        firstYearCommitmentMinor: '8625000',
      },
    });
    // La firme ne peut pas déclarer de sites ni omettre ses mandats.
    await expect(
      simulator.evaluateGuidedDraft(workspace.id, {
        ...draft(),
        driverValues: [{ driverCode: 'ACTIVE_SITES', value: '230' }],
      }),
    ).rejects.toBeDefined();
    await expect(
      simulator.evaluateGuidedDraft(workspace.id, draft('60')),
    ).rejects.toMatchObject({
      response: { message: 'FOUNDER_DISCOUNT_OUT_OF_RANGE' },
    });
    // Client fondateur à 20 % : 23 600 + 3 000 + 50 000 (exclusivité jamais
    // remisée) = 76 600 $ par an, implantation au tarif.
    await simulator.configureGuidedScenario(
      workspace.id,
      scenario.id,
      { lockVersion: 0, ...draft('20') },
      actor,
    );
    const fresh =
      await prisma.commercialSimulationWorkspace.findUniqueOrThrow({
        where: { id: workspace.id },
      });
    await simulator.selectScenario(
      workspace.id,
      { scenarioId: scenario.id, lockVersion: fresh.lockVersion },
      actor,
    );
    const run = await simulator.calculateGuided(
      workspace.id,
      scenario.id,
      {},
      actor,
    );
    expect(run.priceResult).toMatchObject({
      oneTimeTotalMinor: '300000',
      recurringAnnualCadenceMinor: '7660000',
      firstYearCommitmentMinor: '7960000',
    });
    const preview = await simulator.customerPreview(workspace.id, scenario.id);
    expect(preview.inputs).toEqual(
      expect.arrayContaining([
        {
          labelFr: 'Capacité — jusqu’à',
          labelEn: 'Capacity — up to',
          value: '230',
          unit: 'mandats par année / mandates per year',
        },
        {
          labelFr: 'Tarif client fondateur — remise de',
          labelEn: 'Founding customer rate — discount of',
          value: '20',
          unit: '% sur les abonnements / % on subscriptions',
        },
      ]),
    );
    const conversion = await simulator.convertGuided(
      workspace.id,
      scenario.id,
      run.id,
      {
        title: 'Firme fondatrice',
        relationship: 'DIRECT',
        preferredLanguage: 'FR',
        recipientLegalName: prospect.legalName,
        recipientDisplayName: prospect.displayName,
        recipientCountry: 'CA',
      },
      actor,
    );
    expect(conversion.proposalRevision).toMatchObject({
      recurringAnnualCadenceMinor: '7660000',
      firstYearCommitmentMinor: '7960000',
    });
    const revisionId = conversion.proposalRevision.id;
    const proposalLines = await prisma.proposalLine.findMany({
      where: { proposalRevisionId: revisionId },
      orderBy: { displayOrder: 'asc' },
    });
    expect(
      proposalLines.map((line) => [
        line.componentCode,
        line.metric,
        line.catalogExtendedAmountMinor?.toString(),
        line.proposedExtendedAmountMinor?.toString(),
      ]),
    ).toEqual([
      ['CORO_FIRM_ANNUAL', 'MANDATE', '2950000', '2360000'],
      ['CORO_FIRM_ADDITIONAL_MANDATE', 'MANDATE', '375000', '300000'],
      ['CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD', 'FIXED', '300000', '300000'],
      ['CORO_EXCLUSIVITY_ANNUAL', 'FIXED', '5000000', '5000000'],
    ]);
    const adjustments = await prisma.proposalAdjustment.findMany({
      where: { proposalRevisionId: revisionId },
    });
    expect(adjustments).toHaveLength(2);
    expect(
      adjustments.every(
        (item) =>
          item.adjustmentType === 'PERCENT_DISCOUNT' &&
          item.discountBasisPoints === 2000 &&
          item.scope === 'COMPONENT',
      ),
    ).toBe(true);
  });
});
