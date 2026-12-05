import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { AdminAuditService } from '../src/admin-audit/admin-audit.service';
import { PlatformAuthorityService } from '../src/auth/platform-authority.service';
import { CustomerNetworkService } from '../src/customer-network/customer-network.service';
import { PrismaService } from '../src/prisma/prisma.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
const describePostgres = databaseUrl ? describe : describe.skip;

describePostgres('Customer Network authority on PostgreSQL 16', () => {
  const prisma = databaseUrl
    ? new PrismaService({ datasources: { db: { url: databaseUrl } } })
    : new PrismaService();
  const platformIdentity = {
    requireFounderAuthority: jest.fn().mockResolvedValue(undefined),
  };
  const service = new CustomerNetworkService(
    prisma,
    new AdminAuditService(),
    platformIdentity as unknown as PlatformAuthorityService,
  );

  beforeAll(() => prisma.$connect());
  afterAll(() => prisma.$disconnect());

  async function fixture(label: string, buildingCount = 0) {
    const suffix = `${label}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const operator = await prisma.organization.create({
      data: { name: `CORO ${suffix}`, isInternal: true },
    });
    const organization = await prisma.organization.create({
      data: { name: `Client ${suffix}`, isInternal: false },
    });
    const founder = await prisma.user.create({
      data: {
        email: `founder-${suffix}@example.invalid`,
        password: 'synthetic-qa-only',
        firstName: 'QA',
        lastName: 'Founder',
        role: 'SUPER_ADMIN',
        organizationId: operator.id,
      },
    });
    const responsible = await prisma.user.create({
      data: {
        email: `network-${suffix}@example.invalid`,
        password: 'synthetic-qa-only',
        firstName: 'QA',
        lastName: 'Network',
        role: 'ADMIN',
        organizationId: organization.id,
      },
    });
    const otherAdmin = await prisma.user.create({
      data: {
        email: `admin-${suffix}@example.invalid`,
        password: 'synthetic-qa-only',
        firstName: 'QA',
        lastName: 'Admin',
        role: 'ADMIN',
        organizationId: organization.id,
      },
    });
    const client = await prisma.client.create({
      data: {
        name: `Client ${suffix}`,
        regulatoryRequirements: [],
        organizationId: organization.id,
      },
    });
    const portalUser = await prisma.clientUser.create({
      data: {
        email: `portal-${suffix}@example.invalid`,
        password: 'synthetic-qa-only',
        firstName: 'QA',
        lastName: 'Portal',
        role: 'CLIENT_CORPORATE',
        buildingIds: [],
        clientId: client.id,
        organizationId: organization.id,
      },
    });
    const buildings = buildingCount
      ? await prisma.$transaction(
          Array.from({ length: buildingCount }, (_, index) =>
            prisma.building.create({
              data: {
                name: `Building ${index.toString().padStart(3, '0')}`,
                address: `${index + 1} QA Street`,
                city: 'Montreal',
                province: 'QC',
                clientId: client.id,
                organizationId: organization.id,
              },
            }),
          ),
        )
      : [];
    return {
      organization,
      founder,
      responsible,
      otherAdmin,
      portalUser,
      buildings,
    };
  }

  async function activateAuthority(data: Awaited<ReturnType<typeof fixture>>) {
    const draft = await service.createDraft(
      { userId: data.founder.id },
      data.organization.id,
      {
        responsibleUserId: data.responsible.id,
        mandateReference: 'QA-NETWORK-MANDATE',
        reason: 'Mandat QA explicite et documente',
      },
    );
    return service.activate(
      { userId: data.founder.id },
      data.organization.id,
      draft.lockVersion,
      'Activation QA gouvernee distincte',
    );
  }

  const bootstrapInput = {
    code: 'INITIAL',
    name: 'Portefeuille initial',
    permissions: [
      'NETWORK_SUPERVISION_READ',
      'NETWORK_HIERARCHY_MANAGE',
      'NETWORK_ASSIGNMENT_MANAGE',
    ] as const,
    reason: 'Amorcage atomique approuve par le Founder',
  };

  it('bootstraps once, atomically, with audit provenance and no role fallback', async () => {
    const data = await fixture('bootstrap');
    await activateAuthority(data);

    await expect(
      service.bootstrapInitialPortfolio(
        { userId: data.otherAdmin.id },
        data.organization.id,
        { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const result = await service.bootstrapInitialPortfolio(
      { userId: data.responsible.id },
      data.organization.id,
      { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
    );
    expect(result.assignment).toMatchObject({
      userId: data.responsible.id,
      portfolioId: result.portfolio.id,
      scope: 'PORTFOLIO',
      status: 'ACTIVE',
    });
    expect(
      await prisma.adminAuditEvent.count({
        where: {
          action: 'CUSTOMER_NETWORK_INITIAL_PORTFOLIO_BOOTSTRAPPED',
          targetId: result.authority.id,
        },
      }),
    ).toBe(1);
    await expect(
      service.bootstrapInitialPortfolio(
        { userId: data.responsible.id },
        data.organization.id,
        {
          ...bootstrapInput,
          code: 'SECOND',
          permissions: [...bootstrapInput.permissions],
        },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('fails closed for DRAFT, revoked, disabled, and unjustified bootstrap attempts', async () => {
    const draftData = await fixture('draft-denial');
    await service.createDraft(
      { userId: draftData.founder.id },
      draftData.organization.id,
      {
        responsibleUserId: draftData.responsible.id,
        mandateReference: 'QA-NETWORK-DRAFT-DENIAL',
        reason: 'Mandat QA pour refus DRAFT',
      },
    );
    await expect(
      service.bootstrapInitialPortfolio(
        { userId: draftData.responsible.id },
        draftData.organization.id,
        { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const disabledData = await fixture('disabled-denial');
    await activateAuthority(disabledData);
    await prisma.user.update({
      where: { id: disabledData.responsible.id },
      data: { isActive: false },
    });
    await expect(
      service.bootstrapInitialPortfolio(
        { userId: disabledData.responsible.id },
        disabledData.organization.id,
        { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const reasonData = await fixture('reason-denial');
    await activateAuthority(reasonData);
    await expect(
      service.bootstrapInitialPortfolio(
        { userId: reasonData.responsible.id },
        reasonData.organization.id,
        {
          ...bootstrapInput,
          reason: '   ',
          permissions: [...bootstrapInput.permissions],
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    const revokedData = await fixture('revoked-denial');
    const authority = await activateAuthority(revokedData);
    await service.revokeAuthority(
      { userId: revokedData.founder.id },
      revokedData.organization.id,
      authority.lockVersion,
      'Revocation QA explicite avant amorcage',
    );
    await expect(
      service.bootstrapInitialPortfolio(
        { userId: revokedData.responsible.id },
        revokedData.organization.id,
        { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('requires a replacement before revoking the last assignment manager', async () => {
    const data = await fixture('replacement');
    await activateAuthority(data);
    const bootstrapped = await service.bootstrapInitialPortfolio(
      { userId: data.responsible.id },
      data.organization.id,
      { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
    );
    await expect(
      service.revokeAssignment(
        { userId: data.responsible.id },
        data.organization.id,
        bootstrapped.assignment.id,
        bootstrapped.assignment.lockVersion,
        'Tentative sans remplacement',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('governs additive CORO operator assignments without weakening customer tenant subjects', async () => {
    const data = await fixture('operator-assignment');
    await prisma.platformAuthorityConfiguration.create({
      data: {
        id: 'PRIMARY',
        operatorOrganizationId: data.founder.organizationId,
        founderUserId: data.founder.id,
        createdByUserId: data.founder.id,
        activatedByUserId: data.founder.id,
        activatedAt: new Date(),
        activationReason: 'Activation synthetique P-4.3',
        status: 'ACTIVE',
      },
    });
    await activateAuthority(data);
    const bootstrapped = await service.bootstrapInitialPortfolio(
      { userId: data.responsible.id },
      data.organization.id,
      { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
    );

    const assignment = await service.createAssignment(
      { userId: data.responsible.id },
      data.organization.id,
      {
        subjectType: 'OPERATOR_USER',
        operatorUserId: data.founder.id,
        scope: 'PORTFOLIO',
        portfolioId: bootstrapped.portfolio.id,
        permissions: ['NETWORK_SUPERVISION_READ'],
        reason: 'Supervision explicite ExerciseReport P-4.3',
      },
    );
    expect(assignment).toMatchObject({
      organizationId: data.organization.id,
      subjectType: 'OPERATOR_USER',
      operatorUserId: data.founder.id,
      userId: null,
      clientUserId: null,
      permissions: ['NETWORK_SUPERVISION_READ'],
      status: 'ACTIVE',
    });

    await expect(
      service.createAssignment(
        { userId: data.responsible.id },
        data.organization.id,
        {
          subjectType: 'OPERATOR_USER',
          operatorUserId: data.founder.id,
          scope: 'PORTFOLIO',
          portfolioId: bootstrapped.portfolio.id,
          permissions: ['NETWORK_ASSIGNMENT_MANAGE'],
          reason: 'Privilege operateur Network interdit',
        },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await service.revokeAssignment(
      { userId: data.responsible.id },
      data.organization.id,
      assignment.id,
      assignment.lockVersion,
      'Revocation operateur Network explicite',
    );
    expect(
      await prisma.customerPortfolioAssignment.findUnique({
        where: { id: assignment.id },
        select: { status: true, lockVersion: true },
      }),
    ).toEqual({ status: 'REVOKED', lockVersion: 1 });

    const concurrent = await Promise.allSettled([
      service.createAssignment(
        { userId: data.responsible.id },
        data.organization.id,
        {
          subjectType: 'OPERATOR_USER',
          operatorUserId: data.founder.id,
          scope: 'PORTFOLIO',
          portfolioId: bootstrapped.portfolio.id,
          permissions: ['NETWORK_SUPERVISION_READ'],
          reason: 'Affectation concurrente operateur numero un',
        },
      ),
      service.createAssignment(
        { userId: data.responsible.id },
        data.organization.id,
        {
          subjectType: 'OPERATOR_USER',
          operatorUserId: data.founder.id,
          scope: 'PORTFOLIO',
          portfolioId: bootstrapped.portfolio.id,
          permissions: ['NETWORK_SUPERVISION_READ'],
          reason: 'Affectation concurrente operateur numero deux',
        },
      ),
    ]);
    expect(
      concurrent.filter(({ status }) => status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      concurrent.filter(({ status }) => status === 'rejected'),
    ).toHaveLength(1);

    // The authority is immutable through product APIs. Remove this exact QA-only
    // fixture with trigger bypass so the independent Platform Authority suite can
    // bootstrap PRIMARY in the same disposable database process.
    await prisma.$transaction([
      prisma.$executeRawUnsafe(
        `SET LOCAL session_replication_role = 'replica'`,
      ),
      prisma.$executeRawUnsafe(
        `DELETE FROM "PlatformAuthorityConfiguration" WHERE "id" = 'PRIMARY'`,
      ),
    ]);
  });

  it('serializes concurrent attempts so exactly one succeeds', async () => {
    const data = await fixture('concurrency');
    await activateAuthority(data);
    const attempts = await Promise.allSettled([
      service.bootstrapInitialPortfolio(
        { userId: data.responsible.id },
        data.organization.id,
        { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
      ),
      service.bootstrapInitialPortfolio(
        { userId: data.responsible.id },
        data.organization.id,
        { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
      ),
    ]);
    expect(
      attempts.filter(({ status }) => status === 'fulfilled'),
    ).toHaveLength(1);
    expect(attempts.filter(({ status }) => status === 'rejected')).toHaveLength(
      1,
    );
    expect(
      await prisma.customerPortfolio.count({
        where: { organizationId: data.organization.id },
      }),
    ).toBe(1);
    expect(
      await prisma.customerPortfolioAssignment.count({
        where: { organizationId: data.organization.id },
      }),
    ).toBe(1);
  });

  it('rolls back portfolio and assignment when audit persistence fails', async () => {
    const data = await fixture('rollback');
    await activateAuthority(data);
    const failing = new CustomerNetworkService(
      prisma,
      {
        normalizeReason: (reason: string) => reason,
        record: () => Promise.reject(new Error('synthetic audit failure')),
      },
      platformIdentity as unknown as PlatformAuthorityService,
    );
    await expect(
      failing.bootstrapInitialPortfolio(
        { userId: data.responsible.id },
        data.organization.id,
        { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
      ),
    ).rejects.toThrow('synthetic audit failure');
    expect(
      await prisma.customerPortfolio.count({
        where: { organizationId: data.organization.id },
      }),
    ).toBe(0);
    expect(
      await prisma.customerPortfolioAssignment.count({
        where: { organizationId: data.organization.id },
      }),
    ).toBe(0);
  });

  it('derives a tenant-isolated 100-building supervision read model', async () => {
    const data = await fixture('hundred', 100);
    await activateAuthority(data);
    const bootstrapped = await service.bootstrapInitialPortfolio(
      { userId: data.responsible.id },
      data.organization.id,
      { ...bootstrapInput, permissions: [...bootstrapInput.permissions] },
    );
    const region = await service.createRegion(
      { userId: data.responsible.id },
      data.organization.id,
      { code: 'EAST', name: 'Region Est', reason: 'Region QA explicite' },
    );
    await service.linkRegion(
      { userId: data.responsible.id },
      data.organization.id,
      bootstrapped.portfolio.id,
      { regionId: region.id, reason: 'Lien QA explicite portfolio region' },
    );
    for (const building of data.buildings) {
      await service.addBuilding(
        { userId: data.responsible.id },
        data.organization.id,
        bootstrapped.portfolio.id,
        {
          regionId: region.id,
          buildingId: building.id,
          reason: 'Membership QA explicite du batiment',
        },
      );
    }
    await service.createAssignment(
      { userId: data.responsible.id },
      data.organization.id,
      {
        subjectType: 'CLIENT_USER',
        clientUserId: data.portalUser.id,
        scope: 'PORTFOLIO',
        portfolioId: bootstrapped.portfolio.id,
        permissions: ['NETWORK_SUPERVISION_READ'],
        reason: 'Lecture Network QA explicite',
      },
    );
    const observedBuilding = data.buildings[0];
    const requirement = await prisma.complianceRequirement.create({
      data: {
        scope: 'ORGANIZATION',
        scopeKey: `ORG:${data.organization.id}`,
        organizationId: data.organization.id,
        code: 'QA-DOCUMENT',
        name: 'Document QA',
        type: 'DOCUMENT',
      },
    });
    await prisma.$transaction([
      prisma.incidentEvent.create({
        data: {
          buildingId: observedBuilding.id,
          organizationId: data.organization.id,
          type: 'OTHER',
          triggeredBy: 'QA Network',
          occupantsSnapshot: [{ id: 'snapshot-occupant' }],
          teamSnapshot: {},
        },
      }),
      prisma.occupancyRecord.create({
        data: {
          buildingId: observedBuilding.id,
          organizationId: data.organization.id,
          type: 'VISITEUR',
          firstName: 'QA',
          lastName: 'Occupant',
        },
      }),
      prisma.buildingRequirement.create({
        data: {
          buildingId: observedBuilding.id,
          requirementId: requirement.id,
        },
      }),
      prisma.complianceEvidence.create({
        data: {
          organizationId: data.organization.id,
          buildingId: observedBuilding.id,
          requirementId: requirement.id,
          sourceType: 'MANUAL',
          sourceRecordId: `qa-${observedBuilding.id}`,
          occurredAt: new Date(),
          status: 'VALID',
        },
      }),
      prisma.correctiveAction.create({
        data: {
          organizationId: data.organization.id,
          buildingId: observedBuilding.id,
          category: 'GENERAL',
          title: 'Action QA Network',
          priority: 'CRITICAL',
          assignedTo: 'Responsable QA',
          dueDate: new Date(Date.now() - 86_400_000),
        },
      }),
    ]);
    const started = performance.now();
    const result = await service.supervision(
      { sub: data.portalUser.id, organizationId: data.organization.id },
      { page: 1, pageSize: 100 },
    );
    expect(result.total).toBe(100);
    expect(result.items).toHaveLength(100);
    expect(result.items[0]).toHaveProperty('incidentSummary.freshness');
    expect(result.items[0]).toHaveProperty('occupancySummary.freshness');
    expect(result.items[0]).toHaveProperty('documentSummary.freshness');
    expect(result.items[0]).toHaveProperty('actionSummary.freshness');
    const observed = result.items.find(({ id }) => id === observedBuilding.id)!;
    expect(observed.incidentSummary).toMatchObject({
      count: 1,
      active: 1,
      resolved: 0,
      freshness: 'CURRENT',
    });
    expect(observed.occupancySummary).toMatchObject({
      present: 1,
      freshness: 'CURRENT',
    });
    const unknown = result.items.find(({ id }) => id !== observedBuilding.id)!;
    expect(unknown.occupancySummary).toMatchObject({
      present: null,
      freshness: 'UNKNOWN',
    });
    expect(observed.documentSummary).toMatchObject({
      required: 1,
      evidence: 1,
      freshness: 'CURRENT',
    });
    expect(observed.actionSummary).toMatchObject({
      open: 1,
      overdue: 1,
      completed: 0,
      closed: 0,
      freshness: 'CURRENT',
    });
    const detail = await service.supervision(
      { sub: data.portalUser.id, organizationId: data.organization.id },
      { page: 1, pageSize: 1 },
      observedBuilding.id,
    );
    expect(detail.items[0].actionSummary.items).toEqual([
      expect.objectContaining({
        title: 'Action QA Network',
        status: 'PLANNED',
        priority: 'CRITICAL',
        responsible: 'Responsable QA',
        overdue: true,
        source: 'DIRECT',
      }),
    ]);
    await prisma.correctiveAction.updateMany({
      where: { buildingId: observedBuilding.id },
      data: { status: 'COMPLETED', closedAt: new Date() },
    });
    const afterClosure = await service.supervision(
      { sub: data.portalUser.id, organizationId: data.organization.id },
      { page: 1, pageSize: 1 },
      observedBuilding.id,
    );
    expect(afterClosure.items[0].actionSummary).toMatchObject({
      open: 0,
      overdue: 0,
      closed: 1,
    });
    const incident = await prisma.incidentEvent.findFirstOrThrow({
      where: { buildingId: observedBuilding.id },
    });
    await prisma.$transaction([
      prisma.incidentEvent.update({
        where: { id: incident.id },
        data: { status: 'RESOLVED', isActive: false, resolvedAt: new Date() },
      }),
      prisma.occupancyRecord.updateMany({
        where: { buildingId: observedBuilding.id, status: 'IN' },
        data: { status: 'OUT', checkedOutAt: new Date() },
      }),
    ]);
    const refreshed = await service.supervision(
      { sub: data.portalUser.id, organizationId: data.organization.id },
      { page: 1, pageSize: 100 },
    );
    const refreshedBuilding = refreshed.items.find(
      ({ id }) => id === observedBuilding.id,
    )!;
    expect(refreshedBuilding.incidentSummary).toMatchObject({
      count: 0,
      active: 0,
      resolved: 1,
      freshness: 'CURRENT',
    });
    expect(refreshedBuilding.occupancySummary).toMatchObject({
      present: 0,
      freshness: 'CURRENT',
    });
    expect(
      await prisma.incidentEvent.findUniqueOrThrow({
        where: { id: incident.id },
      }),
    ).toMatchObject({ occupantsSnapshot: [{ id: 'snapshot-occupant' }] });
    expect(performance.now() - started).toBeLessThan(2000);

    const other = await fixture('other-tenant', 1);
    await expect(
      service.supervision(
        { sub: other.portalUser.id, organizationId: data.organization.id },
        { page: 1, pageSize: 100 },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  }, 30_000);

  it('responsable corporatif : tout son parc, organisation du parc, aucun accès inter-clients', async () => {
    const data = await fixture('client-hierarchy', 3);
    await activateAuthority(data);
    const corporate = { sub: data.portalUser.id, organizationId: data.organization.id };

    // Un gestionnaire de la même fiche client ne voit que ses bâtiments.
    const manager = await prisma.clientUser.create({
      data: {
        email: `manager-${Date.now()}-${Math.random().toString(16).slice(2)}@example.invalid`,
        password: 'synthetic-qa-only', firstName: 'QA', lastName: 'Gestionnaire',
        role: 'CLIENT_MANAGER', buildingIds: [data.buildings[0].id],
        clientId: data.portalUser.clientId, organizationId: data.organization.id,
      },
    });
    // Un autre client de la même organisation : jamais visible.
    const otherClient = await prisma.client.create({
      data: { name: 'Autre client', regulatoryRequirements: [], organizationId: data.organization.id },
    });
    const stranger = await prisma.clientUser.create({
      data: {
        email: `stranger-${Date.now()}-${Math.random().toString(16).slice(2)}@example.invalid`,
        password: 'synthetic-qa-only', firstName: 'QA', lastName: 'Autre',
        role: 'CLIENT_CORPORATE', buildingIds: [],
        clientId: otherClient.id, organizationId: data.organization.id,
      },
    });

    expect(await service.hasClientAccess(corporate)).toMatchObject({ enabled: true, canManage: true, buildingCount: 3 });
    expect(await service.hasClientAccess({ sub: manager.id, organizationId: data.organization.id }))
      .toMatchObject({ enabled: true, canManage: false, buildingCount: 1 });

    const portfolio = await service.createClientPortfolio(corporate, { name: 'Bureaux' });
    const region = await service.createClientRegion(corporate, { name: 'Montréal' });
    expect(portfolio.clientId).toBe(data.portalUser.clientId);
    const placed = await service.placeClientBuilding(corporate, {
      buildingId: data.buildings[1].id, portfolioId: portfolio.id, regionId: region.id,
    });
    expect(placed).toMatchObject({ portfolioId: portfolio.id, regionId: region.id });

    const context: any = await service.clientManagementContext(corporate);
    expect(context.canManageHierarchy).toBe(true);
    expect(context.users.map((user: any) => user.id)).not.toContain(stranger.id);
    expect(context.memberships).toHaveLength(1);

    const filtered: any = await service.supervision(corporate, { page: 1, pageSize: 100, portfolioId: portfolio.id });
    expect(filtered.items.map((item: any) => item.id)).toEqual([data.buildings[1].id]);

    // Le gestionnaire n'organise pas le parc et ne délègue pas.
    await expect(
      service.createClientPortfolio({ sub: manager.id, organizationId: data.organization.id }, { name: 'Interdit' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    // Délégation vers un compte d'un autre client : refusée.
    await expect(
      service.createClientAssignment(corporate, {
        subjectType: 'CLIENT_USER', clientUserId: stranger.id, scope: 'BUILDING',
        buildingId: data.buildings[0].id, permissions: ['NETWORK_SUPERVISION_READ'],
        reason: 'Tentative inter-clients QA',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    // Délégation vers le gestionnaire : élargit son périmètre au portefeuille.
    await service.createClientAssignment(corporate, {
      subjectType: 'CLIENT_USER', clientUserId: manager.id, scope: 'PORTFOLIO',
      portfolioId: portfolio.id, permissions: ['NETWORK_SUPERVISION_READ'],
      reason: 'Délégation régionale QA',
    });
    expect(await service.hasClientAccess({ sub: manager.id, organizationId: data.organization.id }))
      .toMatchObject({ buildingCount: 2 });

    await service.removeClientBuildingPlacement(corporate, placed.id);
    expect((await service.clientManagementContext(corporate) as any).memberships).toHaveLength(0);
  }, 30_000);
});
