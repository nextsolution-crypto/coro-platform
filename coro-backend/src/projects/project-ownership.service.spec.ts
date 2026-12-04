import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { normalizeTransfers, ProjectOwnershipService } from './project-ownership.service';

const admin = { userId: 'admin', organizationId: 'org', role: 'ADMIN' } as any;
const operator = { userId: 'op', organizationId: 'org', role: 'OPERATOR' } as any;

function makePrisma(state: {
  recipients: Array<{ id: string; firstName: string; lastName: string }>;
  projects: Array<{ id: string; name: string; userId: string; mandate: { id: string; ownerId: string | null } | null }>;
  tasks?: Array<{ id: string; projectId: string }>;
}) {
  const calls: Record<string, any[]> = { projectUpdate: [], mandateUpdate: [], taskUpdate: [] };
  const tx: any = {
    user: { findMany: jest.fn(async () => state.recipients) },
    project: {
      findMany: jest.fn(async () => state.projects),
      updateMany: jest.fn(async (args: any) => {
        calls.projectUpdate.push(args);
        const p = state.projects.find((x) => x.id === args.where.id);
        return { count: p && p.userId === args.where.userId ? 1 : 0 };
      }),
    },
    projectMandate: { update: jest.fn(async (args: any) => calls.mandateUpdate.push(args)) },
    projectTask: {
      findMany: jest.fn(async (args: any) => (state.tasks ?? []).filter((t) => t.projectId === args.where.projectId)),
      updateMany: jest.fn(async (args: any) => {
        calls.taskUpdate.push(args);
        return { count: 0 };
      }),
    },
    projectTaskAssignee: {
      findMany: jest.fn(async () => []),
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
  };
  const prisma: any = { $transaction: (fn: any) => fn(tx) };
  const notifications = { create: jest.fn(async () => ({})) };
  return { prisma, notifications, calls };
}

describe('Transfert de projets en lot', () => {
  it('refuse un conseiller qui n’est pas administrateur', async () => {
    const { prisma, notifications } = makePrisma({ recipients: [], projects: [] });
    const service = new ProjectOwnershipService(prisma, notifications as any);
    await expect(
      service.transfer({ fromUserId: 'samara', transfers: [{ projectId: 'p1', toUserId: 'melanie' }] }, operator),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuse une demande vide ou un projet en double', () => {
    expect(() => normalizeTransfers({ fromUserId: 'samara', transfers: [] })).toThrow(BadRequestException);
    expect(() =>
      normalizeTransfers({
        fromUserId: 'samara',
        transfers: [
          { projectId: 'p1', toUserId: 'a' },
          { projectId: 'p1', toUserId: 'b' },
        ],
      }),
    ).toThrow(BadRequestException);
  });

  it('répartit plusieurs projets vers plusieurs conseillers en une fois', async () => {
    const { prisma, notifications, calls } = makePrisma({
      recipients: [
        { id: 'melanie', firstName: 'Mélanie', lastName: 'T' },
        { id: 'justin', firstName: 'Justin', lastName: 'L' },
      ],
      projects: [
        { id: 'p1', name: 'PMU A', userId: 'samara', mandate: { id: 'm1', ownerId: 'samara' } },
        { id: 'p2', name: 'PMU B', userId: 'samara', mandate: { id: 'm2', ownerId: 'autre' } },
        { id: 'p3', name: 'PSI C', userId: 'samara', mandate: null },
      ],
      tasks: [{ id: 't1', projectId: 'p1' }],
    });
    const service = new ProjectOwnershipService(prisma, notifications as any);
    const result = await service.transfer(
      {
        fromUserId: 'samara',
        transfers: [
          { projectId: 'p1', toUserId: 'melanie' },
          { projectId: 'p2', toUserId: 'melanie' },
          { projectId: 'p3', toUserId: 'justin' },
        ],
      },
      admin,
    );
    expect(result.transferred).toBe(3);
    expect(result.byRecipient).toEqual([
      { userId: 'melanie', name: 'Mélanie T', count: 2 },
      { userId: 'justin', name: 'Justin L', count: 1 },
    ]);
    expect(calls.projectUpdate.map((c) => c.data.userId)).toEqual(['melanie', 'melanie', 'justin']);
    // Le mandat ne suit que s'il appartenait au conseiller qui part.
    expect(calls.mandateUpdate).toEqual([{ where: { id: 'm1' }, data: { ownerId: 'melanie' } }]);
    expect(result.projects[0].tasksMoved).toBe(1);
    expect(notifications.create).toHaveBeenCalledTimes(2);
  });

  it('refuse si un projet a déjà changé de propriétaire', async () => {
    const { prisma, notifications } = makePrisma({
      recipients: [{ id: 'melanie', firstName: 'Mélanie', lastName: 'T' }],
      projects: [{ id: 'p1', name: 'PMU A', userId: 'christopher', mandate: null }],
    });
    const service = new ProjectOwnershipService(prisma, notifications as any);
    await expect(
      service.transfer({ fromUserId: 'samara', transfers: [{ projectId: 'p1', toUserId: 'melanie' }] }, admin),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('refuse un nouveau propriétaire désactivé ou hors organisation', async () => {
    const { prisma, notifications } = makePrisma({
      recipients: [],
      projects: [{ id: 'p1', name: 'PMU A', userId: 'samara', mandate: null }],
    });
    const service = new ProjectOwnershipService(prisma, notifications as any);
    await expect(
      service.transfer({ fromUserId: 'samara', transfers: [{ projectId: 'p1', toUserId: 'inconnu' }] }, admin),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
