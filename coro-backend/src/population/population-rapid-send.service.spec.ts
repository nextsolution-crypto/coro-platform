import { PopulationRapidSendService } from './population-rapid-send.service';

const scenarioRow = (over: Record<string, unknown> = {}) => ({
  id: 'sc-1',
  alertTitleFR: 'Fuite d’ammoniac',
  alertMessageFR: 'Une fuite touche votre secteur.',
  alertTitleEN: null,
  alertMessageEN: null,
  allClearTitleFR: 'Fin d’alerte',
  allClearMessageFR: 'La situation est terminée.',
  allClearTitleEN: null,
  allClearMessageEN: null,
  publicInstructionFR: 'Restez à l’intérieur.',
  publicInstructionEN: null,
  messagesApprovedAt: new Date('2026-12-09T10:00:00Z'),
  messagesApprovedByType: 'CLIENT_USER',
  messagesApprovedById: 'approver',
  ...over,
});

function setup(opts: { mode?: 'SANDBOX' | 'LIVE'; governance?: 'STANDARD' | 'DUAL_CONTROL'; scenario?: Record<string, unknown>; active?: any } = {}) {
  const calls: string[] = [];
  const prisma: any = {
    rueFacilityProfile: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'p',
        populationProgram: { id: 'prog', status: 'ACTIVE', deliveryMode: opts.mode ?? 'SANDBOX', governanceMode: opts.governance ?? 'STANDARD' },
      }),
    },
    rueEmergencyScenario: { findFirst: jest.fn().mockResolvedValue(scenarioRow(opts.scenario)) },
    populationAlert: {
      findUnique: jest.fn().mockResolvedValue({ contextSnapshot: { a: 1 }, operationalEventId: 'ev-1' }),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const population: any = {
    getActiveOperationalEvent: jest.fn().mockResolvedValue(opts.active ?? null),
    createAlertDraft: jest.fn(async (_b, dto) => { calls.push('draft'); population.lastDto = dto; return { id: 'al-1' }; }),
    createOperationalFollowUpDraft: jest.fn(async (...args: any[]) => { calls.push('followup'); population.lastFollowUp = args; return { id: 'al-2' }; }),
    markAlertDraftReady: jest.fn(async () => { calls.push('ready'); }),
    approveAlert: jest.fn(async (_b, _a, _actor, options) => { calls.push('approve'); population.approveOptions = options; }),
    freezeAlertRecipients: jest.fn(async () => { calls.push('freeze'); }),
    sendAlert: jest.fn(async () => { calls.push('send'); }),
  };
  return { service: new PopulationRapidSendService(prisma, population), population, prisma, calls };
}

const actor = { type: 'CLIENT_USER', id: 'sender' };

describe('envoi rapide Population', () => {
  it('enchaîne les quatre étapes dans l’ordre, avec une trace pour chacune', async () => {
    const { service, calls } = setup();
    const result = await service.send('b', 'org', { scenarioId: 'sc-1', kind: 'ALERT' }, actor);
    expect(calls).toEqual(['draft', 'ready', 'approve', 'freeze', 'send']);
    expect(result.steps.map((s) => s.key)).toEqual(['DRAFT', 'READY', 'APPROVED', 'FROZEN', 'SENT']);
  });

  it('mode test : type Test, mention TEST, consigne d’exercice', async () => {
    const { service, population } = setup();
    await service.send('b', 'org', { scenarioId: 'sc-1', kind: 'ALERT' }, actor);
    expect(population.lastDto.type).toBe('TEST');
    expect(population.lastDto.titleFR).toBe('TEST – Fuite d’ammoniac');
    expect(population.lastDto.messageFR).toMatch(/^CECI EST UN TEST/);
    expect(population.lastDto.instructionFR).toMatch(/exercice/);
  });

  it('envoi réel : type Urgence, texte et consigne exactement comme approuvés', async () => {
    const { service, population } = setup({ mode: 'LIVE' });
    await service.send('b', 'org', { scenarioId: 'sc-1', kind: 'ALERT' }, actor);
    expect(population.lastDto.type).toBe('EMERGENCY');
    expect(population.lastDto.titleFR).toBe('Fuite d’ammoniac');
    expect(population.lastDto.messageFR).toBe('Une fuite touche votre secteur.');
    expect(population.lastDto.instructionFR).toBe('Restez à l’intérieur.');
  });

  it('refuse si les messages ne sont pas approuvés', async () => {
    const { service, calls } = setup({ scenario: { messagesApprovedAt: null } });
    await expect(service.send('b', 'org', { scenarioId: 'sc-1', kind: 'ALERT' }, actor)).rejects.toThrow(/approuvés/);
    expect(calls).toEqual([]);
  });

  it('double contrôle : l’approbation à froid doit venir d’une autre personne', async () => {
    const { service } = setup({ governance: 'DUAL_CONTROL', scenario: { messagesApprovedById: 'sender' } });
    await expect(service.send('b', 'org', { scenarioId: 'sc-1', kind: 'ALERT' }, actor)).rejects.toThrow(/autre personne/);
  });

  it('double contrôle : l’approbation à froid est transmise comme deuxième regard', async () => {
    const { service, population } = setup({ governance: 'DUAL_CONTROL' });
    await service.send('b', 'org', { scenarioId: 'sc-1', kind: 'ALERT' }, actor);
    expect(population.approveOptions.prevalidatedBy).toEqual({ type: 'CLIENT_USER', id: 'approver' });
  });

  it('une alerte déjà en cours bloque une nouvelle alerte', async () => {
    const { service } = setup({ active: { id: 'ev', alerts: [] } });
    await expect(service.send('b', 'org', { scenarioId: 'sc-1', kind: 'ALERT' }, actor)).rejects.toThrow(/déjà en cours/);
  });

  it('fin d’alerte : part de la dernière alerte diffusée de l’événement', async () => {
    const { service, population, calls } = setup({
      active: { id: 'ev', alerts: [{ id: 'a1', type: 'TEST', status: 'ACTIVE', cycleSequence: 1 }] },
    });
    await service.send('b', 'org', { scenarioId: 'sc-1', kind: 'ALL_CLEAR' }, actor);
    expect(calls[0]).toBe('followup');
    expect(population.lastFollowUp[2]).toBe('ev');
    expect(population.lastFollowUp[3]).toBe('a1');
    expect(population.lastFollowUp[5].titleFR).toBe('TEST – Fin d’alerte');
  });

  it('étape refusée : dit où l’envoi s’est arrêté', async () => {
    const { service, population } = setup();
    population.freezeAlertRecipients.mockRejectedValueOnce(new Error('aucun inscrit'));
    await expect(service.send('b', 'org', { scenarioId: 'sc-1', kind: 'ALERT' }, actor)).rejects.toMatchObject({
      response: expect.objectContaining({ alertId: 'al-1', message: expect.stringContaining('Approbation enregistrée') }),
    });
  });
});
