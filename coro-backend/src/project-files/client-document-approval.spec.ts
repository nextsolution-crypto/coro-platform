import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProjectFilesService } from './project-files.service';

// Approbation par le gestionnaire client des documents que son organisation
// a déposés au bâtiment (offre portail sans revue CORO).
function harness(extra: any[] = []) {
  const rows: any[] = [
    {
      id: 'doc-1',
      organizationId: 'org-a',
      buildingId: 'b-1',
      projectId: null,
      parentId: null,
      uploadedByClientId: 'cu-1',
      lifecycleState: 'DRAFT',
      lockVersion: 0,
      malwareScanStatus: 'CLEAN',
      storageKey: 'k',
    },
    ...extra,
  ];
  const events: any[] = [];
  const ingestions: any[] = [];
  const match = (row: any, where: any) =>
    row.id === where.id &&
    row.organizationId === where.organizationId &&
    (where.buildingId === undefined || row.buildingId === where.buildingId) &&
    (where.projectId === undefined || row.projectId === where.projectId) &&
    (where.uploadedByClientId === undefined || row.uploadedByClientId != null);
  const tx: any = {
    $executeRaw: jest.fn(async () => 1),
    projectFile: {
      findFirst: jest.fn(async ({ where }: any) => {
        const row = rows.find((r) => match(r, where));
        return row ? { ...row } : null;
      }),
      findMany: jest.fn(async () => rows.filter((r) => r.lifecycleState === 'APPROVED')),
      findUnique: jest.fn(async ({ where }: any) => rows.find((r) => r.id === where.id) ?? null),
      update: jest.fn(),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = rows.find((r) => r.id === where.id);
        if (!row || row.lifecycleState !== where.lifecycleState || row.lockVersion !== where.lockVersion)
          return { count: 0 };
        Object.assign(row, data, { lockVersion: row.lockVersion + 1 });
        return { count: 1 };
      }),
    },
    projectFileLifecycleEvent: {
      findUnique: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => events.push(data)),
    },
    projectFileKnowledgeIngestion: {
      updateMany: jest.fn(async (args: any) => ingestions.push(args)),
    },
  };
  const prisma: any = { $transaction: (fn: any) => fn(tx) };
  const service = new ProjectFilesService(prisma, {} as any, {} as any);
  return { service, rows, events, ingestions };
}

const base = {
  fileId: 'doc-1',
  organizationId: 'org-a',
  buildingId: 'b-1',
  clientUserId: 'cu-1',
  reason: 'Document vérifié par le gestionnaire',
  requestId: 'req-1',
  lockVersion: 0,
};

describe('approbation client des documents déposés par le client', () => {
  it('passe un brouillon à approuvé et marque la source « client »', async () => {
    const { service, rows, events } = harness();
    await service.approveClientDocument(base);
    expect(rows[0]).toMatchObject({ lifecycleState: 'APPROVED', approvedByClientId: 'cu-1', approvedById: null });
    expect(events.map((e) => [e.action, e.actorType])).toEqual([
      ['REVIEW_REQUESTED', 'CLIENT_USER'],
      ['APPROVED', 'CLIENT_USER'],
    ]);
  });

  it('refuse un document qui n’a pas été déposé par le client', async () => {
    const { service, rows } = harness();
    rows[0].uploadedByClientId = null;
    await expect(service.approveClientDocument(base)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('laisse au conseiller une nouvelle version d’un document CORO', async () => {
    const { service, rows } = harness([
      { id: 'coro-root', organizationId: 'org-a', buildingId: 'b-1', projectId: null, uploadedByClientId: null, lifecycleState: 'APPROVED' },
    ]);
    rows[0].parentId = 'coro-root';
    await expect(service.approveClientDocument(base)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('retire un document approuvé et le sort de CORO Knowledge', async () => {
    const { service, rows, ingestions } = harness();
    await service.approveClientDocument(base);
    await service.revokeClientDocument({ ...base, requestId: 'req-2', lockVersion: rows[0].lockVersion });
    expect(rows[0].lifecycleState).toBe('REVOKED');
    expect(ingestions[0]).toMatchObject({ data: { status: 'REVOKED' } });
  });
});
