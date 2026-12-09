import { createHmac, timingSafeEqual } from 'node:crypto';
import { pinHmacKey } from './sentinelle-pin';

// QR de présence fabriqués par la borne quand son réseau est coupé
// (mode dégradé Sentinelle, décision du 8 déc. 2026).
//
// En ligne, la borne reçoit une clé propre à son écran. Hors ligne, elle
// signe elle-même ses QR avec cette clé ; le téléphone de l'employé (données
// cellulaires) les présente au serveur, qui recalcule la signature.
//
// - La clé dérive du secret serveur et du jeton public de l'écran :
//   régénérer la borne change le jeton, donc annule la clé.
// - Le QR ne contient jamais le jeton de la borne, seulement la référence
//   de l'écran.
// - Chaque QR ne sert qu'une fois (empreinte unique en base) et n'est
//   accepté que dans une fenêtre de temps courte.

export const OFFLINE_CHALLENGE_PREFIX = 'o1';
/** Écart toléré entre l'heure de la borne (corrigée) et celle du serveur. */
export const OFFLINE_CHALLENGE_WINDOW_MS = 5 * 60_000;

export function offlineDisplayKey(
  displayRef: string,
  publicToken: string,
  secret: string | null = pinHmacKey(),
): string | null {
  if (!secret) return null;
  return createHmac('sha256', secret)
    .update(`presence-offline:v1:${displayRef}:${publicToken}`)
    .digest('base64url');
}

export function offlineSignature(key: string, timestamp: string, nonce: string): string {
  return createHmac('sha256', Buffer.from(key, 'base64url'))
    .update(`${timestamp}.${nonce}`)
    .digest('base64url');
}

export function buildOfflineChallenge(
  key: string,
  displayRef: string,
  at: number,
  nonce: string,
): string {
  const timestamp = at.toString(36);
  return [
    OFFLINE_CHALLENGE_PREFIX,
    displayRef,
    timestamp,
    nonce,
    offlineSignature(key, timestamp, nonce),
  ].join('.');
}

export type ParsedOfflineChallenge = {
  displayRef: string;
  timestamp: string;
  issuedAt: number;
  nonce: string;
  signature: string;
};

export function parseOfflineChallenge(value: unknown): ParsedOfflineChallenge | null {
  if (typeof value !== 'string' || value.length > 300) return null;
  const parts = value.split('.');
  if (parts.length !== 5 || parts[0] !== OFFLINE_CHALLENGE_PREFIX) return null;
  const [, displayRef, timestamp, nonce, signature] = parts;
  if (!/^(legacy:)?[0-9a-f-]{36}$/.test(displayRef)) return null;
  if (!/^[0-9a-z]{1,12}$/.test(timestamp)) return null;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(nonce)) return null;
  if (!/^[A-Za-z0-9_-]{43}$/.test(signature)) return null;
  const issuedAt = parseInt(timestamp, 36);
  if (!Number.isFinite(issuedAt)) return null;
  return { displayRef, timestamp, issuedAt, nonce, signature };
}

export function isOfflineSignatureValid(key: string, parsed: ParsedOfflineChallenge): boolean {
  const expected = Buffer.from(offlineSignature(key, parsed.timestamp, parsed.nonce));
  const received = Buffer.from(parsed.signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function isWithinOfflineWindow(issuedAt: number, now: number): boolean {
  return Math.abs(now - issuedAt) <= OFFLINE_CHALLENGE_WINDOW_MS;
}

/** Pointage transmis par la borne après une coupure réseau (mode dégradé). */
export const OFFLINE_EVENT_MAX_AGE_MS = 72 * 60 * 60_000;
const OFFLINE_EVENT_FUTURE_TOLERANCE_MS = 5 * 60_000;

export function offlineEventFields(body: any, now: Date) {
  const clientEventId =
    typeof body?.clientEventId === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(body.clientEventId)
      ? body.clientEventId
      : null;
  if (!clientEventId) return { clientEventId: null, recordedOffline: false, occurredAt: now };
  const parsed = typeof body?.occurredAt === 'string' ? new Date(body.occurredAt) : null;
  const time = parsed && !Number.isNaN(parsed.getTime()) ? parsed.getTime() : now.getTime();
  // Horloge de borne déréglée : on borne l'heure entre il y a 72 h et maintenant.
  const bounded = Math.min(
    Math.max(time, now.getTime() - OFFLINE_EVENT_MAX_AGE_MS),
    now.getTime() + OFFLINE_EVENT_FUTURE_TOLERANCE_MS,
  );
  return {
    clientEventId,
    recordedOffline: body?.recordedOffline === true,
    occurredAt: new Date(Math.min(bounded, now.getTime())),
  };
}
