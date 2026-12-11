import { AlarmBridgeWatchService } from './alarm-bridge-watch.service';

const building = { name: 'Tour A', organizationId: 'org1', clientId: null, responsableEmail: 'r@x.ca' };

function setup(rows: any[]) {
  const prisma: any = {
    buildingAlarmToken: {
      findMany: jest.fn(async ({ where }: any) =>
        rows.filter((r) => (where.silenceAlertedAt ? r.silenceAlertedAt : true)),
      ),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };
  const kioskWatch: any = { notify: jest.fn(async () => undefined) };
  return { service: new AlarmBridgeWatchService(prisma, kioskWatch), prisma, kioskWatch };
}

describe('Surveillance du boîtier relié au panneau d’alarme', () => {
  const now = new Date('2026-12-11T17:00:00Z');

  it('avise une fois quand le boîtier se tait plus de 40 minutes', async () => {
    const row = { id: 't1', buildingId: 'b1', lastHeartbeatAt: new Date(now.getTime() - 50 * 60_000), silenceAlertedAt: null, building };
    const { service, kioskWatch, prisma } = setup([row]);
    expect(await service.alertSilentBridges(now)).toBe(1);
    expect(kioskWatch.notify).toHaveBeenCalledWith(row, expect.objectContaining({ kind: 'ALERT', type: 'SENTINELLE_ALARM_BRIDGE_SILENT' }));
    const where = prisma.buildingAlarmToken.findMany.mock.calls[0][0].where;
    expect(where.supervisedSince).toEqual({ not: null });
    expect(where.lastHeartbeatAt.lt.getTime()).toBe(now.getTime() - 40 * 60_000);
  });

  it('ne réavise pas une coupure déjà signalée', async () => {
    const last = new Date(now.getTime() - 50 * 60_000);
    const row = { id: 't1', buildingId: 'b1', lastHeartbeatAt: last, silenceAlertedAt: new Date(now.getTime() - 5 * 60_000), building };
    const { service, kioskWatch } = setup([row]);
    expect(await service.alertSilentBridges(now)).toBe(0);
    expect(kioskWatch.notify).not.toHaveBeenCalled();
  });

  it('annonce le retour du boîtier après une alerte', async () => {
    const row = { id: 't1', buildingId: 'b1', lastHeartbeatAt: new Date(now.getTime() - 60_000), silenceAlertedAt: new Date(now.getTime() - 30 * 60_000), building };
    const { service, kioskWatch } = setup([row]);
    expect(await service.announceRecoveries()).toBe(1);
    expect(kioskWatch.notify).toHaveBeenCalledWith(row, expect.objectContaining({ kind: 'OK', type: 'SENTINELLE_ALARM_BRIDGE_RECOVERED' }));
  });

  it('une instance concurrente qui a déjà réservé l’alerte : aucun doublon', async () => {
    const row = { id: 't1', buildingId: 'b1', lastHeartbeatAt: new Date(now.getTime() - 50 * 60_000), silenceAlertedAt: null, building };
    const { service, kioskWatch, prisma } = setup([row]);
    prisma.buildingAlarmToken.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await service.alertSilentBridges(now)).toBe(0);
    expect(kioskWatch.notify).not.toHaveBeenCalled();
  });
});
