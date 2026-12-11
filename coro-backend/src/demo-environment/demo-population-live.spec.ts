import { createHash } from 'crypto';
import { DemoCommunicationChannel } from '@prisma/client';
import { isPopulationDemoLiveCandidate } from './demo-communication-policy.service';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const ORG = '916f54ec-af22-45e0-99db-a369d9630002';
const env = {
  DEMO_SENTINELLE_SMS_LIVE_RECIPIENT_SHA256: sha('+15145550101'),
  DEMO_AUTH_EMAIL_LIVE_RECIPIENT_SHA256_ALLOWLIST: sha('allowed@example.com'),
};

describe('isPopulationDemoLiveCandidate', () => {
  it('laisse partir un code ou une alerte Population vers un numéro autorisé', () => {
    for (const operation of [
      'POPULATION_SUBSCRIBER_OTP',
      'POPULATION_ACCESS_REQUEST',
      'POPULATION_CONTACT_CHANGE_OTP',
      'POPULATION_ALERT',
    ]) {
      expect(
        isPopulationDemoLiveCandidate(
          {
            organizationId: ORG,
            channel: DemoCommunicationChannel.SMS,
            recipient: '514 555-0101',
            operation,
          },
          env,
        ),
      ).toBe(true);
    }
  });
  it('laisse partir un courriel Population vers une adresse autorisée', () => {
    expect(
      isPopulationDemoLiveCandidate(
        {
          organizationId: ORG,
          channel: DemoCommunicationChannel.EMAIL,
          recipient: 'Allowed@Example.com ',
          operation: 'POPULATION_ALERT',
        },
        env,
      ),
    ).toBe(true);
  });
  it('garde simulés les autres destinataires, opérations et organisations', () => {
    expect(
      isPopulationDemoLiveCandidate(
        {
          organizationId: ORG,
          channel: DemoCommunicationChannel.SMS,
          recipient: '+15145550199',
          operation: 'POPULATION_ALERT',
        },
        env,
      ),
    ).toBe(false);
    expect(
      isPopulationDemoLiveCandidate(
        {
          organizationId: ORG,
          channel: DemoCommunicationChannel.EMAIL,
          recipient: 'other@example.com',
          operation: 'POPULATION_ALERT',
        },
        env,
      ),
    ).toBe(false);
    expect(
      isPopulationDemoLiveCandidate(
        {
          organizationId: ORG,
          channel: DemoCommunicationChannel.SMS,
          recipient: '+15145550101',
          operation: 'MARKETING',
        },
        env,
      ),
    ).toBe(false);
    expect(
      isPopulationDemoLiveCandidate(
        {
          organizationId: 'other-org',
          channel: DemoCommunicationChannel.SMS,
          recipient: '+15145550101',
          operation: 'POPULATION_ALERT',
        },
        env,
      ),
    ).toBe(false);
    expect(
      isPopulationDemoLiveCandidate(
        {
          organizationId: ORG,
          channel: DemoCommunicationChannel.SMS,
          recipient: '+15145550101',
          operation: 'POPULATION_ALERT',
        },
        {},
      ),
    ).toBe(false);
  });
});
