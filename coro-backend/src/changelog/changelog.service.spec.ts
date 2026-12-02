import { BadRequestException } from '@nestjs/common';
import { ChangelogService } from './changelog.service';

function setup() {
  const prisma: any = {
    changelogEntry: {
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'e1', notifiedAt: null, ...data })),
      update: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
    },
    user: { findMany: jest.fn().mockResolvedValue([{ id: 'u1', organizationId: 'o1' }, { id: 'u2', organizationId: 'o2' }]) },
    notification: { createMany: jest.fn() },
  };
  return { prisma, svc: new ChangelogService(prisma) };
}

describe('Nouveautés', () => {
  it('le fil conseiller ne montre que les entrées conseillers/tous déjà publiées', async () => {
    const { prisma, svc } = setup();
    await svc.feed('ADVISORS');
    const where = prisma.changelogEntry.findMany.mock.calls[0][0].where;
    expect(where.audience).toEqual({ in: ['ADVISORS', 'ALL'] });
    expect(where.entryDate.lte).toBeInstanceOf(Date);
  });

  it('publier avec notification prévient chaque conseiller actif, une seule fois', async () => {
    const { prisma, svc } = setup();
    const res: any = await svc.create({ title: 'Carte globale', description: 'Un point par bâtiment', audience: 'ALL', notify: true });
    expect(res.notified).toBe(2);
    expect(prisma.notification.createMany.mock.calls[0][0].data[0]).toMatchObject({ userId: 'u1', type: 'PLATFORM_NEWS', link: '/nouveautes' });
    expect(prisma.changelogEntry.update.mock.calls[0][0].data.notifiedAt).toBeInstanceOf(Date);
  });

  it('une nouveauté réservée aux clients ou datée dans le futur ne sonne pas la cloche conseiller', async () => {
    const { prisma, svc } = setup();
    await svc.create({ title: 'T', description: 'D', audience: 'CLIENTS', notify: true });
    await svc.create({ title: 'T', description: 'D', audience: 'ALL', entryDate: '2999-01-01', notify: true });
    expect(prisma.notification.createMany).not.toHaveBeenCalled();
  });

  it('refuse un public ou un type inconnu', async () => {
    const { svc } = setup();
    await expect(svc.create({ title: 'T', description: 'D', audience: 'TOUT_LE_MONDE' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ title: 'T', description: 'D', kind: 'BUG' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ title: '', description: 'D' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
