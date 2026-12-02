import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { DisplayContentService, detectRasterMime } from './display-content.service';
import { DEMO_DISPLAY_CONTENTS } from './display-content.demo';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32),
]);

function build(overrides: Record<string, unknown> = {}) {
  const prisma: any = {
    building: { findUnique: jest.fn(async () => ({ clientId: 'client-1' })) },
    displayRotationSetting: { findUnique: jest.fn(async () => null) },
    displayContent: {
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => null),
      findUnique: jest.fn(async () => null),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: jest.fn(),
      create: jest.fn(async ({ data }: any) => ({ id: 'c1', storageKey: 'k', ...data })),
    },
    displayContentPlay: { upsert: jest.fn(async () => ({})) },
    incidentEvent: { findFirst: jest.fn(async () => null) },
    displayOperationalCommand: { findFirst: jest.fn(async () => null) },
    clientUser: { findUnique: jest.fn(async () => ({ firstName: 'A', lastName: 'B' })) },
    user: { findMany: jest.fn(async () => []) },
    notification: { createMany: jest.fn() },
    $transaction: jest.fn((fn: (tx: any) => unknown) => fn(prisma)),
    ...overrides,
  };
  const storage: any = { uploadPrivateImmutable: jest.fn(), downloadPrivate: jest.fn() };
  const audit: any = { record: jest.fn() };
  return { prisma, storage, audit, service: new DisplayContentService(prisma, storage, audit) };
}

const session = { organizationId: 'org-1', buildingId: 'b1', locationId: 'l1' };
const actor = {
  sub: 'cu1',
  organizationId: 'org-1',
  clientId: 'client-1',
  buildingIds: ['b1'],
  displayBuildingIds: ['b1'],
  displayPermissions: ['DISPLAY_CLIENT_CONTENT_SUBMIT'],
};

describe('DisplayContentService', () => {
  it('reconnaît les formats image réels et refuse le reste', () => {
    expect(detectRasterMime(PNG)).toBe('image/png');
    expect(detectRasterMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(detectRasterMime(Buffer.from('<svg onload="x"></svg>'))).toBeNull();
  });

  it('exige le droit de proposer un contenu', async () => {
    const { service } = build();
    await expect(
      service.clientList({ ...actor, displayPermissions: [] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('un contenu client part toujours en attente d’approbation CORO', async () => {
    const { service, prisma } = build();
    await service.clientSubmit(actor, {
      kind: 'COMMUNICATION',
      title: 'Annonce test',
      fileBase64: PNG.toString('base64'),
    });
    expect(prisma.displayContent.create.mock.calls[0][0].data.status).toBe('PENDING_REVIEW');
    expect(prisma.notification.createMany).not.toHaveBeenCalled();
  });

  it('refuse un fichier qui n’est pas une image', async () => {
    const { service } = build();
    await expect(
      service.clientSubmit(actor, {
        kind: 'SAFETY',
        title: 'Test',
        fileBase64: Buffer.from('<svg/>').toString('base64'),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuse un bâtiment hors du périmètre du client', async () => {
    const { service } = build();
    await expect(
      service.clientSubmit(actor, {
        kind: 'SAFETY',
        title: 'Test',
        targetBuildingIds: ['autre'],
        fileBase64: PNG.toString('base64'),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('une publicité exige le nom de l’annonceur', async () => {
    const { service } = build();
    await expect(
      service.clientSubmit(actor, {
        kind: 'COMMUNICATION',
        title: 'Pub',
        sponsored: true,
        fileBase64: PNG.toString('base64'),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('un refus exige une raison', async () => {
    const { service, prisma } = build();
    prisma.displayContent.findUnique.mockResolvedValue({ id: 'c1', status: 'PENDING_REVIEW', title: 't' });
    await expect(service.adminReview('u1', 'c1', 'REJECT', '')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('une décision ne se prend qu’une fois', async () => {
    const { service, prisma } = build();
    prisma.displayContent.findUnique.mockResolvedValue({ id: 'c1', status: 'APPROVED', title: 't' });
    await expect(service.adminReview('u1', 'c1', 'APPROVE')).rejects.toBeInstanceOf(ConflictException);
  });

  it('aucune rotation tant que CORO ne l’a pas activée pour le client', async () => {
    const { service } = build();
    expect(await service.forScreen(session, (id) => id)).toEqual({ rotation: null, emergencyHold: false });
  });

  it('coupe la rotation pendant un incident ou un exercice dans le bâtiment', async () => {
    const { service, prisma } = build();
    prisma.displayRotationSetting.findUnique.mockResolvedValue({ enabled: true, includeCoroContent: true });
    prisma.incidentEvent.findFirst.mockResolvedValue({ id: 'i1' });
    expect(await service.forScreen(session, (id) => id)).toEqual({ rotation: null, emergencyHold: true });
    expect(prisma.displayContent.findMany).not.toHaveBeenCalled();
  });

  it('diffuse seulement les contenus approuvés, répartis par type', async () => {
    const { service, prisma } = build();
    prisma.displayRotationSetting.findUnique.mockResolvedValue({
      enabled: true,
      includeCoroContent: true,
      planSeconds: 40,
      communicationSeconds: 10,
      safetySeconds: 10,
    });
    prisma.displayContent.findMany.mockResolvedValue([
      { id: 'a', kind: 'COMMUNICATION', sha256: 'x', mimeType: 'image/png' },
      { id: 'b', kind: 'SAFETY', sha256: 'y', mimeType: 'image/png' },
    ]);
    const result = await service.forScreen(session, (id) => `/p/${id}`);
    expect(prisma.displayContent.findMany.mock.calls[0][0].where.status).toBe('APPROVED');
    expect(result.rotation?.communication.map((c) => c.id)).toEqual(['a']);
    expect(result.rotation?.safety.map((c) => c.contentPath)).toEqual(['/p/b']);
  });

  it('agrège la preuve de diffusion et ignore les relevés invalides', async () => {
    const { service, prisma } = build();
    prisma.displayContent.findMany.mockResolvedValue([{ id: 'a' }]);
    const result = await service.recordPlays(session, [
      { contentId: 'a', plays: 3, seconds: 30 },
      { contentId: 'a', plays: -1, seconds: 10 },
      { contentId: 'inconnu', plays: 1, seconds: 10 },
    ]);
    expect(result.accepted).toBe(1);
    expect(prisma.displayContentPlay.upsert).toHaveBeenCalledTimes(1);
  });

  it('les contenus de démonstration sont fictifs et marqués DÉMO', () => {
    expect(DEMO_DISPLAY_CONTENTS).toHaveLength(6);
    for (const demo of DEMO_DISPLAY_CONTENTS) {
      expect(demo.title.startsWith('DÉMO — ')).toBe(true);
      expect(demo.svg).toContain('DÉMO');
      expect(demo.svg).not.toMatch(/<script|onload=|href=/i);
    }
  });
});
