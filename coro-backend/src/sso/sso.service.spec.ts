import {
  SsoLoginError,
  emailDomain,
  validateIdTokenClaims,
} from './sso.service';

const token = (claims: Record<string, unknown>) =>
  [
    'eyJhbGciOiJSUzI1NiJ9',
    Buffer.from(JSON.stringify(claims)).toString('base64url'),
    'sig',
  ].join('.');
const now = 1_800_000_000;
const good = {
  iss: 'https://garda.okta.com/oauth2/default',
  aud: 'client-1',
  exp: now + 300,
  iat: now,
  nonce: 'n1',
  sub: 'u',
  email: 'a@garda.com',
};
const expected = { issuer: good.iss, clientId: 'client-1', nonce: 'n1' };
const code = (claims: Record<string, unknown>) => {
  try {
    validateIdTokenClaims(token(claims), expected, now);
    return 'ok';
  } catch (error) {
    return error instanceof SsoLoginError ? error.code : 'other';
  }
};

describe('Connexion unique — contrôle du jeton d’identité', () => {
  it('accepte un jeton conforme', () => expect(code(good)).toBe('ok'));
  it('refuse un autre émetteur', () =>
    expect(code({ ...good, iss: 'https://evil.example' })).toBe(
      'issuer_mismatch',
    ));
  it('refuse une autre audience', () =>
    expect(code({ ...good, aud: 'other' })).toBe('audience_mismatch'));
  it('exige azp quand il y a plusieurs audiences', () => {
    expect(code({ ...good, aud: ['client-1', 'x'] })).toBe('audience_mismatch');
    expect(code({ ...good, aud: ['client-1', 'x'], azp: 'client-1' })).toBe(
      'ok',
    );
  });
  it('refuse un jeton expiré', () =>
    expect(code({ ...good, exp: now - 120 })).toBe('token_expired'));
  it('refuse un nonce rejoué', () =>
    expect(code({ ...good, nonce: 'n2' })).toBe('nonce_mismatch'));
  it('refuse un jeton malformé', () => {
    expect(() => validateIdTokenClaims('abc', expected, now)).toThrow(
      SsoLoginError,
    );
  });
  it('lit le domaine d’un courriel', () => {
    expect(emailDomain(' Prenom.Nom@GARDA.com ')).toBe('garda.com');
    expect(emailDomain('pas-un-courriel')).toBeNull();
  });
});
