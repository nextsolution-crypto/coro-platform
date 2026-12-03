import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { ExerciseReportClientService, clientStatus } from './exercise-report-client.service';

async function onePagePdf() {
  const doc = await PDFDocument.create();
  doc.addPage();
  return Buffer.from(await doc.save());
}

function build(decisions: any[], original: Buffer) {
  const prisma: any = {
    exerciseReportClientDecision: {
      findMany: jest.fn().mockResolvedValue(decisions),
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(async ({ data }: any) => ({ id: 'd1', ...data })),
    },
    exerciseReport: { findFirst: jest.fn() },
    clientUser: { findMany: jest.fn().mockResolvedValue([]) },
    exerciseReportVersion: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
  };
  const storage: any = { downloadPrivate: jest.fn().mockResolvedValue(original) };
  const notifications: any = { create: jest.fn() };
  const portal: any = { assertPilotOperationAllowed: jest.fn() };
  const service = new ExerciseReportClientService(prisma, storage, {} as any, notifications, portal, {} as any);
  return { service, prisma, notifications, portal };
}

const version = (sha: string) => ({ id: 'v1', versionNumber: 2, pdfStorageKey: 'k', documentSha256: sha, createdAt: new Date('2026-12-03T17:00:00Z'), publishedById: 'u-pub' });
const report = { id: 'r1', organizationId: 'o1', projectId: 'p1', activityLabel: 'Exercice annuel', buildingName: 'Tour A', project: { userId: 'u-lead' } };

describe('Approbation client des rapports d’exercice', () => {
  it('une signature fait foi, sinon la demande de correction, sinon en attente', () => {
    expect(clientStatus([])).toBe('AWAITING');
    expect(clientStatus([{ decision: 'CHANGES_REQUESTED', decidedAt: new Date() }])).toBe('CHANGES_REQUESTED');
    expect(clientStatus([{ decision: 'CHANGES_REQUESTED', decidedAt: new Date() }, { decision: 'SIGNED', decidedAt: new Date() }])).toBe('SIGNED');
  });

  it('ajoute une page d’attestation au PDF officiel sans le modifier', async () => {
    const original = await onePagePdf();
    const sha = createHash('sha256').update(original).digest('hex');
    const { service } = build([{ decision: 'SIGNED', fullName: 'Marie Tremblay', email: 'm@exemple.test', decidedAt: new Date('2026-12-04T15:00:00Z'), ipAddress: '10.0.0.1', comment: 'Conforme → merci' }], original);
    const out = await (service as any).signedPdf(report, version(sha));
    expect(out.status).toBe('SIGNED');
    expect(out.fileName).toBe('rapport-exercice-v2-signe.pdf');
    expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(2);
  });

  it('refuse un PDF officiel altéré', async () => {
    const original = await onePagePdf();
    const { service } = build([], original);
    await expect((service as any).signedPdf(report, version('0'.repeat(64)))).rejects.toThrow('Intégrité');
  });

  it('exige un commentaire pour une demande de correction et notifie les conseillers', async () => {
    const original = await onePagePdf();
    const { service, prisma, notifications } = build([], original);
    prisma.exerciseReport.findFirst.mockResolvedValue({ ...report, versions: [version('x')] });
    const actor = { sub: 'c1', email: 'c@exemple.test', clientId: 'cl', organizationId: 'o1', role: 'CLIENT_CORPORATE' };
    await expect(service.decide(actor, 'r1', { decision: 'CHANGES_REQUESTED', fullName: 'Client Un', comment: '' })).rejects.toThrow('correction');
    await service.decide(actor, 'r1', { decision: 'CHANGES_REQUESTED', fullName: 'Client Un', comment: 'Corriger la durée' });
    expect(prisma.exerciseReportClientDecision.create.mock.calls[0][0].data).toMatchObject({ decision: 'CHANGES_REQUESTED', versionNumber: 2, clientUserId: 'c1' });
    expect(notifications.create).toHaveBeenCalledTimes(2);
  });

  it('refuse un rôle client inconnu', async () => {
    const { service, prisma } = build([], await onePagePdf());
    prisma.exerciseReport.findFirst.mockResolvedValue(null);
    await expect(service.clientPdf({ sub: 'x', email: '', clientId: 'cl', organizationId: 'o1', role: 'OTHER' }, 'r1')).rejects.toThrow('introuvable');
    expect(prisma.exerciseReport.findFirst.mock.calls[0][0].where.id).toBe('__CLIENT_ROLE_NOT_AUTHORIZED__');
  });
});
