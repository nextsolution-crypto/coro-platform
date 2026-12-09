import { KioskOfflineWatchService, kioskOfflineRecipients } from './kiosk-offline-watch.service';

describe('Surveillance des bornes Sentinelle', () => {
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
    offlineSince: null,
    backOnlineAt: null,
    batteryLevel: 80,
    charging: true,
    unpluggedSince: null,
    unpluggedAlertedAt: null,
    lowBatteryAlertedAt: null,
    building: {
      name: 'Tour A',
      organizationId: 'org-a',
      clientId: 'client-a',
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
      sentinelleKioskEvent: {
        create: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    email = { sendSentinelleKioskStatus: jest.fn().mockResolvedValue({ success: true }) };
    notifications = { createForOrganization: jest.fn().mockResolvedValue(undefined) };
    service = new KioskOfflineWatchService(prisma, email, notifications);
  });

  describe('borne silencieuse', () => {
    it('prévient le responsable du bâtiment et l’équipe de sécurité, sans doublon', async () => {
      expect(await service.alertOfflineKiosks(now)).toBe(1);
      const sent = email.sendSentinelleKioskStatus.mock.calls.map((c: any[]) => c[0].toEmail);
      expect(sent).toEqual(['resp@example.com', 'agent@example.com']);
      expect(email.sendSentinelleKioskStatus.mock.calls[0][0].kind).toBe('ALERT');
      const who = prisma.clientUser.findMany.mock.calls[0][0].where;
      expect(who).toEqual(expect.objectContaining({ organizationId: 'org-a', isActive: true }));
      expect(who.OR).toEqual([
        { securityRole: { not: null }, buildingIds: { has: 'building-a' } },
        { securityRole: null, role: 'CLIENT_MANAGER', buildingIds: { has: 'building-a' } },
        { securityRole: null, role: 'CLIENT_CORPORATE', clientId: 'client-a' },
      ]);
      expect(notifications.createForOrganization).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: 'org-a', type: 'SENTINELLE_KIOSK_OFFLINE' }),
      );
      expect(prisma.buildingKioskToken.updateMany.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ offlineSince: lastSeen, offlineAlertedAt: now }),
      );
      expect(prisma.sentinelleKioskEvent.create.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ type: 'SILENT', source: 'SERVEUR' }),
      );
    });

    it('cherche les bornes muettes depuis plus de 10 minutes, pas celles déjà muettes depuis un jour', async () => {
      await service.alertOfflineKiosks(now);
      const where = prisma.buildingKioskToken.findMany.mock.calls[0][0].where;
      expect(where.lastSeenAt.lt.toISOString()).toBe('2026-12-09T14:50:00.000Z');
      expect(where.lastSeenAt.gt.getTime()).toBe(now.getTime() - 24 * 60 * 60_000);
    });

    it('sans fiche client, pas de recherche du responsable corporatif', async () => {
      prisma.buildingKioskToken.findMany.mockResolvedValue([
        kiosk({ building: { ...kiosk().building, clientId: null } }),
      ]);
      await service.alertOfflineKiosks(now);
      expect(prisma.clientUser.findMany.mock.calls[0][0].where.OR).toHaveLength(2);
    });

    it('une seule alerte par coupure, réarmée après un nouveau signal', async () => {
      prisma.buildingKioskToken.findMany.mockResolvedValue([kiosk({ offlineAlertedAt: new Date('2026-12-09T14:56:00Z') })]);
      expect(await service.alertOfflineKiosks(now)).toBe(0);
      prisma.buildingKioskToken.findMany.mockResolvedValue([kiosk({ offlineAlertedAt: new Date('2026-12-09T10:00:00Z') })]);
      expect(await service.alertOfflineKiosks(now)).toBe(1);
    });

    it('une autre instance du serveur a déjà pris l’alerte', async () => {
      prisma.buildingKioskToken.updateMany.mockResolvedValue({ count: 0 });
      expect(await service.alertOfflineKiosks(now)).toBe(0);
      expect(email.sendSentinelleKioskStatus).not.toHaveBeenCalled();
    });
  });

  describe('borne rétablie', () => {
    const outage = {
      offlineSince: new Date('2026-12-09T14:00:00Z'),
      offlineAlertedAt: new Date('2026-12-09T14:11:00Z'),
      lastSeenAt: new Date('2026-12-09T14:58:00Z'),
    };

    it('attend une minute après le premier signal revu', async () => {
      prisma.buildingKioskToken.findMany.mockResolvedValue([kiosk(outage)]);
      expect(await service.announceRecoveries(now)).toBe(0);
      expect(prisma.buildingKioskToken.updateMany.mock.calls[0][0].data).toEqual({ backOnlineAt: now });
      expect(email.sendSentinelleKioskStatus).not.toHaveBeenCalled();
    });

    it('annonce le retour avec la cause notée par la borne', async () => {
      prisma.buildingKioskToken.findMany.mockResolvedValue([
        kiosk({ ...outage, backOnlineAt: new Date('2026-12-09T14:58:00Z') }),
      ]);
      prisma.sentinelleKioskEvent.findMany.mockResolvedValue([
        { type: 'STARTED', occurredAt: new Date('2026-12-09T14:57:30Z'), details: {} },
      ]);
      expect(await service.announceRecoveries(now)).toBe(1);
      const sent = email.sendSentinelleKioskStatus.mock.calls[0][0];
      expect(sent.kind).toBe('OK');
      expect(sent.messageFr).toMatch(/redémarré/);
      expect(sent.messageFr).toMatch(/environ 58 min/);
      expect(sent.messageEn).toMatch(/restarted/);
      expect(prisma.sentinelleKioskEvent.create.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ type: 'RECOVERED', details: expect.objectContaining({ cause: 'RESTARTED' }) }),
      );
    });

    it('n’annonce rien tant que la borne reste silencieuse', async () => {
      prisma.buildingKioskToken.findMany.mockResolvedValue([kiosk({ ...outage, lastSeenAt: outage.offlineSince })]);
      expect(await service.announceRecoveries(now)).toBe(0);
      expect(prisma.buildingKioskToken.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('alimentation', () => {
    it('prévient quand la tablette est débranchée depuis plus de 5 minutes', async () => {
      prisma.buildingKioskToken.findMany.mockResolvedValue([
        kiosk({ lastSeenAt: now, charging: false, batteryLevel: 64, unpluggedSince: new Date('2026-12-09T14:54:00Z') }),
      ]);
      expect(await service.alertPowerProblems(now)).toBe(1);
      expect(email.sendSentinelleKioskStatus.mock.calls[0][0].titleFr).toBe('Borne Sentinelle débranchée');
    });

    it('attend 5 minutes avant de prévenir', async () => {
      prisma.buildingKioskToken.findMany.mockResolvedValue([
        kiosk({ lastSeenAt: now, charging: false, batteryLevel: 64, unpluggedSince: new Date('2026-12-09T14:58:00Z') }),
      ]);
      expect(await service.alertPowerProblems(now)).toBe(0);
    });

    it('prévient une seule fois pour une batterie sous 20 %', async () => {
      prisma.buildingKioskToken.findMany.mockResolvedValue([
        kiosk({
          lastSeenAt: now,
          charging: false,
          batteryLevel: 15,
          unpluggedSince: new Date('2026-12-09T14:00:00Z'),
          unpluggedAlertedAt: new Date('2026-12-09T14:06:00Z'),
        }),
      ]);
      expect(await service.alertPowerProblems(now)).toBe(1);
      expect(email.sendSentinelleKioskStatus.mock.calls[0][0].titleFr).toMatch(/Batterie/);
    });
  });

  it('purge le journal au plus une fois par heure', async () => {
    await service.purge(now);
    await service.purge(new Date(now.getTime() + 60_000));
    expect(prisma.sentinelleKioskEvent.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('ignore les adresses vides ou invalides', () => {
    expect(kioskOfflineRecipients({ responsableEmail: '' }, [{ email: 'pas-une-adresse' }])).toEqual([]);
  });
});
