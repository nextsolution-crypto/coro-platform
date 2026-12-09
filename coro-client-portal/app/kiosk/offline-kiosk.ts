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
const ROSTER_PREFIX = 'coro_kiosk_roster_v1:';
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
  kind: 'CHECKIN' | 'CHECKOUT' | 'EMPLOYEE';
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
  clientEventId: string = randomId(),
): QueuedEvent {
  const event: QueuedEvent = {
    clientEventId,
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
      const path =
        event.kind === 'CHECKIN' ? 'checkin' : event.kind === 'CHECKOUT' ? 'checkout' : 'kiosk/offline-presence';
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

// ── Panne totale : liste des employés et NIP scellé ────────────────────────

export type RosterEntry = { ref: string; label: string; floor: string | null };
export type OfflineRoster = { generatedAt: string; sealKey: string | null; employees: RosterEntry[] };

/** Rafraîchit la liste gardée par la borne (prénom, initiale, étage). */
export async function refreshRoster(apiUrl: string, kioskToken: string): Promise<OfflineRoster | null> {
  try {
    const response = await fetch(`${apiUrl}/occupancy/kiosk/${encodeURIComponent(kioskToken)}/offline-roster`, {
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const roster = (await response.json()) as OfflineRoster;
    if (!Array.isArray(roster?.employees)) return null;
    writeJson(ROSTER_PREFIX + kioskToken, roster);
    return roster;
  } catch {
    return null;
  }
}

export function cachedRoster(kioskToken: string): OfflineRoster | null {
  const roster = readJson<OfflineRoster | null>(ROSTER_PREFIX + kioskToken, null);
  return roster && Array.isArray(roster.employees) ? roster : null;
}

export function searchRoster(roster: OfflineRoster | null, query: string): RosterEntry[] {
  const normalize = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const q = normalize(query.trim());
  if (!roster || q.length < 2) return [];
  return roster.employees.filter((e) => normalize(e.label).includes(q)).slice(0, 8);
}

export type SealedPin = { v: 1; e: string; i: string; c: string };

/**
 * Scelle le NIP pour le serveur seul (ECDH P-256 + AES-256-GCM). Le NIP en
 * clair n'est jamais écrit sur la borne ; l'enveloppe est liée au pointage.
 */
export async function sealPin(pin: string, boundTo: string, sealKey: string): Promise<SealedPin> {
  const encoder = new TextEncoder();
  const serverKey = await crypto.subtle.importKey(
    'raw',
    fromBase64Url(sealKey) as BufferSource,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: serverKey }, ephemeral.privateKey, 256),
  );
  const label = encoder.encode('kiosk-pin-seal:v1');
  const material = new Uint8Array(label.length + shared.length);
  material.set(label, 0);
  material.set(shared, label.length);
  const aes = await crypto.subtle.importKey(
    'raw',
    await crypto.subtle.digest('SHA-256', material),
    'AES-GCM',
    false,
    ['encrypt'],
  );
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(boundTo) },
    aes,
    encoder.encode(pin),
  );
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));
  return { v: 1, e: toBase64Url(publicRaw), i: toBase64Url(iv), c: toBase64Url(new Uint8Array(cipher)) };
}

/** Pointage employé pris sans réseau : seul le NIP scellé est gardé. */
export async function enqueueEmployeePresence(
  kioskToken: string,
  roster: OfflineRoster,
  employeeRef: string,
  action: 'CHECK_IN' | 'CHECK_OUT',
  pin: string,
): Promise<QueuedEvent> {
  if (!roster.sealKey) throw new Error('Clé de la borne absente');
  const clientEventId = randomId();
  const sealedPin = await sealPin(pin, clientEventId, roster.sealKey);
  return enqueueEvent(kioskToken, 'EMPLOYEE', { employeeRef, action, sealedPin }, clientEventId);
}

