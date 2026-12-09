import { HttpException, UnauthorizedException } from '@nestjs/common';
import { PresenceFlowService } from './presence-flow.service';
import { buildOfflineChallenge, offlineDisplayKey } from './presence-offline';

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
      buildingEmployee: { findFirst: jest.fn() },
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
});
