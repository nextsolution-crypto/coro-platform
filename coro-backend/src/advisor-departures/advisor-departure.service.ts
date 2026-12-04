import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import {
  CLOSED_TASK_STATUSES,
  moveOpenTasks,
  ProjectOwnershipService,
} from '../projects/project-ownership.service';
import { BookingAssignmentsService } from '../bookings/booking-assignments.service';
import { OPEN_BOOKING_STATUSES } from '../bookings/booking-status';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';
import { daysUntil, parseLastDay, reminderStageFor } from './advisor-departure.dates';
export { daysUntil, parseLastDay, reminderStageFor, todayInMontreal, unavailableFrom } from './advisor-departure.dates';

export interface DepartureActor {
  userId: string;
  organizationId: string;
  role: string;
}

/** Sections que l'on peut réattribuer depuis le plan de départ, dans l'ordre conseillé. */
export const REASSIGNABLE_SECTIONS = [
  'eligibilities',
  'projects',
  'clientTeams',
  'bookings',
  'activities',
  'tasks',
  'correctiveActions',
] as const;
export type DepartureSection = (typeof REASSIGNABLE_SECTIONS)[number];

const ADVISER_ROLES = ['ADMIN', 'SUPER_ADMIN', 'OPERATOR'] as const;
const CLOSED_ACTIVITY_STATUSES = ['fait', 'termine', 'terminee', 'annule', 'annulee'];
const OPEN_CORRECTIVE_STATUSES = ['PLANNED', 'IN_PROGRESS'];
const MAX_ITEMS = 300;

export interface ReassignItemResult {
  id: string;
  ok: boolean;
  error?: string;
}

function requireAdmin(actor: DepartureActor) {
  if (actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
    throw new ForbiddenException('Seul un administrateur peut gérer un départ');
  }
}

const fullName = (u: { firstName?: string | null; lastName?: string | null } | null | undefined) =>
  u ? `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() : '';

@Injectable()
export class AdvisorDepartureService {
  private readonly logger = new Logger(AdvisorDepartureService.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private audit: AuditService,
    private ownership: ProjectOwnershipService,
    private bookingAssignments: BookingAssignmentsService,
  ) {}

  private async advisor(userId: string, organizationId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId, role: { in: [...ADVISER_ROLES] } },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        isActive: true,
        planningCoordinator: true,
        displayPermissions: true,
      },
    });
    if (!user) throw new NotFoundException('Conseiller introuvable dans votre organisation');
    return user;
  }

  private async recipient(userId: string, organizationId: string, departingId: string) {
    if (!userId || userId === departingId) {
      throw new BadRequestException('Choisissez un autre conseiller');
    }
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId, isActive: true, role: { in: [...ADVISER_ROLES] } },
      select: { id: true, email: true, firstName: true, lastName: true },
    });
    if (!user) throw new BadRequestException('Remplaçant introuvable ou désactivé');
    return user;
  }

  private currentDeparture(userId: string, organizationId: string) {
    return this.prisma.advisorDeparture.findFirst({
      where: { userId, organizationId, status: 'PLANNED' },
      include: { defaultReplacement: { select: { id: true, firstName: true, lastName: true } } },
    });
  }

  // ─── Planifier, modifier, annuler ─────────────────────────────

  async plan(
    userId: string,
    body: { lastDay?: string; defaultReplacementUserId?: string | null; reason?: string },
    actor: DepartureActor,
  ) {
    requireAdmin(actor);
    const advisor = await this.advisor(userId, actor.organizationId);
    if (!advisor.isActive) throw new BadRequestException('Ce conseiller est déjà désactivé');
    if (userId === actor.userId) throw new BadRequestException('Vous ne pouvez pas planifier votre propre départ');
    const lastDay = parseLastDay(body.lastDay);
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 3) throw new BadRequestException('Indiquez le motif du départ');
    const replacementId = body.defaultReplacementUserId || null;
    if (replacementId) await this.recipient(replacementId, actor.organizationId, userId);

    const existing = await this.currentDeparture(userId, actor.organizationId);
    const saved = existing
      ? await this.prisma.advisorDeparture.update({
          where: { id: existing.id },
          data: {
            lastDay,
            defaultReplacementUserId: replacementId,
            reason,
            ...(existing.lastDay.getTime() !== lastDay.getTime() ? { lastReminderStage: null } : {}),
          },
        })
      : await this.prisma.advisorDeparture.create({
          data: {
            organizationId: actor.organizationId,
            userId,
            lastDay,
            defaultReplacementUserId: replacementId,
            reason,
            createdByUserId: actor.userId,
          },
        });
    await this.audit.log({
      action: 'ADVISOR_DEPARTURE_PLANNED',
      entityType: 'USER',
      entityId: userId,
      description: `Départ planifié : ${fullName(advisor)} — dernier jour ${lastDay.toISOString().slice(0, 10)}`,
      metadata: { departureId: saved.id, lastDay: lastDay.toISOString().slice(0, 10), defaultReplacementUserId: replacementId, reason, updated: !!existing },
      userId: actor.userId,
      organizationId: actor.organizationId,
    });
    return saved;
  }

  async cancel(userId: string, actor: DepartureActor) {
    requireAdmin(actor);
    const existing = await this.currentDeparture(userId, actor.organizationId);
    if (!existing) throw new NotFoundException('Aucun départ planifié pour ce conseiller');
    await this.prisma.advisorDeparture.update({
      where: { id: existing.id },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    await this.audit.log({
      action: 'ADVISOR_DEPARTURE_CANCELLED',
      entityType: 'USER',
      entityId: userId,
      description: 'Départ annulé',
      metadata: { departureId: existing.id },
      userId: actor.userId,
      organizationId: actor.organizationId,
    });
    return { cancelled: true };
  }

  // ─── Inventaire ─────────────────────────────────────────────

  /** Nombre d'éléments à réattribuer, section par section (léger, pour les bandeaux et rappels). */
  async counts(userId: string, email: string, organizationId: string) {
    const [projects, bookings, activities, tasks, clientTeams, eligibilities, correctiveActions] =
      await Promise.all([
        this.prisma.project.count({ where: this.projectWhere(userId, organizationId) }),
        this.prisma.bookingAssignment.count({ where: this.bookingWhere(userId, organizationId) }),
        this.prisma.projectActivity.count({ where: this.activityWhere(email, organizationId) }),
        this.prisma.projectTask.count({ where: this.taskWhere(userId, organizationId) }),
        this.prisma.clientTeamMember.count({ where: { userId, organizationId } }),
        this.prisma.projectAdvisorEligibility.count({ where: this.eligibilityWhere(userId, organizationId) }),
        this.prisma.correctiveAction.count({ where: this.correctiveWhere(userId, organizationId) }),
      ]);
    const bySection = { projects, bookings, activities, tasks, clientTeams, eligibilities, correctiveActions };
    return { bySection, total: Object.values(bySection).reduce((a, b) => a + b, 0) };
  }

  private projectWhere(userId: string, organizationId: string): Prisma.ProjectWhereInput {
    return { organizationId, userId, isActive: true, status: { not: 'ARCHIVED' } };
  }
  private bookingWhere(userId: string, organizationId: string): Prisma.BookingAssignmentWhereInput {
    return {
      userId,
      status: { in: ['PENDING', 'ACCEPTED'] },
      booking: { organizationId, status: { in: [...OPEN_BOOKING_STATUSES] } },
    };
  }
  private activityWhere(email: string, organizationId: string): Prisma.ProjectActivityWhereInput {
    return {
      organizationId,
      assigneeEmail: { equals: email, mode: 'insensitive' },
      status: { notIn: CLOSED_ACTIVITY_STATUSES },
      project: { isActive: true },
    };
  }
  private taskWhere(userId: string, organizationId: string): Prisma.ProjectTaskWhereInput {
    return {
      organizationId,
      status: { notIn: CLOSED_TASK_STATUSES },
      project: { isActive: true },
      OR: [{ assigneeId: userId }, { assignees: { some: { userId } } }],
    };
  }
  private eligibilityWhere(userId: string, organizationId: string): Prisma.ProjectAdvisorEligibilityWhereInput {
    return { organizationId, advisorUserId: userId, status: 'ACTIVE', project: { isActive: true } };
  }
  private correctiveWhere(userId: string, organizationId: string): Prisma.CorrectiveActionWhereInput {
    return { organizationId, assigneeType: 'USER', assigneeId: userId, status: { in: OPEN_CORRECTIVE_STATUSES } };
  }

  /** Tout ce qui est encore rattaché au conseiller, pour la page « Plan de départ ». */
  async inventory(userId: string, actor: DepartureActor) {
    requireAdmin(actor);
    const org = actor.organizationId;
    const advisor = await this.advisor(userId, org);
    const [departure, projects, bookings, activities, tasks, clientTeams, eligibilities, correctiveActions, shifts, followUps, buildingAccess] =
      await Promise.all([
        this.currentDeparture(userId, org),
        this.prisma.project.findMany({
          where: this.projectWhere(userId, org),
          select: {
            id: true, name: true, documentType: true, year: true, status: true,
            client: { select: { name: true } }, building: { select: { name: true } },
          },
          orderBy: [{ year: 'desc' }, { name: 'asc' }],
          take: 1000,
        }),
        this.prisma.bookingAssignment.findMany({
          where: this.bookingWhere(userId, org),
          select: {
            id: true, role: true, status: true,
            booking: {
              select: {
                id: true, requestedDate: true, reportedDate: true, status: true,
                activity: { select: { label: true, customLabel: true } },
                project: { select: { name: true, client: { select: { name: true } }, building: { select: { name: true } } } },
              },
            },
          },
          take: 1000,
        }),
        this.prisma.projectActivity.findMany({
          where: this.activityWhere(advisor.email, org),
          select: {
            id: true, label: true, customLabel: true, scheduledDate: true, status: true,
            project: { select: { name: true, client: { select: { name: true } }, building: { select: { name: true } } } },
          },
          orderBy: { scheduledDate: 'asc' },
          take: 1000,
        }),
        this.prisma.projectTask.findMany({
          where: this.taskWhere(userId, org),
          select: {
            id: true, taskTitle: true, categoryName: true, dueDate: true, status: true,
            project: { select: { name: true, client: { select: { name: true } } } },
          },
          orderBy: { dueDate: 'asc' },
          take: 1000,
        }),
        this.prisma.clientTeamMember.findMany({
          where: { userId, organizationId: org },
          select: { id: true, client: { select: { name: true } } },
          take: 1000,
        }),
        this.prisma.projectAdvisorEligibility.findMany({
          where: this.eligibilityWhere(userId, org),
          select: {
            id: true,
            project: { select: { name: true, client: { select: { name: true } } } },
            activity: { select: { label: true, customLabel: true } },
          },
          take: 1000,
        }),
        this.prisma.correctiveAction.findMany({
          where: this.correctiveWhere(userId, org),
          select: { id: true, reference: true, title: true, dueDate: true, status: true, building: { select: { name: true } } },
          take: 1000,
        }),
        this.prisma.operationalShift.count({
          where: { organizationId: org, responsibleUserId: userId, status: { in: ['PLANNED', 'OPEN', 'HANDOVER_PENDING'] } },
        }),
        this.prisma.operationalFollowUp.count({
          where: { organizationId: org, responsibleUserId: userId, status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] } },
        }),
        this.prisma.operationalLogBuildingAssignment.count({
          where: { userId, revokedAt: null },
        }),
      ]);

    const when = (b: { reportedDate: Date | null; requestedDate: Date }) => b.reportedDate ?? b.requestedDate;
    const sections = {
      eligibilities: eligibilities.map((e) => ({
        id: e.id,
        label: e.activity ? e.activity.customLabel || e.activity.label : 'Toutes les activités du projet',
        detail: [e.project.name, e.project.client?.name].filter(Boolean).join(' · '),
      })),
      projects: projects.map((p) => ({
        id: p.id,
        label: p.name,
        detail: [p.documentType, p.year, p.client?.name, p.building?.name].filter(Boolean).join(' · '),
        status: p.status,
      })),
      clientTeams: clientTeams.map((c) => ({ id: c.id, label: c.client?.name ?? 'Client', detail: 'Équipe du client' })),
      bookings: bookings
        .map((a) => ({
          id: a.id,
          label: a.booking.activity?.customLabel || a.booking.activity?.label || 'Rendez-vous',
          detail: [a.booking.project.name, a.booking.project.client?.name, a.booking.project.building?.name].filter(Boolean).join(' · '),
          date: when(a.booking).toISOString(),
          role: a.role,
          status: a.status,
        }))
        .sort((x, y) => x.date.localeCompare(y.date)),
      activities: activities.map((a) => ({
        id: a.id,
        label: a.customLabel || a.label,
        detail: [a.project.name, a.project.client?.name, a.project.building?.name].filter(Boolean).join(' · '),
        date: a.scheduledDate?.toISOString() ?? null,
        status: a.status,
      })),
      tasks: tasks.map((t) => ({
        id: t.id,
        label: t.taskTitle,
        detail: [t.project.name, t.project.client?.name, t.categoryName].filter(Boolean).join(' · '),
        date: t.dueDate?.toISOString() ?? null,
        status: t.status,
      })),
      correctiveActions: correctiveActions.map((c) => ({
        id: c.id,
        label: c.title,
        detail: [c.reference, c.building?.name].filter(Boolean).join(' · '),
        date: c.dueDate?.toISOString() ?? null,
        status: c.status,
      })),
    };
    const total = Object.values(sections).reduce((n, list) => n + list.length, 0);
    return {
      advisor: {
        id: advisor.id,
        name: fullName(advisor),
        email: advisor.email,
        isActive: advisor.isActive,
      },
      departure: departure
        ? {
            id: departure.id,
            lastDay: departure.lastDay.toISOString().slice(0, 10),
            daysLeft: daysUntil(departure.lastDay),
            reason: departure.reason,
            defaultReplacementUserId: departure.defaultReplacementUserId,
            defaultReplacementName: fullName(departure.defaultReplacement),
          }
        : null,
      sections,
      total,
      // Hors réattribution : à traiter dans le module concerné, ou qui cessent à la désactivation.
      elsewhere: {
        securityShifts: shifts,
        securityFollowUps: followUps,
        securityBuildingAccess: buildingAccess,
        displayPermissions: advisor.displayPermissions.length,
        planningCoordinator: advisor.planningCoordinator,
      },
    };
  }

  /** Départs planifiés de l'organisation, avec ce qu'il reste à réattribuer. */
  async listPlanned(actor: DepartureActor) {
    requireAdmin(actor);
    const rows = await this.prisma.advisorDeparture.findMany({
      where: { organizationId: actor.organizationId, status: 'PLANNED' },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true } },
        defaultReplacement: { select: { firstName: true, lastName: true } },
      },
      orderBy: { lastDay: 'asc' },
    });
    return Promise.all(
      rows.map(async (r) => ({
        userId: r.userId,
        name: fullName(r.user),
        lastDay: r.lastDay.toISOString().slice(0, 10),
        daysLeft: daysUntil(r.lastDay),
        defaultReplacementName: fullName(r.defaultReplacement),
        remaining: (await this.counts(r.userId, r.user.email, actor.organizationId)).total,
      })),
    );
  }

  // ─── Réattribution ─────────────────────────────────────────

  async reassign(
    userId: string,
    body: { section?: string; items?: Array<{ id?: string; toUserId?: string }> },
    actor: DepartureActor,
  ): Promise<{ section: DepartureSection; results: ReassignItemResult[] }> {
    requireAdmin(actor);
    const section = body.section as DepartureSection;
    if (!REASSIGNABLE_SECTIONS.includes(section)) throw new BadRequestException('Section inconnue');
    const items = (Array.isArray(body.items) ? body.items : [])
      .map((i) => ({ id: typeof i?.id === 'string' ? i.id : '', toUserId: typeof i?.toUserId === 'string' ? i.toUserId : '' }))
      .filter((i) => i.id && i.toUserId);
    if (!items.length) throw new BadRequestException('Aucun élément à réattribuer');
    if (items.length > MAX_ITEMS) throw new BadRequestException(`Au plus ${MAX_ITEMS} éléments à la fois`);
    if (new Set(items.map((i) => i.id)).size !== items.length) throw new BadRequestException('Un élément apparaît deux fois');

    const advisor = await this.advisor(userId, actor.organizationId);
    const recipients = new Map<string, Awaited<ReturnType<AdvisorDepartureService['recipient']>>>();
    for (const id of new Set(items.map((i) => i.toUserId))) {
      recipients.set(id, await this.recipient(id, actor.organizationId, userId));
    }

    if (section === 'projects') {
      // Tout ou rien, avec le mandat et les tâches ouvertes de chaque projet.
      const result = await this.ownership.transfer(
        { fromUserId: userId, includeTasks: true, transfers: items.map((i) => ({ projectId: i.id, toUserId: i.toUserId })) },
        actor as any,
      );
      await Promise.allSettled(
        result.projects.map((p) =>
          this.audit.log({
            action: 'OWNER_CHANGE',
            entityType: 'PROJECT',
            entityId: p.projectId,
            projectId: p.projectId,
            description: `Propriétaire changé : ${p.toName} (départ de ${fullName(advisor)})`,
            metadata: { previousUserId: p.fromUserId, newUserId: p.toUserId, departure: true, mandateMoved: p.mandateMoved, tasksMoved: p.tasksMoved },
            userId: actor.userId,
            organizationId: actor.organizationId,
          }),
        ),
      );
      return { section, results: items.map((i) => ({ id: i.id, ok: true })) };
    }

    const results: ReassignItemResult[] = [];
    for (const item of items) {
      const to = recipients.get(item.toUserId)!;
      try {
        const description = await this.reassignOne(section, item.id, advisor, to, actor);
        results.push({ id: item.id, ok: true });
        await this.audit.log({
          action: 'ADVISOR_REASSIGNED',
          entityType: section,
          entityId: item.id,
          description: `${description} : ${fullName(advisor)} → ${fullName(to)}`,
          metadata: { section, fromUserId: userId, toUserId: to.id, departure: true },
          userId: actor.userId,
          organizationId: actor.organizationId,
        });
      } catch (err: any) {
        const response = err?.getResponse?.();
        const message =
          (typeof response === 'object' && typeof response?.message === 'string' && response.message) ||
          (typeof err?.message === 'string' && err.message) ||
          'Réattribution impossible';
        results.push({
          id: item.id,
          ok: false,
          error: message.startsWith('Conflit confirmé')
            ? 'Le remplaçant n’est pas disponible à ce moment (conflit d’horaire). Choisissez quelqu’un d’autre ou réglez-le dans le Planner.'
            : message,
        });
      }
    }
    const moved = results.filter((r) => r.ok).length;
    if (moved) await this.notifyRecipients(section, items, results, recipients, actor);
    return { section, results };
  }

  /** Réattribue un élément. Retourne une courte description pour le journal. */
  private async reassignOne(
    section: Exclude<DepartureSection, 'projects'>,
    id: string,
    from: { id: string; email: string },
    to: { id: string; email: string; firstName: string; lastName: string },
    actor: DepartureActor,
  ): Promise<string> {
    const org = actor.organizationId;
    switch (section) {
      case 'bookings': {
        const assignment = await this.prisma.bookingAssignment.findFirst({
          where: { id, ...this.bookingWhere(from.id, org) },
          select: { id: true, role: true, bookingId: true },
        });
        if (!assignment) throw new BadRequestException('Affectation déjà modifiée ou terminée');
        // Même règle que dans le Planner : disponibilité, habilitation, avis aux conseillers.
        await this.bookingAssignments.replace(assignment.bookingId, assignment.id, to.id, actor as any);
        if (assignment.role === 'LEAD') {
          // Avis au client sur le portail (« Changement de conseiller »).
          await this.prisma.bookingNotification.create({ data: { bookingId: assignment.bookingId, type: 'reassignation' } });
        }
        return assignment.role === 'LEAD' ? 'Responsable d’un rendez-vous remplacé' : 'Soutien d’un rendez-vous remplacé';
      }
      case 'activities': {
        const updated = await this.prisma.projectActivity.updateMany({
          where: { id, ...this.activityWhere(from.email, org) },
          data: { assigneeEmail: to.email },
        });
        if (updated.count !== 1) throw new BadRequestException('Activité déjà modifiée ou terminée');
        return 'Activité réaffectée';
      }
      case 'tasks': {
        const moved = await this.prisma.$transaction((tx) =>
          moveOpenTasks(tx, { id, organizationId: org }, from.id, to.id),
        );
        if (!moved) throw new BadRequestException('Tâche déjà modifiée ou terminée');
        return 'Tâche réaffectée';
      }
      case 'clientTeams': {
        await this.prisma.$transaction(async (tx) => {
          const membership = await tx.clientTeamMember.findFirst({ where: { id, userId: from.id, organizationId: org } });
          if (!membership) throw new BadRequestException('Équipe déjà modifiée');
          const exists = await tx.clientTeamMember.findFirst({
            where: { clientId: membership.clientId, userId: to.id, organizationId: org },
          });
          if (!exists) {
            await tx.clientTeamMember.create({
              data: { clientId: membership.clientId, userId: to.id, organizationId: org, createdById: actor.userId },
            });
          }
          await tx.clientTeamMember.delete({ where: { id: membership.id } });
        });
        return 'Membre de l’équipe du client remplacé';
      }
      case 'eligibilities': {
        await this.prisma.$transaction(async (tx) => {
          const current = await tx.projectAdvisorEligibility.findFirst({
            where: { id, ...this.eligibilityWhere(from.id, org) },
          });
          if (!current) throw new BadRequestException('Habilitation déjà modifiée');
          const existing = await tx.projectAdvisorEligibility.findFirst({
            where: { projectId: current.projectId, activityId: current.activityId, advisorUserId: to.id },
          });
          if (existing) {
            if (existing.status !== 'ACTIVE') {
              await tx.projectAdvisorEligibility.update({
                where: { id: existing.id },
                data: { status: 'ACTIVE', revokedAt: null, authorizedByUserId: actor.userId, authorizedAt: new Date() },
              });
            }
          } else {
            await tx.projectAdvisorEligibility.create({
              data: {
                organizationId: org,
                projectId: current.projectId,
                activityId: current.activityId,
                advisorUserId: to.id,
                priority: current.priority,
                authorizedByUserId: actor.userId,
              },
            });
          }
          await tx.projectAdvisorEligibility.update({
            where: { id: current.id },
            data: { status: 'REVOKED', revokedAt: new Date() },
          });
        });
        return 'Habilitation transférée';
      }
      case 'correctiveActions': {
        await this.prisma.$transaction(async (tx) => {
          const updated = await tx.correctiveAction.updateMany({
            where: { id, ...this.correctiveWhere(from.id, org) },
            data: {
              assigneeId: to.id,
              assigneeDisplayNameSnapshot: fullName(to),
              updatedByType: 'USER',
              updatedById: actor.userId,
            },
          });
          if (updated.count !== 1) throw new BadRequestException('Action corrective déjà modifiée ou fermée');
          await tx.correctiveActionAuditEvent.create({
            data: {
              organizationId: org,
              correctiveActionId: id,
              eventType: 'ASSIGNED',
              actorType: 'USER',
              actorId: actor.userId,
              metadata: { fromUserId: from.id, toUserId: to.id, reason: 'ADVISOR_DEPARTURE' },
            },
          });
        });
        return 'Action corrective réaffectée';
      }
    }
  }

  private async notifyRecipients(
    section: DepartureSection,
    items: Array<{ id: string; toUserId: string }>,
    results: ReassignItemResult[],
    recipients: Map<string, { id: string }>,
    actor: DepartureActor,
  ) {
    // Les rendez-vous avisent déjà leur nouveau conseiller (même règle que le Planner).
    if (section === 'bookings') return;
    const labels: Record<string, [string, string]> = {
      activities: ['activité vous a été confiée', 'activités vous ont été confiées'],
      tasks: ['tâche vous a été confiée', 'tâches vous ont été confiées'],
      clientTeams: ['équipe client vous a été confiée', 'équipes clients vous ont été confiées'],
      eligibilities: ['habilitation de projet vous a été donnée', 'habilitations de projet vous ont été données'],
      correctiveActions: ['action corrective vous a été confiée', 'actions correctives vous ont été confiées'],
    };
    const ok = new Set(results.filter((r) => r.ok).map((r) => r.id));
    const counts = new Map<string, number>();
    for (const item of items) if (ok.has(item.id)) counts.set(item.toUserId, (counts.get(item.toUserId) ?? 0) + 1);
    const [one, many] = labels[section] ?? ['élément vous a été confié', 'éléments vous ont été confiés'];
    await Promise.allSettled(
      [...counts.entries()]
        .filter(([id]) => id !== actor.userId && recipients.has(id))
        .map(([userId, n]) =>
          this.notifications.create({
            userId,
            organizationId: actor.organizationId,
            type: 'ADVISOR_REASSIGNMENT',
            title: n === 1 ? `Une ${one}` : `${n} ${many}`,
            message: 'Réattribution à la suite du départ d’un collègue.',
            link: section === 'tasks' || section === 'activities' ? '/dashboard' : '/projects',
          }),
        ),
    );
  }

  // ─── Rappels aux administrateurs ───────────────────────────

  @Cron('12 8 * * *', { timeZone: 'America/Toronto' })
  async dailyReminders() {
    return PlatformMonitor.track('advisor-departures.reminders', () => this.runReminders());
  }

  async runReminders(now = new Date()) {
    const planned = await this.prisma.advisorDeparture.findMany({
      where: { status: 'PLANNED' },
      include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
      take: 500,
    });
    let sent = 0;
    for (const d of planned) {
      const left = daysUntil(d.lastDay, now);
      const stage = reminderStageFor(left);
      if (stage === null) continue;
      if (d.lastReminderStage !== null && d.lastReminderStage <= stage) continue;
      const { total } = await this.counts(d.userId, d.user.email, d.organizationId);
      await this.prisma.advisorDeparture.update({ where: { id: d.id }, data: { lastReminderStage: stage } });
      if (!total) continue;
      const admins = await this.prisma.user.findMany({
        where: { organizationId: d.organizationId, isActive: true, role: { in: ['ADMIN', 'SUPER_ADMIN'] }, id: { not: d.userId } },
        select: { id: true },
        take: 50,
      });
      const name = fullName(d.user);
      const when = left <= 0 ? 'aujourd’hui' : left === 1 ? 'demain' : `dans ${left} jours`;
      await Promise.allSettled(
        admins.map((a) =>
          this.notifications.create({
            userId: a.id,
            organizationId: d.organizationId,
            type: 'ADVISOR_DEPARTURE_REMINDER',
            title: `Départ de ${name} ${when}`,
            message: `${total} élément${total > 1 ? 's' : ''} à réattribuer (projets, activités, tâches…).`,
            link: `/settings/users/${d.userId}/departure`,
          }),
        ),
      );
      sent += admins.length;
    }
    this.logger.log(`Rappels de départ : ${sent} notification(s)`);
    return { sent };
  }
}
