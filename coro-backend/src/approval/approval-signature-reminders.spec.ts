import { ApprovalService } from './approval.service';

describe('Relances automatiques de signature', () => {
  it('journalise chaque relance avec un acteur (le responsable du projet) pour respecter le plafond', async () => {
    const now = new Date('2026-12-02T19:00:00Z');
    const project = {
      id: 'p1', userId: 'owner-1', organizationId: 'o1', name: 'PMU', documentType: 'PMU',
      approvedAt: new Date('2026-11-20T12:00:00Z'), client: { name: 'Client' },
      projectVersions: [{ signatures: [] }],
    };
    const prisma: any = {
      project: { findMany: jest.fn().mockResolvedValue([project]) },
      auditLog: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn().mockResolvedValue({}) },
    };
    const email: any = { sendDocumentReminder: jest.fn().mockResolvedValue({ success: true }) };
    const svc: any = Object.create(ApprovalService.prototype);
    svc.prisma = prisma;
    svc.emailService = email;
    svc.documentRecipients = jest.fn().mockResolvedValue([{ email: 'a@example.test', firstName: 'A', lastName: 'B' }]);
    const res = await svc.sendSignatureRemindersRun(now);
    expect(res.sent).toBe(1);
    const data = prisma.auditLog.create.mock.calls[0][0].data;
    expect(data.userId).toBe('owner-1');
    expect(data.clientUserId).toBeUndefined();
    expect(data.action).toBe('DOCUMENT_REMINDER');
  });
});
