import type { ThrottlerOptions } from '@nestjs/throttler';

/** Limites globales par adresse IP (et par route), utilisées par AppModule. */
export const GLOBAL_THROTTLERS: ThrottlerOptions[] = [
  {
    name: 'short',
    ttl: 60000, // 1 minute
    limit: 120, // max 120 requêtes par minute par IP
  },
  {
    name: 'long',
    ttl: 3600000, // 1 heure
    limit: 2000, // max 2000 requêtes par heure par IP
  },
  {
    name: 'reset',
    ttl: 900000,
    limit: 100000,
  },
];
