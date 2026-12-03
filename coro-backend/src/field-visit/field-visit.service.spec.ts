import { BadRequestException, ConflictException } from '@nestjs/common';
import { FieldVisitService, parseAnalysis } from './field-visit.service';

describe('Visite terrain', () => {
  it('contrôle la réponse de l’IA (catégorie et emplacement inconnus écartés)', () => {
    const r = parseAnalysis(
      'Voici : {"title":"Panneau d\'alarme incendie — hall","category":"PROTECTION_INCENDIE","slotKey":"13_panneau_alarme","confidence":0.92,"containsPeople":false,"containsDocument":false,"note":""}',
    );
    expect(r).toMatchObject({
      category: 'PROTECTION_INCENDIE',
      slotKey: '13_panneau_alarme',
      confidence: 0.92,
    });
    const bad = parseAnalysis(
      '{"title":"","category":"INCONNU","slotKey":"99_rien","confidence":7}',
    );
    expect(bad).toMatchObject({
      title: 'Photo de visite',
      category: 'AUTRE',
      slotKey: null,
      confidence: 1,
    });
    expect(() => parseAnalysis('pas de json')).toThrow();
  });

  const build = (photosData: Record<string, unknown> = {}) => {
    const row = {
      id: 'p1234567-x',
      projectId: 'pr',
      organizationId: 'org',
      status: 'ANALYZED',
      storageKey: 'k',
      fileName: 'a.jpg',
    };
    const prisma: any = {
      project: {
        findFirst: jest.fn(async () => ({ id: 'pr', organizationId: 'org' })),
      },
      fieldVisitPhoto: {
        findFirst: jest.fn(async () => row),
        update: jest.fn(async ({ data }: any) => ({ ...row, ...data })),
      },
      module7Data: {
        findUnique: jest.fn(async () => ({ photosData })),
        update: jest.fn(),
        create: jest.fn(),
      },
      $queryRaw: jest.fn(async () => [{ id: 'pr', status: 'DRAFT' }]),
      $transaction: jest.fn((fn: any) => fn(prisma)),
    };
    const storage: any = {
      downloadPrivate: jest.fn(async () =>
        Buffer.from([0xff, 0xd8, 0xff, 0x00]),
      ),
    };
    return { prisma, service: new FieldVisitService(prisma, storage) };
  };
  const actor = { userId: 'u', organizationId: 'org', role: 'ADMIN' };

  it('exige un titre et une catégorie valides', async () => {
    const { service } = build();
    await expect(
      service.validate('pr', 'p1', actor, { title: '', category: 'AUTRE' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.validate('pr', 'p1', actor, { title: 'Titre', category: 'X' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('valide sans toucher au PMU quand aucun emplacement n’est choisi', async () => {
    const { service, prisma } = build();
    await service.validate('pr', 'p1', actor, {
      title: 'Génératrice',
      category: 'ELECTRICITE',
    });
    expect(prisma.module7Data.update).not.toHaveBeenCalled();
    expect(prisma.fieldVisitPhoto.update.mock.calls[0][0].data.status).toBe(
      'VALIDATED',
    );
  });
});
