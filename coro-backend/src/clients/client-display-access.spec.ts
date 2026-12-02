import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ClientsService } from './clients.service';

function setup(current: any) {
  const tx: any = {
    clientUser: { update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'cu1', ...data })) },
    auditLog: { create: jest.fn() },
  };
  const prisma: any = {
    clientUser: { findFirst: jest.fn().mockResolvedValue(current) },
    building: { findMany: jest.fn().mockResolvedValue([{ id: 'b1' }, { id: 'b2' }]) },
    $transaction: (fn: any) => fn(tx),
  };
  const svc: any = Object.create(ClientsService.prototype);
  svc.prisma = prisma;
  svc.assertOrganizationAdmin = jest.fn();
  svc.assertOwnership = jest.fn();
  return { svc, tx };
}
const actor = { userId: 'u1', organizationId: 'o1', role: 'ADMIN' };

describe('Accès CORO Display d’un compte client', () => {
  it('accorde la lecture des plans pour tous les bâtiments du client, avec journal', async () => {
    const { svc, tx } = setup({ id: 'cu1', displayPermissions: [], displayBuildingIds: [] });
    const res = await svc.updateClientUserDisplayAccess('c1', 'cu1', true, actor);
    expect(res.displayPermissions).toEqual(expect.arrayContaining(['DISPLAY_CLIENT_PLAN_READ', 'DISPLAY_CLIENT_PREVIEW']));
    expect(res.displayBuildingIds).toEqual(['b1', 'b2']);
    expect(tx.auditLog.create.mock.calls[0][0].data.action).toBe('CLIENT_USER_DISPLAY_ACCESS_GRANTED');
  });
  it('retire l’accès sans toucher aux autres droits Display', async () => {
    const { svc } = setup({ id: 'cu1', displayPermissions: ['DISPLAY_CLIENT_PLAN_READ', 'DISPLAY_READ'], displayBuildingIds: ['b1'] });
    const res = await svc.updateClientUserDisplayAccess('c1', 'cu1', false, actor);
    expect(res.displayPermissions).toEqual(['DISPLAY_READ']);
    expect(res.displayBuildingIds).toEqual([]);
  });
  it('refuse une valeur invalide ou un compte hors organisation', async () => {
    await expect(setup({ id: 'cu1', displayPermissions: [] }).svc.updateClientUserDisplayAccess('c1', 'cu1', 'oui', actor)).rejects.toBeInstanceOf(BadRequestException);
    await expect(setup(null).svc.updateClientUserDisplayAccess('c1', 'cu1', true, actor)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('Accès CORO Display par le super administrateur', () => {
  it('s’applique au client d’une autre organisation', async () => {
    const { svc, tx } = setup({ id: 'cu1', displayPermissions: [], displayBuildingIds: [] });
    svc.assertSuperAdmin = jest.fn();
    const res = await svc.updatePlatformClientUserDisplayAccess('org-demo', 'c1', 'cu1', true, { userId: 'sa', organizationId: 'org-internal', role: 'SUPER_ADMIN' });
    expect(res.displayBuildingIds).toEqual(['b1', 'b2']);
    expect(tx.auditLog.create.mock.calls[0][0].data.organizationId).toBe('org-demo');
  });
});
