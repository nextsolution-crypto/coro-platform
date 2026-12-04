import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { AdviserActor } from '../auth/project-access';

/** Tâches encore ouvertes : elles suivent le projet chez le nouveau propriétaire. */
export const CLOSED_TASK_STATUSES = ['fait', 'termine', 'terminee', 'annule', 'annulee'];
export const MAX_TRANSFERS = 200;

/**
 * Fait passer les tâches non terminées d'un conseiller à un autre (responsable direct
 * et tâches à plusieurs responsables). `scope` limite à un projet ou à des tâches précises.
 * Retourne le nombre de tâches touchées.
 */
export async function moveOpenTasks(
  tx: Prisma.TransactionClient,
  scope: Prisma.ProjectTaskWhereInput,
  fromUserId: string,
  toUserId: string,
): Promise<number> {
  const openWhere: Prisma.ProjectTaskWhereInput = { ...scope, status: { notIn: CLOSED_TASK_STATUSES } };
  const touched = await tx.projectTask.findMany({
    where: { ...openWhere, OR: [{ assigneeId: fromUserId }, { assignees: { some: { userId: fromUserId } } }] },
    select: { id: true },
  });
  if (!touched.length) return 0;
  const ids = touched.map((t) => t.id);
  await tx.projectTask.updateMany({
    where: { id: { in: ids }, assigneeId: fromUserId },
    data: { assigneeId: toUserId },
  });
  const shared = await tx.projectTaskAssignee.findMany({
    where: { userId: fromUserId, taskId: { in: ids } },
    select: { id: true, taskId: true },
  });
  if (shared.length) {
    const already = await tx.projectTaskAssignee.findMany({
      where: { userId: toUserId, taskId: { in: shared.map((s) => s.taskId) } },
      select: { taskId: true },
    });
    const has = new Set(already.map((a) => a.taskId));
    await tx.projectTaskAssignee.deleteMany({ where: { id: { in: shared.map((s) => s.id) } } });
    const toCreate = shared.filter((s) => !has.has(s.taskId));
    if (toCreate.length) {
      await tx.projectTaskAssignee.createMany({
        data: toCreate.map((s) => ({ taskId: s.taskId, userId: toUserId })),
      });
    }
  }
  return touched.length;
}

const ADVISER_ROLES = ['ADMIN', 'SUPER_ADMIN', 'OPERATOR'] as const;

export interface OwnershipTransferInput {
  fromUserId?: string;
  transfers?: Array<{ projectId?: string; toUserId?: string }>;
  includeTasks?: boolean;
}

export interface TransferredProject {
  projectId: string;
  projectName: string;
  fromUserId: string;
  toUserId: string;
  toName: string;
  mandateMoved: boolean;
  tasksMoved: number;
}

function requireAdmin(actor: AdviserActor) {
  if (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
    throw new ForbiddenException('Seul un administrateur peut transférer des projets');
  }
}

/** Valide la demande et retourne une liste propre (sans doublon, sans transfert vers soi-même). */
export function normalizeTransfers(input: OwnershipTransferInput) {
  const fromUserId = typeof input.fromUserId === 'string' ? input.fromUserId : '';
  if (!fromUserId) throw new BadRequestException('Conseiller actuel requis');
  const rows = Array.isArray(input.transfers) ? input.transfers : [];
  const seen = new Set<string>();
  const transfers: Array<{ projectId: string; toUserId: string }> = [];
  for (const row of rows) {
    const projectId = typeof row?.projectId === 'string' ? row.projectId : '';
    const toUserId = typeof row?.toUserId === 'string' ? row.toUserId : '';
    if (!projectId || !toUserId) throw new BadRequestException('Chaque projet doit avoir un nouveau propriétaire');
    if (seen.has(projectId)) throw new BadRequestException('Un projet apparaît deux fois');
    seen.add(projectId);
    if (toUserId === fromUserId) continue;
    transfers.push({ projectId, toUserId });
  }
  if (transfers.length === 0) throw new BadRequestException('Aucun projet à transférer');
  if (transfers.length > MAX_TRANSFERS) {
    throw new BadRequestException(`Au plus ${MAX_TRANSFERS} projets par transfert`);
  }
  return { fromUserId, transfers, includeTasks: input.includeTasks !== false };
}

@Injectable()
export class ProjectOwnershipService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  /** Projets dont le conseiller est propriétaire, pour l'écran « Répartir les projets ». */
  async listOwned(fromUserId: string, actor: AdviserActor) {
    requireAdmin(actor);
    const owner = await this.prisma.user.findFirst({
      where: { id: fromUserId, organizationId: actor.organizationId, role: { in: [...ADVISER_ROLES] } },
      select: { id: true, firstName: true, lastName: true, isActive: true },
    });
    if (!owner) throw new BadRequestException('Conseiller introuvable dans votre organisation');
    const projects = await this.prisma.project.findMany({
      where: { organizationId: actor.organizationId, userId: fromUserId, isActive: true },
      select: {
        id: true,
        name: true,
        documentType: true,
        year: true,
        status: true,
        client: { select: { name: true } },
        building: { select: { name: true } },
        mandate: { select: { ownerId: true } },
      },
      orderBy: [{ year: 'desc' }, { name: 'asc' }],
      take: 1000,
    });
    const openTasks = projects.length
      ? await this.prisma.projectTask.groupBy({
          by: ['projectId'],
          where: {
            projectId: { in: projects.map((p) => p.id) },
            status: { notIn: CLOSED_TASK_STATUSES },
            OR: [{ assigneeId: fromUserId }, { assignees: { some: { userId: fromUserId } } }],
          },
          _count: { _all: true },
        })
      : [];
    const taskCount = new Map(openTasks.map((t) => [t.projectId, t._count._all]));
    return {
      owner: {
        id: owner.id,
        name: `${owner.firstName ?? ''} ${owner.lastName ?? ''}`.trim(),
        isActive: owner.isActive,
      },
      projects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        documentType: p.documentType,
        year: p.year,
        status: p.status,
        clientName: p.client?.name ?? null,
        buildingName: p.building?.name ?? null,
        mandateOwnedByAdvisor: p.mandate?.ownerId === fromUserId,
        openTasks: taskCount.get(p.id) ?? 0,
      })),
    };
  }

  /** Transfère plusieurs projets, chacun vers son conseiller, en une seule opération. */
  async transfer(input: OwnershipTransferInput, actor: AdviserActor) {
    requireAdmin(actor);
    const { fromUserId, transfers, includeTasks } = normalizeTransfers(input);
    const recipientIds = [...new Set(transfers.map((t) => t.toUserId))];

    const result = await this.prisma.$transaction(async (tx) => {
      const recipients = await tx.user.findMany({
        where: {
          id: { in: recipientIds },
          organizationId: actor.organizationId,
          isActive: true,
          role: { in: [...ADVISER_ROLES] },
        },
        select: { id: true, firstName: true, lastName: true },
      });
      if (recipients.length !== recipientIds.length) {
        throw new BadRequestException('Un des nouveaux propriétaires est introuvable ou désactivé');
      }
      const names = new Map(recipients.map((u) => [u.id, `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim()]));

      const projects = await tx.project.findMany({
        where: {
          id: { in: transfers.map((t) => t.projectId) },
          organizationId: actor.organizationId,
          isActive: true,
        },
        select: { id: true, name: true, userId: true, mandate: { select: { id: true, ownerId: true } } },
      });
      if (projects.length !== transfers.length) {
        throw new BadRequestException('Un des projets est introuvable dans votre organisation');
      }
      if (projects.some((p) => p.userId !== fromUserId)) {
        throw new ConflictException(
          'Un des projets a déjà changé de propriétaire. Rechargez la liste et recommencez.',
        );
      }
      const byId = new Map(projects.map((p) => [p.id, p]));

      const done: TransferredProject[] = [];
      for (const { projectId, toUserId } of transfers) {
        const project = byId.get(projectId)!;
        const moved = await tx.project.updateMany({
          where: { id: projectId, userId: fromUserId, organizationId: actor.organizationId },
          data: { userId: toUserId },
        });
        if (moved.count !== 1) {
          throw new ConflictException(
            'Un des projets a déjà changé de propriétaire. Rechargez la liste et recommencez.',
          );
        }
        let mandateMoved = false;
        if (project.mandate && project.mandate.ownerId === fromUserId) {
          await tx.projectMandate.update({ where: { id: project.mandate.id }, data: { ownerId: toUserId } });
          mandateMoved = true;
        }
        let tasksMoved = 0;
        if (includeTasks) {
          tasksMoved = await moveOpenTasks(tx, { projectId }, fromUserId, toUserId);
        }
        done.push({
          projectId,
          projectName: project.name,
          fromUserId,
          toUserId,
          toName: names.get(toUserId) ?? '',
          mandateMoved,
          tasksMoved,
        });
      }
      return done;
    });

    await this.notifyRecipients(result, actor);
    return {
      transferred: result.length,
      byRecipient: recipientIds.map((id) => ({
        userId: id,
        name: result.find((r) => r.toUserId === id)?.toName ?? '',
        count: result.filter((r) => r.toUserId === id).length,
      })),
      projects: result,
    };
  }

  /** Une notification par conseiller, avec la liste de ses nouveaux projets. Best effort. */
  private async notifyRecipients(rows: TransferredProject[], actor: AdviserActor) {
    const byRecipient = new Map<string, TransferredProject[]>();
    for (const row of rows) {
      if (row.toUserId === actor.userId) continue;
      byRecipient.set(row.toUserId, [...(byRecipient.get(row.toUserId) ?? []), row]);
    }
    await Promise.allSettled(
      [...byRecipient.entries()].map(([userId, list]) => {
        const names = list.slice(0, 5).map((r) => r.projectName).join(', ');
        const more = list.length > 5 ? ` et ${list.length - 5} autre(s)` : '';
        return this.notifications.create({
          userId,
          organizationId: actor.organizationId,
          type: 'PROJECT_OWNER_CHANGED',
          title: list.length === 1 ? 'Un projet vous a été transféré' : `${list.length} projets vous ont été transférés`,
          message: `Vous êtes maintenant propriétaire de : ${names}${more}.`,
          link: list.length === 1 ? `/projects/${list[0].projectId}` : '/projects',
          ...(list.length === 1 ? { projectId: list[0].projectId } : {}),
        });
      }),
    );
  }
}
