import {
  buildOfflineChallenge,
  isOfflineSignatureValid,
  isWithinOfflineWindow,
  offlineDisplayKey,
  OFFLINE_CHALLENGE_WINDOW_MS,
  offlineEventFields,
  OFFLINE_EVENT_MAX_AGE_MS,
  parseOfflineChallenge,
} from './presence-offline';

const SECRET = 'x'.repeat(40);
const DISPLAY = '11111111-2222-3333-4444-555555555555';
const TOKEN = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const NONCE = 'AbCdEfGhIjKlMnOpQrSt';

describe('QR de présence fabriqués hors ligne', () => {
  const key = offlineDisplayKey(DISPLAY, TOKEN, SECRET)!;

  it('accepte un QR signé avec la clé de l’écran', () => {
    const challenge = buildOfflineChallenge(key, DISPLAY, Date.now(), NONCE);
    const parsed = parseOfflineChallenge(challenge)!;
    expect(parsed.displayRef).toBe(DISPLAY);
    expect(isOfflineSignatureValid(key, parsed)).toBe(true);
  });

  it('refuse un QR après régénération de la borne (nouveau jeton)', () => {
    const challenge = buildOfflineChallenge(key, DISPLAY, Date.now(), NONCE);
    const otherKey = offlineDisplayKey(DISPLAY, 'ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee', SECRET)!;
    expect(isOfflineSignatureValid(otherKey, parseOfflineChallenge(challenge)!)).toBe(false);
  });

  it('refuse un QR modifié (heure ou écran changés)', () => {
    const challenge = buildOfflineChallenge(key, DISPLAY, Date.now(), NONCE);
    const parts = challenge.split('.');
    parts[2] = (Date.now() + 1000).toString(36);
    expect(isOfflineSignatureValid(key, parseOfflineChallenge(parts.join('.'))!)).toBe(false);
  });

  it('accepte les écrans de l’ancien format et refuse les formats inconnus', () => {
    const legacyRef = `legacy:${DISPLAY}`;
    const legacyKey = offlineDisplayKey(legacyRef, TOKEN, SECRET)!;
    expect(parseOfflineChallenge(buildOfflineChallenge(legacyKey, legacyRef, Date.now(), NONCE))).not.toBeNull();
    expect(parseOfflineChallenge('o1.abc.1.2.3')).toBeNull();
    expect(parseOfflineChallenge(`o2.${DISPLAY}.1.${NONCE}.${'a'.repeat(43)}`)).toBeNull();
    expect(parseOfflineChallenge(42)).toBeNull();
  });

  it('limite la validité à une fenêtre courte', () => {
    const now = Date.now();
    expect(isWithinOfflineWindow(now - OFFLINE_CHALLENGE_WINDOW_MS + 1000, now)).toBe(true);
    expect(isWithinOfflineWindow(now - OFFLINE_CHALLENGE_WINDOW_MS - 1000, now)).toBe(false);
    expect(isWithinOfflineWindow(now + OFFLINE_CHALLENGE_WINDOW_MS + 1000, now)).toBe(false);
  });

  it('ne donne aucune clé sans secret serveur', () => {
    expect(offlineDisplayKey(DISPLAY, TOKEN, null)).toBeNull();
  });
});

describe('Pointages transmis après une coupure', () => {
  const now = new Date('2026-12-09T15:00:00Z');

  it('garde l’heure réelle du pointage', () => {
    const fields = offlineEventFields(
      { clientEventId: 'evt_1234567890abcdef', occurredAt: '2026-12-09T14:10:00Z', recordedOffline: true },
      now,
    );
    expect(fields.occurredAt.toISOString()).toBe('2026-12-09T14:10:00.000Z');
    expect(fields.recordedOffline).toBe(true);
  });

  it('borne une heure de borne déréglée', () => {
    const future = offlineEventFields({ clientEventId: 'evt_1234567890abcdef', occurredAt: '2027-01-01T00:00:00Z' }, now);
    expect(future.occurredAt.getTime()).toBe(now.getTime());
    const old = offlineEventFields({ clientEventId: 'evt_1234567890abcdef', occurredAt: '2020-01-01T00:00:00Z' }, now);
    expect(old.occurredAt.getTime()).toBe(now.getTime() - OFFLINE_EVENT_MAX_AGE_MS);
  });

  it('ignore un identifiant mal formé (pointage normal)', () => {
    const fields = offlineEventFields({ clientEventId: 'court', occurredAt: '2026-12-09T14:10:00Z' }, now);
    expect(fields.clientEventId).toBeNull();
    expect(fields.occurredAt).toBe(now);
  });
});
