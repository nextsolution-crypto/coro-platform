import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { AdminAuditService } from '../src/admin-audit/admin-audit.service';
import { renderClientPurgeAttestationPdf } from '../src/client-purge/client-purge-attestation.pdf';
import { ClientPurgeService } from '../src/client-purge/client-purge.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { StorageService } from '../src/storage/storage.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('TEST_DATABASE_URL jetable est obligatoire');

jest.setTimeout(120000);

describe('Fin de pilote — purge d’une fiche client avec attestation', () => {
  const prisma = new PrismaService({
    datasources: { db: { url: databaseUrl } },
  });
  const storage = new StorageService();
  const deleteSpy = jest
    .spyOn(storage, 'deleteStoredObject')
    .mockResolvedValue('deleted');
  const service = new ClientPurgeService(
    prisma,
    storage,
    new AdminAuditService(),
  );
  const s = randomUUID();
  const id = (name: string) => `purge-${name}-${s}`;
  const photo = (client: string) =>
    `https://coro-storage.tor1.digitaloceanspaces.com/configurator/${client}-${s}/photo.jpg`;

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.organization.createMany({
      data: [
        { id: id('org-a'), name: 'Purge Org A' },
        { id: id('org-b'), name: 'Purge Org B' },
      ],
    });
    await prisma.user.create({
      data: {
        id: id('founder'),
        email: `${id('founder')}@example.invalid`,
        password: 'unused',
        firstName: 'Fondateur',
        lastName: 'QA',
        role: 'SUPER_ADMIN',
        organizationId: id('org-a'),
      },
    });
    for (const [client, org] of [
      ['a1', 'org-a'],
      ['a2', 'org-a'],
      ['b1', 'org-b'],
    ] as const) {
      await prisma.client.create({
        data: {
          id: id(`client-${client}`),
          name: `Client pilote ${client.toUpperCase()}`,
          organizationId: id(org),
          regulatoryRequirements: [],
        },
      });
      await prisma.building.create({
        data: {
          id: id(`building-${client}`),
          name: `Bâtiment ${client}`,
          address: '1 rue QA',
          city: 'Montréal',
          province: 'QC',
          organizationId: id(org),
          clientId: id(`client-${client}`),
        },
      });
      await prisma.project.create({
        data: {
          id: id(`project-${client}`),
          name: `PMU ${client}`,
          documentType: 'PMU',
          year: 2026,
          configData: { photo: photo(client) },
          organizationId: id(org),
          clientId: id(`client-${client}`),
          buildingId: id(`building-${client}`),
          userId: id('founder'),
        },
      });
      await prisma.document.create({
        data: {
          id: id(`document-${client}`),
          title: 'Doc',
          content: {},
          projectId: id(`project-${client}`),
        },
      });
      await prisma.projectVersion.create({
        data: {
          id: id(`version-${client}`),
          projectId: id(`project-${client}`),
          versionNumber: 1,
          label: 'v1',
          snapshot: {},
        },
      });
      await prisma.clientUser.create({
        data: {
          id: id(`client-user-${client}`),
          email: `${id(`client-user-${client}`)}@example.invalid`,
          password: 'unused',
          firstName: 'Client',
          lastName: client,
          buildingIds: [],
          clientId: id(`client-${client}`),
          organizationId: id(org),
        },
      });
    }
    // Journaux à écriture unique liés au compte portail du client purgé.
    await prisma.clientSecurityAuditEvent.create({
      data: {
        clientUserId: id('client-user-a1'),
        organizationId: id('org-a'),
        eventType: 'PASSWORD_CHANGED',
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const remaining = async (client: string) => ({
    client: await prisma.client.count({
      where: { id: id(`client-${client}`) },
    }),
    building: await prisma.building.count({
      where: { clientId: id(`client-${client}`) },
    }),
    project: await prisma.project.count({
      where: { clientId: id(`client-${client}`) },
    }),
    document: await prisma.document.count({
      where: { projectId: id(`project-${client}`) },
    }),
    version: await prisma.projectVersion.count({
      where: { projectId: id(`project-${client}`) },
    }),
    clientUser: await prisma.clientUser.count({
      where: { clientId: id(`client-${client}`) },
    }),
  });
  const full = {
    client: 1,
    building: 1,
    project: 1,
    document: 1,
    version: 1,
    clientUser: 1,
  };
  const none = {
    client: 0,
    building: 0,
    project: 0,
    document: 0,
    version: 0,
    clientUser: 0,
  };

  it('l’aperçu inventorie tout, répète la suppression et ne touche à rien', async () => {
    const plan = await service.preview({
      scope: 'CLIENT',
      organizationId: id('org-a'),
      id: id('client-a1'),
    });
    expect(plan.blockers).toEqual([]);
    expect(plan.tableCounts).toEqual(
      expect.objectContaining({
        Client: 1,
        Building: 1,
        Project: 1,
        Document: 1,
        ProjectVersion: 1,
        ClientUser: 1,
        ClientSecurityAuditEvent: 1,
      }),
    );
    expect(plan.protectedTables).toContain('ClientSecurityAuditEvent');
    expect(plan.storageKeys).toEqual([`configurator/a1-${s}/photo.jpg`]);
    expect(await remaining('a1')).toEqual(full);
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('refuse la purge sans le nom exact ni la raison', async () => {
    await expect(
      service.purge(
        { scope: 'CLIENT', organizationId: id('org-a'), id: id('client-a1') },
        { userId: id('founder') },
        {
          confirmName: 'Client pilote',
          reason: 'Fin du pilote',
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.purge(
        { scope: 'CLIENT', organizationId: id('org-a'), id: id('client-a1') },
        { userId: id('founder') },
        {
          confirmName: 'Client pilote A1',
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await remaining('a1')).toEqual(full);
  });

  it('refuse un client d’une autre organisation', async () => {
    await expect(
      service.preview({
        scope: 'CLIENT',
        organizationId: id('org-a'),
        id: id('client-b1'),
      }),
    ).rejects.toThrow('Fiche client introuvable');
  });

  it('purge le client, supprime ses fichiers, scelle l’attestation et épargne les autres', async () => {
    const attestation = await service.purge(
      { scope: 'CLIENT', organizationId: id('org-a'), id: id('client-a1') },
      { userId: id('founder') },
      { confirmName: 'Client pilote A1', reason: 'Fin du pilote GardaWorld' },
    );
    expect(await remaining('a1')).toEqual(none);
    expect(
      await prisma.clientSecurityAuditEvent.count({
        where: { clientUserId: id('client-user-a1') },
      }),
    ).toBe(0);
    expect(await remaining('a2')).toEqual(full);
    expect(await remaining('b1')).toEqual(full);
    expect(deleteSpy).toHaveBeenCalledWith(`configurator/a1-${s}/photo.jpg`);
    expect(deleteSpy).toHaveBeenCalledTimes(1);

    expect(attestation.status).toBe('SEALED');
    expect(attestation.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(attestation.totalRows).toBeGreaterThanOrEqual(7);
    expect(attestation.storageDeleted).toBe(1);
    expect(attestation.backupsExpireBy.getTime()).toBeGreaterThan(Date.now());

    // Les gardes d'écriture unique sont réactivées après la purge.
    const disabled = await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT count(*)::bigint AS n FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'D'`,
    );
    expect(Number(disabled[0].n)).toBe(0);

    // L'attestation scellée ne se modifie ni ne se supprime.
    await expect(
      prisma.clientPurgeAttestation.update({
        where: { id: attestation.id },
        data: { reason: 'x' },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.clientPurgeAttestation.delete({ where: { id: attestation.id } }),
    ).rejects.toThrow();

    const stored = await service.get(attestation.id);
    const pdf = await renderClientPurgeAttestationPdf({
      ...stored,
      organizationName: stored.organization.name,
      tableCounts: stored.tableCounts as Record<string, number>,
      protectedTables: (stored.protectedTables as string[] | null) ?? [],
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

    const audit = await prisma.adminAuditEvent.findFirst({
      where: { action: 'CLIENT_PURGED', targetId: attestation.id },
    });
    expect(audit?.organizationId).toBe(id('org-a'));
  });

  it('purge un seul projet en conservant la fiche client, ses bâtiments et ses comptes', async () => {
    const plan = await service.preview({
      scope: 'PROJECT',
      organizationId: id('org-a'),
      id: id('project-a2'),
    });
    expect(plan.blockers).toEqual([]);
    expect(Object.keys(plan.tableCounts).sort()).toEqual(
      expect.arrayContaining(['Document', 'Project', 'ProjectVersion']),
    );
    expect(plan.tableCounts).not.toHaveProperty('Client');
    expect(plan.tableCounts).not.toHaveProperty('Building');
    expect(plan.tableCounts).not.toHaveProperty('ClientUser');

    await expect(
      service.purge(
        { scope: 'PROJECT', organizationId: id('org-a'), id: id('project-a2') },
        { userId: id('founder') },
        { confirmName: 'Client pilote A2', reason: 'Fin du pilote' },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    deleteSpy.mockClear();
    const attestation = await service.purge(
      { scope: 'PROJECT', organizationId: id('org-a'), id: id('project-a2') },
      { userId: id('founder') },
      { confirmName: 'PMU a2', reason: 'Fin du pilote GardaWorld' },
    );
    expect(attestation.scope).toBe('PROJECT');
    expect(attestation.projectName).toBe('PMU a2');
    expect(attestation.status).toBe('SEALED');
    expect(await remaining('a2')).toEqual({
      client: 1,
      building: 1,
      project: 0,
      document: 0,
      version: 0,
      clientUser: 1,
    });
    expect(await remaining('b1')).toEqual(full);
    expect(deleteSpy).toHaveBeenCalledWith(`configurator/a2-${s}/photo.jpg`);
  });
});
