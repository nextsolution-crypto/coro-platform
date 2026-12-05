import {
  ensureManagementDefaults,
  MANAGEMENT_CORRECTIVE_ACTION_PERMISSIONS,
  MANAGEMENT_DISPLAY_PERMISSIONS,
  MANAGEMENT_OPERATIONAL_PERMISSIONS,
  MANAGEMENT_REX_PERMISSIONS,
  resetManagementDefaultsCache,
} from './management-defaults';

function createPrisma() {
  return {
    building: { findMany: jest.fn() },
    displayLocation: { findMany: jest.fn().mockResolvedValue([]) },
    clientUser: { update: jest.fn() },
    clientOperationalBuildingAssignment: {
      findMany: jest.fn().mockResolvedValue([]),
      createMany: jest.fn(),
    },
  } as any;
}

const base = {
  organizationId: 'org-1',
  clientId: 'client-a',
  operationalReviewPermissions: [],
  correctiveActionPermissions: [],
  operationalPermissions: [],
  displayPermissions: [],
  displayBuildingIds: [],
};

describe('Droits d’office des comptes de gestion', () => {
  beforeEach(() => resetManagementDefaultsCache());

  it('le corporatif reçoit REX, actions correctives et Poste de sécurité sur tout le parc de sa fiche client', async () => {
    const prisma = createPrisma();
    prisma.building.findMany.mockResolvedValue([{ id: 'b1' }, { id: 'b2' }]);
    await expect(
      ensureManagementDefaults(prisma, { ...base, id: 'corpo', role: 'CLIENT_CORPORATE', securityRole: null, buildingIds: [] }),
    ).resolves.toBe(true);
    expect(prisma.building.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: 'org-1', clientId: 'client-a', isActive: true },
    }));
    expect(prisma.clientUser.update).toHaveBeenCalledWith({
      where: { id: 'corpo' },
      data: {
        operationalReviewPermissions: [...MANAGEMENT_REX_PERMISSIONS],
        correctiveActionPermissions: [...MANAGEMENT_CORRECTIVE_ACTION_PERMISSIONS],
        operationalPermissions: [...MANAGEMENT_OPERATIONAL_PERMISSIONS],
      },
    });
    expect(prisma.clientOperationalBuildingAssignment.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: [
        expect.objectContaining({ buildingId: 'b1', clientUserId: 'corpo', grantedByUserId: null }),
        expect.objectContaining({ buildingId: 'b2', clientUserId: 'corpo', grantedByUserId: null }),
      ],
      skipDuplicates: true,
    }));
  });

  it('le gestionnaire est limité à son portefeuille ; Display seulement sur les bâtiments équipés d’écrans', async () => {
    const prisma = createPrisma();
    prisma.building.findMany.mockResolvedValue([{ id: 'b1' }]);
    prisma.displayLocation.findMany.mockResolvedValue([{ buildingId: 'b1' }]);
    prisma.clientOperationalBuildingAssignment.findMany.mockResolvedValue([{ buildingId: 'b1' }]);
    await ensureManagementDefaults(prisma, { ...base, id: 'gest', role: 'CLIENT_MANAGER', securityRole: null, buildingIds: ['b1'] });
    expect(prisma.building.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ clientId: 'client-a', id: { in: ['b1'] } }),
    }));
    expect(prisma.clientUser.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        displayPermissions: [...MANAGEMENT_DISPLAY_PERMISSIONS],
        displayBuildingIds: ['b1'],
      }),
    }));
    expect(prisma.clientOperationalBuildingAssignment.createMany).not.toHaveBeenCalled();
  });

  it('n’accorde rien d’office aux comptes de l’équipe de sécurité', async () => {
    const prisma = createPrisma();
    await expect(
      ensureManagementDefaults(prisma, { ...base, id: 'agent', role: 'CLIENT_MANAGER', securityRole: 'SECURITY_AGENT', buildingIds: ['b1'] }),
    ).resolves.toBe(false);
    expect(prisma.building.findMany).not.toHaveBeenCalled();
    expect(prisma.clientUser.update).not.toHaveBeenCalled();
  });

  it('ne réécrit rien quand tout est déjà en place, et ne bloque jamais l’accès en cas d’erreur', async () => {
    const prisma = createPrisma();
    prisma.building.findMany.mockResolvedValue([{ id: 'b1' }]);
    prisma.clientOperationalBuildingAssignment.findMany.mockResolvedValue([{ buildingId: 'b1' }]);
    await expect(ensureManagementDefaults(prisma, {
      ...base,
      id: 'corpo',
      role: 'CLIENT_CORPORATE',
      securityRole: null,
      operationalReviewPermissions: [...MANAGEMENT_REX_PERMISSIONS],
      correctiveActionPermissions: [...MANAGEMENT_CORRECTIVE_ACTION_PERMISSIONS],
      operationalPermissions: [...MANAGEMENT_OPERATIONAL_PERMISSIONS],
    })).resolves.toBe(false);
    expect(prisma.clientUser.update).not.toHaveBeenCalled();

    const failing = createPrisma();
    failing.building.findMany.mockRejectedValue(new Error('base indisponible'));
    await expect(
      ensureManagementDefaults(failing, { ...base, id: 'gest', role: 'CLIENT_MANAGER', securityRole: null, buildingIds: ['b1'] }),
    ).resolves.toBe(false);
  });
});
