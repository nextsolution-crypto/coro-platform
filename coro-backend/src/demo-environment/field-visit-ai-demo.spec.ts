import { DemoCommunicationPolicyService } from './demo-communication-policy.service';

function service(mode: 'SIMULATE' | 'BLOCK') {
  const prisma: any = {
    user: { findUnique: jest.fn() },
    clientUser: { findUnique: jest.fn() },
    buildingEmployee: { findFirst: jest.fn() },
    demoEnvironment: {
      findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE', communicationMode: mode, externalProvidersDisabled: true }),
    },
    demoCommunicationEvent: { upsert: jest.fn(async () => ({ id: 'event-1' })) },
    populationAlertDelivery: { findUnique: jest.fn() },
  };
  return { prisma, policy: new DemoCommunicationPolicyService(prisma) };
}

describe('Exception démo : analyse IA des photos de visite terrain', () => {
  it('laisse passer l’analyse des photos de visite en démo SIMULATE', async () => {
    const { policy, prisma } = service('SIMULATE');
    const decision = await policy.evaluate({ organizationId: 'demo', channel: 'AI_PROVIDER' as any, operation: 'FIELD_VISIT_PHOTO_ANALYSIS', payload: {} });
    expect(decision.disposition).toBe('LIVE');
    expect(prisma.demoCommunicationEvent.upsert.mock.calls[0][0].create.simulated).toBe(false);
  });

  it.each(['EXERCISE_VOICE_TRANSCRIPTION', 'EXERCISE_REPORT_PREFILL'])(
    'laisse passer %s (rapports d’exercice) en démo SIMULATE',
    async (operation) => {
      const { policy } = service('SIMULATE');
      const decision = await policy.evaluate({ organizationId: 'demo', channel: 'AI_PROVIDER' as any, operation, payload: {} });
      expect(decision.disposition).toBe('LIVE');
    },
  );

  it('garde les autres usages de l’IA simulés en démo', async () => {
    const { policy } = service('SIMULATE');
    const decision = await policy.evaluate({ organizationId: 'demo', channel: 'AI_PROVIDER' as any, operation: 'CUSTOM_PROCEDURE_GENERATION', payload: {} });
    expect(decision.disposition).toBe('SIMULATED');
  });

  it('le mode BLOCK l’emporte toujours', async () => {
    const { policy } = service('BLOCK');
    const decision = await policy.evaluate({ organizationId: 'demo', channel: 'AI_PROVIDER' as any, operation: 'FIELD_VISIT_PHOTO_ANALYSIS', payload: {} });
    expect(decision.disposition).toBe('BLOCKED');
  });
});
