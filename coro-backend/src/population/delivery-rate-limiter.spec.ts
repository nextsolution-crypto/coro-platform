import { configuredRate, IntervalLimiter } from './delivery-rate-limiter';

describe('limiteur de débit Population', () => {
  it('espace les appels selon le débit', async () => {
    let clock = 0;
    const waits: number[] = [];
    const limiter = new IntervalLimiter(
      () => 100,
      () => clock,
      async (ms) => {
        waits.push(ms);
      },
    );
    const results = [await limiter.acquire(), await limiter.acquire(), await limiter.acquire()];
    expect(results).toEqual([0, 10, 20]);
    clock = 1000; // longtemps après : plus d'attente
    expect(await limiter.acquire()).toBe(0);
  });

  it('débit borné sous les plafonds Brevo', () => {
    process.env.POPULATION_SMS_REQUESTS_PER_SECOND = '999';
    expect(configuredRate('SMS')).toBe(150);
    delete process.env.POPULATION_SMS_REQUESTS_PER_SECOND;
    expect(configuredRate('SMS')).toBe(120);
    expect(configuredRate('EMAIL')).toBe(400);
  });
});
