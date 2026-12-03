import { ForbiddenException, Injectable } from '@nestjs/common';
import { DisplayPermission } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type SpatialActor = {
  userId: string;
  organizationId: string;
  role: string;
};

const TECHNICIAN_EXCLUDED_PERMISSIONS: string[] = [
  'DISPLAY_EMERGENCY_ACTIVATE',
  'DISPLAY_EMERGENCY_RESET',
  'DISPLAY_COMMAND',
];

/** Le technicien CORO (super administrateur) approuve lui-même ses plans Display. */
export const isCoroTechnician = (actor: { role?: string } | undefined) =>
  actor?.role === 'SUPER_ADMIN';

@Injectable()
export class SpatialAuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  async require(
    actor: SpatialActor,
    organizationId: string,
    buildingId: string,
    permission: DisplayPermission,
  ): Promise<void> {
    // Technicien CORO : les modules optionnels (dont Display) sont mis en place par CORO.
    // Le super administrateur actif a tous les droits Display chez tous les clients,
    // sauf les commandes d'urgence, qui restent aux personnes du bâtiment.
    if (
      actor?.userId &&
      actor.role === 'SUPER_ADMIN' &&
      !TECHNICIAN_EXCLUDED_PERMISSIONS.includes(permission as string)
    ) {
      const [technician, building] = await Promise.all([
        this.prisma.user.findFirst({
          where: { id: actor.userId, role: 'SUPER_ADMIN', isActive: true },
          select: { id: true },
        }),
        this.prisma.building.findFirst({
          where: { id: buildingId, organizationId },
          select: { id: true },
        }),
      ]);
      if (technician && building) return;
    }
    if (!actor?.userId || actor.organizationId !== organizationId) {
      throw new ForbiddenException('Accès spatial interdit.');
    }
    const authorized = await this.prisma.user.findFirst({
      where: {
        id: actor.userId,
        organizationId,
        isActive: true,
        organization: { isActive: true },
        displayPermissions: { has: permission },
        displayBuildingIds: { has: buildingId },
      },
      select: { id: true },
    });
    if (!authorized)
      throw new ForbiddenException(
        'Permission Display et affectation au bâtiment requises.',
      );
  }
}
