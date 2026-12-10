import { channelProgress } from './delivery-progress';

const t0 = new Date('2026-12-10T12:00:00Z');
const at = (s: number) => new Date(t0.getTime() + s * 1000);

describe('suivi d’envoi en direct', () => {
  const groups = [
    { channel: 'SMS', status: 'DELIVERED', count: 7_900 },
    { channel: 'SMS', status: 'SENT', count: 314 },
    { channel: 'SMS', status: 'QUEUED', count: 3_786 },
    { channel: 'SMS', status: 'FAILED', count: 0 },
    { channel: 'EMAIL', status: 'SENT', count: 12_000 },
    { channel: 'SMS', status: 'SUPPRESSED', count: 40 },
  ];

  it('compte, mesure la vitesse et estime la fin', () => {
    const p = channelProgress({
      channel: 'SMS',
      groups,
      sentInWindow: 2_760,
      startedAt: t0,
      lastSentAt: at(89),
      now: at(90),
    });
    expect(p).toMatchObject({
      total: 12_000,
      sent: 8_214,
      delivered: 7_900,
      waiting: 3_786,
      suppressed: 40,
      done: false,
    });
    expect(p.ratePerSecond).toBe(92);
    expect(p.etaSeconds).toBe(42);
  });

  it('début d’envoi : vitesse sur le temps réellement écoulé', () => {
    const p = channelProgress({
      channel: 'SMS',
      groups,
      sentInWindow: 500,
      startedAt: t0,
      lastSentAt: at(5),
      now: at(5),
    });
    expect(p.ratePerSecond).toBe(100);
  });

  it('rien n’est encore parti : temps restant inconnu', () => {
    const p = channelProgress({
      channel: 'SMS',
      groups,
      sentInWindow: 0,
      startedAt: t0,
      lastSentAt: null,
      now: at(2),
    });
    expect(p.etaSeconds).toBeNull();
  });

  it('terminé : durée réelle de l’envoi', () => {
    const p = channelProgress({
      channel: 'EMAIL',
      groups,
      sentInWindow: 0,
      startedAt: t0,
      lastSentAt: at(95),
      now: at(200),
    });
    expect(p).toMatchObject({
      done: true,
      etaSeconds: 0,
      durationSeconds: 95,
      total: 12_000,
    });
  });

  it('mode test : tout est « non envoyé », rien à attendre', () => {
    const p = channelProgress({
      channel: 'SMS',
      groups: [{ channel: 'SMS', status: 'SUPPRESSED', count: 3 }],
      sentInWindow: 0,
      startedAt: t0,
      lastSentAt: null,
    });
    expect(p).toMatchObject({ total: 0, suppressed: 3, done: true });
  });
});
