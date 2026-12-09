import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import { AdminAuditService } from '../src/admin-audit/admin-audit.service';
import { AuthService } from '../src/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SsoLoginError, SsoService } from '../src/sso/sso.service';
import { UsersService } from '../src/users/users.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('TEST_DATABASE_URL jetable est obligatoire');
process.env.JWT_SECRET =
  process.env.JWT_SECRET ||
  'sso-oidc-qa-secret-2026-minimum-32-characters-long';
process.env.PLATFORM_MFA_SECRET =
  process.env.PLATFORM_MFA_SECRET ||
  'sso-oidc-qa-mfa-secret-2026-minimum-32-characters';

jest.setTimeout(60000);

describe('Connexion unique OIDC (Okta) par organisation', () => {
  const prisma = new PrismaService({
    datasources: { db: { url: databaseUrl } },
  });
  const jwt = new JwtService({ secret: process.env.JWT_SECRET });
  const users = {
    findByEmail: (email: string) =>
      prisma.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
      }),
  } as unknown as UsersService;
  const auth = new AuthService(users, jwt, prisma);
  const sso = new SsoService(prisma, auth, new AdminAuditService());
  const s = randomUUID().slice(0, 8);
  const domain = `garda-${s}.example`;
  const issuer = `https://okta-${s}.example/oauth2/default`;
  const id = (name: string) => `sso-${name}-${s}`;
  let tokenClaims: Record<string, unknown> = {};
  const fetchMock = jest
    .spyOn(global, 'fetch')
    .mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/.well-known/openid-configuration'))
        return new Response(
          JSON.stringify({
            issuer,
            authorization_endpoint: `${issuer}/v1/authorize`,
            token_endpoint: `${issuer}/v1/token`,
            userinfo_endpoint: `${issuer}/v1/userinfo`,
          }),
          { status: 200 },
        );
      if (url === `${issuer}/v1/token`) {
        const idToken = [
          'eyJhbGciOiJSUzI1NiJ9',
          Buffer.from(JSON.stringify(tokenClaims)).toString('base64url'),
          'sig',
        ].join('.');
        return new Response(
          JSON.stringify({ id_token: idToken, access_token: 'at' }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    });

  const nonceOf = async (state: string) =>
    (await prisma.ssoLoginState.findUniqueOrThrow({ where: { id: state } }))
      .nonce;
  const startState = async (email: string) => {
    const url = new URL(await sso.start(email));
    return { url, state: url.searchParams.get('state')! };
  };

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.organization.createMany({
      data: [
        { id: id('garda'), name: 'Garda QA' },
        { id: id('coro'), name: 'CORO QA' },
      ],
    });
    for (const [userId, email, org, role] of [
      [id('advisor'), `conseiller@${domain}`, 'garda', 'OPERATOR'],
      [id('founder'), `fondateur-${s}@example.invalid`, 'coro', 'SUPER_ADMIN'],
    ] as const) {
      await prisma.user.create({
        data: {
          id: userId,
          email,
          password: 'unused',
          firstName: 'QA',
          lastName: role,
          role,
          organizationId: id(org),
        },
      });
    }
  });

  afterAll(async () => {
    fetchMock.mockRestore();
    await prisma.$disconnect();
  });

  it('chiffre le secret client et ne le renvoie jamais', async () => {
    const saved = await sso.saveConfig(id('garda'), id('founder'), {
      issuer,
      clientId: 'client-garda',
      clientSecret: 'super-secret-okta',
      emailDomains: [domain.toUpperCase()],
      enabled: true,
      reason: 'Pilote GardaWorld',
    });
    expect(saved).not.toHaveProperty('clientSecretCipher', expect.anything());
    const row = await prisma.organizationSsoConfig.findUniqueOrThrow({
      where: { organizationId: id('garda') },
    });
    expect(row.clientSecretCipher).not.toContain('super-secret-okta');
    expect(sso.decryptSecret(row.clientSecretCipher)).toBe('super-secret-okta');
    expect(row.emailDomains).toEqual([domain]);
    expect((await sso.testConfig(id('garda'))).secretReadable).toBe(true);
  });

  it('détecte le domaine et prépare une redirection PKCE', async () => {
    expect(await sso.discover(`Conseiller@${domain}`)).toEqual({
      sso: true,
      provider: 'Okta',
      enforced: false,
    });
    expect(await sso.discover('quelquun@ailleurs.example')).toEqual({
      sso: false,
    });
    const { url } = await startState(`conseiller@${domain}`);
    expect(url.origin + url.pathname).toBe(`${issuer}/v1/authorize`);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(sso.redirectUri());
  });

  it('ouvre une session CORO limitée à la durée SSO, avec un état à usage unique', async () => {
    const { state } = await startState(`conseiller@${domain}`);
    tokenClaims = {
      iss: issuer,
      aud: 'client-garda',
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce: await nonceOf(state),
      sub: 'okta-1',
      email: `CONSEILLER@${domain}`,
      email_verified: true,
    };
    const session = await sso.callback({ code: 'c1', state });
    expect(session.user.id).toBe(id('advisor'));
    const refresh = await prisma.refreshToken.findFirstOrThrow({
      where: { userId: id('advisor') },
      orderBy: { createdAt: 'desc' },
    });
    expect(refresh.absoluteExpiresAt!.getTime()).toBeLessThanOrEqual(
      Date.now() + 12 * 3600_000 + 5000,
    );
    expect(refresh.expiresAt.getTime()).toBe(
      refresh.absoluteExpiresAt!.getTime(),
    );
    // Le renouvellement garde la limite absolue.
    const renewed = await auth.refreshAccessToken(session.refresh_token);
    const next = await prisma.refreshToken.findFirstOrThrow({
      where: { userId: id('advisor'), isRevoked: false },
    });
    expect(renewed.refresh_token).toBeTruthy();
    expect(next.absoluteExpiresAt!.getTime()).toBe(
      refresh.absoluteExpiresAt!.getTime(),
    );
    // L'état ne sert qu'une fois.
    await expect(sso.callback({ code: 'c1', state })).rejects.toMatchObject({
      code: 'state_expired',
    });
  });

  it('refuse un nonce différent et un compte inexistant', async () => {
    let { state } = await startState(`conseiller@${domain}`);
    tokenClaims = {
      iss: issuer,
      aud: 'client-garda',
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce: 'autre',
      email: `conseiller@${domain}`,
    };
    await expect(sso.callback({ code: 'c2', state })).rejects.toMatchObject({
      code: 'nonce_mismatch',
    });
    ({ state } = await startState(`inconnu@${domain}`));
    tokenClaims = {
      iss: issuer,
      aud: 'client-garda',
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce: await nonceOf(state),
      email: `inconnu@${domain}`,
    };
    await expect(sso.callback({ code: 'c3', state })).rejects.toBeInstanceOf(
      SsoLoginError,
    );
  });

  it('impose le SSO : le mot de passe est refusé pour ce domaine', async () => {
    await sso.saveConfig(id('garda'), id('founder'), {
      enforced: true,
      reason: 'Okta obligatoire',
    });
    await expect(
      auth.login(`conseiller@${domain}`, 'peu importe'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(await sso.discover(`conseiller@${domain}`)).toMatchObject({
      enforced: true,
    });
  });

  it('un domaine ne peut appartenir qu’à une organisation', async () => {
    await expect(
      sso.saveConfig(id('coro'), id('founder'), {
        issuer,
        clientId: 'x',
        clientSecret: 'y',
        emailDomains: [domain],
        reason: 'Essai',
      }),
    ).rejects.toThrow('déjà relié');
  });
});
