// Limiteur de débit par canal pour les envois Population (déc. 2026).
//
// Le moteur envoie en parallèle ; ce limiteur espace les appels pour rester
// juste sous les plafonds de l'API Brevo (SMS : 150 requêtes/s ; courriel :
// 1 000/s sur tous les forfaits). Au-delà, Brevo répond 429 : le message
// est alors réessayé, mais autant ne pas gaspiller ces essais. Par
// processus ; le débit réel vers les téléphones reste fixé par l'opérateur
// (numéro sans frais, code court).

export type RateLimitedChannel = 'SMS' | 'EMAIL';

const DEFAULTS: Record<RateLimitedChannel, { env: string; fallback: number; max: number }> = {
  SMS: { env: 'POPULATION_SMS_REQUESTS_PER_SECOND', fallback: 120, max: 150 },
  EMAIL: { env: 'POPULATION_EMAIL_REQUESTS_PER_SECOND', fallback: 400, max: 1_000 },
};

export function configuredRate(channel: RateLimitedChannel): number {
  const { env, fallback, max } = DEFAULTS[channel];
  const value = Number(process.env[env]);
  return Number.isFinite(value) && value > 0 ? Math.min(value, max) : fallback;
}

/** Espace les appels à intervalle régulier (file d'attente FIFO). */
export class IntervalLimiter {
  private nextSlot = 0;

  constructor(
    private readonly ratePerSecond: () => number,
    private readonly now: () => number = () => Date.now(),
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  /** Réserve le prochain créneau et attend son heure. Renvoie l'attente en ms. */
  async acquire(): Promise<number> {
    const interval = 1000 / Math.max(1, this.ratePerSecond());
    const current = this.now();
    const slot = Math.max(current, this.nextSlot);
    this.nextSlot = slot + interval;
    const wait = slot - current;
    if (wait > 0) await this.sleep(wait);
    return wait;
  }
}

const limiters: Record<RateLimitedChannel, IntervalLimiter> = {
  SMS: new IntervalLimiter(() => configuredRate('SMS')),
  EMAIL: new IntervalLimiter(() => configuredRate('EMAIL')),
};

export function acquireDeliverySlot(channel: RateLimitedChannel) {
  return limiters[channel].acquire();
}
