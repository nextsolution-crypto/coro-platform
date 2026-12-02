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

describe('Date de publication', () => {
  const { publicationDate, montrealToday } = require('./changelog.service');
  const now = new Date('2026-12-02T14:19:00Z'); // 9 h 19 à Montréal
  it('aujourd’hui = tout de suite (visible et notifiable)', () => {
    expect(montrealToday(now)).toBe('2026-12-02');
    expect(publicationDate('2026-12-02', now).getTime()).toBe(now.getTime());
  });
  it('date passée = midi ce jour-là ; date future = minuit à Montréal', () => {
    expect(publicationDate('2026-11-30', now).toISOString()).toBe('2026-11-30T17:00:00.000Z');
    expect(publicationDate('2026-12-10', now).toISOString()).toBe('2026-12-10T05:00:00.000Z');
    expect(publicationDate('2027-07-01', now).toISOString()).toBe('2027-07-01T04:00:00.000Z');
  });
  it('le soir à Montréal, « aujourd’hui » reste le jour de Montréal', () => {
    expect(montrealToday(new Date('2026-12-03T03:00:00Z'))).toBe('2026-12-02');
  });
});
