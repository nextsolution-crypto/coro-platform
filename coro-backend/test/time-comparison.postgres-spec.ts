import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ClientPurgeService } from '../src/client-purge/client-purge.service';
import { AdminAuditService } from '../src/admin-audit/admin-audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageService } from '../src/storage/storage.service';
import {
  TimeComparisonService,
  UNCLASSIFIED,
} from '../src/time-comparison/time-comparison.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('TEST_DATABASE_URL jetable est obligatoire');

jest.setTimeout(120000);

describe('Mesure du pilote — gain de temps CORO vs méthode habituelle', () => {
  const prisma = new PrismaService({
    datasources: { db: { url: databaseUrl } },
  });
  const service = new TimeComparisonService(prisma);
  const s = randomUUID();
  const id = (name: string) => `tc-${name}-${s}`;
  const admin = {
    userId: id('admin'),
    organizationId: id('org'),
    role: 'ADMIN',
  };
  const advisor = {
    userId: id('advisor'),
    organizationId: id('org'),
    role: 'OPERATOR',
  };
  let comparisonId = '';

  const zoho = [
    'Project Name,Task List,Task Name,Date,User,Hours,Notes',
    'PMU,PRÉPARATION,Prise de contact avec le client,2027-01-11,Témoin,2:00,',
    'PMU,OPÉRATION,Écriture et/ou mise à jour du document,2027-01-12,Témoin,7:30,',
    'PMU,OPÉRATION,Écriture et/ou mise à jour du document,2027-01-13,Témoin,6:30,',
    "PMU,OPÉRATION,Envoi des plans à l'équipe graphique,2027-01-14,Témoin,2:00,",
    'PMU,,Mise en page Word,2027-01-15,Témoin,2:00,',
  ].join('\n');

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.organization.create({
      data: { id: id('org'), name: 'Mesure Org' },
    });
    for (const [userId, role] of [
      [id('admin'), 'ADMIN'],
      [id('advisor'), 'OPERATOR'],
    ] as const) {
      await prisma.user.create({
        data: {
          id: userId,
          email: `${userId}@example.invalid`,
          password: 'unused',
          firstName: 'QA',
          lastName: role,
          role,
          organizationId: id('org'),
        },
      });
    }
    await prisma.client.create({
      data: {
        id: id('client'),
        name: 'Client réel',
        organizationId: id('org'),
        regulatoryRequirements: [],
      },
    });
    await prisma.building.create({
      data: {
        id: id('building'),
        name: 'Bâtiment réel',
        address: '1 rue QA',
        city: 'Montréal',
        province: 'QC',
        organizationId: id('org'),
        clientId: id('client'),
      },
    });
    await prisma.project.create({
      data: {
        id: id('project'),
        name: 'PMU Client réel 2027',
        documentType: 'PMU',
        year: 2027,
        organizationId: id('org'),
        clientId: id('client'),
        buildingId: id('building'),
        userId: id('advisor'),
      },
    });
    for (const [key, category, title] of [
      ['prep', 'PRÉPARATION', 'Prise de contact avec le client'],
      ['write', 'OPÉRATION', 'Écriture et/ou mise à jour du document'],
    ]) {
      await prisma.projectTask.create({
        data: {
          id: id(`task-${key}`),
          projectId: id('project'),
          organizationId: id('org'),
          categoryName: category,
          taskTitle: title,
        },
      });
    }
    const entry = (key: string, task: string, date: string, heures: number) =>
      prisma.taskTimeEntry.create({
        data: {
          id: id(`entry-${key}`),
          taskId: id(`task-${task}`),
          userId: id('advisor'),
          organizationId: id('org'),
          date: new Date(`${date}T00:00:00Z`),
          heures,
        },
      });
    const today = new Date().toISOString().slice(0, 10);
    await entry('a', 'prep', today, 1.5);
    await entry('b', 'write', today, 4);
    await entry('c', 'write', today, 3);
    // Une correction après coup, journalisée.
    await prisma.taskTimeEntry.update({
      where: { id: id('entry-c') },
      data: { heures: 3.5 },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('réserve la mesure aux administrateurs de l’organisation', () => {
    expect(() => service.scopeOrganization(advisor)).toThrow(
      ForbiddenException,
    );
    expect(() => service.scopeOrganization(admin, 'autre-org')).toThrow(
      ForbiddenException,
    );
    expect(service.scopeOrganization(admin)).toBe(id('org'));
  });

  it('crée la mesure et propose un classement des tâches Zoho', async () => {
    // Avant la mesure, le temps actif n'est pas noté (minimisation).
    await expect(
      service.recordActiveMinute(advisor, id('project'), 'editor'),
    ).resolves.toEqual({ ok: true, measured: false });
    expect(
      await prisma.projectActiveMinute.count({
        where: { projectId: id('project') },
      }),
    ).toBe(0);
    const comparison = await service.create(id('org'), admin, {
      label: 'Mandat type A',
      coroProjectId: id('project'),
    });
    comparisonId = comparison.id;
    const preview = await service.previewBaseline(
      id('org'),
      comparisonId,
      zoho,
    );
    expect(preview.errors).toEqual([]);
    expect(preview.rows).toBe(5);
    expect(preview.totalHours).toBe(20);
    const byTitle = Object.fromEntries(
      preview.groups.map((g) => [g.taskTitle, g.suggestedCategory]),
    );
    expect(byTitle['Prise de contact avec le client']).toBe('PRÉPARATION');
    expect(byTitle["Envoi des plans à l'équipe graphique"]).toBe('OPÉRATION');
    expect(byTitle['Mise en page Word']).toBe(UNCLASSIFIED);
  });

  it('importe avec le classement choisi et calcule le gain', async () => {
    const preview = await service.previewBaseline(
      id('org'),
      comparisonId,
      zoho,
    );
    const word = preview.groups.find(
      (g) => g.taskTitle === 'Mise en page Word',
    )!;
    await service.importBaseline(id('org'), comparisonId, {
      csv: zoho,
      mapping: { [word.key]: 'OPÉRATION' },
    });
    await service.recordActiveMinute(advisor, id('project'), 'editor');
    await service.recordActiveMinute(advisor, id('project'), 'editor'); // même minute : comptée une fois

    const { report } = await service.get(id('org'), comparisonId);
    expect(report.coro.totalHours).toBe(9);
    expect(report.baseline.totalHours).toBe(20);
    expect(report.comparison.gainHours).toBe(11);
    expect(report.comparison.gainPct).toBe(55);
    expect(report.baseline.unclassifiedHours).toBe(0);
    expect(report.coro.integrity.sameDayPct).toBe(100);
    expect(report.coro.integrity.edits).toBe(1);
    expect(report.coro.activeHours).toBeGreaterThan(0);
    const operation = report.comparison.categories.find(
      (c) => c.category === 'OPÉRATION',
    )!;
    expect(operation).toMatchObject({ coro: 7.5, baseline: 18 });
  });

  it('refuse un CSV illisible sans rien importer', async () => {
    await expect(
      service.importBaseline(id('org'), comparisonId, {
        csv: 'Date,Task,Hours\n???,X,2',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const { report } = await service.get(id('org'), comparisonId);
    expect(report.baseline.entries).toBe(5);
  });

  it('fige le rapport : scellé, sans nom de client, et non modifiable', async () => {
    await expect(
      service.freeze(id('org'), comparisonId, admin, 'Mandat'),
    ).rejects.toBeInstanceOf(BadRequestException);
    const frozen = await service.freeze(
      id('org'),
      comparisonId,
      admin,
      'Mandat type A',
    );
    expect(frozen.status).toBe('FROZEN');
    await expect(
      service.recordActiveMinute(advisor, id('project'), 'editor'),
    ).resolves.toEqual({ ok: true, measured: false });
    expect(frozen.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(frozen.frozenReport)).not.toContain('Client réel');
    await expect(
      service.importBaseline(id('org'), comparisonId, { csv: zoho }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      prisma.timeComparison.update({
        where: { id: comparisonId },
        data: { label: 'x' },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.timeComparisonBaselineEntry.deleteMany({
        where: { comparisonId },
      }),
    ).rejects.toThrow();
  });

  it('la purge du projet efface les heures et leur journal, le rapport figé reste', async () => {
    const purge = new ClientPurgeService(
      prisma,
      new StorageService(),
      new AdminAuditService(),
    );
    await prisma.user.update({
      where: { id: id('admin') },
      data: { role: 'SUPER_ADMIN' },
    });
    await purge.purge(
      { scope: 'PROJECT', organizationId: id('org'), id: id('project') },
      { userId: id('admin') },
      {
        confirmName: 'PMU Client réel 2027',
        reason: 'Fin du pilote GardaWorld',
      },
    );
    expect(
      await prisma.taskTimeEntry.count({
        where: { organizationId: id('org') },
      }),
    ).toBe(0);
    expect(
      await prisma.taskTimeEntryHistory.count({
        where: { organizationId: id('org') },
      }),
    ).toBe(0);
    expect(
      await prisma.projectActiveMinute.count({
        where: { projectId: id('project') },
      }),
    ).toBe(0);
    const { report, status } = await service.get(id('org'), comparisonId);
    expect(status).toBe('FROZEN');
    expect(report.comparison.gainPct).toBe(55);
  });
});
