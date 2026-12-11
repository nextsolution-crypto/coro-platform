jest.mock('@prisma/client', () => ({ Prisma: {}, DemoCommunicationChannel: { AI_PROVIDER: 'AI_PROVIDER' } }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../storage/storage.service', () => ({ StorageService: class {} }));
jest.mock('../demo-environment/demo-communication-policy.service', () => ({ DemoCommunicationPolicyService: class {} }));
jest.mock('../auth/project-access', () => ({
  projectReadWhere: () => ({}),
  projectAccessWhere: () => ({}),
  lockEditableProject: jest.fn().mockResolvedValue({ status: 'IN_PROGRESS' }),
}));

import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { autoValidatable, FieldVisitService } from './field-visit.service';

const actor = { userId: 'u', organizationId: 'org', role: 'ADMIN' };

function build(opts: { documentType?: string; photosData?: Record<string, unknown>; source?: Record<string, unknown> | null } = {}) {
  const written: Record<string, unknown>[] = [];
  const row = { id: 'p1234567-x', projectId: 'pr', organizationId: 'org', status: 'ANALYZED', storageKey: 'k', fileName: 'a.jpg' };
  const prisma: any = {
    project: {
      findFirst: jest.fn(async () => ({ id: 'pr', organizationId: 'org', buildingId: 'b1', documentType: opts.documentType ?? 'PSI', name: 'PSI 2027' })),
      findMany: jest.fn(async () => [{ id: 'old', name: 'PSI 2026' }]),
    },
    fieldVisitPhoto: {
      findFirst: jest.fn(async ({ where }: any) => (where.buildingId ? (opts.source === undefined ? { ...row, id: 'old1', projectId: 'old', title: 'Panneau d’alarme', status: 'VALIDATED' } : opts.source) : row)),
      update: jest.fn(async ({ data }: any) => ({ ...row, ...data })),
    },
    module7Data: {
      findUnique: jest.fn(async () => ({ photosData: opts.photosData ?? {} })),
      update: jest.fn(async ({ data }: any) => written.push(data.photosData)),
      create: jest.fn(async ({ data }: any) => written.push(data.photosData)),
    },
    $transaction: jest.fn((fn: any) => fn(prisma)),
  };
  const storage: any = { downloadPrivate: jest.fn(async () => Buffer.from([0xff, 0xd8, 0xff, 0x00])) };
  return { prisma, written, service: new FieldVisitService(prisma, storage) };
}

describe('photos de relevé : validation d’office, PSI et photos du bâtiment', () => {
  it('ne valide d’office qu’une photo très sûre, placée dans un emplacement connu, sans personne ni document', () => {
    const ok = { slotKey: '13_panneau_alarme', confidence: 0.9, containsPeople: false, containsDocument: false };
    expect(autoValidatable(ok)).toBe(true);
    expect(autoValidatable({ ...ok, confidence: 0.8 })).toBe(false);
    expect(autoValidatable({ ...ok, slotKey: null })).toBe(false);
    expect(autoValidatable({ ...ok, containsPeople: true })).toBe(false);
    expect(autoValidatable({ ...ok, containsDocument: true })).toBe(false);
  });

  it('place une photo dans la section photos d’un PSI', async () => {
    const { service, written } = build({ documentType: 'PSI' });
    await service.validate('pr', 'p1', actor, { title: 'Panneau', category: 'PROTECTION_INCENDIE', slotKey: '13_panneau_alarme' });
    expect(Object.keys(written[0])).toEqual(['13_panneau_alarme']);
  });

  it('refuse un emplacement photo dans un PCA', async () => {
    const { service } = build({ documentType: 'PCA' });
    await expect(service.validate('pr', 'p1', actor, { title: 'Panneau', category: 'PROTECTION_INCENDIE', slotKey: '13_panneau_alarme' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reprend une photo d’une visite précédente du bâtiment, sans écraser sans confirmation', async () => {
    const { service, written } = build();
    await service.reuse('pr', 'old1', actor, { slotKey: '13_panneau_alarme' });
    expect(written[0]).toMatchObject({ '13_panneau_alarme': { label: 'Panneau d’alarme incendie', fileName: 'a.jpg' } });
    const occupied = build({ photosData: { '13_panneau_alarme': { base64: 'x' } } });
    await expect(occupied.service.reuse('pr', 'old1', actor, { slotKey: '13_panneau_alarme' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuse une photo d’un autre bâtiment ou sans emplacement', async () => {
    const other = build({ source: null });
    await expect(other.service.reuse('pr', 'x', actor, { slotKey: '13_panneau_alarme' })).rejects.toBeInstanceOf(NotFoundException);
    const { service } = build();
    await expect(service.reuse('pr', 'old1', actor, {})).rejects.toBeInstanceOf(BadRequestException);
  });
});
