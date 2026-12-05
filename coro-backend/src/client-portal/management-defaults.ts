import { Logger } from '@nestjs/common';
import type {
  ClientOperationalPermission,
  CorrectiveActionPermission,
  DisplayPermission,
  OperationalReviewPermission,
} from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Droits d'office des comptes de gestion (décision du 5 déc. 2026).
 *
 * Le responsable corporatif (tout le parc de sa fiche client) et le
 * gestionnaire (son portefeuille : les bâtiments où son courriel figure)
 * travaillent de façon autonome, sans attendre qu'une firme ou CORO leur
 * accorde leurs droits de base :
 *  - REX : créer, modifier, réviser, finaliser ;
 *  - actions correctives : toutes les étapes ;
 *  - Poste de sécurité (main courante, quarts, consignes, suivis, CORO
 *    Report) : toutes les permissions + une affectation par bâtiment ;
 *  - CORO Display côté client : seulement sur les bâtiments équipés d'écrans.
 *
 * Sentinelle Population n'est jamais accordée d'office (double contrôle
 * préparateur / approbateur). Les comptes de l'équipe de sécurité suivent
 * leur profil. Une affectation du Poste révoquée par CORO n'est pas rouverte.
 * Les droits déjà présents ne sont jamais retirés ici.
 */
export const MANAGEMENT_REX_PERMISSIONS: readonly OperationalReviewPermission[] = [
  'REX_CREATE',
  'REX_EDIT',
  'REX_REVIEW',
  'REX_FINALIZE',
];

export const MANAGEMENT_CORRECTIVE_ACTION_PERMISSIONS: readonly CorrectiveActionPermission[] = [
  'CORRECTIVE_ACTION_CREATE',
  'CORRECTIVE_ACTION_EDIT',
  'CORRECTIVE_ACTION_COMPLETE',
  'CORRECTIVE_ACTION_VERIFY',
  'CORRECTIVE_ACTION_CLOSE',
  'CORRECTIVE_ACTION_REPORT_GENERATE',
];

export const MANAGEMENT_OPERATIONAL_PERMISSIONS: readonly ClientOperationalPermission[] = [
  'INCIDENT_REPORT_READ',
  'INCIDENT_REPORT_CREATE',
  'INCIDENT_REPORT_EDIT',
  'INCIDENT_REPORT_REVIEW',
  'INCIDENT_REPORT_APPROVE',
  'INCIDENT_REPORT_EXPORT',
  'INCIDENT_REPORT_ADMIN',
  'OPERATIONAL_LOG_READ',
  'OPERATIONAL_LOG_CREATE',
  'OPERATIONAL_LOG_EDIT',
  'OPERATIONAL_LOG_ADMIN',
  'OPERATIONAL_SHIFT_READ',
  'OPERATIONAL_SHIFT_OPEN',
  'OPERATIONAL_SHIFT_EDIT_OWN',
  'OPERATIONAL_HANDOVER_PREPARE',
  'OPERATIONAL_HANDOVER_ACKNOWLEDGE',
  'OPERATIONAL_SHIFT_SUPERVISE',
  'OPERATIONAL_SHIFT_EXCEPTION_CLOSE',
  'OPERATIONAL_SHIFT_ADMIN',
  'OPERATIONAL_DIRECTIVE_READ',
  'OPERATIONAL_DIRECTIVE_CREATE',
  'OPERATIONAL_DIRECTIVE_EDIT',
  'OPERATIONAL_DIRECTIVE_REVIEW',
  'OPERATIONAL_DIRECTIVE_APPROVE',
  'OPERATIONAL_DIRECTIVE_PUBLISH',
  'OPERATIONAL_DIRECTIVE_REVOKE',
  'OPERATIONAL_DIRECTIVE_ACKNOWLEDGE',
  'OPERATIONAL_FOLLOWUP_READ',
  'OPERATIONAL_FOLLOWUP_CREATE',
  'OPERATIONAL_FOLLOWUP_ASSIGN',
  'OPERATIONAL_FOLLOWUP_EXECUTE',
  'OPERATIONAL_FOLLOWUP_VERIFY',
  'OPERATIONAL_FOLLOWUP_CLOSE',
];

export const MANAGEMENT_DISPLAY_PERMISSIONS: readonly DisplayPermission[] = [
  'DISPLAY_CLIENT_PLAN_READ',
  'DISPLAY_CLIENT_PREVIEW',
  'DISPLAY_CLIENT_LOCATION_READ',
  'DISPLAY_CLIENT_OBSERVATION_SUBMIT',
  'DISPLAY_CLIENT_OBSERVATION_READ',
  'DISPLAY_CLIENT_CONTENT_SUBMIT',
];

const GRANT_REASON = 'Compte de gestion : Poste de sécurité accordé d’office sur son périmètre (décision du 5 déc. 2026).';
const RECHECK_MS = 5 * 60_000;
const lastChecked = new Map<string, number>();
const logger = new Logger('ManagementDefaults');

export type ManagementIdentity = {
  id: string;
  organizationId: string;
  clientId: string;
  role: string;
  securityRole?: string | null;
  buildingIds?: string[] | null;
  operationalReviewPermissions?: OperationalReviewPermission[] | null;
  correctiveActionPermissions?: CorrectiveActionPermission[] | null;
  operationalPermissions?: ClientOperationalPermission[] | null;
  displayPermissions?: DisplayPermission[] | null;
  displayBuildingIds?: string[] | null;
};

export function isManagementAccount(user: Pick<ManagementIdentity, 'role' | 'securityRole'>) {
  return !user.securityRole && (user.role === 'CLIENT_CORPORATE' || user.role === 'CLIENT_MANAGER');
}

function merge<T extends string>(current: readonly T[] | null | undefined, wanted: readonly T[]) {
  const base = [...(current ?? [])];
  const next = [...new Set([...base, ...wanted])];
  return next.length === base.length ? null : next;
}

/**
 * Aligne les droits d'office d'un compte de gestion. Retourne true si la ligne
 * a changé (l'appelant relit alors le compte). Ne lève jamais : un échec est
 * journalisé et l'accès continue avec les droits déjà en place.
 */
export async function ensureManagementDefaults(
  prisma: PrismaService,
  user: ManagementIdentity,
  now = new Date(),
): Promise<boolean> {
  if (!isManagementAccount(user)) return false;
  const last = lastChecked.get(user.id);
  if (last && now.getTime() - last < RECHECK_MS) return false;
  try {
    const buildings = await prisma.building.findMany({
      where: {
        organizationId: user.organizationId,
        clientId: user.clientId,
        isActive: true,
        ...(user.role === 'CLIENT_CORPORATE' ? {} : { id: { in: user.buildingIds ?? [] } }),
      },
      select: { id: true },
    });
    const scope = buildings.map((building) => building.id);
    const screened = scope.length
      ? await prisma.displayLocation.findMany({
          where: { organizationId: user.organizationId, buildingId: { in: scope }, status: 'ACTIVE' },
          select: { buildingId: true },
          distinct: ['buildingId'],
        })
      : [];
    const displayScope = screened.map((location) => location.buildingId);

    const data: Record<string, unknown> = {};
    const rex = merge(user.operationalReviewPermissions, MANAGEMENT_REX_PERMISSIONS);
    if (rex) data.operationalReviewPermissions = rex;
    const actions = merge(user.correctiveActionPermissions, MANAGEMENT_CORRECTIVE_ACTION_PERMISSIONS);
    if (actions) data.correctiveActionPermissions = actions;
    if (scope.length) {
      const operational = merge(user.operationalPermissions, MANAGEMENT_OPERATIONAL_PERMISSIONS);
      if (operational) data.operationalPermissions = operational;
    }
    if (displayScope.length) {
      const display = merge(user.displayPermissions, MANAGEMENT_DISPLAY_PERMISSIONS);
      if (display) data.displayPermissions = display;
      const displayBuildings = merge(user.displayBuildingIds, displayScope);
      if (displayBuildings) data.displayBuildingIds = displayBuildings;
    }

    let changed = false;
    if (Object.keys(data).length) {
      await prisma.clientUser.update({ where: { id: user.id }, data });
      changed = true;
    }
    if (scope.length) {
      const existing = await prisma.clientOperationalBuildingAssignment.findMany({
        where: { organizationId: user.organizationId, clientUserId: user.id, buildingId: { in: scope } },
        select: { buildingId: true },
      });
      const covered = new Set(existing.map((assignment) => assignment.buildingId));
      const missing = scope.filter((buildingId) => !covered.has(buildingId));
      if (missing.length) {
        await prisma.clientOperationalBuildingAssignment.createMany({
          data: missing.map((buildingId) => ({
            organizationId: user.organizationId,
            buildingId,
            clientUserId: user.id,
            grantedByUserId: null,
            grantReason: GRANT_REASON,
          })),
          skipDuplicates: true,
        });
        changed = true;
      }
    }
    lastChecked.set(user.id, now.getTime());
    return changed;
  } catch (error) {
    logger.warn(`Droits d'office non alignés pour ${user.id} : ${(error as Error)?.message ?? error}`);
    return false;
  }
}

/** Réservé aux tests. */
export function resetManagementDefaultsCache() {
  lastChecked.clear();
}
