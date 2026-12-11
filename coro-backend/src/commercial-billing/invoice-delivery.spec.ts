jest.mock('@prisma/client', () => ({ Prisma: {} }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../client-portal/email.service', () => ({ EmailService: class {} }));
jest.mock('../pdf-engine/hardened-pdf-browser', () => ({}));

import { ForbiddenException } from '@nestjs/common';
import { InvoiceDeliveryService } from './invoice-delivery.service';
import { OrganizationBillingController } from './organization-billing.controller';

function harness(invoice: Record<string, unknown> | null) {
  const updates: Record<string, unknown>[] = [];
  const prisma = {
    commercialInvoice: {
      findUnique: jest.fn().mockResolvedValue(invoice),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => {
        updates.push(data);
        return Promise.resolve({});
      }),
    },
    user: {
      findMany: jest.fn().mockResolvedValue([
        { email: 'Admin@Firme.ca', firstName: 'Julie', lastName: 'Roy' },
        { email: 'compta@firme.ca', firstName: 'Compta', lastName: '' },
      ]),
    },
    organization: { findUnique: jest.fn().mockResolvedValue({ name: 'Org', companyName: 'Firme Inc.', companyEmail: 'COMPTA@firme.ca' }) },
  };
  const email = { sendInvoiceAvailable: jest.fn().mockResolvedValue({ success: true }) };
  return { service: new InvoiceDeliveryService(prisma as never, email as never), prisma, email, updates };
}

describe('dépôt des factures aux organisations', () => {
  const issued = { id: 'inv', organizationId: 'org', number: 'CORO-2027-0001', status: 'ISSUED', totalMinor: 114_975n, dueDate: new Date('2027-02-01T00:00:00Z'), deliveredAt: null };

  it('avise les administrateurs et le courriel de l’entreprise, sans doublon', async () => {
    const { service, email, updates } = harness(issued);
    const result = await service.deliver('inv');
    expect(email.sendInvoiceAvailable).toHaveBeenCalledTimes(2);
    expect(result.recipients).toEqual(['admin@firme.ca', 'compta@firme.ca']);
    expect(email.sendInvoiceAvailable.mock.calls[0][0]).toMatchObject({ invoiceNumber: 'CORO-2027-0001', organizationName: 'Firme Inc.', dueDateLabel: '2027-02-01' });
    expect(updates[0].deliveredAt).toBeInstanceOf(Date);
  });

  it('n’avise qu’une fois, et jamais pour un brouillon', async () => {
    const already = harness({ ...issued, deliveredAt: new Date() });
    expect((await already.service.deliver('inv')).delivered).toBe(false);
    const draft = harness({ ...issued, status: 'DRAFT', number: null });
    expect((await draft.service.deliver('inv')).delivered).toBe(false);
    expect(draft.email.sendInvoiceAvailable).not.toHaveBeenCalled();
  });

  it('ne montre à l’organisation que ses factures émises', async () => {
    const { service, prisma } = harness(null);
    await service.organizationInvoices('org');
    const where = prisma.commercialInvoice.findMany.mock.calls[0][0].where;
    expect(where.organizationId).toBe('org');
    expect(where.status.in).not.toContain('DRAFT');
    expect(where.status.in).not.toContain('APPROVED');
  });

  it('réserve la page Facturation aux administrateurs de l’organisation', () => {
    const controller = new OrganizationBillingController({ organizationInvoices: jest.fn() } as never);
    expect(() => controller.list({ user: { userId: 'u', organizationId: 'org', role: 'OPERATOR' } })).toThrow(ForbiddenException);
    expect(() => controller.list({ user: { userId: 'u', organizationId: 'org', role: 'ADMIN' } })).not.toThrow();
  });
});
