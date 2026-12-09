import { kioskPinSealPublicKey, openSealedPin, sealPinForTest } from './kiosk-pin-seal';

const SECRET = 's'.repeat(40);
const EVENT = 'evt_1234567890abcdef';

describe('NIP scellé sur la borne hors ligne', () => {
  const publicKey = kioskPinSealPublicKey(SECRET)!;

  it('seul le serveur ouvre le NIP', () => {
    const sealed = sealPinForTest('482913', EVENT, publicKey);
    expect(JSON.stringify(sealed)).not.toContain('482913');
    expect(openSealedPin(sealed, EVENT, SECRET)).toBe('482913');
  });

  it('refuse une enveloppe recollée sur un autre pointage', () => {
    const sealed = sealPinForTest('482913', EVENT, publicKey);
    expect(openSealedPin(sealed, 'evt_autre_pointage_123', SECRET)).toBeNull();
  });

  it('refuse une enveloppe altérée ou un autre secret serveur', () => {
    const sealed = sealPinForTest('482913', EVENT, publicKey);
    const altered = { ...sealed, c: sealed.c.slice(0, -2) + (sealed.c.endsWith('A') ? 'BB' : 'AA') };
    expect(openSealedPin(altered, EVENT, SECRET)).toBeNull();
    expect(openSealedPin(sealed, EVENT, 't'.repeat(40))).toBeNull();
    expect(openSealedPin({ v: 2 }, EVENT, SECRET)).toBeNull();
    expect(openSealedPin(null, EVENT, SECRET)).toBeNull();
  });

  it('ne publie aucune clé sans secret serveur', () => {
    expect(kioskPinSealPublicKey(null)).toBeNull();
  });
});
