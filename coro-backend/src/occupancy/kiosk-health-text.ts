// Textes et règles du suivi des bornes Sentinelle (fonctions pures, testées).

export const KIOSK_EVENT_TYPES = [
  'STARTED',
  'NETWORK_LOST',
  'NETWORK_RESTORED',
  'POWER_UNPLUGGED',
  'POWER_PLUGGED',
  'BATTERY_LOW',
  'QUEUE_FLUSHED',
  'PAGE_HIDDEN',
] as const;
export type KioskEventType = (typeof KIOSK_EVENT_TYPES)[number];

/** Événements déduits par le serveur. */
export const SERVER_EVENT_TYPES = ['SILENT', 'RECOVERED', 'UNPLUGGED_ALERT', 'BATTERY_ALERT'] as const;

export const KIOSK_EVENT_LABELS: Record<string, string> = {
  STARTED: 'Démarrage de la borne',
  NETWORK_LOST: 'Réseau perdu',
  NETWORK_RESTORED: 'Réseau retrouvé',
  POWER_UNPLUGGED: 'Tablette débranchée',
  POWER_PLUGGED: 'Tablette rebranchée',
  BATTERY_LOW: 'Batterie faible',
  QUEUE_FLUSHED: 'Pointages en attente envoyés',
  PAGE_HIDDEN: 'Page de la borne fermée ou masquée',
  SILENT: 'Borne silencieuse (alerte envoyée)',
  RECOVERED: 'Borne rétablie',
  UNPLUGGED_ALERT: 'Alerte : tablette débranchée',
  BATTERY_ALERT: 'Alerte : batterie faible',
};

export function kioskOfflineMinutes(): number {
  const value = Number(process.env.SENTINELLE_KIOSK_OFFLINE_MINUTES);
  return Number.isInteger(value) && value >= 2 && value <= 1440 ? value : 10;
}

export const UNPLUGGED_ALERT_AFTER_MS = 5 * 60_000;
export const LOW_BATTERY_PERCENT = 20;
export const LOW_BATTERY_REARM_PERCENT = 30;
export const RECOVERY_SETTLE_MS = 60_000;
export const KIOSK_EVENT_RETENTION_MS = 90 * 24 * 60 * 60_000;

export const clock = (date: Date | string | null | undefined) =>
  date
    ? new Date(date).toLocaleTimeString('fr-CA', {
        timeZone: 'America/Toronto',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

export const minutesBetween = (from: Date, to: Date) =>
  Math.max(1, Math.round((to.getTime() - from.getTime()) / 60_000));

/** « 12 min », « 3 h 05 », « 4 j 19 h » — durée lisible d'une coupure. */
export function formatDuration(minutes: number, lang: 'fr' | 'en' = 'fr'): string {
  const total = Math.max(1, Math.round(minutes));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const mins = total % 60;
  if (days > 0) return lang === 'fr' ? `${days} j ${hours} h` : `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${String(mins).padStart(2, '0')}`;
  return `${mins} min`;
}

/** Heure seule le jour même, date et heure sinon. */
export const moment = (date: Date, reference: Date) => {
  const sameDay =
    new Date(date).toLocaleDateString('fr-CA', { timeZone: 'America/Toronto' }) ===
    new Date(reference).toLocaleDateString('fr-CA', { timeZone: 'America/Toronto' });
  return sameDay
    ? clock(date)
    : new Date(date).toLocaleString('fr-CA', {
        timeZone: 'America/Toronto',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
};

type JournalEvent = { type: string; occurredAt: Date; details?: any };

/**
 * Explique une coupure signalée à partir du journal de la borne : éteinte
 * (redémarrage noté), réseau coupé (perte et retour notés), ou rien de noté.
 */
export function describeOutage(events: JournalEvent[], offlineSince: Date, backAt: Date) {
  const after = (e: JournalEvent, margin = 0) => e.occurredAt.getTime() >= offlineSince.getTime() - margin;
  const sorted = [...events].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const started = sorted.find((e) => e.type === 'STARTED' && after(e));
  const unplugged = sorted.find((e) => e.type === 'POWER_UNPLUGGED' && after(e, 60 * 60_000));
  const lost = sorted.find((e) => e.type === 'NETWORK_LOST' && after(e, 2 * 60_000));
  const restored = [...sorted].reverse().find((e) => e.type === 'NETWORK_RESTORED' && after(e));
  const flushed = sorted.filter((e) => e.type === 'QUEUE_FLUSHED' && after(e));
  const sent = flushed.reduce((sum, e) => sum + (Number(e.details?.count) || 0), 0);
  const total = minutesBetween(offlineSince, backAt);

  const fr: string[] = [];
  const en: string[] = [];
  if (started) {
    fr.push(
      `La borne a redémarré à ${clock(started.occurredAt)} : elle a été éteinte, a manqué de batterie ou sa page a été relancée.`,
    );
    en.push(
      `The kiosk restarted at ${clock(started.occurredAt)}: it was switched off, ran out of battery or its page was reloaded.`,
    );
    if (unplugged) {
      fr.push(`La tablette avait été débranchée à ${clock(unplugged.occurredAt)}.`);
      en.push(`The tablet had been unplugged at ${clock(unplugged.occurredAt)}.`);
    }
  }
  if (lost) {
    const end = restored?.occurredAt ?? backAt;
    fr.push(`Le réseau de la borne était coupé de ${clock(lost.occurredAt)} à ${clock(end)}.`);
    en.push(`The kiosk network was down from ${clock(lost.occurredAt)} to ${clock(end)}.`);
  }
  if (!started && !lost) {
    fr.push(
      'La borne n’a rien noté pendant la coupure : elle était probablement éteinte, déchargée, ou la page de la borne était fermée. Un problème de réseau du bâtiment est aussi possible.',
    );
    en.push(
      'The kiosk recorded nothing during the outage: it was probably off, out of battery, or the kiosk page was closed. A building network problem is also possible.',
    );
  }
  if (sent > 0) {
    fr.push(`${sent} pointage(s) gardé(s) sur la borne ont été transmis au retour du réseau.`);
    en.push(`${sent} check-in(s) kept on the kiosk were sent when the network returned.`);
  }
  const cause = started ? 'RESTARTED' : lost ? 'NETWORK' : 'UNKNOWN';
  return { cause, minutes: total, fr: fr.join(' '), en: en.join(' ') };
}

/** Valide un événement envoyé par la borne ; renvoie null s'il est rejeté. */
export function sanitizeKioskEvent(raw: any, now: Date) {
  if (!raw || typeof raw !== 'object') return null;
  if (!KIOSK_EVENT_TYPES.includes(raw.type)) return null;
  if (typeof raw.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(raw.id)) return null;
  const at = new Date(raw.at);
  if (Number.isNaN(at.getTime())) return null;
  const min = now.getTime() - 30 * 24 * 60 * 60_000;
  const occurredAt = new Date(Math.min(Math.max(at.getTime(), min), now.getTime()));
  const details: Record<string, number | string> = {};
  const d = raw.details && typeof raw.details === 'object' ? raw.details : {};
  for (const key of ['durationMs', 'count', 'level']) {
    const value = Number(d[key]);
    if (Number.isFinite(value) && value >= 0 && value < 1e10) details[key] = Math.round(value);
  }
  if (typeof d.since === 'string' && !Number.isNaN(new Date(d.since).getTime())) {
    details.since = new Date(d.since).toISOString();
  }
  return { clientEventId: raw.id, type: raw.type as KioskEventType, occurredAt, details };
}
