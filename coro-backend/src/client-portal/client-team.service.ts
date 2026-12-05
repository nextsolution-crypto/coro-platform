import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClientSecurityRole, IncidentPermission, Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from './email.service';
import { CLIENT_SECURITY_ROLE_LABELS } from './client-security-access';

export interface ClientTeamActor {
  sub: string;
  clientId: string;
  organizationId: string;
  role: string;
  securityRole?: string | null;
  buildingIds?: string[];
}

export interface SecurityAccountInput {
  email?: unknown;
  firstName?: unknown;
  lastName?: unknown;
  jobTitle?: unknown;
  securityRole?: unknown;
  buildingIds?: unknown;
  isActive?: unknown;
}

const SECURITY_ROLES = Object.keys(
  CLIENT_SECURITY_ROLE_LABELS,
) as ClientSecurityRole[];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Autorités CORO Incident accordées d'office selon le profil (décision du
 * 4 déc. 2026) : l'agent à la console, devant le panneau d'alarme, est en
 * première ligne et doit pouvoir déclencher. Sergent et lieutenant ont les
 * mêmes droits (profil Superviseur). L'activation du PCA reste au
 * responsable de la sécurité.
 */
export const SECURITY_INCIDENT_PERMISSIONS: Record<ClientSecurityRole, IncidentPermission[]> = {
  SECURITY_AGENT: ['INCIDENT_READ', 'INCIDENT_TASK_PARTICIPATE', 'INCIDENT_COMMAND'],
  SECURITY_SUPERVISOR: [
    'INCIDENT_READ',
    'INCIDENT_TASK_PARTICIPATE',
    'INCIDENT_SUPERVISE',
    'INCIDENT_COMMAND',
  ],
  SECURITY_MANAGER: [
    'INCIDENT_READ',
    'INCIDENT_TASK_PARTICIPATE',
    'INCIDENT_SUPERVISE',
    'INCIDENT_COMMAND',
    'PCA_ACTIVATE',
  ],
};

const TEAM_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  securityRole: true,
  jobTitle: true,
  buildingIds: true,
  isActive: true,
  createdAt: true,
} as const;

/**
 * Équipe du portail client : le client gère lui-même les comptes de son
 * équipe de sécurité (agents, superviseurs, responsables). Les comptes de
 * gestion restent créés par CORO ou par le conseiller.
 */
@Injectable()
export class ClientTeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
  ) {}

  async list(actor: ClientTeamActor) {
    this.assertManager(actor);
    const buildings = await this.manageableBuildings(actor);
    const scope = new Set(buildings.map((b) => b.id));
    const users = await this.prisma.clientUser.findMany({
      where: { clientId: actor.clientId, organizationId: actor.organizationId },
      select: TEAM_SELECT,
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    const visible = users.filter((user) => {
      if (actor.role === 'CLIENT_CORPORATE') return true;
      if (user.id === actor.sub) return true;
      return (
        user.securityRole !== null &&
        user.buildingIds.length > 0 &&
        user.buildingIds.every((id) => scope.has(id))
      );
    });
    return {
      buildings,
      roles: SECURITY_ROLES.map((code) => ({
        code,
        label: CLIENT_SECURITY_ROLE_LABELS[code],
      })),
      members: visible.map((user) => ({
        ...user,
        manageable: user.securityRole !== null && user.id !== actor.sub,
      })),
    };
  }

  async createSecurityAccount(actor: ClientTeamActor, input: SecurityAccountInput) {
    this.assertManager(actor);
    const email = this.text(input.email, 'Le courriel', 200).toLowerCase();
    if (!EMAIL_PATTERN.test(email)) {
      throw new BadRequestException('Le courriel est invalide.');
    }
    const firstName = this.text(input.firstName, 'Le prénom', 80);
    const lastName = this.text(input.lastName, 'Le nom', 80);
    const jobTitle = this.optionalText(input.jobTitle, 80);
    const securityRole = this.securityRole(input.securityRole);
    const buildingIds = await this.buildingScope(actor, input.buildingIds);

    const existing = await this.prisma.clientUser.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('Un compte existe déjà pour ce courriel.');
    }

    const temporaryPassword = `${randomBytes(9).toString('base64url')}a1!A`;
    const password = await bcrypt.hash(temporaryPassword, 10);
    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.clientUser.create({
        data: {
          email,
          password,
          firstName,
          lastName,
          jobTitle,
          role: 'CLIENT_MANAGER',
          securityRole,
          buildingIds,
          clientId: actor.clientId,
          organizationId: actor.organizationId,
        },
        select: TEAM_SELECT,
      });
      await tx.auditLog.create({
        data: {
          action: 'CLIENT_SECURITY_ACCOUNT_CREATED',
          entityType: 'ClientUser',
          entityId: user.id,
          description: `Compte sécurité créé (${CLIENT_SECURITY_ROLE_LABELS[securityRole]}).`,
          clientUserId: actor.sub,
          organizationId: actor.organizationId,
          metadata: {
            securityRole,
            buildingIds,
            jobTitle,
            incidentPermissions: SECURITY_INCIDENT_PERMISSIONS[securityRole],
          },
        },
      });
      await this.syncIncidentAuthority(tx, actor, {
        clientUserId: user.id,
        securityRole,
        buildingIds,
        isActive: true,
      });
      return user;
    });

    const [client, organization] = await Promise.all([
      this.prisma.client.findUnique({
        where: { id: actor.clientId },
        select: { name: true },
      }),
      this.prisma.organization.findUnique({
        where: { id: actor.organizationId },
        select: { name: true },
      }),
    ]);
    let invitationSent = true;
    try {
      const result = await this.email.sendClientInvitation({
        toEmail: email,
        toName: `${firstName} ${lastName}`.trim(),
        clientName: client?.name ?? 'CORO',
        temporaryPassword,
        organizationName: organization?.name ?? 'CORO',
      });
      invitationSent = result?.success !== false;
    } catch {
      invitationSent = false;
    }
    return { member: { ...created, manageable: true }, invitationSent };
  }

  async updateSecurityAccount(
    actor: ClientTeamActor,
    memberId: string,
    input: SecurityAccountInput,
  ) {
    this.assertManager(actor);
    if (memberId === actor.sub) {
      throw new ForbiddenException('Vous ne pouvez pas modifier votre propre compte ici.');
    }
    const current = await this.prisma.clientUser.findFirst({
      where: {
        id: memberId,
        clientId: actor.clientId,
        organizationId: actor.organizationId,
      },
      select: { ...TEAM_SELECT, sessionVersion: true },
    });
    if (!current || current.securityRole === null) {
      throw new NotFoundException('Compte sécurité introuvable.');
    }
    const manageable = await this.manageableBuildings(actor);
    const scope = new Set(manageable.map((b) => b.id));
    if (!current.buildingIds.every((id) => scope.has(id))) {
      throw new NotFoundException('Compte sécurité introuvable.');
    }

    const data: Record<string, unknown> = {};
    if (input.firstName !== undefined) data.firstName = this.text(input.firstName, 'Le prénom', 80);
    if (input.lastName !== undefined) data.lastName = this.text(input.lastName, 'Le nom', 80);
    if (input.jobTitle !== undefined) data.jobTitle = this.optionalText(input.jobTitle, 80);
    if (input.securityRole !== undefined) data.securityRole = this.securityRole(input.securityRole);
    if (input.buildingIds !== undefined) data.buildingIds = await this.buildingScope(actor, input.buildingIds);
    if (input.isActive !== undefined) {
      if (typeof input.isActive !== 'boolean') {
        throw new BadRequestException('Le statut du compte est invalide.');
      }
      data.isActive = input.isActive;
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Aucune modification demandée.');
    }

    const scopeChanged =
      (data.securityRole !== undefined && data.securityRole !== current.securityRole) ||
      (data.buildingIds !== undefined &&
        JSON.stringify([...(data.buildingIds as string[])].sort()) !==
          JSON.stringify([...current.buildingIds].sort())) ||
      (data.isActive !== undefined && data.isActive !== current.isActive);
    if (scopeChanged) data.sessionVersion = { increment: 1 };

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.clientUser.update({
        where: { id: memberId },
        data,
        select: TEAM_SELECT,
      });
      await this.syncIncidentAuthority(tx, actor, {
        clientUserId: memberId,
        securityRole: user.securityRole as ClientSecurityRole,
        buildingIds: user.buildingIds,
        isActive: user.isActive,
      });
      const { sessionVersion: _version, ...before } = current;
      await tx.auditLog.create({
        data: {
          action: 'CLIENT_SECURITY_ACCOUNT_UPDATED',
          entityType: 'ClientUser',
          entityId: memberId,
          description: 'Compte sécurité modifié par le client.',
          clientUserId: actor.sub,
          organizationId: actor.organizationId,
          metadata: JSON.parse(
            JSON.stringify({ before, after: user, sessionsRevoked: scopeChanged }),
          ),
        },
      });
      return user;
    });
    return { member: { ...updated, manageable: true } };
  }

  /**
   * Aligne les autorités CORO Incident d'un compte sécurité sur son profil :
   * permissions individuelles + une affectation « tout le bâtiment » par
   * bâtiment attribué. Bâtiment retiré ou compte désactivé : affectations
   * révoquées (jamais supprimées, pour la piste d'audit).
   */
  private async syncIncidentAuthority(
    tx: Prisma.TransactionClient,
    actor: ClientTeamActor,
    input: {
      clientUserId: string;
      securityRole: ClientSecurityRole;
      buildingIds: string[];
      isActive: boolean;
    },
  ) {
    const permissions = input.isActive
      ? [...SECURITY_INCIDENT_PERMISSIONS[input.securityRole]].sort()
      : [];
    const targets = new Set(input.isActive ? input.buildingIds : []);
    const now = new Date();
    await tx.clientUser.update({
      where: { id: input.clientUserId },
      data: { incidentPermissions: permissions },
    });
    const active = await tx.incidentAuthorityAssignment.findMany({
      where: {
        organizationId: actor.organizationId,
        subjectType: 'CLIENT_USER',
        subjectId: input.clientUserId,
        status: 'ACTIVE',
      },
      select: { id: true, buildingId: true, incidentEventId: true, permissions: true },
    });
    const covered = new Set<string>();
    for (const assignment of active) {
      const keep =
        assignment.incidentEventId === null &&
        targets.has(assignment.buildingId) &&
        !covered.has(assignment.buildingId);
      if (!keep && (assignment.incidentEventId === null || !input.isActive)) {
        await tx.incidentAuthorityAssignment.update({
          where: { id: assignment.id },
          data: {
            status: 'REVOKED',
            revokedByType: 'CLIENT_USER',
            revokedById: actor.sub,
            revokedAt: now,
            revocationReason: input.isActive
              ? 'Bâtiment retiré du compte sécurité par le client.'
              : 'Compte sécurité désactivé par le client.',
            lockVersion: { increment: 1 },
          },
        });
        continue;
      }
      if (!keep) continue;
      covered.add(assignment.buildingId);
      if ([...assignment.permissions].sort().join() !== permissions.join()) {
        await tx.incidentAuthorityAssignment.update({
          where: { id: assignment.id },
          data: { permissions, lockVersion: { increment: 1 } },
        });
      }
    }
    for (const buildingId of targets) {
      if (covered.has(buildingId)) continue;
      await tx.incidentAuthorityAssignment.create({
        data: {
          organizationId: actor.organizationId,
          buildingId,
          incidentEventId: null,
          subjectType: 'CLIENT_USER',
          subjectId: input.clientUserId,
          operationalRole: CLIENT_SECURITY_ROLE_LABELS[input.securityRole],
          permissions,
          grantedByType: 'CLIENT_USER',
          grantedById: actor.sub,
          grantReason: 'Profil de sécurité attribué par le client.',
        },
      });
    }
  }

  private assertManager(actor: ClientTeamActor) {
    if (
      actor.securityRole ||
      (actor.role !== 'CLIENT_CORPORATE' && actor.role !== 'CLIENT_MANAGER')
    ) {
      throw new ForbiddenException('Fonction réservée aux comptes de gestion.');
    }
  }

  private async manageableBuildings(actor: ClientTeamActor) {
    const buildings = await this.prisma.building.findMany({
      where: {
        clientId: actor.clientId,
        organizationId: actor.organizationId,
        isActive: true,
        ...(actor.role === 'CLIENT_CORPORATE'
          ? {}
          : { id: { in: actor.buildingIds ?? [] } }),
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return buildings;
  }

  private async buildingScope(actor: ClientTeamActor, value: unknown) {
    if (!Array.isArray(value) || value.length === 0) {
      throw new BadRequestException('Choisissez au moins un bâtiment.');
    }
    const ids = [...new Set(value.map((id) => String(id)))];
    const allowed = new Set((await this.manageableBuildings(actor)).map((b) => b.id));
    if (!ids.every((id) => allowed.has(id))) {
      throw new ForbiddenException('Un des bâtiments choisis est hors de votre périmètre.');
    }
    return ids;
  }

  private securityRole(value: unknown): ClientSecurityRole {
    if (typeof value !== 'string' || !SECURITY_ROLES.includes(value as ClientSecurityRole)) {
      throw new BadRequestException('Le rôle de sécurité est invalide.');
    }
    return value as ClientSecurityRole;
  }

  private text(value: unknown, label: string, max: number): string {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) throw new BadRequestException(`${label} est requis.`);
    if (text.length > max) throw new BadRequestException(`${label} est trop long.`);
    return text;
  }

  private optionalText(value: unknown, max: number): string | null {
    if (value === null || value === undefined) return null;
    const text = typeof value === 'string' ? value.trim() : '';
    if (text.length > max) throw new BadRequestException('Le titre est trop long.');
    return text || null;
  }
}
