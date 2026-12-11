import { DemoCommunicationChannel } from '@prisma/client';
import {
  DemoCommunicationPolicyService,
  isReservedTestRecipient,
} from './demo-communication-policy.service';

const ORG = '916f54ec-af22-45e0-99db-a369d9630002';

function harness(environment: any) {
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(null) },
    clientUser: { findUnique: jest.fn().mockResolvedValue(null) },
    buildingEmployee: { findFirst: jest.fn().mockResolvedValue(null) },
    demoEnvironment: { findUnique: jest.fn().mockResolvedValue(environment) },
    demoCommunicationEvent: {
      upsert: jest.fn(async ({ create }: any) => ({ id: 'event-1', ...create })),
    },
    populationAlertDelivery: { findUnique: jest.fn() },
  };
  return { prisma, service: new DemoCommunicationPolicyService(prisma as any) };
}

const live = {
  status: 'ACTIVE',
  communicationMode: 'SIMULATE',
  externalProvidersDisabled: true,
  liveCommunications: true,
};

describe('isReservedTestRecipient', () => {
  it('reconnaît les courriels réservés à la fiction', () => {
    for (const email of [
      'a@example.invalid',
      'b@demo-coro.invalid',
      'c@example.com',
      'd@mail.example.org',
      'e@cedres-demo.example',
      'f@site.test',
      'pas-un-courriel',
      '',
    ])
      expect(
        isReservedTestRecipient(DemoCommunicationChannel.EMAIL, email),
      ).toBe(true);
    for (const email of [
      'mathieu.montaroux+employe1@getcoro.io',
      'someone@gmail.com',
      'contact@examples.com',
    ])
      expect(
        isReservedTestRecipient(DemoCommunicationChannel.EMAIL, email),
      ).toBe(false);
  });

  it('reconnaît les numéros réservés ou invalides', () => {
    for (const phone of [
      '202-555-0111',
      '+1 450 555 0142',
      '555-555-0123',
      '514-012-3456',
      '123-456-7890',
      '12345',
    ])
      expect(isReservedTestRecipient(DemoCommunicationChannel.SMS, phone)).toBe(
        true,
      );
    for (const phone of ['514-791-7871', '+15145550200'])
      expect(isReservedTestRecipient(DemoCommunicationChannel.SMS, phone)).toBe(
        false,
      );
  });
});

describe('Envoi réel de toute la démo', () => {
  it('envoie réellement un courriel ou un SMS de n’importe quel module', async () => {
    const { service, prisma } = harness(live);
    for (const [channel, recipient, operation] of [
      [DemoCommunicationChannel.EMAIL, 'mathieu.montaroux+a@getcoro.io', 'COORDINATOR_ALERT'],
      [DemoCommunicationChannel.EMAIL, 'mathieu.montaroux+b@getcoro.io', 'POPULATION_ALERT'],
      [DemoCommunicationChannel.SMS, '514-791-7871', 'INCIDENT_NOTIFICATION'],
      [DemoCommunicationChannel.SMS, '514-791-7871', 'POPULATION_SUBSCRIBER_OTP'],
    ] as const) {
      await expect(
        service.evaluate({
          organizationId: ORG,
          channel,
          operation,
          recipient,
          payload: { text: 'x' },
          idempotencyKey: `${operation}-${recipient}`,
        }),
      ).resolves.toEqual({ disposition: 'LIVE' });
    }
    expect(
      prisma.demoCommunicationEvent.upsert.mock.calls.every(
        ([args]: any) =>
          args.create.simulated === false &&
          args.where.organizationId_idempotencyKey.idempotencyKey.startsWith(
            'DEMO_LIVE_V1:',
          ),
      ),
    ).toBe(true);
  });

  it('garde simulés les destinataires fictifs', async () => {
    const { service } = harness(live);
    const decision = await service.evaluate({
      organizationId: ORG,
      channel: DemoCommunicationChannel.EMAIL,
      operation: 'COORDINATOR_ALERT',
      recipient: 'employee@example.invalid',
      payload: {},
      idempotencyKey: 'k1',
    });
    expect(decision.disposition).toBe('SIMULATED');
  });

  it('ne change rien quand l’interrupteur est coupé', async () => {
    const { service } = harness({ ...live, liveCommunications: false });
    const decision = await service.evaluate({
      organizationId: ORG,
      channel: DemoCommunicationChannel.EMAIL,
      operation: 'COORDINATOR_ALERT',
      recipient: 'mathieu.montaroux+a@getcoro.io',
      payload: {},
      idempotencyKey: 'k2',
    });
    expect(decision.disposition).toBe('SIMULATED');
  });

  it('respecte une démo bloquée ou suspendue', async () => {
    for (const environment of [
      { ...live, communicationMode: 'BLOCK' },
      { ...live, status: 'PAUSED' },
    ]) {
      const { service } = harness(environment);
      const decision = await service.evaluate({
        organizationId: ORG,
        channel: DemoCommunicationChannel.SMS,
        operation: 'INCIDENT_NOTIFICATION',
        recipient: '514-791-7871',
        payload: {},
        idempotencyKey: 'k3',
      });
      expect(decision.disposition).toBe('BLOCKED');
    }
  });

  it('ne touche pas aux autres canaux (IA, webhooks)', async () => {
    const { service } = harness(live);
    const decision = await service.evaluate({
      organizationId: ORG,
      channel: DemoCommunicationChannel.WEBHOOK,
      operation: 'SOME_WEBHOOK',
      recipient: 'https://hooks.example.org',
      payload: {},
      idempotencyKey: 'k4',
    });
    expect(decision.disposition).toBe('SIMULATED');
  });
});
