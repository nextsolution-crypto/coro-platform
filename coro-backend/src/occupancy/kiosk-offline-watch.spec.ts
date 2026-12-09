import { KioskOfflineWatchService, kioskOfflineRecipients } from './kiosk-offline-watch.service';

describe('Alerte borne Sentinelle hors ligne', () => {
  const now = new Date('2026-12-09T15:00:00Z');
  const lastSeen = new Date('2026-12-09T14:45:00Z');
  let prisma: any;
  let email: any;
  let notifications: any;
  let service: KioskOfflineWatchService;

  const kiosk = (overrides: any = {}) => ({
    id: 'kiosk-a',
    buildingId: 'building-a',
    lastSeenAt: lastSeen,
    offlineAlertedAt: null,
    building: {
      name: 'Tour A',
      organizationId: 'org-a',
      responsableEmail: 'resp@example.com',
      responsableFirstName: 'Julie',
      responsableLastName: 'Roy',
    },
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      buildingKioskToken: {
        findMany: jest.fn().mockResolvedValue([kiosk()]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      clientUser: {
        findMany: jest.fn().mockResolvedValue([
          { email: 'agent@example.com', firstName: 'Paul', lastName: 'Agent' },
          { email: 'RESP@example.com', firstName: 'Julie', lastName: 'Roy' },
        ]),
      },
    };
    email = { sendSentinelleKioskOffline: jest.fn().mockResolvedValue({ success: true }) };
    notifications = { createForOrganization: jest.fn().mockResolvedValue(undefined) };
    service = new KioskOfflineWatchService(prisma, email, notifications);
  });

  it('prévient le responsable du bâtiment et l’équipe de sécurité, sans doublon', async () => {
    expect(await service.alertOfflineKiosks(now)).toBe(1);
    const sent = email.sendSentinelleKioskOffline.mock.calls.map((c: any[]) => c[0].toEmail);
    expect(sent).toEqual(['resp@example.com', 'agent@example.com']);
    expect(notifications.createForOrganization).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-a', type: 'SENTINELLE_KIOSK_OFFLINE' }),
    );
    expect(prisma.clientUser.findMany.mock.calls[0][0].where).toEqual(
      expect.objectContaining({ securityRole: { not: null }, buildingIds: { has: 'building-a' }, isActive: true }),
    );
  });

  it('cherche les bornes muettes depuis plus de 10 minutes, retirées exclues', async () => {
    await service.alertOfflineKiosks(now);
    const where = prisma.buildingKioskToken.findMany.mock.calls[0][0].where;
    expect(where.lastSeenAt.lt.toISOString()).toBe('2026-12-09T14:50:00.000Z');
    expect(where.lastSeenAt.gt.getTime()).toBe(now.getTime() - 7 * 24 * 60 * 60_000);
  });

  it('une seule alerte par coupure', async () => {
    prisma.buildingKioskToken.findMany.mockResolvedValue([kiosk({ offlineAlertedAt: new Date('2026-12-09T14:56:00Z') })]);
    expect(await service.alertOfflineKiosks(now)).toBe(0);
    expect(email.sendSentinelleKioskOffline).not.toHaveBeenCalled();
  });

  it('réarme l’alerte après un nouveau signe de vie', async () => {
    prisma.buildingKioskToken.findMany.mockResolvedValue([kiosk({ offlineAlertedAt: new Date('2026-12-09T10:00:00Z') })]);
    expect(await service.alertOfflineKiosks(now)).toBe(1);
  });

  it('une autre instance du serveur a déjà pris l’alerte', async () => {
    prisma.buildingKioskToken.updateMany.mockResolvedValue({ count: 0 });
    expect(await service.alertOfflineKiosks(now)).toBe(0);
    expect(email.sendSentinelleKioskOffline).not.toHaveBeenCalled();
  });

  it('ignore les adresses vides ou invalides', () => {
    expect(kioskOfflineRecipients({ responsableEmail: '' }, [{ email: 'pas-une-adresse' }])).toEqual([]);
  });
});
