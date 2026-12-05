import { PrismaClient } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ClientTeamService } from '../src/client-portal/client-team.service';
import { ClientJwtGuard } from '../src/client-portal/client-jwt.guard';
import { IncidentService } from '../src/occupancy/incident.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'TEST_DATABASE_URL est obligatoire pour client-security-team.postgres-spec',
  );
}

/**
 * Équipe de sécurité gérée par le client : création réelle en base, portée
 * par bâtiment, contrainte « compte sécurité = CLIENT_MANAGER » et refus par
 * défaut des fonctions de gestion dans le garde du portail.
 */
describe('Comptes sécurité du portail client (Postgres)', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomUUID();
  const ids = {
    org: `sec-org-${suffix}`,
    client: `sec-client-${suffix}`,
    buildingA: `sec-building-a-${suffix}`,
    buildingB: `sec-building-b-${suffix}`,
    corporate: `sec-corporate-${suffix}`,
  };
  const email = { sendClientInvitation: jest.fn(async () => ({ success: true })) };
  const jwt = new JwtService({ secret: 'security-team-postgres-secret-at-least-32-chars' });
  let createdId = '';

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.organization.create({
      data: { id: ids.org, name: 'Security team org', licenseType: 'ENTREPRISE' },
    });
    await prisma.client.create({
      data: { id: ids.client, name: 'Security client', organizationId: ids.org, regulatoryRequirements: [] },
    });
    await prisma.building.createMany({
      data: [ids.buildingA, ids.buildingB].map((id, index) => ({
        id,
        name: `Tour ${index}`,
        address: '1 Test',
        city: 'Québec',
        province: 'QC',
        clientId: ids.client,
        organizationId: ids.org,
      })),
    });
    await prisma.clientUser.create({
      data: {
        id: ids.corporate,
        email: `sec-corp-${suffix}@example.invalid`,
        password: 'unused',
        firstName: 'Corpo',
        lastName: 'Rate',
        role: 'CLIENT_CORPORATE',
        clientId: ids.client,
        organizationId: ids.org,
      },
    });
  });

  afterAll(async () => {
    await prisma.incidentAuthorityAssignment.deleteMany({ where: { organizationId: ids.org } });
    await prisma.auditLog.deleteMany({ where: { organizationId: ids.org } });
    await prisma.clientUser.deleteMany({ where: { organizationId: ids.org } });
    await prisma.building.deleteMany({ where: { organizationId: ids.org } });
    await prisma.client.deleteMany({ where: { id: ids.client } });
    await prisma.organization.deleteMany({ where: { id: ids.org } });
    await prisma.$disconnect();
  });

  const actor = () => ({
    sub: ids.corporate,
    clientId: ids.client,
    organizationId: ids.org,
    role: 'CLIENT_CORPORATE',
  });

  it('crée un agent limité à un bâtiment, journalisé', async () => {
    const service = new ClientTeamService(prisma as any, email as any);
    const result = await service.createSecurityAccount(actor(), {
      email: `agent-${suffix}@example.invalid`,
      firstName: 'Agent',
      lastName: 'Console',
      jobTitle: 'Agent de console',
      securityRole: 'SECURITY_AGENT',
      buildingIds: [ids.buildingA],
    });
    createdId = result.member.id;
    const stored = await prisma.clientUser.findUniqueOrThrow({ where: { id: createdId } });
    expect(stored).toMatchObject({
      role: 'CLIENT_MANAGER',
      securityRole: 'SECURITY_AGENT',
      buildingIds: [ids.buildingA],
      jobTitle: 'Agent de console',
    });
    expect(
      await prisma.auditLog.count({
        where: { entityId: createdId, action: 'CLIENT_SECURITY_ACCOUNT_CREATED' },
      }),
    ).toBe(1);
    expect(stored.incidentPermissions.sort()).toEqual([
      'INCIDENT_COMMAND',
      'INCIDENT_READ',
      'INCIDENT_TASK_PARTICIPATE',
    ]);
    const assignments = await prisma.incidentAuthorityAssignment.findMany({
      where: { subjectId: createdId, status: 'ACTIVE' },
    });
    expect(assignments).toHaveLength(1);
    expect(assignments[0]).toMatchObject({
      buildingId: ids.buildingA,
      incidentEventId: null,
      grantedByType: 'CLIENT_USER',
      grantedById: ids.corporate,
    });
  });

  it('l’agent a l’autorité pour déclencher un incident dans son bâtiment seulement', async () => {
    const incidents = new IncidentService(prisma as any);
    await expect(
      incidents.requireIncidentAuthority({
        actorType: 'CLIENT_USER',
        actorId: createdId,
        organizationId: ids.org,
        buildingId: ids.buildingA,
        permission: 'INCIDENT_COMMAND',
      }),
    ).resolves.toBeTruthy();
    await expect(
      incidents.requireIncidentAuthority({
        actorType: 'CLIENT_USER',
        actorId: createdId,
        organizationId: ids.org,
        buildingId: ids.buildingB,
        permission: 'INCIDENT_COMMAND',
      }),
    ).rejects.toThrow();
    await expect(
      incidents.requireIncidentAuthority({
        actorType: 'CLIENT_USER',
        actorId: createdId,
        organizationId: ids.org,
        buildingId: ids.buildingA,
        permission: 'PCA_ACTIVATE',
      }),
    ).rejects.toThrow();
  });

  it('la base refuse un compte sécurité non limité aux bâtiments', async () => {
    await expect(
      prisma.clientUser.update({
        where: { id: createdId },
        data: { role: 'CLIENT_CORPORATE' },
      }),
    ).rejects.toThrow();
  });

  it('le garde refuse la gestion et accepte le registre', async () => {
    const stored = await prisma.clientUser.findUniqueOrThrow({ where: { id: createdId } });
    const token = jwt.sign({
      type: 'CLIENT',
      sub: createdId,
      organizationId: ids.org,
      sessionVersion: stored.sessionVersion,
    });
    const guard = new ClientJwtGuard(jwt, prisma as any);
    const context = (method: string, url: string) => ({
      switchToHttp: () => ({
        getRequest: () => ({
          method,
          originalUrl: url,
          headers: { authorization: `Bearer ${token}` },
        }),
      }),
    });
    await expect(
      guard.canActivate(context('GET', '/api/client-portal/dashboard') as any),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      guard.canActivate(context('POST', '/api/client-portal/projects/p1/sign') as any),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      guard.canActivate(
        context('GET', `/api/client-portal/buildings/${ids.buildingA}/sentinelle/occupancy/current`) as any,
      ),
    ).resolves.toBe(true);
  });

  it('désactiver le compte ferme ses sessions', async () => {
    const service = new ClientTeamService(prisma as any, email as any);
    const before = await prisma.clientUser.findUniqueOrThrow({ where: { id: createdId } });
    await service.updateSecurityAccount(actor(), createdId, { isActive: false });
    const after = await prisma.clientUser.findUniqueOrThrow({ where: { id: createdId } });
    expect(after.isActive).toBe(false);
    expect(after.sessionVersion).toBe(before.sessionVersion + 1);
    expect(after.incidentPermissions).toEqual([]);
    expect(
      await prisma.incidentAuthorityAssignment.count({
        where: { subjectId: createdId, status: 'ACTIVE' },
      }),
    ).toBe(0);
  });
});
