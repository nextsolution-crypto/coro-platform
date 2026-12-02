import { NotFoundException } from '@nestjs/common';
import { TaskTemplatesService } from './task-templates.service';

function setup(list: any) {
  const tx: any = {
    taskList: { findFirst: jest.fn().mockResolvedValue(list) },
    taskTemplate: {
      count: jest.fn().mockResolvedValue(4),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 't1', ...data })),
    },
  };
  const prisma: any = { $transaction: (fn: any) => fn(tx) };
  const audit: any = { record: jest.fn() };
  return { tx, svc: new TaskTemplatesService(prisma, audit) };
}

describe('Tâche globale rattachée à une liste', () => {
  it('rattache la tâche à la liste globale et la place à la fin de son étape', async () => {
    const { tx, svc } = setup({ id: 'list-1' });
    const created: any = await svc.createGlobal({ taskListId: 'list-1', categoryName: 'PRÉPARATION', taskTitle: 'Nouvelle tâche' }, { userId: 'u1' });
    expect(created.taskListId).toBe('list-1');
    expect(created.order).toBe(5);
    expect(created.organizationId).toBeNull();
    expect(tx.taskList.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'list-1', organizationId: null, isActive: true });
  });

  it('refuse une liste qui n’est pas une liste globale active', async () => {
    const { svc } = setup(null);
    await expect(svc.createGlobal({ taskListId: 'org-list', categoryName: 'X', taskTitle: 'Y' }, { userId: 'u1' }))
      .rejects.toBeInstanceOf(NotFoundException);
  });
});
