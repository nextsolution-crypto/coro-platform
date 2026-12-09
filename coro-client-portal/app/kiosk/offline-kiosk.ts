// Mode dégradé de la borne Sentinelle (décision du 8 déc. 2026).
//
// 1. QR de présence : en ligne, la borne garde la clé de son écran. Si le
//    réseau du bâtiment tombe, elle signe elle-même ses QR ; le téléphone de
//    l'employé (données cellulaires) les présente au serveur, qui vérifie.
// 2. Pointages visiteurs et entrepreneurs : pris hors ligne avec leur heure
//    réelle et un identifiant unique, puis renvoyés au retour du réseau sans
//    jamais créer de doublon.

const MATERIAL_PREFIX = 'coro_presence_offline_v1:';
const QUEUE_PREFIX = 'coro_kiosk_queue_v1:';
const BUILDING_PREFIX = 'coro_kiosk_building_v1:';
/** Au-delà, un pointage en attente est abandonné (le serveur refuserait son heure). */
const QUEUE_MAX_AGE_MS = 72 * 60 * 60_000;

export type OfflineMaterial = {
  displayRef: string;
  key: string;
  /** Écart serveur − borne au dernier contact, en millisecondes. */
  clockOffsetMs: number;
  savedAt: number;
};

export type QueuedEvent = {
  clientEventId: string;
  kind: 'CHECKIN' | 'CHECKOUT';
  occurredAt: string;
  body: Record<string, unknown>;
  attempts: number;
};

const storage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = storage()?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeJson = (key: string, value: unknown) => {
  try {
    storage()?.setItem(key, JSON.stringify(value));
  } catch {
    // Stockage plein ou interdit : le mode dégradé reste partiel.
  }
};

export function randomId(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

// ── Bâtiment de la borne (relance hors ligne) ───────────────────────────────

export function rememberBuilding(kioskToken: string, buildingId: string) {
  writeJson(BUILDING_PREFIX + kioskToken, buildingId);
}

export function cachedBuilding(kioskToken: string): string | null {
  return readJson<string | null>(BUILDING_PREFIX + kioskToken, null);
}

// ── QR de présence signés par la borne ──────────────────────────────────────

export function saveOfflineMaterial(
  kioskToken: string,
  offline: { displayRef: string; key: string } | null | undefined,
  serverTime: string | undefined,
) {
  if (!offline?.displayRef || !offline?.key) return;
  const server = serverTime ? new Date(serverTime).getTime() : NaN;
  writeJson(MATERIAL_PREFIX + kioskToken, {
    displayRef: offline.displayRef,
    key: offline.key,
    clockOffsetMs: Number.isFinite(server) ? server - Date.now() : 0,
    savedAt: Date.now(),
  } satisfies OfflineMaterial);
}

export function loadOfflineMaterial(kioskToken: string): OfflineMaterial | null {
  const material = readJson<OfflineMaterial | null>(MATERIAL_PREFIX + kioskToken, null);
  return material?.displayRef && material?.key ? material : null;
}

export async function makeOfflineChallenge(material: OfflineMaterial): Promise<string> {
  const timestamp = (Date.now() + material.clockOffsetMs).toString(36);
  const nonce = randomId();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    fromBase64Url(material.key) as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    new TextEncoder().encode(`${timestamp}.${nonce}`),
  );
  return ['o1', material.displayRef, timestamp, nonce, toBase64Url(new Uint8Array(signature))].join('.');
}

export function offlinePresenceUrl(origin: string, challenge: string): string {
  return `${origin}/presence/offline?c=${encodeURIComponent(challenge)}`;
}

// ── File d'attente des pointages ────────────────────────────────────────────

export function queuedEvents(kioskToken: string): QueuedEvent[] {
  const events = readJson<QueuedEvent[]>(QUEUE_PREFIX + kioskToken, []);
  return Array.isArray(events) ? events : [];
}

export function enqueueEvent(
  kioskToken: string,
  kind: QueuedEvent['kind'],
  body: Record<string, unknown>,
): QueuedEvent {
  const event: QueuedEvent = {
    clientEventId: randomId(),
    kind,
    occurredAt: new Date().toISOString(),
    body,
    attempts: 0,
  };
  writeJson(QUEUE_PREFIX + kioskToken, [...queuedEvents(kioskToken), event]);
  return event;
}

/** Une erreur réseau (et non un refus du serveur) : le pointage doit attendre. */
export function isNetworkFailure(error: unknown): boolean {
  return error instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

let flushing = false;

/**
 * Renvoie les pointages en attente, dans l'ordre. S'arrête à la première
 * erreur réseau ; un refus définitif du serveur (4xx) retire le pointage.
 */
export async function flushQueue(apiUrl: string, kioskToken: string): Promise<number> {
  if (flushing) return queuedEvents(kioskToken).length;
  flushing = true;
  try {
    let pending = queuedEvents(kioskToken).filter(
      (event) => Date.now() - new Date(event.occurredAt).getTime() < QUEUE_MAX_AGE_MS,
    );
    while (pending.length) {
      const [event, ...rest] = pending;
      const path = event.kind === 'CHECKIN' ? 'checkin' : 'checkout';
      let response: Response;
      try {
        response = await fetch(`${apiUrl}/occupancy/${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...event.body,
            kioskToken,
            clientEventId: event.clientEventId,
            occurredAt: event.occurredAt,
            recordedOffline: true,
          }),
        });
      } catch {
        break;
      }
      if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 429)) {
        pending = rest;
        writeJson(QUEUE_PREFIX + kioskToken, pending);
        continue;
      }
      event.attempts += 1;
      writeJson(QUEUE_PREFIX + kioskToken, pending);
      break;
    }
    writeJson(QUEUE_PREFIX + kioskToken, pending);
    return pending.length;
  } finally {
    flushing = false;
  }
}
