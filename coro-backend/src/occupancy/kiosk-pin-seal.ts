import { createCipheriv, createDecipheriv, createECDH, createHash, createHmac, randomBytes } from 'node:crypto';
import { pinHmacKey } from './sentinelle-pin';

// NIP tapé sur la borne pendant une panne totale (mode dégradé Sentinelle).
//
// Le pointage attend sur la borne jusqu'au retour du réseau. Pour que le NIP
// n'y soit jamais lisible, même si la borne est volée, il est scellé dès la
// saisie : échange de clés ECDH P-256 avec une clé publique du serveur, puis
// AES-256-GCM. Seul le serveur, qui détient la clé privée (dérivée de
// SENTINELLE_PIN_HMAC_KEY), peut l'ouvrir. L'identifiant du pointage est lié
// au chiffrement : une enveloppe ne peut pas être recollée sur un autre.

const CURVE = 'prime256v1';

let cached: { secret: string; ecdh: ReturnType<typeof createECDH> } | null = null;

function serverEcdh(secret: string | null = pinHmacKey()) {
  if (!secret) return null;
  if (cached?.secret === secret) return cached.ecdh;
  for (let counter = 0; counter < 8; counter++) {
    const scalar = createHmac('sha256', secret).update(`kiosk-pin-seal:v1:${counter}`).digest();
    try {
      const ecdh = createECDH(CURVE);
      ecdh.setPrivateKey(scalar);
      cached = { secret, ecdh };
      return ecdh;
    } catch {
      // Scalaire hors de l'ordre de la courbe (probabilité négligeable) : suivant.
    }
  }
  return null;
}

/** Clé publique brute (65 octets) en base64url, donnée à la borne. */
export function kioskPinSealPublicKey(secret?: string | null): string | null {
  const ecdh = serverEcdh(secret === undefined ? pinHmacKey() : secret);
  return ecdh ? ecdh.getPublicKey().toString('base64url') : null;
}

export type SealedPin = { v: 1; e: string; i: string; c: string };

const aesKey = (shared: Buffer) =>
  createHash('sha256').update(Buffer.concat([Buffer.from('kiosk-pin-seal:v1'), shared])).digest();

export function isSealedPin(value: unknown): value is SealedPin {
  const v = value as SealedPin;
  return (
    !!v &&
    v.v === 1 &&
    typeof v.e === 'string' &&
    typeof v.i === 'string' &&
    typeof v.c === 'string' &&
    v.e.length <= 120 &&
    v.i.length <= 40 &&
    v.c.length <= 120
  );
}

/** Ouvre un NIP scellé. Renvoie null si l'enveloppe est invalide ou altérée. */
export function openSealedPin(
  sealed: unknown,
  boundTo: string,
  secret?: string | null,
): string | null {
  if (!isSealedPin(sealed)) return null;
  const ecdh = serverEcdh(secret === undefined ? pinHmacKey() : secret);
  if (!ecdh) return null;
  try {
    const shared = ecdh.computeSecret(Buffer.from(sealed.e, 'base64url'));
    const iv = Buffer.from(sealed.i, 'base64url');
    const data = Buffer.from(sealed.c, 'base64url');
    if (iv.length !== 12 || data.length < 17) return null;
    const decipher = createDecipheriv('aes-256-gcm', aesKey(shared), iv);
    decipher.setAAD(Buffer.from(boundTo));
    decipher.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
}

/** Équivalent serveur du scellement fait par la borne (tests). */
export function sealPinForTest(pin: string, boundTo: string, publicKey: string): SealedPin {
  const ephemeral = createECDH(CURVE);
  ephemeral.generateKeys();
  const shared = ephemeral.computeSecret(Buffer.from(publicKey, 'base64url'));
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', aesKey(shared), iv);
  cipher.setAAD(Buffer.from(boundTo));
  const body = Buffer.concat([cipher.update(pin, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return {
    v: 1,
    e: ephemeral.getPublicKey().toString('base64url'),
    i: iv.toString('base64url'),
    c: body.toString('base64url'),
  };
}
