import { deliveryDays, loadMandateRules } from './mandate-rules';
import { parseActivityDurationHours } from './capacity-duration';
import { startMandateDelay } from './mandate-delay';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  isTrainingActivity,
  isTrainingDeliveryTask,
  trainingActivityStatusAfterTask,
} from './training-delivery';
import { PrismaService } from '../prisma/prisma.service';
import type { WorkManagementActor } from '../auth/work-management-access';
import { lockMutableProject, lockProjectForTaskWork, projectAccessWhere } from '../auth/project-access';
import { ActivityTypesService } from '../activity-types/activity-types.service';
import { OPEN_BOOKING_STATUSES } from '../bookings/booking-status';
import { mandatePlanningStatus } from './activity-planning-status';

type Db = Prisma.TransactionClient | PrismaService;

import { assertPeriodWritable, recordCorrectionIfNeeded } from '../timelog/time-periods';
import { multiply2, round2, sum2 } from '../common/exact-amounts';

@Injectable()
export class MandateService {
  constructor(
    private prisma: PrismaService,
    @Optional() private readonly activityTypes?: ActivityTypesService,
  ) {}


  private async assertProjectAccess(
    projectId: string,
    actor: WorkManagementActor,
  ) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectAccessWhere(actor) },
      select: { id: true },
    });
    if (!project) throw new NotFoundException('Projet introuvable');
    return project;
  }

  // ── MANDAT ──────────────────────────────────────────────

  async getMandate(projectId: string, actor: WorkManagementActor) {
    await this.assertProjectAccess(projectId, actor);
    const mandate = await this.prisma.projectMandate.findUnique({
      where: { projectId },
      include: {
        owner: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    // Sans fiche enregistrée, on renvoie null : le frontend sait alors que le Mandat n'existe pas encore.
    if (!mandate) return null;

    const tasks = await this.prisma.projectTask.findMany({
      where: { projectId, organizationId: actor.organizationId },
      include: { timeEntries: true },
    });
    const heuresReelles = tasks.reduce(
      (sum, t) => round2(sum + sum2(t.timeEntries, (e) => e.heures)),
      0,
    );

    return { ...mandate, heuresReelles };
  }

  async getWork(projectId: string, actor: WorkManagementActor) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectAccessWhere(actor) },
      select: {
        id: true,
        name: true,
        documentType: true,
        mandate: { select: { heuresBudgetees: true } },
        activities: {
          orderBy: [
            { scheduledDate: 'asc' },
            { createdAt: 'asc' },
            { id: 'asc' },
          ],
          select: {
            id: true,
            activityTypeId: true,
            label: true,
            customLabel: true,
            duration: true,
            scheduledDate: true,
            status: true,
            taskLists: {
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
                id: true,
                taskListId: true,
                customName: true,
                instantiationSource: true,
              taskList: { select: { name: true } },
          },
        },
            bookings: {
              where: { status: { in: OPEN_BOOKING_STATUSES } },
              orderBy: { updatedAt: 'desc' },
              select: {
                id: true,
                status: true,
                requestedDate: true,
                reportedDate: true,
                duration: true,
                assignments: {
                  where: {
                    role: 'LEAD',
                    status: { in: ['PENDING', 'ACCEPTED'] },
                  },
                  orderBy: { assignedAt: 'desc' },
                  take: 1,
                  select: {
                    status: true,
                    user: {
                      select: { id: true, firstName: true, lastName: true },
                    },
                  },
                },
              },
            },
          },
        },
        projectTaskLists: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            activityId: true,
            taskListId: true,
            customName: true,
            instantiationSource: true,
          taskList: { select: { name: true } },
          },
        },
        projectTasks: {
          orderBy: [{ order: 'asc' }, { taskTitle: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            activityId: true,
            projectTaskListId: true,
            taskTitle: true,
            categoryName: true,
            status: true,
            dueDate: true,
            assigneeId: true,
            assignee: { select: { id: true, firstName: true, lastName: true } },
            assignees: {
              include: {
                user: { select: { id: true, firstName: true, lastName: true } },
              },
            },
            timeEntries: { select: { heures: true } },
          },
        },
      },
    });
    if (!project) throw new NotFoundException('Projet introuvable');
    if (!this.activityTypes)
      throw new Error('ActivityTypesService indisponible');

    const resolvedByType = await this.activityTypes.resolveTaskListsMany({
      activityTypeIds: project.activities.flatMap((activity) =>
        activity.activityTypeId ? [activity.activityTypeId] : [],
      ),
      organizationId: actor.organizationId,
      documentType: project.documentType,
    });
    const listById = new Map(
      project.projectTaskLists.map((list) => [list.id, list]),
    );
    const tasks = project.projectTasks.map((task) => ({
      ...task,
      actualHours: task.timeEntries.reduce(
        (sum, entry) => round2(sum + entry.heures),
        0,
      ),
      timeEntries: undefined,
    }));
    const summarizeTasks = (items: any[]) => {
      const taskCount = items.length;
      const completedTaskCount = items.filter(
        (task) => task.status === 'fait',
      ).length;
      return {
        tasks: items,
        taskCount,
        completedTaskCount,
        openTaskCount: taskCount - completedTaskCount,
        taskProgressPercent: taskCount
          ? Math.round((completedTaskCount / taskCount) * 100)
          : null,
        actualHours: items.reduce((sum, task) => sum + task.actualHours, 0),
      };
    };
    const activityViews = project.activities.map((activity) => {
      const activityTasks = tasks.filter(
        (task) => task.activityId === activity.id,
      );
      const applicable = activity.activityTypeId
        ? (resolvedByType.get(activity.activityTypeId) ?? [])
        : [];
      const applicableIds = new Set(applicable.map((item) => item.id));
      const configuredLists = activity.taskLists.filter(
        (list) => list.instantiationSource === 'ACTIVITY_TYPE_CONFIG',
      );
      const configuredIds = new Set(
        configuredLists.map((list) => list.taskListId),
      );
      const summarizeList = (list: any, listTasks: any[]) => ({
        projectTaskListId: list.id,
        taskListId: list.taskListId,
        name: list.customName || list.taskList.name,
        instantiationSource: list.instantiationSource,
        isCurrentlyApplicable: applicableIds.has(list.taskListId),
        ...summarizeTasks(listTasks),
      });
      const checklists = configuredLists.map((list) =>
        summarizeList(
          list,
          activityTasks.filter((task) => task.projectTaskListId === list.id),
        ),
      );
      const configuredInstanceIds = new Set(
        configuredLists.map((list) => list.id),
      );
      const linkedExistingLists = [
        ...new Set(
          activityTasks
            .filter(
              (task) =>
                task.projectTaskListId &&
                !configuredInstanceIds.has(task.projectTaskListId),
            )
            .map((task) => task.projectTaskListId as string),
        ),
      ].map((id) => {
          const list = listById.get(id);
        return summarizeList(
          list ?? {
            id,
            taskListId: '',
            customName: 'Liste de travail existante',
            taskList: { name: 'Liste de travail existante' },
            instantiationSource: null,
          },
          activityTasks.filter((task) => task.projectTaskListId === id),
        );
        });
      const booking = activity.bookings[0] ?? null;
      const lead = booking?.assignments[0] ?? null;
      const planningStatus = mandatePlanningStatus(activity);
      return {
        id: activity.id,
        activityTypeId: activity.activityTypeId,
        label: activity.customLabel || activity.label,
        duration: activity.duration,
        scheduledDate: activity.scheduledDate,
        status: activity.status,
        canonicalTypeMissing: !activity.activityTypeId,
        planningStatus,
        booking: booking
          ? {
              id: booking.id,
              status: booking.status,
              startUtc: booking.reportedDate ?? booking.requestedDate,
              durationMinutes: booking.duration,
            }
          : null,
        lead: lead
          ? {
              id: lead.user.id,
              displayName: `${lead.user.firstName} ${lead.user.lastName}`,
              status: lead.status,
            }
          : null,
        ...summarizeTasks(activityTasks),
        checklists,
        historicalChecklists: checklists.filter(
          (item) => !item.isCurrentlyApplicable,
        ),
        linkedExistingLists,
        directTasks: activityTasks.filter((task) => !task.projectTaskListId),
        missingTaskLists: applicable
          .filter((item) => !configuredIds.has(item.id))
          .map((item) => ({ taskListId: item.id, name: item.name })),
      };
    });
    const transversal = summarizeTasks(
      tasks.filter((task) => !task.activityId && !task.projectTaskListId),
    );
    const legacyLists = project.projectTaskLists
      .filter((list) => !list.activityId)
      .map((list) => ({
        projectTaskListId: list.id,
        taskListId: list.taskListId,
        name: list.customName || list.taskList.name,
        ...summarizeTasks(
          tasks.filter(
            (task) => !task.activityId && task.projectTaskListId === list.id,
          ),
        ),
    }));
    const actualHours = tasks.reduce((sum, task) => sum + task.actualHours, 0);
    const plannedHours = project.activities.reduce(
      (sum, activity) =>
        sum +
        activity.bookings.reduce(
          (bookingSum, booking) => bookingSum + booking.duration / 60,
          0,
        ),
      0,
    );
    const budgetHours = project.mandate?.heuresBudgetees ?? null;
    const budgetRemainingHours =
      budgetHours === null ? null : Math.max(budgetHours - actualHours, 0);
    const unplannedRemainingHours =
      budgetHours === null
        ? null
        : Math.max(budgetHours - actualHours - plannedHours, 0);
    return {
      project: {
        id: project.id,
        name: project.name,
        documentType: project.documentType,
      },
      summary: {
        budgetHours,
        actualHours,
        plannedHours,
        budgetRemainingHours,
        unplannedRemainingHours,
      },
      activities: activityViews,
      transversal,
      legacyLists,
      classification: {
        activityTaskCount: tasks.filter((task) => Boolean(task.activityId))
          .length,
        legacyTaskCount: tasks.filter(
          (task) => !task.activityId && Boolean(task.projectTaskListId),
        ).length,
        transversalTaskCount: transversal.taskCount,
        totalTaskCount: tasks.length,
      },
    };
  }

  async saveMandate(projectId: string, actor: WorkManagementActor, dto: any) {
    return this.prisma.$transaction(
      async (tx) => {
        await lockMutableProject(tx, projectId, actor);
    const organizationId = actor.organizationId;
    if (dto.ownerId) {
          const owner = await tx.user.findFirst({
            where: { id: dto.ownerId, organizationId, isActive: true },
          });
      if (!owner) throw new NotFoundException('Responsable introuvable');
    }

    // Calcul automatique du délai si type = FORFAITAIRE et dateDebutDelai fournie
    let dateLimite: Date | null = null;
    let delaiJours: number | null = null;

    if (dto.typeMandat === 'FORFAITAIRE' && dto.dateDebutDelai) {
      const debut = new Date(dto.dateDebutDelai);
          const heures = dto.heuresBudgetees
            ? round2(parseFloat(dto.heuresBudgetees))
            : 0;
      const documentType = dto.typeDelai || 'STANDARD';

      // Règles de l'organisation (Paramètres > Organisation > Règles des mandats).
      delaiJours = deliveryDays(await loadMandateRules(this.prisma, organizationId), documentType, heures);

      dateLimite = new Date(debut);
      dateLimite.setDate(dateLimite.getDate() + delaiJours);
    }

        return tx.projectMandate.upsert({
      where: { projectId },
      update: {
        description: dto.description,
            montantVendu: dto.montantVendu
              ? round2(parseFloat(dto.montantVendu))
              : null,
        tauxHoraire: dto.tauxHoraire ? round2(parseFloat(dto.tauxHoraire)) : null,
            heuresBudgetees: dto.heuresBudgetees
              ? round2(parseFloat(dto.heuresBudgetees))
              : null,
        lienDrive: dto.lienDrive,
        ownerId: dto.ownerId || null,
        typeMandat: dto.typeMandat || null,
        typeDelai: dto.typeDelai || null,
            alerteActive:
              dto.alerteActive !== undefined ? dto.alerteActive : true,
            ...(dto.dateDebutDelai
              ? { dateDebutDelai: new Date(dto.dateDebutDelai) }
              : {}),
        ...(dateLimite ? { dateLimite, delaiJours } : {}),
      },
      create: {
        projectId,
        organizationId,
        description: dto.description,
            montantVendu: dto.montantVendu
              ? round2(parseFloat(dto.montantVendu))
              : null,
        tauxHoraire: dto.tauxHoraire ? round2(parseFloat(dto.tauxHoraire)) : null,
            heuresBudgetees: dto.heuresBudgetees
              ? round2(parseFloat(dto.heuresBudgetees))
              : null,
        lienDrive: dto.lienDrive,
        ownerId: dto.ownerId || null,
        typeMandat: dto.typeMandat || null,
        typeDelai: dto.typeDelai || null,
            alerteActive:
              dto.alerteActive !== undefined ? dto.alerteActive : true,
            ...(dto.dateDebutDelai
              ? { dateDebutDelai: new Date(dto.dateDebutDelai) }
              : {}),
        ...(dateLimite ? { dateLimite, delaiJours } : {}),
      },
    });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  // ── Déclencher le délai quand tâche relevé = fait ────────
  async triggerDelaiFromTask(
    taskId: string,
    organizationId: string,
    db: Db = this.prisma,
  ) {
    const task = await db.projectTask.findFirst({
      where: { id: taskId, organizationId },
      include: { project: { include: { mandate: true } } },
    });
    if (!task) return;

    // Une tâche de réalisation (phase Opération) de relevé, de visite ou d'inspection, cochée
    // « fait », démarre le délai si l'activité ne l'a pas déjà fait.
    if (!/OP[ÉE]RATION/i.test(task.categoryName ?? '')) return;
    const title = task.taskTitle.toLowerCase();
    const kind = title.includes('inspection')
      ? 'INSPECTION'
      : title.includes('relev') || title.includes('visite')
        ? 'SURVEY'
        : null;
    if (!kind) return;
    await startMandateDelay(db, task.projectId, organizationId, kind);
  }

  // ── COMMENTAIRES ─────────────────────────────────────────

  async getComments(projectId: string, actor: WorkManagementActor) {
    await this.assertProjectAccess(projectId, actor);
    const organizationId = actor.organizationId;
    const comments = await this.prisma.projectComment.findMany({
      where: { projectId, organizationId },
      include: {
        user: { select: { firstName: true, lastName: true, id: true } },
        clientUser: { select: { firstName: true, lastName: true, id: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return comments.map(({ clientUser: clientAuthor, ...comment }) => ({
      ...comment,
      user: comment.user ?? clientAuthor,
    }));
  }

  async addComment(
    projectId: string,
    actor: WorkManagementActor,
    contenu: string,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await lockMutableProject(tx, projectId, actor);
    const { organizationId, userId } = actor;
        return tx.projectComment.create({
          data: {
            projectId,
            organizationId,
            actorType: 'INTERNAL_USER',
            userId,
            contenu,
          },
          include: {
            user: { select: { firstName: true, lastName: true, id: true } },
          },
    });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async updateComment(
    projectId: string,
    commentId: string,
    actor: WorkManagementActor,
    contenu: string,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await lockMutableProject(tx, projectId, actor);
    const { organizationId, userId } = actor;
        const comment = await tx.projectComment.findFirst({
      where: { id: commentId, projectId, organizationId, userId },
    });
        if (!comment)
          throw new NotFoundException(
            'Commentaire introuvable ou non autorisé',
          );
        return tx.projectComment.update({
      where: { id: commentId },
      data: { contenu },
          include: {
            user: { select: { firstName: true, lastName: true, id: true } },
          },
    });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async deleteComment(
    projectId: string,
    commentId: string,
    actor: WorkManagementActor,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await lockMutableProject(tx, projectId, actor);
    const { organizationId, userId } = actor;
        const comment = await tx.projectComment.findFirst({
      where: { id: commentId, projectId, organizationId, userId },
    });
        if (!comment)
          throw new NotFoundException(
            'Commentaire introuvable ou non autorisé',
          );
        return tx.projectComment.delete({ where: { id: commentId } });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  // ── TÂCHES ───────────────────────────────────────────────

  async getTasks(projectId: string, actor: WorkManagementActor) {
    await this.assertProjectAccess(projectId, actor);
    const organizationId = actor.organizationId;
    return this.prisma.projectTask.findMany({
      where: { projectId, organizationId },
      include: {
        timeEntries: {
          include: {
            user: { select: { firstName: true, lastName: true, id: true } },
          },
          orderBy: { date: 'desc' },
        },
        assignees: {
          include: {
            user: { select: { firstName: true, lastName: true, id: true } },
          },
        },
        assignee: { select: { id: true, firstName: true, lastName: true } },
        activity: { select: { id: true, label: true, customLabel: true } },
      },
      orderBy: [{ order: 'asc' }, { taskTitle: 'asc' }, { id: 'asc' }],
    });
  }

  async initTasksFromTemplate(
    projectId: string,
    actor: WorkManagementActor,
    documentType: string,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await lockMutableProject(tx, projectId, actor);
    const organizationId = actor.organizationId;

        const existing = await tx.projectTask.count({ where: { projectId } });
    if (existing > 0) return { message: 'Tâches déjà initialisées' };

    // Prendre d'abord les templates de l'organisation, sinon les globaux
        let templates = await tx.taskTemplate.findMany({
      where: {
        isActive: true,
        organizationId,
        OR: [
          { documentTypes: { has: documentType } },
          { documentTypes: { isEmpty: true } },
        ],
      },
      orderBy: [{ categoryName: 'asc' }, { order: 'asc' }],
    });

    // Si aucun template org, prendre les globaux
    if (templates.length === 0) {
          templates = await tx.taskTemplate.findMany({
        where: {
          isActive: true,
          organizationId: null,
          OR: [
            { documentTypes: { has: documentType } },
            { documentTypes: { isEmpty: true } },
          ],
        },
        orderBy: [{ categoryName: 'asc' }, { order: 'asc' }],
      });
    }

        if (templates.length === 0)
          return { message: 'Aucun template disponible' };

        await tx.projectTask.createMany({
          data: templates.map((t) => ({
        projectId,
        organizationId,
        templateId: t.id,
        categoryName: t.categoryName,
        taskTitle: t.taskTitle,
        order: t.order,
        status: 'a_faire',
      })),
    });

        return tx.projectTask.findMany({
          where: { projectId, organizationId },
          include: {
            timeEntries: {
              include: {
                user: { select: { firstName: true, lastName: true, id: true } },
              },
              orderBy: { date: 'desc' },
            },
            assignees: {
              include: {
                user: { select: { firstName: true, lastName: true, id: true } },
              },
            },
            assignee: { select: { id: true, firstName: true, lastName: true } },
            activity: { select: { id: true, label: true, customLabel: true } },
          },
          orderBy: [{ order: 'asc' }, { taskTitle: 'asc' }, { id: 'asc' }],
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async createTask(projectId: string, dto: any, actor: WorkManagementActor) {
    const taskTitle = String(dto.taskTitle ?? '').trim();
    if (!taskTitle)
      throw new BadRequestException('Le titre de la tâche est requis');
    return this.prisma.$transaction(
      async (tx) => {
        await lockMutableProject(tx, projectId, actor);
      if (dto.assigneeId) {
        const assignee = await tx.user.findFirst({
            where: {
              id: dto.assigneeId,
              organizationId: actor.organizationId,
              isActive: true,
            },
            select: { id: true },
        });
        if (!assignee) throw new NotFoundException('Conseiller introuvable');
      }
      if (dto.activityId) {
        const activity = await tx.projectActivity.findFirst({
            where: {
              id: dto.activityId,
              projectId,
              organizationId: actor.organizationId,
            },
            select: { id: true },
        });
        if (!activity) throw new NotFoundException('Activité introuvable');
      }
      return tx.projectTask.create({
        data: {
            projectId,
            organizationId: actor.organizationId,
            activityId: dto.activityId || null,
            taskTitle,
            categoryName:
              String(dto.categoryName ?? 'Activité').trim() || 'Activité',
          dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
            assigneeId: dto.assigneeId || null,
            status: 'a_faire',
        },
        include: {
          assignee: { select: { id: true, firstName: true, lastName: true } },
            assignees: {
              include: {
                user: { select: { id: true, firstName: true, lastName: true } },
              },
            },
          timeEntries: { select: { heures: true } },
        },
      });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async updateTask(
    projectId: string,
    taskId: string,
    actor: WorkManagementActor,
    dto: any,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        // Changer seulement le statut est permis aux conseillers affectés à l'activité ;
        // l'échéance et le responsable restent réservés au propriétaire du projet.
        const statusOnly = Object.keys(dto ?? {}).every((key) => key === 'status');
        if (statusOnly) await lockProjectForTaskWork(tx, projectId, taskId, actor);
        else await lockMutableProject(tx, projectId, actor);
    const organizationId = actor.organizationId;
        const task = await tx.projectTask.findFirst({
      where: { id: taskId, projectId, organizationId },
    });
    if (!task) throw new NotFoundException('Tâche introuvable');
    // « termine » (ancien libellé de l'onglet Tâches) est enregistré comme « fait ».
    if (dto.status === 'termine') dto = { ...dto, status: 'fait' };
    if (dto.status !== undefined && !['a_faire', 'en_cours', 'en_attente', 'fait'].includes(dto.status))
      throw new BadRequestException('Statut de tâche invalide');
    if (dto.assigneeId) {
          const assignee = await tx.user.findFirst({
            where: { id: dto.assigneeId, organizationId, isActive: true },
          });
      if (!assignee) throw new NotFoundException('Conseiller introuvable');
    }

        const updated = await tx.projectTask.update({
      where: { id: taskId },
      data: {
        status: dto.status,
        // Échéance modifiée seulement si elle est envoyée (cocher une tâche ne l'efface plus).
        dueDate:
          dto.dueDate === undefined ? undefined : dto.dueDate ? new Date(dto.dueDate) : null,
            assigneeId:
              dto.assigneeId !== undefined ? dto.assigneeId || null : undefined,
      },
    });

    // Formation : la tâche « Formation client » faite marque l'activité réalisée
    // (avancement, portail client, bilans) ; décochée, l'activité redevient à faire.
        if (dto.status !== undefined && dto.status !== task.status && task.activityId && isTrainingDeliveryTask(task)) {
          const activity = await tx.projectActivity.findFirst({
            where: { id: task.activityId, projectId, organizationId },
            select: { id: true, type: true, status: true, activityType: { select: { code: true } } },
          });
          const next = activity && isTrainingActivity(activity)
            ? trainingActivityStatusAfterTask(activity.status, task.status, dto.status)
            : null;
          if (activity && next)
            await tx.projectActivity.update({ where: { id: activity.id }, data: { status: next } });
        }

    // Déclencher le délai si tâche relevé technique = fait
        if (dto.status === 'fait')
          await this.triggerDelaiFromTask(taskId, organizationId, tx).catch(
            () => {},
          );

    return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async setTaskActivity(
    projectId: string,
    taskId: string,
    activityId: string | null,
    actor: WorkManagementActor,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await lockMutableProject(tx, projectId, actor);
      const task = await tx.projectTask.findFirst({
          where: {
            id: taskId,
            projectId,
            organizationId: actor.organizationId,
          },
        include: { _count: { select: { timeEntries: true } } },
      });
      if (!task) throw new NotFoundException('Tâche introuvable');
      if (task.activityId === activityId) {
          return tx.projectTask.findUnique({
            where: { id: task.id },
            include: { activity: true },
          });
      }
      if (task.activityId && activityId) {
          throw new ConflictException(
            'La tâche est déjà liée à une autre activité',
          );
      }
      if (task._count.timeEntries > 0 || task.status !== 'a_faire') {
          throw new ConflictException(
            "Cette tâche contient déjà un historique d'exécution et ne peut pas être déplacée.",
          );
      }

      if (activityId) {
        const activity = await tx.projectActivity.findFirst({
          where: { id: activityId, organizationId: actor.organizationId },
          select: { id: true, projectId: true },
        });
        if (!activity) throw new NotFoundException('Activité introuvable');
        if (activity.projectId !== projectId) {
            throw new BadRequestException(
              'La tâche et l’activité doivent appartenir au même projet',
            );
        }
      }

      const changed = await tx.projectTask.updateMany({
        where: {
          id: task.id,
          projectId,
          organizationId: actor.organizationId,
          activityId: task.activityId,
          status: 'a_faire',
          timeEntries: { none: {} },
        },
        data: { activityId },
      });
      if (changed.count !== 1) {
          throw new ConflictException(
            'La tâche vient d’être modifiée; rechargez les données',
          );
      }

        await tx.auditLog.create({
          data: {
            action: activityId
              ? 'TASK_LINKED_TO_ACTIVITY'
              : 'TASK_UNLINKED_FROM_ACTIVITY',
            entityType: 'ProjectTask',
            entityId: task.id,
            projectId,
            description: activityId
              ? 'Tâche liée à une activité.'
              : 'Tâche déliée de son activité.',
        metadata: { previousActivityId: task.activityId, activityId },
            userId: actor.userId,
            organizationId: actor.organizationId,
          },
        });
        return tx.projectTask.findUnique({
          where: { id: task.id },
          include: { activity: true },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  // ── ENTRÉES DE TEMPS ─────────────────────────────────────

  async addTimeEntry(
    projectId: string,
    taskId: string,
    actor: WorkManagementActor,
    dto: any,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await lockProjectForTaskWork(tx, projectId, taskId, actor);
    const { organizationId, userId } = actor;
        const task = await tx.projectTask.findFirst({
      where: { id: taskId, projectId, organizationId },
    });
    if (!task) throw new NotFoundException('Tâche introuvable');
        const heures = round2(parseFloat(dto.heures));
        if (!Number.isFinite(heures) || heures <= 0 || heures > 24)
          throw new BadRequestException('Heures invalides (entre 0 et 24)');
        const entryDate = new Date(dto.date);
        if (Number.isNaN(entryDate.getTime())) throw new BadRequestException('Date invalide');
        const period = await assertPeriodWritable(tx, organizationId, entryDate);
        const created = await tx.taskTimeEntry.create({
      data: {
        taskId,
        userId,
        organizationId,
        date: entryDate,
        heures,
        note: dto.note || null,
      },
          include: {
            user: { select: { firstName: true, lastName: true, id: true } },
          },
    });
        await recordCorrectionIfNeeded(tx, period, {
          organizationId, entryType: 'TASK', entryId: created.id, action: 'CREATE',
          after: { date: entryDate, heures: created.heures }, actorUserId: userId,
        });
        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  // Temps d'une activité réalisée : enregistre la durée de l'activité sur sa tâche de
  // réalisation (phase OPÉRATION). Si l'activité n'en a pas, une tâche « Réalisation » est
  // créée. Refusé si le conseiller a déjà saisi du temps sur cette activité ce jour-là.
  async logActivityRealizedTime(
    projectId: string,
    activityId: string,
    actor: WorkManagementActor,
    dto: { heures?: number | string; date?: string; note?: string },
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const { organizationId, userId } = actor;
        const activity = await tx.projectActivity.findFirst({
          where: { id: activityId, projectId, organizationId },
          select: {
            id: true,
            label: true,
            customLabel: true,
            duration: true,
            customDuration: true,
            dureeHeures: true,
            scheduledDate: true,
            status: true,
          },
        });
        if (!activity) throw new NotFoundException('Activité introuvable');
        if (activity.status === 'annule')
          throw new BadRequestException('Activité annulée : aucun temps à enregistrer');
        const tasks = await tx.projectTask.findMany({
          where: { activityId, projectId, organizationId },
          select: { id: true, categoryName: true, order: true },
          orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        });
        let task = tasks.find((item) =>
          /OP[ÉE]RATION/i.test(item.categoryName ?? ''),
        );
        // Droits vérifiés sur une tâche de l'activité (ou sur l'activité si elle n'en a pas).
        const probe = task ?? tasks[0];
        if (probe) await lockProjectForTaskWork(tx, projectId, probe.id, actor);
        else await lockMutableProject(tx, projectId, actor);
        const fallbackHours =
          activity.dureeHeures ??
          parseActivityDurationHours(activity.customDuration || activity.duration);
        const heures = round2(
          dto.heures !== undefined && dto.heures !== '' ? parseFloat(String(dto.heures)) : fallbackHours ?? NaN,
        );
        if (!Number.isFinite(heures) || heures <= 0 || heures > 24)
          throw new BadRequestException('Durée de l’activité inconnue : indiquez les heures');
        // Date civile (comme les autres saisies de temps) : jour local de l'activité.
        const source = dto.date ? new Date(dto.date) : activity.scheduledDate ?? new Date();
        if (Number.isNaN(source.getTime())) throw new BadRequestException('Date invalide');
        const civil = dto.date && /^\d{4}-\d{2}-\d{2}$/.test(dto.date)
          ? dto.date
          : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(source);
        const dayStart = new Date(`${civil}T00:00:00.000Z`);
        const entryDate = dayStart;
        const dayEnd = new Date(dayStart.getTime() + 86_400_000);
        const existing = await tx.taskTimeEntry.count({
          where: {
            userId,
            organizationId,
            date: { gte: dayStart, lt: dayEnd },
            task: { activityId, projectId },
          },
        });
        if (existing > 0)
          throw new ConflictException(
            'Du temps est déjà saisi pour cette activité ce jour-là. Ajoutez-le tâche par tâche si besoin.',
          );
        if (!task) {
          task = await tx.projectTask.create({
            data: {
              projectId,
              organizationId,
              activityId,
              categoryName: 'OPÉRATION',
              taskTitle: `Réalisation — ${activity.customLabel || activity.label}`,
              status: 'fait',
              order: 0,
            },
            select: { id: true, categoryName: true, order: true },
          });
        }
        const period = await assertPeriodWritable(tx, organizationId, entryDate);
        const created = await tx.taskTimeEntry.create({
          data: {
            taskId: task.id,
            userId,
            organizationId,
            date: entryDate,
            heures,
            note: dto.note || 'Réalisation de l’activité',
          },
        });
        await recordCorrectionIfNeeded(tx, period, {
          organizationId, entryType: 'TASK', entryId: created.id, action: 'CREATE',
          after: { date: entryDate, heures }, actorUserId: userId,
        });
        return { ...created, taskId: task.id };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async deleteTimeEntry(
    projectId: string,
    entryId: string,
    actor: WorkManagementActor,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
    const { organizationId, userId } = actor;
        const own = await tx.taskTimeEntry.findFirst({
          where: { id: entryId, userId, organizationId, task: { projectId, organizationId } },
          select: { taskId: true },
        });
        if (!own) throw new NotFoundException('Entrée introuvable ou non autorisée');
        await lockProjectForTaskWork(tx, projectId, own.taskId, actor);
        const entry = await tx.taskTimeEntry.findFirst({
          where: {
            id: entryId,
            userId,
            organizationId,
            task: { projectId, organizationId },
          },
    });
        if (!entry)
          throw new NotFoundException('Entrée introuvable ou non autorisée');
        const period = await assertPeriodWritable(tx, organizationId, entry.date);
        const deleted = await tx.taskTimeEntry.delete({ where: { id: entryId } });
        await recordCorrectionIfNeeded(tx, period, {
          organizationId, entryType: 'TASK', entryId, action: 'DELETE',
          before: { date: entry.date, heures: entry.heures }, actorUserId: userId,
        });
        return deleted;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  // ── FEUILLE D'HEURES ─────────────────────────────────────

  async getTimesheet(
    projectId: string,
    actor: WorkManagementActor,
    dateFrom?: string,
    dateTo?: string,
  ) {
    await this.assertProjectAccess(projectId, actor);
    const organizationId = actor.organizationId;

    const where: any = { organizationId, task: { projectId, organizationId } };
    if (dateFrom || dateTo) {
      where.date = {};
      if (dateFrom) where.date.gte = new Date(dateFrom);
      if (dateTo) where.date.lte = new Date(dateTo);
    }

    const entries = await this.prisma.taskTimeEntry.findMany({
      where,
      include: {
        user: { select: { firstName: true, lastName: true, id: true } },
        task: { select: { categoryName: true, taskTitle: true } },
      },
      orderBy: { date: 'asc' },
    });

    const totalHeures = sum2(entries, (e) => e.heures);

    return { entries, totalHeures };
  }

  async exportTimesheetPdf(
    projectId: string,
    actor: WorkManagementActor,
    dateFrom?: string,
    dateTo?: string,
  ) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectAccessWhere(actor) },
      include: {
        client: true,
        building: true,
        user: true,
      },
    });
    if (!project) throw new NotFoundException('Projet introuvable');
    const organizationId = actor.organizationId;

    const mandate = await this.prisma.projectMandate.findUnique({
      where: { projectId },
    });

    const where: any = { organizationId, task: { projectId, organizationId } };
    if (dateFrom || dateTo) {
      where.date = {};
      if (dateFrom) where.date.gte = new Date(dateFrom);
      if (dateTo) where.date.lte = new Date(dateTo);
    }

    const entries = await this.prisma.taskTimeEntry.findMany({
      where,
      include: {
        user: { select: { firstName: true, lastName: true } },
        task: { select: { categoryName: true, taskTitle: true } },
      },
      orderBy: { date: 'asc' },
    });

    const totalHeures = sum2(entries, (e) => e.heures);
    const taux = mandate?.tauxHoraire || 0;
    const montant = mandate?.montantVendu || 0;
    const coutReel = totalHeures * taux;

    const formatDate = (d: Date) =>
      new Date(d).toLocaleDateString('fr-CA', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
    });

    const periodLabel =
      dateFrom && dateTo
      ? `Du ${formatDate(new Date(dateFrom))} au ${formatDate(new Date(dateTo))}`
      : 'Toutes les périodes';

    const rows = entries
      .map(
        (e) => `
      <tr>
        <td>${formatDate(new Date(e.date))}</td>
        <td>${e.task?.categoryName || ''}</td>
        <td>${e.task?.taskTitle || ''}</td>
        <td>${e.user?.firstName} ${e.user?.lastName}</td>
        <td class="center">${e.heures}h</td>
        <td>${(e as any).note || '—'}</td>
      </tr>
    `,
      )
      .join('');

    const html = `
    <!DOCTYPE html>
    <html lang="fr">
    <head>
      <meta charset="UTF-8">
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { font-family: Arial, sans-serif; color: #2C3E50; padding: 40px; font-size: 12px; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 32px; border-bottom: 2px solid #C0392B; padding-bottom: 16px; }
        .logo { font-size: 24px; font-weight: 900; color: #2C3E50; }
        .logo span { color: #C0392B; }
        .title { font-size: 18px; font-weight: 700; margin-bottom: 4px; }
        .subtitle { font-size: 12px; color: #6C757D; }
        .info-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; margin-bottom: 24px; }
        .info-card { background: #F8F9FA; border: 1px solid #E9ECEF; border-radius: 6px; padding: 12px; }
        .info-label { font-size: 10px; text-transform: uppercase; color: #ADB5BD; margin-bottom: 4px; }
        .info-value { font-size: 14px; font-weight: 700; color: #2C3E50; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
        th { background: #2C3E50; color: white; padding: 10px 12px; text-align: left; font-size: 11px; text-transform: uppercase; }
        td { padding: 8px 12px; border-bottom: 1px solid #E9ECEF; font-size: 11px; }
        tr:nth-child(even) td { background: #F8F9FA; }
        .center { text-align: center; }
        .total-row td { background: #FDEDEC !important; font-weight: 700; color: #C0392B; border-top: 2px solid #C0392B; }
        .footer { text-align: center; font-size: 10px; color: #ADB5BD; margin-top: 32px; border-top: 1px solid #E9ECEF; padding-top: 16px; }
      </style>
    </head>
    <body>
      <div class="header">
        <div>
          <div class="logo">CO<span>RO</span></div>
          <div class="subtitle">Conformité Opérationnelle et Résilience Organisationnelle</div>
        </div>
        <div style="text-align:right">
          <div class="title">Feuille de temps</div>
          <div class="subtitle">${periodLabel}</div>
        </div>
      </div>

      <div class="info-grid">
        <div class="info-card">
          <div class="info-label">Client</div>
          <div class="info-value">${project.client?.name || '—'}</div>
        </div>
        <div class="info-card">
          <div class="info-label">Bâtiment</div>
          <div class="info-value">${project.building?.name || '—'}</div>
        </div>
        <div class="info-card">
          <div class="info-label">Projet</div>
          <div class="info-value">${project.name}</div>
        </div>
        <div class="info-card">
          <div class="info-label">Total heures</div>
          <div class="info-value" style="color:#2980B9">${totalHeures.toFixed(1)}h</div>
        </div>
        <div class="info-card">
          <div class="info-label">Taux horaire</div>
          <div class="info-value">${taux > 0 ? `${taux} $/h` : '—'}</div>
        </div>
        <div class="info-card">
          <div class="info-label">Montant facturable</div>
          <div class="info-value" style="color:#C0392B">${taux > 0 ? `${coutReel.toFixed(2)} $` : '—'}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Catégorie</th>
            <th>Tâche</th>
            <th>Conseiller</th>
            <th class="center">Heures</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
          <tr class="total-row">
            <td colspan="4" style="text-align:right">TOTAL</td>
            <td class="center">${totalHeures.toFixed(1)}h</td>
            <td></td>
          </tr>
        </tbody>
      </table>

      <div class="footer">
        Document généré par CORO · ${new Date().toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' })}
      </div>
    </body>
    </html>
    `;

    return html;
  }
  async getRendement(
    organizationId: string,
    userId?: string,
    dateFrom?: string,
    dateTo?: string,
  ) {
    const where: any = { task: { project: { organizationId } } };
    if (userId) where.userId = userId;
    if (dateFrom || dateTo) {
      where.date = {};
      if (dateFrom) where.date.gte = new Date(dateFrom);
      if (dateTo) where.date.lte = new Date(dateTo);
    }

    // Toutes les entrées de temps
    const entries = await this.prisma.taskTimeEntry.findMany({
      where,
      include: {
        user: { select: { id: true, firstName: true, lastName: true } },
        task: {
          include: {
            project: {
              include: {
                mandate: true,
                client: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    // Grouper par conseiller
    const byUser: Record<string, any> = {};
    entries.forEach((e) => {
      const uid = e.user.id;
      if (!byUser[uid]) {
        byUser[uid] = {
          userId: uid,
          userName: `${e.user.firstName} ${e.user.lastName}`,
          heuresTotal: 0,
          revenusTotal: 0,
          mandats: {},
        };
      }
      byUser[uid].heuresTotal = round2(byUser[uid].heuresTotal + e.heures);

      // Par mandat
      const projectId = e.task.projectId;
      if (!byUser[uid].mandats[projectId]) {
        const mandate = e.task.project.mandate;
        byUser[uid].mandats[projectId] = {
          projectId,
          projectName: e.task.project.name,
          clientName: e.task.project.client?.name || '—',
          heures: 0,
          montantVendu: mandate?.montantVendu || 0,
          tauxHoraire: mandate?.tauxHoraire || 0,
          heuresBudgetees: mandate?.heuresBudgetees || 0,
        };
      }
      byUser[uid].mandats[projectId].heures = round2(byUser[uid].mandats[projectId].heures + e.heures);
    });

    // Calculer revenus et marges
    const conseillers = Object.values(byUser).map((c: any) => {
      const mandatsList = Object.values(c.mandats).map((m: any) => {
        const coutReel = multiply2(m.heures, m.tauxHoraire);
        const marge = round2(m.montantVendu - coutReel);
        const margePct =
          m.montantVendu > 0 ? Math.round((marge / m.montantVendu) * 100) : 0;
        return { ...m, coutReel, marge, margePct };
      });

      const revenusTotal = mandatsList.reduce((sum, m) => sum + m.coutReel, 0);
      const mandatsDeficitaires = mandatsList.filter((m) => m.marge < 0).length;

      return {
        ...c,
        revenusTotal,
        mandatsList,
        mandatsDeficitaires,
        mandatsCount: mandatsList.length,
      };
    });

    // Stats globales équipe
    const teamStats = {
      heuresTotal: conseillers.reduce((sum, c) => sum + c.heuresTotal, 0),
      revenusTotal: conseillers.reduce((sum, c) => sum + c.revenusTotal, 0),
      mandatsDeficitaires: conseillers.reduce(
        (sum, c) => sum + c.mandatsDeficitaires,
        0,
      ),
    };

    return { conseillers, teamStats };
  }

  // ── PORTEFEUILLE ADMIN ───────────────────────────────────
  async getPortfolio(organizationId: string) {
    const today = new Date();

    const mandates = await this.prisma.projectMandate.findMany({
      where: { organizationId },
      include: {
        project: {
          include: {
            client: { select: { name: true } },
            building: { select: { name: true } },
            user: { select: { id: true, firstName: true, lastName: true } },
          },
        },
        owner: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });

    // Heures réelles par mandat
    const tasks = await this.prisma.projectTask.findMany({
      where: { organizationId },
      include: { timeEntries: true },
    });

    const heuresParProjet: Record<string, number> = {};
    tasks.forEach((t) => {
      const total = sum2(t.timeEntries, (e) => e.heures);
      heuresParProjet[t.projectId] =
        (heuresParProjet[t.projectId] || 0) + total;
    });

    return mandates.map((m) => {
      const heuresReelles = heuresParProjet[m.projectId] || 0;
      const heuresBudgetees = m.heuresBudgetees || 0;
      const budgetPct =
        heuresBudgetees > 0
          ? Math.round((heuresReelles / heuresBudgetees) * 100)
          : 0;

      // Calcul délai
      let diffDays: number | null = null;
      let delaiLevel: string | null = null;
      const delivered = ['VALIDATED', 'EXPORTED', 'ARCHIVED'].includes(
        m.project.status,
      );
      if (m.dateLimite && m.typeMandat === 'FORFAITAIRE' && delivered) {
        // Un mandat livré n'est plus en retard : son délai est clos.
        delaiLevel = 'LIVRE';
      } else if (m.dateLimite && m.typeMandat === 'FORFAITAIRE') {
        diffDays = Math.ceil(
          (new Date(m.dateLimite).getTime() - today.getTime()) /
            (1000 * 60 * 60 * 24),
        );
        delaiLevel =
          diffDays < 0
            ? 'DEPASSE'
            : diffDays <= 3
              ? 'CRITIQUE'
              : diffDays <= 7
                ? 'URGENT'
                : diffDays <= 14
                  ? 'ATTENTION'
          : 'OK';
      }

      return {
        mandateId: m.id,
        projectId: m.projectId,
        projectName: m.project.name,
        documentType: m.project.documentType,
        projectStatus: m.project.status,
        clientName: m.project.client.name,
        buildingName: m.project.building.name,
        conseiller: m.owner || m.project.user,
        typeMandat: m.typeMandat,
        montantVendu: m.montantVendu,
        tauxHoraire: m.tauxHoraire,
        heuresBudgetees,
        heuresReelles,
        budgetPct,
        dateLimite: m.dateLimite,
        delaiJours: m.delaiJours,
        diffDays,
        delaiLevel,
        alerteActive: m.alerteActive,
      };
    });
  }
}
