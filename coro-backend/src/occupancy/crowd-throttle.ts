import { Throttle } from '@nestjs/throttler';

/**
 * Limites des routes publiques Sentinelle utilisées par une foule.
 *
 * Dans un bâtiment, les téléphones branchés sur le Wi-Fi de l'entreprise et la
 * borne sortent par la même adresse IP ; les réseaux cellulaires regroupent
 * aussi plusieurs téléphones derrière une adresse. La limite globale
 * (120/min et 2 000/h par adresse) bloquerait l'heure de pointe d'un bâtiment
 * de 1 000 à 2 000 personnes, et surtout les confirmations « en sécurité »
 * pendant une évacuation.
 *
 * Ces routes restent protégées autrement que par l'adresse IP : jetons de
 * borne, de point de rassemblement et liens personnels à forte entropie,
 * transactions de pointage à durée courte et à usage unique, 5 essais de NIP
 * par transaction et verrou de NIP par bâtiment (audit M5-02).
 *
 * Dimensionnement : 3 000 personnes qui pointent ou confirment en quelques
 * minutes, avec plusieurs requêtes chacune.
 */
export const CROWD_LIMITS = {
  short: { ttl: 60_000, limit: 3_000 },
  long: { ttl: 3_600_000, limit: 60_000 },
} as const;

/** Saisie du NIP : borné par transaction (5) et par bâtiment ; plus serré. */
export const CROWD_PIN_LIMITS = {
  short: { ttl: 60_000, limit: 600 },
  long: { ttl: 3_600_000, limit: 12_000 },
} as const;

export const CrowdThrottle = () => Throttle(CROWD_LIMITS);
export const CrowdPinThrottle = () => Throttle(CROWD_PIN_LIMITS);
