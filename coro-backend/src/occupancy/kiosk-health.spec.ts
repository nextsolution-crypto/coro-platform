import { KioskHealthService } from './kiosk-health.service';
import { describeOutage, formatDuration, sanitizeKioskEvent } from './kiosk-health-text';

describe('Journal des bornes Sentinelle', () => {
  const now = new Date('2026-12-09T15:00:00Z');

  describe('cause d’une coupure', () => {
    const since = new Date('2026-12-09T14:00:00Z');
    const back = new Date('2026-12-09T14:40:00Z');

    it('borne éteinte puis rallumée', () => {
      const result = describeOutage(
        [
          { type: 'POWER_UNPLUGGED', occurredAt: new Date('2026-12-09T13:20:00Z') },
          { type: 'STARTED', occurredAt: new Date('2026-12-09T14:39:00Z') },
        ],
        since,
        back,
      );
      expect(result.cause).toBe('RESTARTED');
      expect(result.minutes).toBe(40);
      expect(result.fr).toMatch(/débranchée/);
    });

    it('réseau coupé, pointages transmis au retour', () => {
      const result = describeOutage(
        [
          { type: 'NETWORK_LOST', occurredAt: new Date('2026-12-09T13:59:30Z') },
          { type: 'NETWORK_RESTORED', occurredAt: new Date('2026-12-09T14:39:00Z') },
          { type: 'QUEUE_FLUSHED', occurredAt: new Date('2026-12-09T14:39:10Z'), details: { count: 7 } },
        ],
        since,
        back,
      );
      expect(result.cause).toBe('NETWORK');
      expect(result.fr).toMatch(/réseau de la borne était coupé/);
      expect(result.fr).toMatch(/7 pointage/);
    });

    it('rien de noté', () => {
      expect(describeOutage([], since, back).cause).toBe('UNKNOWN');
    });
  });

  it('donne une durée lisible', () => {
    expect(formatDuration(12)).toBe('12 min');
    expect(formatDuration(185)).toBe('3 h 05');
    expect(formatDuration(6897)).toBe('4 j 18 h');
    expect(formatDuration(6897, 'en')).toBe('4 d 18 h');
  });

  describe('événements envoyés par la borne', () => {
    it('accepte un événement connu et borne son heure', () => {
      const event = sanitizeKioskEvent({ id: 'evt_12345678', type: 'NETWORK_LOST', at: '2030-01-01T00:00:00Z' }, now)!;
      expect(event.occurredAt).toEqual(now);
    });

    it('refuse un type inconnu et filtre les détails', () => {
      expect(sanitizeKioskEvent({ id: 'evt_12345678', type: 'HACK', at: now.toISOString() }, now)).toBeNull();
      const event = sanitizeKioskEvent(
        { id: 'evt_12345678', type: 'QUEUE_FLUSHED', at: now.toISOString(), details: { count: 3, script: '<x>' } },
        now,
      )!;
      expect(event.details).toEqual({ count: 3 });
    });
  });

  describe('signe de vie', () => {
    let prisma: any;
    let notifications: any;
    let service: KioskHealthService;
    const stored = {
      id: 'kiosk-a',
      buildingId: 'building-a',
      bootId: 'boot_previous',
      offlineSince: null,
      unpluggedSince: null,
      building: { name: 'Tour A', organizationId: 'org-a' },
    };

    beforeEach(() => {
      prisma = {
        buildingKioskToken: {
          findFirst: jest.fn().mockResolvedValue(stored),
          update: jest.fn().mockResolvedValue({}),
        },
        sentinelleKioskEvent: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      };
      notifications = { createForOrganization: jest.fn().mockResolvedValue(undefined) };
      service = new KioskHealthService(prisma, notifications);
    });

    const beat = (extra: any = {}) =>
      service.recordHeartbeat(
        {
          kioskToken: 'token',
          bootId: 'boot_current',
          bootStartedAt: '2026-12-09T14:59:00Z',
          battery: { level: 0.42, charging: false },
          pendingCount: 0,
          events: [],
          ...extra,
        },
        now,
      );

    it('note l’état et le début du débranchement', async () => {
      await beat({ events: [{ id: 'evt_unplug01', type: 'POWER_UNPLUGGED', at: '2026-12-09T14:55:00Z' }] });
      const data = prisma.buildingKioskToken.update.mock.calls[0][0].data;
      expect(data).toEqual(expect.objectContaining({ batteryLevel: 42, charging: false, lastSeenAt: now }));
      expect(data.unpluggedSince.toISOString()).toBe('2026-12-09T14:55:00.000Z');
      expect(prisma.sentinelleKioskEvent.createMany.mock.calls[0][0].skipDuplicates).toBe(true);
    });

    it('réarme les alertes d’alimentation une fois rebranchée', async () => {
      await beat({ battery: { level: 0.5, charging: true } });
      const data = prisma.buildingKioskToken.update.mock.calls[0][0].data;
      expect(data).toEqual(expect.objectContaining({ unpluggedSince: null, unpluggedAlertedAt: null, lowBatteryAlertedAt: null }));
    });

    it('notifie un redémarrage bref, sans courriel', async () => {
      await beat({ events: [{ id: 'evt_start001', type: 'STARTED', at: '2026-12-09T14:59:00Z' }] });
      expect(notifications.createForOrganization).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'SENTINELLE_KIOSK_EVENT' }),
      );
    });

    it('ne notifie pas les événements brefs pendant une coupure déjà signalée', async () => {
      prisma.buildingKioskToken.findFirst.mockResolvedValue({ ...stored, offlineSince: new Date('2026-12-09T14:00:00Z') });
      await beat({ events: [{ id: 'evt_start001', type: 'STARTED', at: '2026-12-09T14:59:00Z' }] });
      expect(notifications.createForOrganization).not.toHaveBeenCalled();
    });

    it('refuse une borne inconnue', async () => {
      prisma.buildingKioskToken.findFirst.mockResolvedValue(null);
      await expect(beat()).rejects.toThrow('Borne invalide');
    });
  });
});
