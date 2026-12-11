import { HttpException, UnauthorizedException } from '@nestjs/common';
import { PresenceFlowService, buildingPinFailureLimit } from './presence-flow.service';
import { buildOfflineChallenge, offlineDisplayKey } from './presence-offline';
import { kioskPinSealPublicKey, sealPinForTest } from './kiosk-pin-seal';
import { pinDigest } from './sentinelle-pin';

describe('PresenceFlowService', () => {
  const future = new Date(Date.now() + 60_000);
  let prisma: any;
  let service: PresenceFlowService;

  beforeEach(() => {
    prisma = {
      presenceKioskDisplay: { findFirst: jest.fn() },
      buildingKioskToken: { findFirst: jest.fn() },
      presenceSession: {
        create: jest.fn(),
        updateMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        aggregate: jest.fn().mockResolvedValue({ _sum: { failedAttempts: 0 } }),
      },
      presenceDeviceSession: {
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      buildingEmployee: { findFirst: jest.fn(), count: jest.fn().mockResolvedValue(150) },
      occupancyRecord: { findFirst: jest.fn() },
      $transaction: jest.fn(),
    };
    service = new PresenceFlowService(prisma);
  });

  it('issues a short challenge without persisting the bearer value', async () => {
    prisma.presenceKioskDisplay.findFirst.mockResolvedValue({
      id: 'display-a',
      buildingId: 'building-a',
      organizationId: 'org-a',
      label: 'Entrée Est',
    });
    prisma.presenceSession.updateMany.mockResolvedValue({ count: 0 });
    prisma.presenceSession.create.mockResolvedValue({ id: 'session-a' });

    const result = await service.issueChallenge('display-public-token');

    expect(result.rotationSeconds).toBe(30);
    expect(result.challenge).toHaveLength(43);
    expect(prisma.presenceSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          buildingId: 'building-a',
          entryLabel: 'Entrée Est',
          challengeHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      }),
    );
    expect(prisma.presenceSession.create.mock.calls[0][0].data.challengeHash).not.toBe(result.challenge);
  });

  it('claims a QR once and preserves a separate transaction deadline', async () => {
    prisma.presenceSession.updateMany.mockResolvedValue({ count: 1 });
    prisma.presenceSession.findUnique.mockResolvedValue({
      id: 'session-a',
      buildingId: 'building-a',
      transactionExpiresAt: future,
      entryLabel: 'Entrée Est',
      building: { name: 'Édifice QA' },
    });

    const result = await service.start('session-a', 'valid-challenge');

    expect(result.buildingName).toBe('Édifice QA');
    expect(result.transactionExpiresAt).toBe(future);
    expect(result.recognized).toBeNull();
  });

  it('rejects an expired or replayed QR before revealing a building', async () => {
    prisma.presenceSession.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.start('session-a', 'expired')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.presenceSession.findUnique).not.toHaveBeenCalled();
  });

  it('expires a transaction after five invalid PIN attempts', async () => {
    prisma.presenceSession.findFirst.mockResolvedValue({
      id: 'session-a',
      buildingId: 'building-a',
      organizationId: 'org-a',
      building: { name: 'Édifice QA' },
    });
    prisma.buildingEmployee.findFirst.mockResolvedValue(null);
    prisma.presenceSession.update.mockResolvedValueOnce({ failedAttempts: 5 }).mockResolvedValueOnce({});

    await expect(service.identify('session-a', '9999')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.presenceSession.update).toHaveBeenLastCalledWith({
      where: { id: 'session-a' },
      data: { status: 'EXPIRED' },
    });
  });

  it('returns the same completed result for an idempotent network retry', async () => {
    prisma.presenceSession.findFirst.mockResolvedValue({
      id: 'session-a',
      status: 'COMPLETED',
      idempotencyKey: 'abcdefghijklmnop',
      intendedAction: 'CHECK_IN',
      occupancyRecordId: 'presence-a',
      completedAt: future,
      employee: { firstName: 'Ariane', lastName: 'Test' },
    });

    const result = await service.confirm('session-a', 'CHECK_IN', 'abcdefghijklmnop', false);

    expect(result.occupancyRecordId).toBe('presence-a');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('recognizes only an active, unexpired and non-revoked personal device', async () => {
    prisma.presenceSession.updateMany.mockResolvedValue({ count: 1 });
    prisma.presenceSession.findUnique.mockResolvedValue({
      id: 'session-a',
      buildingId: 'building-a',
      transactionExpiresAt: future,
      entryLabel: 'Entrance East',
      building: { name: 'QA Building' },
    });
    prisma.presenceDeviceSession.findFirst.mockResolvedValue({
      id: 'device-a',
      employeeId: 'employee-a',
      employee: { firstName: 'Ariane', lastName: 'Test' },
    });
    prisma.occupancyRecord.findFirst.mockResolvedValue(null);
    prisma.$transaction.mockResolvedValue([]);

    const result = await service.start('session-a', 'valid-challenge', 'opaque-device-token');

    expect(prisma.presenceDeviceSession.findFirst).toHaveBeenCalledWith({
      where: {
        tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        buildingId: 'building-a',
        revokedAt: null,
        expiresAt: { gt: expect.any(Date) },
        employee: { isActive: true },
      },
      include: { employee: true },
    });
    expect(result.recognized).toEqual({
      firstName: 'Ariane',
      lastName: 'Test',
      action: 'CHECK_IN',
    });
  });

  it.each(['expired', 'revoked', 'inactive'])('fails closed for a %s device session', async () => {
    prisma.presenceSession.updateMany.mockResolvedValue({ count: 1 });
    prisma.presenceSession.findUnique.mockResolvedValue({
      id: 'session-a',
      buildingId: 'building-a',
      transactionExpiresAt: future,
      entryLabel: 'Entrance East',
      building: { name: 'QA Building' },
    });
    prisma.presenceDeviceSession.findFirst.mockResolvedValue(null);

    const result = await service.start('session-a', 'valid-challenge', 'unusable-device-token');

    expect(result.recognized).toBeNull();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('revokes the current device token without exposing it', async () => {
    prisma.presenceDeviceSession.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.forgetDevice('opaque-device-token')).resolves.toEqual({ forgotten: true });
    expect(prisma.presenceDeviceSession.updateMany).toHaveBeenCalledWith({
      where: {
        tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        revokedAt: null,
      },
      data: { revokedAt: expect.any(Date) },
    });
    expect(JSON.stringify(prisma.presenceDeviceSession.updateMany.mock.calls[0][0])).not.toContain(
      'opaque-device-token',
    );
  });

  it('suspends PIN entry for a building after too many recent failures (audit M5-02)', async () => {
    prisma.presenceSession.findFirst.mockResolvedValue({
      id: 'session-b',
      buildingId: 'building-a',
      organizationId: 'org-a',
      building: { name: 'Édifice QA' },
    });
    prisma.presenceSession.aggregate.mockResolvedValue({ _sum: { failedAttempts: 20 } });

    const attempt = service.identify('session-b', '1234');
    await expect(attempt).rejects.toBeInstanceOf(HttpException);
    await expect(service.identify('session-b', '1234')).rejects.toMatchObject({ status: 429 });
    expect(prisma.buildingEmployee.findFirst).not.toHaveBeenCalled();
    const where = prisma.presenceSession.aggregate.mock.calls[0][0].where;
    expect(where.buildingId).toBe('building-a');
    expect(Date.now() - where.createdAt.gte.getTime()).toBeGreaterThanOrEqual(15 * 60_000 - 1000);
  });
  it('scales the building PIN lock with headcount for large buildings', async () => {
    prisma.presenceSession.findFirst.mockResolvedValue({
      id: 'session-c',
      buildingId: 'building-a',
      organizationId: 'org-a',
      building: { name: 'Tour QA' },
    });
    // 2 000 personnes actives : seuil de 40 échecs ; 25 échecs ne bloquent pas.
    prisma.buildingEmployee.count.mockResolvedValue(2000);
    prisma.presenceSession.aggregate.mockResolvedValue({ _sum: { failedAttempts: 25 } });
    prisma.buildingEmployee.findFirst.mockResolvedValue(null);
    prisma.presenceSession.update.mockResolvedValue({ failedAttempts: 1 });
    await expect(service.identify('session-c', '1234')).rejects.toMatchObject({ status: 401 });
    expect(prisma.buildingEmployee.findFirst).toHaveBeenCalled();

    prisma.presenceSession.aggregate.mockResolvedValue({ _sum: { failedAttempts: 40 } });
    await expect(service.identify('session-c', '1234')).rejects.toMatchObject({ status: 429 });
  });

  it('computes the building PIN failure limit from headcount', () => {
    expect(buildingPinFailureLimit(0)).toBe(20);
    expect(buildingPinFailureLimit(500)).toBe(20);
    expect(buildingPinFailureLimit(1000)).toBe(20);
    expect(buildingPinFailureLimit(2000)).toBe(40);
    expect(buildingPinFailureLimit(100000)).toBe(100);
  });

  describe('QR fabriqué par la borne hors ligne', () => {
    const display = {
      id: '11111111-2222-3333-4444-555555555555',
      buildingId: 'building-a',
      organizationId: 'org-a',
      label: 'Entrée Est',
      publicToken: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    };
    const signed = (at = Date.now(), publicToken = display.publicToken) =>
      buildOfflineChallenge(offlineDisplayKey(display.id, publicToken)!, display.id, at, 'AbCdEfGhIjKlMnOpQrSt');

    beforeEach(() => {
      prisma.presenceKioskDisplay.findFirst.mockResolvedValue(display);
      prisma.presenceSession.create.mockResolvedValue({ id: 'session-offline' });
      prisma.presenceSession.findUnique.mockResolvedValue({
        id: 'session-offline',
        buildingId: 'building-a',
        transactionExpiresAt: future,
        entryLabel: 'Entrée Est',
        issuedOffline: true,
        building: { name: 'Édifice QA' },
      });
    });

    it('donne la clé de l’écran avec chaque QR en ligne', async () => {
      prisma.presenceSession.updateMany.mockResolvedValue({ count: 0 });
      prisma.presenceSession.create.mockResolvedValue({ id: 'session-a' });
      const result = await service.issueChallenge('display-public-token');
      expect(result.offline).toEqual({ displayRef: display.id, key: offlineDisplayKey(display.id, display.publicToken) });
      expect(result.serverTime).toBeDefined();
    });

    it('ouvre une transaction marquée hors ligne pour un QR valide', async () => {
      const result = await service.startOffline(signed());
      expect(result.sessionId).toBe('session-offline');
      expect(result.issuedOffline).toBe(true);
      expect(prisma.presenceSession.create.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ status: 'STARTED', issuedOffline: true, kioskTokenId: display.id }),
      );
    });

    it('refuse un QR déjà utilisé', async () => {
      prisma.presenceSession.create.mockRejectedValue({ code: 'P2002' });
      await expect(service.startOffline(signed())).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('refuse un QR signé avant la régénération de la borne', async () => {
      await expect(service.startOffline(signed(Date.now(), 'old-token'))).rejects.toBeInstanceOf(UnauthorizedException);
      expect(prisma.presenceSession.create).not.toHaveBeenCalled();
    });

    it('refuse un QR trop ancien et une borne désactivée', async () => {
      await expect(service.startOffline(signed(Date.now() - 10 * 60_000))).rejects.toBeInstanceOf(UnauthorizedException);
      prisma.presenceKioskDisplay.findFirst.mockResolvedValue(null);
      await expect(service.startOffline(signed())).rejects.toBeInstanceOf(UnauthorizedException);
      expect(prisma.presenceSession.create).not.toHaveBeenCalled();
    });
  });
  describe('Pointage employé sur la borne en panne totale', () => {
    const EMPLOYEE = '99999999-8888-7777-6666-555555555555';
    const EVENT = 'evt_abcdefghijklmnop';
    let tx: any;

    beforeEach(() => {
      prisma.buildingKioskToken.findFirst.mockResolvedValue({
        id: 'kiosk-a',
        buildingId: 'building-a',
        building: { organizationId: 'org-a' },
      });
      prisma.buildingEmployee.findFirst.mockResolvedValue({
        id: EMPLOYEE,
        firstName: 'Marie',
        lastName: 'Tremblay',
        floor: '3',
        pinHash: pinDigest('building-a', '482913'),
        pin: null,
      });
      prisma.buildingEmployee.findMany = jest.fn().mockResolvedValue([
        { id: EMPLOYEE, firstName: 'Marie', lastName: 'Tremblay', floor: '3' },
      ]);
      tx = {
        $executeRaw: jest.fn(),
        occupancyRecord: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'record-a' }),
          update: jest.fn(),
        },
        presenceSession: { create: jest.fn() },
      };
      prisma.$transaction.mockImplementation((fn: any) => fn(tx));
    });

    const sealed = (pin: string) => sealPinForTest(pin, EVENT, kioskPinSealPublicKey()!);
    const send = (pin: string, action = 'CHECK_IN') =>
      service.recordOfflineKioskPresence({
        kioskToken: 'kiosk-token',
        clientEventId: EVENT,
        occurredAt: new Date(Date.now() - 20 * 60_000).toISOString(),
        employeeRef: EMPLOYEE,
        action,
        sealedPin: sealed(pin),
      });

    it('donne à la borne le prénom, l’initiale et l’étage seulement', async () => {
      const roster = await service.offlineRoster('kiosk-token');
      expect(roster.employees).toEqual([{ ref: EMPLOYEE, label: 'Marie T.', floor: '3' }]);
      expect(roster.sealKey).toBeTruthy();
      expect(JSON.stringify(roster)).not.toContain('Tremblay');
    });

    it('enregistre une entrée vérifiée avec son heure réelle', async () => {
      const result = await send('482913');
      expect(result).toEqual(expect.objectContaining({ verified: true, applied: true }));
      const data = tx.occupancyRecord.create.mock.calls[0][0].data;
      expect(data).toEqual(expect.objectContaining({ identityUnverified: false, recordedOffline: true, clientEventId: EVENT }));
      expect(Date.now() - data.checkedInAt.getTime()).toBeGreaterThan(19 * 60_000);
    });

    it('garde une entrée au NIP faux, marquée non vérifiée', async () => {
      const result = await send('000000');
      expect(result.verified).toBe(false);
      expect(tx.occupancyRecord.create.mock.calls[0][0].data.identityUnverified).toBe(true);
      expect(tx.presenceSession.create.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ status: 'EXPIRED', failedAttempts: 1 }),
      );
    });

    it('n’applique pas une sortie au NIP faux', async () => {
      tx.occupancyRecord.findFirst.mockResolvedValue({ id: 'open-a', checkedInAt: new Date(Date.now() - 3600_000) });
      const result = await send('000000', 'CHECK_OUT');
      expect(result.applied).toBe(false);
      expect(tx.occupancyRecord.update).not.toHaveBeenCalled();
    });

    it('applique une sortie vérifiée', async () => {
      tx.occupancyRecord.findFirst.mockResolvedValue({ id: 'open-a', checkedInAt: new Date(Date.now() - 3600_000) });
      const result = await send('482913', 'CHECK_OUT');
      expect(result.applied).toBe(true);
      expect(tx.occupancyRecord.update.mock.calls[0][0].data.checkoutSource).toBe('KIOSK_OFFLINE');
    });

    it('ne traite jamais deux fois le même pointage', async () => {
      prisma.presenceSession.findFirst.mockResolvedValue({ buildingId: 'building-a', status: 'COMPLETED', intendedAction: 'CHECK_IN' });
      const result = await send('482913');
      expect(result.duplicate).toBe(true);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});
