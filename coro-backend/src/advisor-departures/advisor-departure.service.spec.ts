import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AdvisorDepartureService } from './advisor-departure.service';
import { daysUntil, parseLastDay, reminderStageFor, unavailableFrom } from './advisor-departure.dates';

const admin = { userId: 'admin', organizationId: 'org', role: 'ADMIN' };
const operator = { userId: 'op', organizationId: 'org', role: 'OPERATOR' };

const samara = { id: 'samara', email: 'samara@exemple.ca', firstName: 'Samara', lastName: 'B', isActive: true, planningCoordinator: false, displayPermissions: [] };
const melanie = { id: 'melanie', email: 'melanie@exemple.ca', firstName: 'Mélanie', lastName: 'T' };

function build(overrides: Record<string, any> = {}) {
  const prisma: any = {
    user: {
      findFirst: jest.fn(async ({ where }: any) => {
        if (where.id === 'samara') return samara;
        if (where.id === 'melanie') return melanie;
        return null;
      }),
      findMany: jest.fn(async () => [{ id: 'admin' }]),
    },
    advisorDeparture: {
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async () => []),
      create: jest.fn(async ({ data }: any) => ({ id: 'dep1', ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 'dep1', ...data })),
    },
    bookingAssignment: { findFirst: jest.fn(), count: jest.fn(async () => 0) },
    bookingNotification: { create: jest.fn() },
    projectActivity: { updateMany: jest.fn(async () => ({ count: 1 })), count: jest.fn(async () => 0) },
    project: { count: jest.fn(async () => 0) },
    projectTask: { count: jest.fn(async () => 0) },
    clientTeamMember: { count: jest.fn(async () => 0) },
    projectAdvisorEligibility: { count: jest.fn(async () => 0) },
    correctiveAction: { count: jest.fn(async () => 0) },
    ...overrides,
  };
  const notifications = { create: jest.fn(async () => ({})) };
  const audit = { log: jest.fn(async () => undefined) };
  const ownership = { transfer: jest.fn() };
  const bookingAssignments = { replace: jest.fn(async () => ({})) };
  const service = new AdvisorDepartureService(prisma, notifications as any, audit as any, ownership as any, bookingAssignments as any);
  return { service, prisma, notifications, audit, ownership, bookingAssignments };
}

describe('Plan de départ — dates', () => {
  it('valide la date du dernier jour', () => {
    expect(parseLastDay('2027-01-15').toISOString()).toBe('2027-01-15T00:00:00.000Z');
    expect(() => parseLastDay('2027-02-30')).toThrow(BadRequestException);
    expect(() => parseLastDay('15/01/2027')).toThrow(BadRequestException);
  });

  it('calcule les jours restants à l’heure de Montréal', () => {
    // 4 déc. 2026, 23 h 30 à Montréal = 5 déc. 04 h 30 UTC : on est encore le 4.
    const now = new Date('2026-12-05T04:30:00Z');
    expect(daysUntil(parseLastDay('2026-12-18'), now)).toBe(14);
    expect(daysUntil(parseLastDay('2026-12-04'), now)).toBe(0);
  });

  it('envoie les rappels à 14, 7, 1 jour puis le jour même', () => {
    expect(reminderStageFor(30)).toBeNull();
    expect(reminderStageFor(14)).toBe(14);
    expect(reminderStageFor(8)).toBe(14);
    expect(reminderStageFor(7)).toBe(7);
    expect(reminderStageFor(1)).toBe(1);
    expect(reminderStageFor(0)).toBe(0);
    expect(reminderStageFor(-3)).toBe(0);
  });

  it('rend le conseiller indisponible le lendemain de son dernier jour', () => {
    expect(unavailableFrom(parseLastDay('2027-01-15')).toISOString()).toBe('2027-01-16T05:00:00.000Z');
  });
});

describe('Plan de départ — service', () => {
  it('réserve la gestion des départs aux administrateurs', async () => {
    const { service } = build();
    await expect(service.plan('samara', { lastDay: '2027-01-15', reason: 'Départ' }, operator)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.reassign('samara', { section: 'tasks', items: [{ id: 't', toUserId: 'melanie' }] }, operator)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('planifie un départ avec un remplaçant par défaut et l’inscrit au journal', async () => {
    const { service, prisma, audit } = build();
    await service.plan('samara', { lastDay: '2027-01-15', defaultReplacementUserId: 'melanie', reason: 'Nouvel emploi' }, admin);
    expect(prisma.advisorDeparture.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'samara', defaultReplacementUserId: 'melanie', reason: 'Nouvel emploi', createdByUserId: 'admin' }),
    });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'ADVISOR_DEPARTURE_PLANNED', entityId: 'samara' }));
  });

  it('refuse de réattribuer au conseiller qui part', async () => {
    const { service } = build();
    await expect(
      service.reassign('samara', { section: 'tasks', items: [{ id: 't1', toUserId: 'samara' }] }, admin),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('remplace le responsable d’un rendez-vous par la règle du Planner et avise le client', async () => {
    const { service, prisma, bookingAssignments } = build();
    prisma.bookingAssignment.findFirst.mockResolvedValue({ id: 'a1', role: 'LEAD', bookingId: 'b1' });
    const out = await service.reassign('samara', { section: 'bookings', items: [{ id: 'a1', toUserId: 'melanie' }] }, admin);
    expect(out.results).toEqual([{ id: 'a1', ok: true }]);
    expect(bookingAssignments.replace).toHaveBeenCalledWith('b1', 'a1', 'melanie', admin);
    expect(prisma.bookingNotification.create).toHaveBeenCalledWith({ data: { bookingId: 'b1', type: 'reassignation' } });
  });

  it('signale un conflit d’horaire sans bloquer les autres lignes', async () => {
    const { service, prisma, bookingAssignments } = build();
    prisma.bookingAssignment.findFirst
      .mockResolvedValueOnce({ id: 'a1', role: 'LEAD', bookingId: 'b1' })
      .mockResolvedValueOnce({ id: 'a2', role: 'SUPPORT', bookingId: 'b2' });
    bookingAssignments.replace
      .mockRejectedValueOnce(new BadRequestException({ message: 'Conflit confirmé : override administratif requis' }))
      .mockResolvedValueOnce({});
    const out = await service.reassign(
      'samara',
      { section: 'bookings', items: [{ id: 'a1', toUserId: 'melanie' }, { id: 'a2', toUserId: 'melanie' }] },
      admin,
    );
    expect(out.results[0]).toEqual(expect.objectContaining({ id: 'a1', ok: false }));
    expect(out.results[0].error).toContain('pas disponible');
    expect(out.results[1]).toEqual({ id: 'a2', ok: true });
  });

  it('réaffecte une activité au courriel du remplaçant et l’avise', async () => {
    const { service, prisma, notifications } = build();
    const out = await service.reassign('samara', { section: 'activities', items: [{ id: 'act1', toUserId: 'melanie' }] }, admin);
    expect(out.results).toEqual([{ id: 'act1', ok: true }]);
    expect(prisma.projectActivity.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { assigneeEmail: 'melanie@exemple.ca' } }),
    );
    expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'melanie' }));
  });

  it('confie les projets au service de transfert, mandat et tâches compris', async () => {
    const { service, ownership } = build();
    ownership.transfer.mockResolvedValue({ projects: [{ projectId: 'p1', fromUserId: 'samara', toUserId: 'melanie', toName: 'Mélanie T', mandateMoved: true, tasksMoved: 2 }] });
    const out = await service.reassign('samara', { section: 'projects', items: [{ id: 'p1', toUserId: 'melanie' }] }, admin);
    expect(ownership.transfer).toHaveBeenCalledWith(
      { fromUserId: 'samara', includeTasks: true, transfers: [{ projectId: 'p1', toUserId: 'melanie' }] },
      admin,
    );
    expect(out.results).toEqual([{ id: 'p1', ok: true }]);
  });

  it('rappelle aux administrateurs ce qui reste à réattribuer, une seule fois par étape', async () => {
    const { service, prisma, notifications } = build();
    prisma.advisorDeparture.findMany.mockResolvedValue([
      { id: 'dep1', userId: 'samara', organizationId: 'org', lastDay: parseLastDay('2026-12-11'), lastReminderStage: null, user: samara },
      { id: 'dep2', userId: 'autre', organizationId: 'org', lastDay: parseLastDay('2026-12-11'), lastReminderStage: 7, user: samara },
    ]);
    prisma.project.count.mockResolvedValue(3);
    const out = await service.runReminders(new Date('2026-12-04T15:00:00Z'));
    expect(prisma.advisorDeparture.update).toHaveBeenCalledTimes(1);
    expect(prisma.advisorDeparture.update).toHaveBeenCalledWith({ where: { id: 'dep1' }, data: { lastReminderStage: 7 } });
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'admin', type: 'ADVISOR_DEPARTURE_REMINDER', link: '/settings/users/samara/departure' }),
    );
    expect(out.sent).toBe(1);
  });
});
