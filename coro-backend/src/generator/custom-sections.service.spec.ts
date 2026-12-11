jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));

import { CustomSectionsService } from './custom-sections.service';

const actor = { userId: 'u1', organizationId: 'org1', role: 'ADMIN' } as any;

function setup(initial: any = { modules_fr: [{ moduleNumber: 1 }, { moduleNumber: 7 }] }) {
  let content = structuredClone(initial);
  let lockVersion = 3;
  const prisma: any = {
    document: {
      findFirst: jest.fn(async () => ({
        id: 'doc1',
        content,
        project: { id: 'p1', documentType: 'PMU', clientId: 'c1', organizationId: 'org1' },
      })),
      findMany: jest.fn(async () => []),
    },
  };
  const integrity: any = {
    mutateContent: jest.fn(async (id: string, _actor: any, expected: number, op: any) => {
      // Autres documents du client : verrou propre, contenu non suivi.
      if (id !== 'doc1') {
        op({});
        return { documentId: id, projectId: 'p2', lockVersion: expected + 1, value: null };
      }
      if (expected !== lockVersion) throw Object.assign(new Error('conflict'), { status: 409 });
      const result = op(structuredClone(content));
      content = result.content;
      lockVersion += 1;
      return { documentId: 'doc1', projectId: 'p1', lockVersion, value: result.value };
    }),
  };
  const audit: any = { log: jest.fn(async () => undefined) };
  const service = new CustomSectionsService(prisma, integrity, audit);
  return { service, get content() { return content; }, get lock() { return lockVersion; }, prisma };
}

describe('CustomSectionsService', () => {
  it('crée une section juste après son ancre, devant celles qui la suivaient', async () => {
    const ctx = setup();
    const a = await ctx.service.create('doc1', { module: 1, after: '1.1', titleFr: 'A', expectedLockVersion: 3 }, actor);
    const b = await ctx.service.create('doc1', { module: 1, after: '1.1', titleFr: 'B', expectedLockVersion: 4 }, actor);
    const sections = ctx.content.customSections;
    expect(sections.find((s: any) => s.id === b.section.id).after).toBe('1.1');
    expect(sections.find((s: any) => s.id === a.section.id).after).toBe(b.section.id);
  });

  it('refuse un module inconnu et un titre vide', async () => {
    const ctx = setup();
    await expect(ctx.service.create('doc1', { module: 42, after: null, titleFr: 'A', expectedLockVersion: 3 }, actor)).rejects.toThrow('Module invalide');
    await expect(ctx.service.create('doc1', { module: 1, after: null, titleFr: ' ', expectedLockVersion: 3 }, actor)).rejects.toThrow();
  });

  it('déplace sans entraîner les sections qui la suivaient, et refuse une boucle', async () => {
    const ctx = setup();
    const a = await ctx.service.create('doc1', { module: 1, after: '1.1', titleFr: 'A', expectedLockVersion: 3 }, actor);
    const b = await ctx.service.create('doc1', { module: 1, after: a.section.id, titleFr: 'B', expectedLockVersion: 4 }, actor);
    await ctx.service.move('doc1', a.section.id, { module: 7, after: null, expectedLockVersion: 5 }, actor);
    const byId = (id: string) => ctx.content.customSections.find((s: any) => s.id === id);
    expect(byId(a.section.id)).toMatchObject({ module: 7, after: null });
    expect(byId(b.section.id)).toMatchObject({ module: 1, after: '1.1' });
    await expect(
      ctx.service.move('doc1', b.section.id, { module: 1, after: b.section.id, expectedLockVersion: 6 }, actor),
    ).rejects.toThrow('Position invalide');
  });

  it('retire une section : celles qui la suivaient prennent sa place', async () => {
    const ctx = setup();
    const a = await ctx.service.create('doc1', { module: 1, after: '1.2', titleFr: 'A', expectedLockVersion: 3 }, actor);
    const b = await ctx.service.create('doc1', { module: 1, after: a.section.id, titleFr: 'B', expectedLockVersion: 4 }, actor);
    await ctx.service.remove('doc1', a.section.id, { expectedLockVersion: 5 }, actor);
    expect(ctx.content.customSections).toEqual([expect.objectContaining({ id: b.section.id, after: '1.2' })]);
  });

  it('refuse une version périmée (verrou du document)', async () => {
    const ctx = setup();
    await expect(ctx.service.create('doc1', { module: 1, after: null, titleFr: 'A', expectedLockVersion: 1 }, actor)).rejects.toThrow('conflict');
  });

  it('copie aux autres documents modifiables du client, pas aux documents approuvés', async () => {
    const ctx = setup();
    ctx.prisma.document.findMany.mockResolvedValue([
      { id: 'doc2', lockVersion: 3, status: 'IN_PROGRESS', project: { status: 'IN_PROGRESS' } },
      { id: 'doc3', lockVersion: 3, status: 'VALIDATED', project: { status: 'VALIDATED' } },
    ]);
    const result = await ctx.service.create('doc1', { module: 1, after: '1.1', titleFr: 'A', scope: 'CLIENT', expectedLockVersion: 3 }, actor);
    expect(result.propagated).toEqual({ applied: 1, skipped: 1 });
  });
});
