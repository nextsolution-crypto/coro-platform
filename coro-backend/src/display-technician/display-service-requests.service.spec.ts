import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { DisplayServiceRequestsService } from './display-service-requests.service';

const actor = {
  sub: 'cu1',
  organizationId: 'org',
  clientId: 'client',
  buildingIds: ['b1'],
  displayBuildingIds: ['b1'],
  displayPermissions: ['DISPLAY_CLIENT_PLAN_READ'],
};

function build() {
  const prisma: any = {
    displayLocation: { findFirst: jest.fn(async () => ({ id: 'l1' })) },
    clientUser: { findUnique: jest.fn(async () => ({ firstName: 'Martin', lastName: 'G' })) },
    displayServiceRequest: {
      count: jest.fn(async () => 4),
      create: jest.fn(async ({ data }: any) => ({ id: 'r1', photoStorageKey: null, messages: [], ...data })),
      findUnique: jest.fn(),
      update: jest.fn(async ({ data }: any) => ({ id: 'r1', ...data })),
    },
    user: { findMany: jest.fn(async () => []) },
    notification: { createMany: jest.fn() },
    $executeRaw: jest.fn(),
    $transaction: jest.fn((fn: any) => fn(prisma)),
  };
  const service = new DisplayServiceRequestsService(prisma, { uploadPrivateImmutable: jest.fn() } as any, { record: jest.fn() } as any);
  return { prisma, service };
}

describe('DisplayServiceRequestsService', () => {
  it('crée une demande avec une référence DS-AAAA-NNN', async () => {
    const { service, prisma } = build();
    const row: any = await service.clientCreate(actor, { type: 'NEW_SCREEN', buildingId: 'b1', description: 'Écran au hall, rez-de-chaussée' });
    expect(row.reference).toMatch(new RegExp(`^DS-${new Date().getFullYear()}-005$`));
    expect(row).not.toHaveProperty('billingAmountCents');
    expect(prisma.displayServiceRequest.create.mock.calls[0][0].data.status).toBeUndefined();
  });

  it('exige l’écran concerné pour une panne ou une modification', async () => {
    const { service } = build();
    await expect(service.clientCreate(actor, { type: 'SCREEN_DOWN', buildingId: 'b1', description: 'Écran noir depuis ce matin' }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuse un bâtiment hors du périmètre ou un client sans accès Display', async () => {
    const { service } = build();
    await expect(service.clientCreate(actor, { type: 'OTHER', buildingId: 'b2', description: 'Une demande' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.clientList({ ...actor, displayPermissions: [] })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('un refus exige une raison ; une demande fermée ne se modifie plus', async () => {
    const { service, prisma } = build();
    prisma.displayServiceRequest.findUnique.mockResolvedValue({ id: 'r1', status: 'RECEIVED', type: 'OTHER', organizationId: 'org', reference: 'DS-1' });
    await expect(service.adminUpdate('u1', 'r1', { status: 'REFUSED' })).rejects.toBeInstanceOf(BadRequestException);
    prisma.displayServiceRequest.findUnique.mockResolvedValue({ id: 'r1', status: 'DONE', type: 'OTHER', organizationId: 'org', reference: 'DS-1' });
    await expect(service.adminUpdate('u1', 'r1', { status: 'IN_PROGRESS' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('un nouvel écran terminé devient à facturer', async () => {
    const { service, prisma } = build();
    prisma.displayServiceRequest.findUnique.mockResolvedValue({ id: 'r1', status: 'IN_PROGRESS', type: 'NEW_SCREEN', billable: false, organizationId: 'org', reference: 'DS-1' });
    await service.adminUpdate('u1', 'r1', { status: 'DONE' });
    expect(prisma.displayServiceRequest.update.mock.calls[0][0].data.billable).toBe(true);
  });
});
