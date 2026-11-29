import { ApprovedPlanKnowledgeService, APPROVED_PLAN_CATEGORY } from './approved-plan-knowledge.service';

const pdf = Buffer.from('%PDF-1.7 plan approuvé');

function setup(options: { chain?: any[]; published?: boolean } = {}) {
  const created: any[] = [];
  const updated: any[] = [];
  const events: any[] = [];
  const tx = {
    $executeRaw: jest.fn(async () => 1),
    projectFileLifecycleEvent: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => events.push(data)),
    },
    projectFile: {
      findMany: jest.fn(async () => options.chain ?? []),
      create: jest.fn(async ({ data }: any) => created.push(data)),
      update: jest.fn(async (args: any) => updated.push(args)),
    },
  };
  const prisma: any = {
    project: {
      findMany: jest.fn(async () => [{ id: 'p1', organizationId: 'o1', exportedPdfFr: 'ref-1' }]),
      findFirst: jest.fn(async () => ({
        id: 'p1',
        buildingId: 'b1',
        documentType: 'PMU',
        building: { name: 'Tour Démo' },
        projectVersions: [{ versionNumber: 4 }],
      })),
    },
    projectFileLifecycleEvent: {
      findFirst: jest.fn(async () => (options.published ? { id: 'e1' } : null)),
    },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  const storage: any = {
    downloadOfficialPdfReference: jest.fn(async () => pdf),
    uploadPrivateImmutable: jest.fn(async () => undefined),
  };
  return { service: new ApprovedPlanKnowledgeService(prisma, storage), created, updated, events, storage };
}

describe('ApprovedPlanKnowledgeService', () => {
  it('publie la version approuvée comme document partagé et approuvé du bâtiment', async () => {
    const { service, created, events } = setup();
    await service.synchronize();
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      projectId: 'p1',
      buildingId: 'b1',
      category: APPROVED_PLAN_CATEGORY,
      visibility: 'shared',
      lifecycleState: 'APPROVED',
      malwareScanStatus: 'CLEAN',
      mimeType: 'application/pdf',
      version: 1,
      name: 'Plan de mesures d’urgence approuvé — Tour Démo — v4.pdf',
    });
    expect(events.find((event) => event.action === 'APPROVED')).toBeTruthy();
  });

  it('remplace la copie précédente', async () => {
    const { service, created, updated } = setup({
      chain: [{ id: 'old', parentId: null, version: 1, lifecycleState: 'APPROVED' }],
    });
    await service.synchronize();
    expect(created[0]).toMatchObject({ parentId: 'old', version: 2 });
    expect(updated[0]).toMatchObject({ where: { id: 'old' }, data: { lifecycleState: 'SUPERSEDED' } });
  });

  it('ne republie pas une version déjà publiée', async () => {
    const { service, created, storage } = setup({ published: true });
    await service.synchronize();
    expect(created).toHaveLength(0);
    expect(storage.downloadOfficialPdfReference).not.toHaveBeenCalled();
  });
});
