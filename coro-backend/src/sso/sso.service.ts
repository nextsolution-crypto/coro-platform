import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { User } from '@prisma/client';
import * as crypto from 'crypto';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { requireJwtSecret } from '../auth/auth-security.config';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Connexion unique OIDC par organisation (Okta pour GardaWorld, déc. 2026).
 *
 * Flux « code d'autorisation » avec PKCE (S256), état et nonce à usage unique
 * (10 min). Le code est échangé directement avec le fournisseur, en TLS, avec le
 * secret client : conformément à OpenID Connect Core §3.1.3.7, la validation TLS
 * du point de jeton tient lieu de vérification de signature du jeton d'identité,
 * dont on contrôle l'émetteur, l'audience, l'expiration et le nonce.
 * Aucun compte n'est créé automatiquement : la personne doit déjà exister, active,
 * dans l'organisation configurée, avec un courriel d'un domaine déclaré.
 */

export type SsoConfigInput = {
  providerLabel?: string;
  issuer?: string;
  clientId?: string;
  clientSecret?: string;
  tokenAuthMethod?: string;
  emailDomains?: string[];
  enabled?: boolean;
  enforced?: boolean;
  sessionHours?: number;
  reason?: string;
};

type Discovery = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
};

export class SsoLoginError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const STATE_TTL_MS = 10 * 60 * 1000;
const DISCOVERY_TTL_MS = 60 * 60 * 1000;
const b64url = (buffer: Buffer) => buffer.toString('base64url');
const sha256 = (value: string) =>
  crypto.createHash('sha256').update(value).digest();

export function normalizeDomain(value: string) {
  return value.trim().toLowerCase().replace(/^@/, '');
}

export function emailDomain(email: string) {
  const parts = String(email || '')
    .trim()
    .toLowerCase()
    .split('@');
  return parts.length === 2 && parts[1] ? parts[1] : null;
}

/** Contrôles du jeton d'identité reçu du point de jeton (§3.1.3.7). */
export function validateIdTokenClaims(
  idToken: string,
  expected: { issuer: string; clientId: string; nonce: string },
  nowSeconds = Math.floor(Date.now() / 1000),
): Record<string, unknown> {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new SsoLoginError('invalid_id_token');
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new SsoLoginError('invalid_id_token');
  }
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== expected.issuer)
    throw new SsoLoginError('issuer_mismatch');
  if (!audiences.includes(expected.clientId))
    throw new SsoLoginError('audience_mismatch');
  if (audiences.length > 1 && claims.azp !== expected.clientId)
    throw new SsoLoginError('audience_mismatch');
  if (typeof claims.exp !== 'number' || claims.exp < nowSeconds - 60)
    throw new SsoLoginError('token_expired');
  if (typeof claims.iat === 'number' && claims.iat > nowSeconds + 300)
    throw new SsoLoginError('token_not_yet_valid');
  if (claims.nonce !== expected.nonce)
    throw new SsoLoginError('nonce_mismatch');
  return claims;
}

@Injectable()
export class SsoService {
  private readonly logger = new Logger(SsoService.name);
  private readonly discoveries = new Map<
    string,
    { at: number; value: Discovery }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly audit: AdminAuditService,
  ) {}

  // ── Adresses ───────────────────────────────────────────────────────────

  redirectUri() {
    const base = (
      process.env.SSO_CALLBACK_BASE_URL || 'https://api.getcoro.io/api'
    ).replace(/\/$/, '');
    return `${base}/auth/sso/callback`;
  }

  appUrl() {
    const configured = (process.env.FRONTEND_URL || '').split(',')[0]?.trim();
    return (configured || 'https://app.getcoro.io').replace(/\/$/, '');
  }

  // ── Chiffrement du secret client ───────────────────────────────────────

  private key() {
    return Buffer.from(
      crypto.hkdfSync(
        'sha256',
        requireJwtSecret(),
        'coro-sso',
        'client-secret-v1',
        32,
      ),
    );
  }

  encryptSecret(secret: string) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key(), iv);
    const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return `v1:${b64url(iv)}:${b64url(cipher.getAuthTag())}:${b64url(body)}`;
  }

  decryptSecret(value: string) {
    const [version, iv, tag, body] = value.split(':');
    if (version !== 'v1' || !iv || !tag || !body)
      throw new Error('SSO_SECRET_UNREADABLE');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      this.key(),
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(body, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  // ── Configuration (super-administrateur) ────────────────────────────────

  async getConfig(organizationId: string) {
    const config = await this.prisma.organizationSsoConfig.findUnique({
      where: { organizationId },
    });
    return {
      redirectUri: this.redirectUri(),
      config: config
        ? {
            ...config,
            clientSecretCipher: undefined,
            hasClientSecret: Boolean(config.clientSecretCipher),
          }
        : null,
    };
  }

  async saveConfig(
    organizationId: string,
    actorUserId: string,
    input: SsoConfigInput,
  ) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, name: true },
    });
    if (!organization) throw new NotFoundException('Organisation introuvable.');
    const current = await this.prisma.organizationSsoConfig.findUnique({
      where: { organizationId },
    });
    const issuer = (input.issuer ?? current?.issuer ?? '')
      .trim()
      .replace(/\/$/, '');
    const clientId = (input.clientId ?? current?.clientId ?? '').trim();
    const domains = [
      ...new Set(
        (input.emailDomains ?? current?.emailDomains ?? [])
          .map(normalizeDomain)
          .filter(Boolean),
      ),
    ];
    let url: URL;
    try {
      url = new URL(issuer);
    } catch {
      throw new BadRequestException(
        'Émetteur invalide (ex. https://votre-domaine.okta.com/oauth2/default).',
      );
    }
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new BadRequestException(
        'L’émetteur doit être une adresse https sans paramètres.',
      );
    if (!clientId) throw new BadRequestException('Identifiant client requis.');
    if (
      !domains.length ||
      domains.some((d) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))
    )
      throw new BadRequestException(
        'Au moins un domaine de courriel valide est requis (ex. garda.com).',
      );
    const sessionHours = Math.round(
      input.sessionHours ?? current?.sessionHours ?? 12,
    );
    if (sessionHours < 1 || sessionHours > 24)
      throw new BadRequestException(
        'Durée de session SSO : entre 1 et 24 heures.',
      );
    const tokenAuthMethod =
      input.tokenAuthMethod ??
      current?.tokenAuthMethod ??
      'client_secret_basic';
    if (
      !['client_secret_basic', 'client_secret_post'].includes(tokenAuthMethod)
    )
      throw new BadRequestException(
        'Méthode d’authentification client inconnue.',
      );
    const secret = input.clientSecret?.trim();
    if (!secret && !current)
      throw new BadRequestException('Secret client requis.');
    const enabled = input.enabled ?? current?.enabled ?? false;
    const enforced = enabled && (input.enforced ?? current?.enforced ?? false);

    // Un domaine ne peut appartenir qu'à une seule organisation.
    const clash = await this.prisma.organizationSsoConfig.findFirst({
      where: {
        organizationId: { not: organizationId },
        emailDomains: { hasSome: domains },
      },
      select: { organization: { select: { name: true } } },
    });
    if (clash)
      throw new ConflictException(
        `Un de ces domaines est déjà relié à ${clash.organization.name}.`,
      );
    if (enabled) await this.discovery(issuer);

    const reason = this.audit.normalizeReason(input.reason, true);
    return this.prisma.$transaction(async (tx) => {
      const data = {
        providerLabel:
          (input.providerLabel ?? current?.providerLabel ?? 'Okta')
            .trim()
            .slice(0, 40) || 'Okta',
        issuer,
        clientId,
        tokenAuthMethod,
        emailDomains: domains,
        enabled,
        enforced,
        sessionHours,
        updatedById: actorUserId,
        ...(secret ? { clientSecretCipher: this.encryptSecret(secret) } : {}),
      };
      const saved = current
        ? await tx.organizationSsoConfig.update({
            where: { organizationId },
            data,
          })
        : await tx.organizationSsoConfig.create({
            data: {
              ...data,
              organizationId,
              clientSecretCipher: this.encryptSecret(secret!),
            },
          });
      await this.audit.record(tx, {
        actorUserId,
        action: 'ORGANIZATION_SSO_CONFIGURED',
        targetType: 'OrganizationSsoConfig',
        targetId: saved.id,
        targetLabel: organization.name,
        organizationId,
        reason,
        beforeData: current
          ? {
              issuer: current.issuer,
              domains: current.emailDomains,
              enabled: current.enabled,
              enforced: current.enforced,
            }
          : {},
        afterData: {
          issuer,
          domains,
          enabled,
          enforced,
          sessionHours,
          secretChanged: Boolean(secret),
        },
      });
      return { ...saved, clientSecretCipher: undefined, hasClientSecret: true };
    });
  }

  /** Vérifie que l'émetteur répond et publie les adresses attendues. */
  async testConfig(organizationId: string) {
    const config = await this.prisma.organizationSsoConfig.findUnique({
      where: { organizationId },
    });
    if (!config) throw new NotFoundException('Aucune configuration SSO.');
    const discovery = await this.discovery(config.issuer, true);
    this.decryptSecret(config.clientSecretCipher);
    return {
      issuer: discovery.issuer,
      authorizationEndpoint: discovery.authorization_endpoint,
      tokenEndpoint: discovery.token_endpoint,
      redirectUri: this.redirectUri(),
      secretReadable: true,
    };
  }

  // ── Connexion ──────────────────────────────────────────────────────────

  async discover(email: string) {
    const domain = emailDomain(email);
    if (!domain) return { sso: false };
    const config = await this.prisma.organizationSsoConfig.findFirst({
      where: { enabled: true, emailDomains: { has: domain } },
      select: { providerLabel: true, enforced: true },
    });
    return config
      ? { sso: true, provider: config.providerLabel, enforced: config.enforced }
      : { sso: false };
  }

  /** Adresse de redirection vers le fournisseur (état, nonce et PKCE enregistrés). */
  async start(email: string) {
    const domain = emailDomain(email);
    const config = domain
      ? await this.prisma.organizationSsoConfig.findFirst({
          where: { enabled: true, emailDomains: { has: domain } },
        })
      : null;
    if (!config) throw new SsoLoginError('not_configured');
    const discovery = await this.discovery(config.issuer);
    await this.prisma.ssoLoginState.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    const state = b64url(crypto.randomBytes(32));
    const nonce = b64url(crypto.randomBytes(32));
    const codeVerifier = b64url(crypto.randomBytes(48));
    await this.prisma.ssoLoginState.create({
      data: {
        id: state,
        organizationId: config.organizationId,
        codeVerifier,
        nonce,
        emailHint: email.trim().toLowerCase().slice(0, 254),
        expiresAt: new Date(Date.now() + STATE_TTL_MS),
      },
    });
    const url = new URL(discovery.authorization_endpoint);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: config.clientId,
      redirect_uri: this.redirectUri(),
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: b64url(sha256(codeVerifier)),
      code_challenge_method: 'S256',
      login_hint: email.trim(),
    }).toString();
    return url.toString();
  }

  /** Retour du fournisseur : renvoie la session CORO à poser en cookies. */
  async callback(params: { code?: string; state?: string; error?: string }) {
    if (params.error) throw new SsoLoginError('provider_refused');
    if (!params.code || !params.state) throw new SsoLoginError('missing_code');
    const claimed = await this.prisma.ssoLoginState.updateMany({
      where: {
        id: params.state,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { consumedAt: new Date() },
    });
    if (claimed.count !== 1) throw new SsoLoginError('state_expired');
    const state = await this.prisma.ssoLoginState.findUniqueOrThrow({
      where: { id: params.state },
    });
    const config = await this.prisma.organizationSsoConfig.findUnique({
      where: { organizationId: state.organizationId },
    });
    if (!config?.enabled) throw new SsoLoginError('not_configured');
    const discovery = await this.discovery(config.issuer);
    const tokens = await this.exchangeCode(
      config,
      discovery,
      params.code,
      state.codeVerifier,
    );
    const claims = validateIdTokenClaims(tokens.id_token, {
      issuer: discovery.issuer,
      clientId: config.clientId,
      nonce: state.nonce,
    });
    let email = typeof claims.email === 'string' ? claims.email : null;
    let verified = claims.email_verified;
    if (!email && discovery.userinfo_endpoint && tokens.access_token) {
      const info = await this.fetchJson(discovery.userinfo_endpoint, {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (info.sub !== claims.sub) throw new SsoLoginError('userinfo_mismatch');
      email = typeof info.email === 'string' ? info.email : null;
      verified = info.email_verified;
    }
    if (!email || verified === false) throw new SsoLoginError('email_missing');
    const normalized = email.trim().toLowerCase();
    if (!config.emailDomains.includes(emailDomain(normalized) ?? ''))
      throw new SsoLoginError('domain_not_allowed');
    const user = await this.prisma.user.findFirst({
      where: {
        email: { equals: normalized, mode: 'insensitive' },
        organizationId: config.organizationId,
        isActive: true,
      },
    });
    if (!user) throw new SsoLoginError('no_account');
    // Les comptes de plateforme gardent le mot de passe et le code CORO.
    if (user.role === 'SUPER_ADMIN')
      throw new SsoLoginError('platform_account');
    await this.prisma.ssoLoginState
      .delete({ where: { id: state.id } })
      .catch(() => undefined);
    this.logger.log(
      `Connexion SSO réussie (organisation ${config.organizationId}).`,
    );
    return this.auth.issueSsoSession(user as User, config.sessionHours);
  }

  // ── Fournisseur ────────────────────────────────────────────────────────

  private async discovery(issuer: string, fresh = false): Promise<Discovery> {
    const cached = this.discoveries.get(issuer);
    if (!fresh && cached && Date.now() - cached.at < DISCOVERY_TTL_MS)
      return cached.value;
    let document: Record<string, unknown>;
    try {
      document = await this.fetchJson(
        `${issuer}/.well-known/openid-configuration`,
      );
    } catch {
      throw new BadRequestException(
        'L’émetteur ne répond pas : vérifiez l’adresse (ex. https://votre-domaine.okta.com/oauth2/default).',
      );
    }
    const value = document as unknown as Discovery;
    if (
      value.issuer !== issuer ||
      typeof value.authorization_endpoint !== 'string' ||
      typeof value.token_endpoint !== 'string' ||
      !value.authorization_endpoint.startsWith('https://') ||
      !value.token_endpoint.startsWith('https://')
    )
      throw new BadRequestException(
        'Document de découverte OIDC invalide pour cet émetteur.',
      );
    this.discoveries.set(issuer, { at: Date.now(), value });
    return value;
  }

  private async exchangeCode(
    config: {
      clientId: string;
      clientSecretCipher: string;
      tokenAuthMethod: string;
    },
    discovery: Discovery,
    code: string,
    codeVerifier: string,
  ): Promise<{ id_token: string; access_token?: string }> {
    const secret = this.decryptSecret(config.clientSecretCipher);
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri(),
      code_verifier: codeVerifier,
    });
    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    };
    if (config.tokenAuthMethod === 'client_secret_post') {
      body.set('client_id', config.clientId);
      body.set('client_secret', secret);
    } else {
      headers.Authorization = `Basic ${Buffer.from(
        `${encodeURIComponent(config.clientId)}:${encodeURIComponent(secret)}`,
      ).toString('base64')}`;
    }
    let tokens: Record<string, unknown>;
    try {
      tokens = await this.fetchJson(discovery.token_endpoint, {
        method: 'POST',
        headers,
        body: body.toString(),
      });
    } catch {
      throw new SsoLoginError('token_exchange_failed');
    }
    if (typeof tokens.id_token !== 'string')
      throw new SsoLoginError('token_exchange_failed');
    return {
      id_token: tokens.id_token,
      access_token:
        typeof tokens.access_token === 'string'
          ? tokens.access_token
          : undefined,
    };
  }

  private async fetchJson(
    url: string,
    init: RequestInit = {},
  ): Promise<Record<string, unknown>> {
    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  }
}
