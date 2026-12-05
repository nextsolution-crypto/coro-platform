import { ClientTeamService } from './client-team.service';

function makePrisma() {
  const prisma: any = {
    building: {
      findMany: jest.fn(async ({ where }: any) => {
        const all = [
          { id: 'b1', name: 'Tour A' },
          { id: 'b2', name: 'Tour B' },
        ];
        return where.id?.in ? all.filter((b) => where.id.in.includes(b.id)) : all;
      }),
    },
    clientUser: {
      findMany: jest.fn(async () => []),
      findUnique: jest.fn(async () => null),
      findFirst: jest.fn(),
      create: jest.fn(async ({ data }: any) => ({ id: 'u-new', ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'u-1', ...data })),
    },
    auditLog: { create: jest.fn(async () => ({})) },
    incidentAuthorityAssignment: {
      findMany: jest.fn(async () => []),
      create: jest.fn(async ({ data }: any) => ({ id: 'a-new', ...data })),
      update: jest.fn(async () => ({})),
    },
    client: { findUnique: jest.fn(async () => ({ name: 'Client' })) },
    organization: { findUnique: jest.fn(async () => ({ name: 'Org' })) },
  };
  prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
  return prisma;
}

const corporate = {
  sub: 'corp',
  clientId: 'c1',
  organizationId: 'o1',
  role: 'CLIENT_CORPORATE',
};
const manager = { ...corporate, sub: 'mgr', role: 'CLIENT_MANAGER', buildingIds: ['b1'] };

describe('ClientTeamService — équipe de sécurité gérée par le client', () => {
  it('crée un compte sécurité limité aux bâtiments choisis et envoie l’invitation', async () => {
    const prisma = makePrisma();
    const email = { sendClientInvitation: jest.fn(async () => ({ success: true })) };
    const service = new ClientTeamService(prisma, email as any);
    const result = await service.createSecurityAccount(corporate, {
      email: 'Agent@Example.com',
      firstName: 'Ana',
      lastName: 'Roy',
      jobTitle: 'Sergente',
      securityRole: 'SECURITY_SUPERVISOR',
      buildingIds: ['b2'],
    });
    const data = prisma.clientUser.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      email: 'agent@example.com',
      role: 'CLIENT_MANAGER',
      securityRole: 'SECURITY_SUPERVISOR',
      buildingIds: ['b2'],
      jobTitle: 'Sergente',
      clientId: 'c1',
    });
    expect(data.password).not.toContain('a1!A');
    expect(email.sendClientInvitation).toHaveBeenCalledTimes(1);
    expect(result.invitationSent).toBe(true);
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });

  it('refuse un bâtiment hors du périmètre du gestionnaire', async () => {
    const service = new ClientTeamService(makePrisma(), { sendClientInvitation: jest.fn() } as any);
    await expect(
      service.createSecurityAccount(manager, {
        email: 'a@b.ca',
        firstName: 'A',
        lastName: 'B',
        securityRole: 'SECURITY_AGENT',
        buildingIds: ['b2'],
      }),
    ).rejects.toThrow('hors de votre périmètre');
  });

  it('refuse un compte sécurité comme gestionnaire d’équipe', async () => {
    const service = new ClientTeamService(makePrisma(), {} as any);
    await expect(
      service.list({ ...manager, securityRole: 'SECURITY_MANAGER' }),
    ).rejects.toThrow('réservée aux comptes de gestion');
  });

  it('refuse un courriel déjà utilisé', async () => {
    const prisma = makePrisma();
    prisma.clientUser.findUnique.mockResolvedValue({ id: 'x' });
    const service = new ClientTeamService(prisma, {} as any);
    await expect(
      service.createSecurityAccount(corporate, {
        email: 'a@b.ca',
        firstName: 'A',
        lastName: 'B',
        securityRole: 'SECURITY_AGENT',
        buildingIds: ['b1'],
      }),
    ).rejects.toThrow('existe déjà');
  });

  it('ne modifie jamais un compte de gestion', async () => {
    const prisma = makePrisma();
    prisma.clientUser.findFirst.mockResolvedValue({
      id: 'u-1',
      securityRole: null,
      buildingIds: ['b1'],
      isActive: true,
      sessionVersion: 0,
    });
    const service = new ClientTeamService(prisma, {} as any);
    await expect(
      service.updateSecurityAccount(corporate, 'u-1', { isActive: false }),
    ).rejects.toThrow('introuvable');
    expect(prisma.clientUser.update).not.toHaveBeenCalled();
  });

  it('désactiver un compte ferme ses sessions', async () => {
    const prisma = makePrisma();
    prisma.clientUser.findFirst.mockResolvedValue({
      id: 'u-1',
      securityRole: 'SECURITY_AGENT',
      buildingIds: ['b1'],
      isActive: true,
      sessionVersion: 3,
    });
    const service = new ClientTeamService(prisma, {} as any);
    await service.updateSecurityAccount(manager, 'u-1', { isActive: false });
    expect(prisma.clientUser.update.mock.calls[0][0].data).toMatchObject({
      isActive: false,
      sessionVersion: { increment: 1 },
    });
  });

  it('donne à l’agent le droit de déclencher un incident sur chacun de ses bâtiments', async () => {
    const prisma = makePrisma();
    const service = new ClientTeamService(prisma, { sendClientInvitation: jest.fn(async () => ({ success: true })) } as any);
    await service.createSecurityAccount(corporate, {
      email: 'agent@b.ca',
      firstName: 'A',
      lastName: 'B',
      securityRole: 'SECURITY_AGENT',
      buildingIds: ['b1', 'b2'],
    });
    const individual = prisma.clientUser.update.mock.calls.find((c: any) => c[0].data.incidentPermissions);
    expect(individual[0].data.incidentPermissions).toEqual(
      ['INCIDENT_COMMAND', 'INCIDENT_READ', 'INCIDENT_TASK_PARTICIPATE'],
    );
    const created = prisma.incidentAuthorityAssignment.create.mock.calls.map((c: any) => c[0].data);
    expect(created.map((d: any) => d.buildingId).sort()).toEqual(['b1', 'b2']);
    expect(created[0]).toMatchObject({
      incidentEventId: null,
      subjectType: 'CLIENT_USER',
      grantedByType: 'CLIENT_USER',
      grantedById: 'corp',
    });
    expect(created[0].permissions).not.toContain('PCA_ACTIVATE');
  });

  it('désactiver un compte révoque ses autorités Incident', async () => {
    const prisma = makePrisma();
    prisma.clientUser.findFirst.mockResolvedValue({
      id: 'u-1', securityRole: 'SECURITY_MANAGER', buildingIds: ['b1'], isActive: true, sessionVersion: 0,
    });
    prisma.clientUser.update.mockImplementation(async ({ data }: any) => ({
      id: 'u-1', securityRole: 'SECURITY_MANAGER', buildingIds: ['b1'], isActive: data.isActive ?? false, ...data,
    }));
    prisma.incidentAuthorityAssignment.findMany.mockResolvedValue([
      { id: 'a1', buildingId: 'b1', incidentEventId: null, permissions: ['INCIDENT_READ'] },
      { id: 'a2', buildingId: 'b1', incidentEventId: 'i1', permissions: ['INCIDENT_READ'] },
    ]);
    const service = new ClientTeamService(prisma, {} as any);
    await service.updateSecurityAccount(corporate, 'u-1', { isActive: false });
    const revoked = prisma.incidentAuthorityAssignment.update.mock.calls.map((c: any) => c[0]);
    expect(revoked.map((r: any) => r.where.id).sort()).toEqual(['a1', 'a2']);
    expect(revoked.every((r: any) => r.data.status === 'REVOKED')).toBe(true);
    expect(prisma.incidentAuthorityAssignment.create).not.toHaveBeenCalled();
  });
});
