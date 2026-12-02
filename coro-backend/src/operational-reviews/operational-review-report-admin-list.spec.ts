import { OperationalReviewReportService } from './operational-review-report.service';

describe('Rapports REX : vue super-administrateur', () => {
  it('ne renvoie que des métadonnées (jamais le titre ni le contenu)', async () => {
    const prisma = {
      operationalReview: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'r1', reference: 'REX-2026-000001', version: 1, status: 'FINALIZED', organizationId: 'o1', buildingId: 'b1', incidentEventId: 'i1', exerciseReportId: null, populationOperationalEventId: null, finalizedAt: new Date('2026-11-10'), updatedAt: new Date('2026-11-10') },
        ]),
      },
      organization: { findMany: jest.fn().mockResolvedValue([{ id: 'o1', name: 'Firme' }]) },
      building: { findMany: jest.fn().mockResolvedValue([{ id: 'b1', name: 'Tour A' }]) },
      operationalReviewReport: {
        findMany: jest.fn().mockResolvedValue([
          { operationalReviewId: 'r1', reviewVersion: 1, reportVersion: 1, status: 'FINALIZED' },
          { operationalReviewId: 'r1', reviewVersion: 1, reportVersion: 2, status: 'FINALIZED' },
        ]),
      },
    };
    const service = new OperationalReviewReportService(prisma as never, {} as never, {} as never);
    const [row] = await service.listForAdmin();
    expect(row).toEqual(expect.objectContaining({ reference: 'REX-2026-000001', organizationName: 'Firme', buildingName: 'Tour A', source: 'INCIDENT', reportCount: 2, latestReport: { reportVersion: 2, status: 'FINALIZED' } }));
    expect(row).not.toHaveProperty('title');
    const select = prisma.operationalReview.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty('title');
    expect(select).not.toHaveProperty('summary');
  });
});
