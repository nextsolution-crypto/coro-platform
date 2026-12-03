import { ForbiddenException } from '@nestjs/common';
import { SpatialAuthorizationService, isCoroTechnician } from './spatial-authorization.service';

describe('SpatialAuthorizationService — technicien CORO', () => {
  const build = (superAdmin: boolean, building = true) => {
    const prisma: any = {
      user: {
        findFirst: jest.fn(async ({ where }: any) =>
          where.role === 'SUPER_ADMIN' ? (superAdmin ? { id: 'u1' } : null) : null,
        ),
      },
      building: { findFirst: jest.fn(async () => (building ? { id: 'b1' } : null)) },
    };
    return { prisma, service: new SpatialAuthorizationService(prisma) };
  };
  const tech = { userId: 'u1', organizationId: 'coro-org', role: 'SUPER_ADMIN' };

  it('donne au super administrateur actif les droits Display chez un autre client', async () => {
    const { service } = build(true);
    await expect(service.require(tech, 'client-org', 'b1', 'DISPLAY_PLAN_PUBLISH' as any)).resolves.toBeUndefined();
  });

  it('exclut les commandes d’urgence du technicien', async () => {
    const { service } = build(true);
    await expect(service.require(tech, 'client-org', 'b1', 'DISPLAY_EMERGENCY_RESET' as any)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.require(tech, 'client-org', 'b1', 'DISPLAY_EMERGENCY_ACTIVATE' as any)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuse un rôle annoncé mais non confirmé en base, ou un bâtiment d’une autre organisation', async () => {
    await expect(build(false).service.require(tech, 'client-org', 'b1', 'DISPLAY_PLAN_PUBLISH' as any)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(build(true, false).service.require(tech, 'client-org', 'b1', 'DISPLAY_PLAN_PUBLISH' as any)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('seul le technicien CORO peut approuver sa propre publication', () => {
    expect(isCoroTechnician(tech)).toBe(true);
    expect(isCoroTechnician({ role: 'ADMIN' })).toBe(false);
  });
});
