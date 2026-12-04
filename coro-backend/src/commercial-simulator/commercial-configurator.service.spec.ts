import { BadRequestException } from '@nestjs/common';
import { ProposalPricingEngine } from '../commercial-proposals/proposal-pricing-engine';
import { CommercialSimulatorService } from './commercial-simulator.service';

const serviceWith = (prisma: Record<string, unknown>) =>
  new CommercialSimulatorService(prisma as never, {} as never, {} as never);

const expectPackagingNotReady = async (operation: Promise<unknown>) => {
  try {
    await operation;
    throw new Error('Expected guided packaging rejection');
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(BadRequestException);
    const response = (error as BadRequestException).getResponse();
    expect(response).toEqual(
      expect.objectContaining({ code: 'GUIDED_PACKAGING_NOT_READY' }),
    );
  }
};

describe('Commercial Configurator projections', () => {
  it('rejects Proposal conversion when the official price is incomplete', async () => {
    const tx = {
      $executeRaw: jest.fn(() => Promise.resolve(0)),
      commercialSimulationProposalConversion: {
        findUnique: jest.fn(() => Promise.resolve(null)),
      },
      commercialSimulationCalculationRun: {
        findFirst: jest.fn(() =>
          Promise.resolve({
            priceStatus: 'INCOMPLETE',
            scenarioLockVersion: 2,
            priceResult: { firstYearCommitmentMinor: null },
            scenario: {
              lockVersion: 2,
              workspace: { selectedScenarioId: 'scenario-a' },
            },
          }),
        ),
      },
    };
    const service = serviceWith({
      $transaction: jest.fn((operation: (client: typeof tx) => unknown) =>
        operation(tx),
      ),
    });

    await expect(
      service.convert('workspace-a', 'scenario-a', 'run-a', {} as never, {
        userId: 'admin',
      }),
    ).rejects.toThrow('SIMULATOR_PROPOSAL_PRICE_INCOMPLETE');
  });

  it('blocks guided calculation and conversion when packaging is invalid', async () => {
    const prisma = {
      commercialSimulationScenario: {
        findFirst: jest.fn(() =>
          Promise.resolve({
            families: [{ familyCode: 'COMPLIANCE' }],
            capabilities: [{ capability: { code: 'COMPLIANCE_OPERATIONS' } }],
            lines: [
              {
                source: 'CATALOG_COMPONENT',
                componentCode: 'UNMAPPED_COMPONENT',
                revenueCategory: 'SAAS',
              },
            ],
          }),
        ),
      },
    };
    const service = serviceWith(prisma);
    await expectPackagingNotReady(
      service.calculateGuided(
        'workspace-a',
        'scenario-a',
        {},
        { userId: 'admin' },
      ),
    );
    await expectPackagingNotReady(
      service.convertGuided('workspace-a', 'scenario-a', 'run-a', {} as never, {
        userId: 'admin',
      }),
    );
  });

  it('returns deterministic metadata and readiness without assumption values', async () => {
    const prisma = {
      $transaction: jest.fn((calls: Promise<number>[]) => Promise.all(calls)),
      priceBookVersion: {
        count: jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0),
      },
      commercialCostAssumptionVersion: {
        count: jest.fn(() => Promise.resolve(0)),
      },
      commercialValuationAssumptionVersion: {
        count: jest.fn(() => Promise.resolve(1)),
      },
    };
    const result = await serviceWith(prisma).configuratorBootstrap();
    expect(result.families.map((item) => item.code)).toHaveLength(10);
    expect(result.drivers).toHaveLength(21);
    expect(result.readiness).toEqual({
      catalog: 'READY',
      semanticClassification: 'COMPLETE',
      cost: 'NOT_CONFIGURED',
      value: 'AVAILABLE',
    });
    expect(JSON.stringify(result)).not.toMatch(
      /moneyMinorValue|margin|roleCost/i,
    );
  });

  it('projects converted prospects as visible but not selectable', async () => {
    const rows = [
      {
        id: 'p',
        reference: 'PROS-1',
        legalName: 'Acme Inc.',
        displayName: 'Acme',
        status: 'CONVERTED',
        convertedOrganizationId: 'o',
        preferredLanguage: 'FR',
      },
    ];
    const prisma = {
      $transaction: jest.fn(() => Promise.resolve([1, rows])),
      commercialProspect: { count: jest.fn(), findMany: jest.fn() },
    };
    const result = await serviceWith(prisma).configuratorProspects({
      page: 1,
      pageSize: 10,
    });
    expect(result.items[0]).toMatchObject({
      status: 'CONVERTED',
      selectable: false,
      convertedOrganizationId: 'o',
    });
    expect(result.items[0]).not.toHaveProperty('contactEmail');
  });

  it('includes legacy organizations without a relationship and redacts unrelated fields', async () => {
    const rows = [
      {
        id: 'o',
        name: 'Legacy customer',
        isActive: true,
        commercialRelationship: null,
        sector: 'INDUSTRIAL',
      },
    ];
    const findMany = jest.fn((query: unknown) => {
      void query;
      return Promise.resolve(rows);
    });
    const prisma = {
      $transaction: jest.fn(() => Promise.resolve([1, rows])),
      organization: {
        count: jest.fn(),
        findMany,
      },
    };
    const result = await serviceWith(prisma).configuratorOrganizations({
      page: 1,
      pageSize: 10,
    });
    expect(findMany).toHaveBeenCalledTimes(1);
    const request = findMany.mock.calls[0][0] as {
      where: { isInternal: boolean; OR: unknown[] };
    };
    expect(request.where).toMatchObject({
      isInternal: false,
      OR: [
        { commercialRelationship: null },
        { commercialRelationship: { not: 'INTERNAL' } },
      ],
    });
    expect(result.items[0]).toMatchObject({
      displayName: 'Legacy customer',
      selectable: true,
      commercialRelationship: null,
    });
    expect(result.items[0]).not.toHaveProperty('licenseType');
  });

  it('resolves only current ACTIVE catalogs and reports ambiguity', async () => {
    const version = {
      id: 'v1',
      priceBookId: 'b1',
      versionNumber: 2,
      status: 'ACTIVE',
      effectiveFrom: new Date('2026-01-01T00:00:00Z'),
      effectiveUntil: null,
      priceBook: { name: 'Direct Canada' },
      components: [{ revenueCategory: 'SAAS' }],
    };
    const prisma = {
      organization: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            isActive: true,
            isInternal: false,
            commercialRelationship: 'DIRECT',
          }),
        ),
      },
      $transaction: jest.fn(() =>
        Promise.resolve([
          [version, { ...version, id: 'v2', priceBookId: 'b2' }],
          1,
        ]),
      ),
      priceBookVersion: { findMany: jest.fn(), count: jest.fn() },
    };
    const result = await serviceWith(prisma).configuratorPriceBooks({
      targetType: 'ORGANIZATION',
      targetId: 'target',
      currency: 'CAD',
    });
    expect(result).toMatchObject({
      readiness: 'READY',
      requiresSelection: true,
    });
    expect(result.candidates.every((item) => item.status === 'ACTIVE')).toBe(
      true,
    );
    expect(result.warnings).toContain(
      'SCHEDULED_PRICEBOOK_EFFECTIVE_DATE_PASSED',
    );
  });

  it('requires explicit audience for an active prospect', async () => {
    const prisma = {
      commercialProspect: {
        findUnique: jest.fn(() => Promise.resolve({ status: 'ACTIVE' })),
      },
    };
    await expect(
      serviceWith(prisma).configuratorPriceBooks({
        targetType: 'PROSPECT',
        targetId: 'target',
        currency: 'CAD',
      }),
    ).rejects.toEqual(
      new BadRequestException('CONFIGURATOR_AUDIENCE_REQUIRED'),
    );
  });

  it('projects only the workspace catalog with decimal money strings and no internal cost', async () => {
    const prisma = {
      $transaction: jest.fn((calls: Promise<unknown>[]) => Promise.all(calls)),
      commercialCostAssumptionVersion: {
        findMany: jest.fn(() => Promise.resolve([])),
      },
      commercialValuationAssumptionVersion: {
        findMany: jest.fn(() => Promise.resolve([])),
      },
      commercialSimulationWorkspace: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            currency: 'CAD',
            priceBookVersion: {
              id: 'version-a',
              status: 'ACTIVE',
              components: [
                {
                  id: 'component-a',
                  code: 'DOCUMENT_COMPLIANCE_SUBSCRIPTION',
                  nameFr: 'Conformité',
                  nameEn: 'Compliance',
                  descriptionFr: null,
                  capability: { code: 'COMPLIANCE_OPERATIONS' },
                  revenueCategory: 'SAAS',
                  chargeType: 'RECURRING',
                  billingPeriod: 'YEAR',
                  pricingModel: 'FLAT',
                  metric: 'FIXED',
                  amountMinor: 12345n,
                  displayOrder: 1,
                  tiers: [],
                },
              ],
            },
          }),
        ),
      },
    };
    const result = await serviceWith(prisma).guidedCatalog('workspace-a');
    expect(result.components[0]).toMatchObject({
      catalogAmountCad: '123.45',
      capabilityCode: 'COMPLIANCE_OPERATIONS',
      revenueCategory: 'SAAS',
    });
    expect(JSON.stringify(result)).not.toMatch(/moneyMinorValue|roleCost/i);
    expect(
      prisma.commercialSimulationWorkspace.findUnique,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'workspace-a' } }),
    );
  });

  it('offers only structurally compatible published cost authorities', async () => {
    const base = {
      versionNumber: 1,
      methodologyCode: 'direct-cost',
      publishedAt: new Date(),
      set: { name: 'Direct cost', code: 'DIRECT_COST' },
    };
    const findCostVersions = jest.fn((query: unknown) => {
      void query;
      return Promise.resolve([
        {
          ...base,
          id: 'compatible-v2',
          methodologyVersion: 'v2',
          values: [
            {
              assumptionCode: 'LOADED_DIRECT_DELIVERY_COST',
              assumptionVersion: 'v1',
              scopeKey: 'ROLE:DELIVERY_PROFESSIONAL',
              valueType: 'MONEY',
              currency: 'CAD',
            },
          ],
        },
        {
          ...base,
          id: 'legacy-incompatible-v1',
          methodologyVersion: 'v1',
          values: [
            {
              assumptionCode: 'LOADED_DIRECT_DELIVERY_COST',
              assumptionVersion: 'v1',
              scopeKey: 'ROLE:DELIVERY_PROFESSIONAL',
              valueType: 'MONEY',
              currency: 'CAD',
            },
          ],
        },
      ]);
    });
    const prisma = {
      $transaction: jest.fn((calls: Promise<unknown>[]) => Promise.all(calls)),
      commercialCostAssumptionVersion: {
        findMany: findCostVersions,
      },
      commercialValuationAssumptionVersion: {
        findMany: jest.fn(() => Promise.resolve([])),
      },
      commercialSimulationWorkspace: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            currency: 'CAD',
            priceBookVersion: {
              id: 'version-a',
              status: 'ACTIVE',
              components: [
                {
                  id: 'component-a',
                  code: 'DOCUMENT_COMPLIANCE_DELIVERY_HOUR',
                  nameFr: 'Livraison',
                  nameEn: 'Delivery',
                  descriptionFr: null,
                  capability: { code: 'COMPLIANCE_OPERATIONS' },
                  revenueCategory: 'PROFESSIONAL_SERVICE',
                  chargeType: 'ONE_TIME',
                  billingPeriod: null,
                  pricingModel: 'PER_UNIT',
                  metric: 'HOUR',
                  amountMinor: 10000n,
                  displayOrder: 1,
                  tiers: [],
                },
              ],
            },
          }),
        ),
      },
    };
    const result = await serviceWith(prisma).guidedCatalog('workspace-a');
    expect(result.assumptions.cost.map((item) => item.id)).toEqual([
      'compatible-v2',
    ]);
    expect(result.assumptions.costCompatibilityWarnings).toEqual([
      expect.objectContaining({ id: 'legacy-incompatible-v1' }),
    ]);
    const costQuery = findCostVersions.mock.calls[0][0] as {
      where: { configurationDeployments: { some: Record<string, string> } };
    };
    expect(costQuery.where.configurationDeployments.some).toEqual({
      priceBookVersionId: 'version-a',
      status: 'PUBLISHED',
    });
    const compliance = result.readiness.find(
      (item) => item.familyCode === 'COMPLIANCE',
    );
    expect(compliance?.price.status).toBe('READY');
    expect(compliance?.cost.status).toBe('READY');
    expect(compliance?.warnings.join(' ')).toMatch(/incompatible/i);
  });

  it('rejects a future commercial family before persisting a guided scenario', async () => {
    const prisma = {
      commercialSimulationWorkspace: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            currency: 'CAD',
            priceBookVersionId: 'version-a',
            scenarios: [{ lines: [] }],
          }),
        ),
      },
    };
    await expect(
      serviceWith(prisma).configureGuidedScenario(
        'workspace-a',
        'scenario-a',
        {
          lockVersion: 0,
          familyCodes: ['NETWORK'],
          catalogLines: [],
          customLines: [],
          driverValues: [],
        },
        { userId: 'super-admin' },
      ),
    ).rejects.toEqual(
      new BadRequestException('COMMERCIAL_FAMILY_NOT_SELECTABLE'),
    );
  });

  it('rejects a catalog component outside the workspace PriceBookVersion', async () => {
    const prisma = {
      commercialSimulationWorkspace: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            currency: 'CAD',
            priceBookVersionId: 'version-a',
            scenarios: [{ lines: [] }],
          }),
        ),
      },
      commercialCapability: {
        findMany: jest.fn(() =>
          Promise.resolve([
            { id: 'capability-a', code: 'COMPLIANCE_OPERATIONS' },
          ]),
        ),
      },
      priceComponent: { findMany: jest.fn(() => Promise.resolve([])) },
    };
    await expect(
      serviceWith(prisma).configureGuidedScenario(
        'workspace-a',
        'scenario-a',
        {
          lockVersion: 0,
          familyCodes: ['COMPLIANCE'],
          catalogLines: [{ priceComponentId: 'foreign-component' }],
          customLines: [],
          driverValues: [],
        },
        { userId: 'super-admin' },
      ),
    ).rejects.toEqual(new BadRequestException('CATALOG_COMPONENT_INVALID'));
    expect(prisma.priceComponent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: { in: ['foreign-component'] },
          priceBookVersionId: 'version-a',
        },
      }),
    );
  });

  it('preserves explicitly declared provenance for guided flat catalog lines', async () => {
    const components = [
      {
        id: 'subscription',
        capabilityId: 'capability-a',
        capability: { code: 'COMPLIANCE_OPERATIONS' },
        code: 'DOCUMENT_COMPLIANCE_SUBSCRIPTION',
        nameFr: 'Subscription',
        nameEn: 'Subscription',
        pricingModel: 'FLAT',
        chargeType: 'RECURRING',
        revenueCategory: 'SAAS',
        billingPeriod: 'MONTH',
        metric: 'FIXED',
        tierMode: null,
      },
      {
        id: 'implementation',
        capabilityId: 'capability-a',
        capability: { code: 'COMPLIANCE_OPERATIONS' },
        code: 'DOCUMENT_COMPLIANCE_IMPLEMENTATION',
        nameFr: 'Implementation',
        nameEn: 'Implementation',
        pricingModel: 'FLAT',
        chargeType: 'ONE_TIME',
        revenueCategory: 'IMPLEMENTATION',
        billingPeriod: null,
        metric: 'FIXED',
        tierMode: null,
      },
    ];
    const prisma = {
      commercialSimulationWorkspace: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            currency: 'CAD',
            priceBookVersionId: 'version-a',
            scenarios: [{ lines: [] }],
          }),
        ),
      },
      commercialCapability: {
        findMany: jest.fn(() =>
          Promise.resolve([
            { id: 'capability-a', code: 'COMPLIANCE_OPERATIONS' },
          ]),
        ),
      },
      priceComponent: { findMany: jest.fn(() => Promise.resolve(components)) },
    };
    const service = serviceWith(prisma);
    const configure = jest
      .spyOn(service, 'configureScenario')
      .mockResolvedValue({ id: 'scenario-a' } as never);

    await service.configureGuidedScenario(
      'workspace-a',
      'scenario-a',
      {
        lockVersion: 0,
        familyCodes: ['COMPLIANCE'],
        catalogLines: components.map((component) => ({
          priceComponentId: component.id,
          quantity: '1',
          commercialQuantityBasis: 'DECLARED' as const,
        })),
        customLines: [],
        driverValues: [],
      },
      { userId: 'super-admin' },
    );

    const payload = configure.mock.calls[0][2];
    expect(payload.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          componentCode: 'DOCUMENT_COMPLIANCE_SUBSCRIPTION',
          quantity: '1',
          quantityUnit: 'FIXED',
          commercialQuantityBasis: 'DECLARED',
        }),
        expect.objectContaining({
          componentCode: 'DOCUMENT_COMPLIANCE_IMPLEMENTATION',
          quantity: '1',
          quantityUnit: 'FIXED',
          commercialQuantityBasis: 'DECLARED',
        }),
      ]),
    );
  });

  it('preserves explicit DECLARED provenance for guided professional services without inferring it', async () => {
    const prisma = {
      commercialSimulationWorkspace: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            currency: 'CAD',
            priceBookVersionId: 'version-a',
            scenarios: [{ lines: [] }],
          }),
        ),
      },
      commercialCapability: { findMany: jest.fn(() => Promise.resolve([])) },
    };
    const service = serviceWith(prisma);
    const configure = jest
      .spyOn(service, 'configureScenario')
      .mockResolvedValue({ id: 'scenario-a' } as never);

    await service.configureGuidedScenario(
      'workspace-a',
      'scenario-a',
      {
        lockVersion: 0,
        familyCodes: ['PROFESSIONAL_SERVICES'],
        catalogLines: [],
        customLines: [
          {
            name: 'Delivery',
            source: 'PROFESSIONAL_SERVICE',
            pricingModel: 'PER_UNIT',
            chargeType: 'ONE_TIME',
            revenueCategory: 'PROFESSIONAL_SERVICE',
            metric: 'HOUR',
            quantity: '2',
            commercialQuantityBasis: 'DECLARED',
            unitAmountCad: '150.00',
            justification: 'Explicit delivery effort',
          },
        ],
        driverValues: [],
      },
      { userId: 'super-admin' },
    );

    expect(configure.mock.calls[0][2].lines).toEqual([
      expect.objectContaining({
        quantity: '2',
        quantityUnit: 'HOUR',
        commercialQuantityBasis: 'DECLARED',
      }),
    ]);
  });

  it('refuses to archive the selected scenario without deleting evidence', async () => {
    const tx = {
      commercialSimulationWorkspace: {
        findUnique: jest.fn(() =>
          Promise.resolve({ selectedScenarioId: 'scenario-a' }),
        ),
      },
      commercialSimulationScenario: { updateMany: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    await expect(
      serviceWith(prisma).archiveScenario(
        'workspace-a',
        'scenario-a',
        { lockVersion: 0 },
        { userId: 'super-admin' },
      ),
    ).rejects.toThrow('SELECTED_SCENARIO_CANNOT_BE_ARCHIVED');
    expect(tx.commercialSimulationScenario.updateMany).not.toHaveBeenCalled();
  });

  it('requires structured custom-line semantics and a non-blank justification', async () => {
    const prisma = {
      commercialSimulationWorkspace: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            currency: 'CAD',
            priceBookVersionId: 'version-a',
            scenarios: [{ lines: [] }],
          }),
        ),
      },
      commercialCapability: {
        findMany: jest.fn(() =>
          Promise.resolve([
            { id: 'capability-a', code: 'COMPLIANCE_OPERATIONS' },
          ]),
        ),
      },
    };
    await expect(
      serviceWith(prisma).configureGuidedScenario(
        'workspace-a',
        'scenario-a',
        {
          lockVersion: 0,
          familyCodes: ['COMPLIANCE'],
          catalogLines: [],
          customLines: [
            {
              name: 'Specialized integration support',
              source: 'CUSTOM_COMPONENT',
              pricingModel: 'FLAT',
              chargeType: 'ONE_TIME',
              revenueCategory: 'OTHER_ONE_TIME',
              unitAmountCad: '1200.00',
              justification: '   ',
            },
          ],
          driverValues: [],
        },
        { userId: 'super-admin' },
      ),
    ).rejects.toEqual(
      new BadRequestException('CUSTOM_LINE_JUSTIFICATION_REQUIRED'),
    );
  });

  it('does not reuse a stale run when capability-dependent value applicability changes', async () => {
    const runs = new Map<string, Record<string, unknown>>();
    const scenario = {
      id: 'scenario-a',
      lockVersion: 1,
      workspace: {
        id: 'workspace-a',
        lockVersion: 1,
        priceBookVersionId: 'price-book-version-a',
        currency: 'CAD',
        priceBookVersion: { components: [] },
      },
      lines: [
        {
          id: 'line-a',
          source: 'CUSTOM_COMPONENT',
          componentCode: 'CUSTOM-A',
          componentNameFr: 'Service personnalisé',
          componentNameEn: null,
          capability: null,
          priceComponentId: null,
          pricingModel: 'FLAT',
          chargeType: 'ONE_TIME',
          revenueCategory: 'OTHER_ONE_TIME',
          billingPeriod: null,
          metric: 'FIXED',
          tierMode: null,
          quantity: null,
          quantityUnit: null,
          proposedUnitAmountMinor: 100n,
          internalUse: false,
          distributable: false,
          distributionLimit: null,
          distributionMetric: null,
          commercialQuantityBasis: null,
          commercialRuleCode: null,
          commercialRuleVersion: null,
          justification: 'Test fixture',
          displayOrder: 0,
          costEfforts: [],
        },
      ],
      capabilities: [] as Array<{ capability: { code: string } }>,
      driverValues: [],
    };
    const findRun = jest.fn(
      ({
        where,
      }: {
        where: { scenarioId_calculationKey: { calculationKey: string } };
      }) =>
        Promise.resolve(
          runs.get(where.scenarioId_calculationKey.calculationKey) ?? null,
        ),
    );
    const tx = {
      $executeRaw: jest.fn(() => Promise.resolve(0)),
      commercialSimulationCalculationRun: {
        findUnique: findRun,
        aggregate: jest.fn(() => Promise.resolve({ _max: { sequence: null } })),
        create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          const run = {
            id: `run-${runs.size + 1}`,
            calculationKey: data.calculationKey,
            fingerprintVersion: data.fingerprintVersion,
            scenarioLockVersion: data.scenarioLockVersion,
            valueStatus: data.valueStatus,
            priceResult: {
              oneTimeTotalMinor: 0n,
              recurringMonthlyCadenceMinor: 0n,
              recurringAnnualCadenceMinor: 0n,
              monthlyRecurringEquivalentMinor: 0n,
              annualRecurringEquivalentMinor: 0n,
              estimatedUsageTotalMinor: 0n,
              firstYearCommitmentMinor: 0n,
            },
            lines: [],
            inputs: [],
          };
          runs.set(String(data.calculationKey), run);
          return Promise.resolve(run);
        }),
      },
    };
    const prisma = {
      commercialSimulationScenario: {
        findFirst: jest.fn(() => Promise.resolve(scenario)),
      },
      commercialCostAssumptionVersion: {
        findMany: jest.fn(() => Promise.resolve([])),
      },
      commercialSimulationCalculationRun: { findUnique: findRun },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = new CommercialSimulatorService(
      prisma as never,
      new ProposalPricingEngine(),
      {} as never,
    );

    const first = (await service.calculate(
      'workspace-a',
      'scenario-a',
      {},
      { userId: 'super-admin' },
    )) as unknown as Record<string, unknown>;
    expect(first.valueStatus).toBe('NOT_APPLICABLE');

    scenario.capabilities = [{ capability: { code: 'COMPLIANCE_OPERATIONS' } }];
    scenario.lockVersion = 2;
    const second = (await service.calculate(
      'workspace-a',
      'scenario-a',
      {},
      { userId: 'super-admin' },
    )) as unknown as Record<string, unknown>;

    expect(first.scenarioLockVersion).toBe(1);
    expect(first.scenarioLockVersion).not.toBe(scenario.lockVersion);
    expect(second.id).not.toBe(first.id);
    expect(second.calculationKey).not.toBe(first.calculationKey);
    expect(second.scenarioLockVersion).toBe(2);
    expect(second.valueStatus).toBe('UNAVAILABLE');
    expect(runs).toHaveProperty('size', 2);
  });

  it('compares only current Runs and marks missing or stale evidence explicitly', async () => {
    const line = {
      componentCode: 'COMPLIANCE_SUBSCRIPTION',
      componentNameFr: 'Conformité',
      quantity: '10',
      quantityUnit: 'SEAT',
      proposedUnitAmountMinor: 1000n,
      proposedExtendedAmountMinor: 10000n,
      chargeType: 'RECURRING',
      billingPeriod: 'MONTH',
      revenueCategory: 'SAAS',
    };
    const currentRun = {
      scenarioLockVersion: 1,
      calculatedAt: new Date('2027-01-01T00:00:00Z'),
      currency: 'CAD',
      lines: [line],
      inputs: [],
      priceResult: {
        oneTimeTotalMinor: 0n,
        recurringMonthlyCadenceMinor: 10000n,
        recurringAnnualCadenceMinor: 0n,
        annualRecurringEquivalentMinor: 120000n,
        firstYearCommitmentMinor: 120000n,
      },
      costResult: { firstYearCostMinor: 40000n },
      costStatus: 'COMPLETE',
      valueResults: [],
    };
    const scenarios = [
      {
        id: 'current',
        name: 'A',
        lockVersion: 1,
        capabilities: [{ capability: { code: 'COMPLIANCE_OPERATIONS' } }],
        lines: [line],
        runs: [currentRun],
      },
      {
        id: 'missing',
        name: 'B',
        lockVersion: 1,
        capabilities: [],
        lines: [],
        runs: [],
      },
      {
        id: 'stale',
        name: 'C',
        lockVersion: 2,
        capabilities: [],
        lines: [],
        runs: [currentRun],
      },
    ];
    const result = await serviceWith({
      commercialSimulationWorkspace: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            currency: 'CAD',
            selectedScenarioId: 'current',
            scenarios,
          }),
        ),
      },
    }).compare('workspace-a');

    expect(result.scenarios.map((scenario) => scenario.state)).toEqual([
      'CURRENT',
      'NOT_CALCULATED',
      'RECALCULATION_REQUIRED',
    ]);
    expect(result.scenarios[1].totals).toBeNull();
    expect(result.scenarios[2].lines).toEqual([]);
    expect(result.scenarios[0].totals).toMatchObject({
      monthlyRecurringMinor: '10000',
      annualRecurringMinor: '0',
      annualRecurringEquivalentMinor: '120000',
      firstYearMinor: '120000',
    });
    expect(result.components[0].scenarios).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scenarioName: 'A', included: true }),
        expect.objectContaining({ scenarioName: 'B', included: false }),
        expect.objectContaining({ scenarioName: 'C', included: false }),
      ]),
    );
  });

  it('blocks customer preview when selected Run evidence is missing or stale', async () => {
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce({
        selectedScenario: { lockVersion: 1, runs: [] },
      })
      .mockResolvedValueOnce({
        selectedScenario: {
          lockVersion: 2,
          runs: [{ scenarioLockVersion: 1 }],
        },
      })
      .mockResolvedValueOnce({
        selectedScenario: {
          lockVersion: 1,
          runs: [
            {
              scenarioLockVersion: 1,
              priceStatus: 'PARTIAL',
              priceResult: {},
            },
          ],
        },
      });
    const service = serviceWith({
      commercialSimulationWorkspace: { findUnique },
    });

    await expect(service.customerPreview('workspace-a')).rejects.toThrow(
      'CUSTOMER_PREVIEW_CALCULATION_REQUIRED',
    );
    await expect(service.customerPreview('workspace-a')).rejects.toThrow(
      'CUSTOMER_PREVIEW_RECALCULATION_REQUIRED',
    );
    await expect(service.customerPreview('workspace-a')).rejects.toThrow(
      'CUSTOMER_PREVIEW_PRICE_INCOMPLETE',
    );
  });

  it('presents monthly recurring charges with their annual equivalent', async () => {
    const prisma = {
      commercialSimulationWorkspace: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            organization: null,
            prospect: {
              legalName: 'Acme Inc.',
              displayName: 'Acme',
              contactName: null,
              contactEmail: null,
            },
            selectedScenario: {
              id: 'scenario-a',
              lockVersion: 1,
              families: [{ familyCode: 'COMPLIANCE' }],
              capabilities: [{ capability: { code: 'COMPLIANCE_OPERATIONS' } }],
              lines: [
                {
                  source: 'CATALOG_COMPONENT',
                  componentCode: 'DOCUMENT_COMPLIANCE_SUBSCRIPTION',
                  revenueCategory: 'SAAS',
                },
              ],
              runs: [
                {
                  scenarioLockVersion: 1,
                  priceStatus: 'COMPLETE',
                  currency: 'CAD',
                  lines: [],
                  inputs: [],
                  priceResult: {
                    oneTimeTotalMinor: 250000n,
                    recurringMonthlyCadenceMinor: 50000n,
                    recurringAnnualCadenceMinor: 0n,
                    annualRecurringEquivalentMinor: 600000n,
                    firstYearCommitmentMinor: 850000n,
                    firstYearIncludesEstimate: false,
                  },
                },
              ],
            },
          }),
        ),
      },
      commercialSimulationScenario: {
        findFirst: jest.fn(() =>
          Promise.resolve({
            families: [{ familyCode: 'COMPLIANCE' }],
            capabilities: [{ capability: { code: 'COMPLIANCE_OPERATIONS' } }],
            lines: [
              {
                source: 'CATALOG_COMPONENT',
                componentCode: 'DOCUMENT_COMPLIANCE_SUBSCRIPTION',
                revenueCategory: 'SAAS',
              },
            ],
          }),
        ),
      },
    };

    const preview = await serviceWith(prisma).customerPreview('workspace-a');
    expect(preview.totals).toMatchObject({
      oneTimeMinor: '250000',
      monthlyRecurringMinor: '50000',
      annualRecurringMinor: '0',
      annualRecurringEquivalentMinor: '600000',
      firstYearMinor: '850000',
    });
  });

  it('previews an explicitly requested calculated Prospect scenario without selecting it or exposing Cost evidence', async () => {
    const findWorkspace = jest.fn(() =>
      Promise.resolve({
        organization: null,
        prospect: {
          legalName: 'Groupe Boréal Services Conseils — TEST',
          displayName: 'Groupe Boréal Services Conseils — TEST',
          contactName: null,
          contactEmail: null,
        },
        createdBy: null,
        selectedScenario: null,
      }),
    );
    const findScenario = jest.fn(() =>
      Promise.resolve({
        id: 'scenario-professional',
        lockVersion: 3,
        families: [{ familyCode: 'PROFESSIONAL' }],
        capabilities: [],
        lines: [
          {
            source: 'CATALOG_COMPONENT',
            componentCode: 'CORO_PROFESSIONAL_ANNUAL',
            revenueCategory: 'SAAS',
          },
          {
            source: 'CATALOG_COMPONENT',
            componentCode: 'CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED',
            revenueCategory: 'IMPLEMENTATION',
          },
        ],
        runs: [
          {
            id: 'run-internal',
            scenarioLockVersion: 3,
            priceStatus: 'COMPLETE',
            costStatus: 'PARTIAL',
            costMethodology: 'direct-cost/v2',
            warningCodes: ['COST_PARTIAL_RECURRING_SAAS_NOT_CONFIGURED'],
            currency: 'CAD',
            lines: [
              {
                componentNameFr: 'CORO Professional',
                revenueCategory: 'SAAS',
                chargeType: 'RECURRING',
                billingPeriod: 'ANNUAL',
                quantityUnit: 'SITE',
                quantity: '125',
                proposedUnitAmountMinor: '14000',
                proposedExtendedAmountMinor: '1750000',
                estimatedCostMinor: '219000',
                displayOrder: 1,
              },
            ],
            inputs: [
              {
                driverCode: 'ACTIVE_SITES',
                labelFr: 'Sites actifs',
                labelEn: 'Active sites',
                integerValue: 125n,
                decimalValue: null,
                moneyMinorValue: null,
                booleanValue: null,
                textValue: null,
                unit: 'SITE',
              },
            ],
            priceResult: {
              oneTimeTotalMinor: 742500n,
              recurringMonthlyCadenceMinor: null,
              recurringAnnualCadenceMinor: 1750000n,
              annualRecurringEquivalentMinor: 1750000n,
              firstYearCommitmentMinor: 2492500n,
              firstYearIncludesEstimate: false,
            },
          },
        ],
      }),
    );
    const prisma = {
      commercialSimulationWorkspace: { findUnique: findWorkspace },
      commercialSimulationScenario: { findFirst: findScenario },
    };

    const preview = await serviceWith(prisma).customerPreview(
      'workspace-a',
      'scenario-professional',
    );

    expect(findScenario).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'scenario-professional', workspaceId: 'workspace-a' },
      }),
    );
    expect(preview.customer.displayName).toBe(
      'Groupe Boréal Services Conseils — TEST',
    );
    expect(preview.totals).toMatchObject({
      oneTimeMinor: '742500',
      annualRecurringEquivalentMinor: '1750000',
      firstYearMinor: '2492500',
    });
    expect(preview.solutions).toEqual([
      { labelFr: 'CORO Professional', labelEn: 'CORO Professional' },
    ]);
    expect(preview.inputs).toEqual([
      {
        labelFr: 'Capacité — jusqu’à',
        labelEn: 'Capacity — up to',
        value: '125',
        unit: 'sites actifs / active sites',
      },
    ]);
    expect(JSON.stringify(preview)).not.toMatch(
      /219000|direct-cost\/v2|COST_PARTIAL_RECURRING_SAAS_NOT_CONFIGURED|run-internal|estimatedCost/i,
    );
    expect(findWorkspace).toHaveBeenCalledTimes(1);
  });
});
