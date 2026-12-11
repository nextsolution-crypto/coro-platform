import { IncidentService } from './incident.service';

// Signaux du panneau d'alarme incendie (relais « Alerte » et « Alarme générale »).
function setup(opts: { stages?: 'SINGLE' | 'TWO_STAGE'; existing?: any } = {}) {
  const prisma: any = {
    buildingAlarmToken: {
      findUnique: jest.fn(async () => ({ id: 't1', buildingId: 'b1', isActive: true })),
      update: jest.fn(async () => ({})),
    },
    building: { findUnique: jest.fn(async () => ({ id: 'b1', name: 'Tour A', organizationId: 'org1' })) },
    buildingFireAlarmConfig: {
      findUnique: jest.fn(async () => (opts.stages ? { stages: opts.stages, floors: ['1', '2', '3'], alertZoneRule: 'ORIGIN_ADJACENT' } : null)),
    },
    incidentEvent: { findFirst: jest.fn(async () => opts.existing ?? null) },
    incidentLog: { create: jest.fn(async () => ({})) },
  };
  const service: any = new IncidentService(prisma);
  service.triggerIncident = jest.fn(async (body: any) => ({ incident: { id: 'new', type: body.type, status: 'PRE_ALERT' } }));
  service.scheduleAutoEscalation = jest.fn();
  service.resolvePreAlert = jest.fn(async () => ({ claimed: true }));
  service.escalateToGeneralAlarm = jest.fn(async (id: string) => ({ id, status: 'ACTIVE' }));
  return { service, prisma };
}

describe("Panneau d'alarme incendie — signaux", () => {
  it('ALERT sur un bâtiment à double étape : pré-alerte « alerte incendie » avec l’étage d’origine', async () => {
    const { service, prisma } = setup({ stages: 'TWO_STAGE' });
    await service.receivePanelSignal('tok', 'alert', '2');
    expect(service.triggerIncident).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'FIRE_ALERT', originFloor: '2' }),
      'org1',
      { status: 'PRE_ALERT', deferNotifications: true },
      expect.objectContaining({ actorType: 'SYSTEM' }),
    );
    expect(service.scheduleAutoEscalation).toHaveBeenCalledWith('new');
    expect(prisma.buildingAlarmToken.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ lastSignal: 'ALERT' }) }),
    );
  });

  it('ALERT sur un bâtiment à une étape : traité comme une alarme, et noté', async () => {
    const { service, prisma } = setup({ stages: 'SINGLE' });
    await service.receivePanelSignal('tok', 'ALERT');
    expect(service.triggerIncident.mock.calls[0][0].type).toBe('FIRE_ALARM');
    expect(prisma.incidentLog.create.mock.calls[0][0].data.action).toMatch(/une seule étape/);
  });

  it('ALARM pendant une alerte en pré-alerte : confirmée puis passage en alarme générale', async () => {
    const existing = { id: 'inc1', status: 'PRE_ALERT', alarmStage: 'ALERT', type: 'FIRE_ALERT' };
    const { service } = setup({ stages: 'TWO_STAGE', existing });
    const result = await service.receivePanelSignal('tok', 'ALARM');
    expect(service.resolvePreAlert).toHaveBeenCalledWith('inc1', 'CONFIRMED', expect.anything());
    expect(service.escalateToGeneralAlarm).toHaveBeenCalledWith('inc1', 'org1', expect.any(String), expect.anything());
    expect(service.triggerIncident).not.toHaveBeenCalled();
    expect(result.escalated).toBe(true);
  });

  it('signal répété pendant une alarme générale : noté, aucun nouvel incident', async () => {
    const existing = { id: 'inc1', status: 'ACTIVE', alarmStage: 'GENERAL', type: 'FIRE_ALARM' };
    const { service } = setup({ existing });
    const result = await service.receivePanelSignal('tok', 'ALARM');
    expect(result.deduplicated).toBe(true);
    expect(service.triggerIncident).not.toHaveBeenCalled();
    expect(service.escalateToGeneralAlarm).not.toHaveBeenCalled();
  });

  it('TEST : preuve de réception, aucun incident', async () => {
    const { service, prisma } = setup();
    const result = await service.receivePanelSignal('tok', 'TEST');
    expect(result).toMatchObject({ received: true, signal: 'TEST', incident: null });
    expect(service.triggerIncident).not.toHaveBeenCalled();
    expect(prisma.incidentEvent.findFirst).not.toHaveBeenCalled();
  });

  it('RESET : noté au journal, la clôture reste humaine', async () => {
    const existing = { id: 'inc1', status: 'ACTIVE', alarmStage: 'GENERAL', type: 'FIRE_ALARM' };
    const { service, prisma } = setup({ existing });
    await service.receivePanelSignal('tok', 'RESET');
    expect(prisma.incidentLog.create.mock.calls[0][0].data.action).toMatch(/réinitialisé/);
    expect(service.triggerIncident).not.toHaveBeenCalled();
  });

  it('un incident d’un autre type ne bloque pas l’incendie (recherche limitée aux incendies réels)', async () => {
    const { service, prisma } = setup();
    await service.receivePanelSignal('tok', 'ALARM');
    const where = prisma.incidentEvent.findFirst.mock.calls[0][0].where;
    expect(where.type).toEqual({ in: ['FIRE_ALERT', 'FIRE_ALARM'] });
    expect(where.isExercise).toBe(false);
  });

  it('HEARTBEAT : met le boîtier sous surveillance, aucun incident', async () => {
    const { service, prisma } = setup();
    const result = await service.receivePanelSignal('tok', 'HEARTBEAT');
    expect(result).toMatchObject({ received: true, signal: 'HEARTBEAT', incident: null });
    const data = prisma.buildingAlarmToken.update.mock.calls[0][0].data;
    expect(data.supervisedSince).toBeInstanceOf(Date);
    expect(data.lastHeartbeatAt).toBeInstanceOf(Date);
    expect(data.lastSignal).toBeUndefined();
    expect(service.triggerIncident).not.toHaveBeenCalled();
  });

  it('refuse un signal inconnu et un jeton désactivé', async () => {
    const { service, prisma } = setup();
    await expect(service.receivePanelSignal('tok', 'BOOM')).rejects.toThrow('Signal inconnu');
    prisma.buildingAlarmToken.findUnique.mockResolvedValueOnce({ id: 't1', buildingId: 'b1', isActive: false });
    await expect(service.receivePanelSignal('tok', 'ALARM')).rejects.toThrow('Jeton invalide');
  });

  it('ancien appel sans signal : alarme générale', async () => {
    const { service } = setup();
    await service.triggerFromAlarmPanel('tok');
    expect(service.triggerIncident.mock.calls[0][0].type).toBe('FIRE_ALARM');
  });
});
