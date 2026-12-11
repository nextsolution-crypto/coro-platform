import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { requireJwtSecret } from '../auth/auth-security.config';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';
import { PrismaService } from '../prisma/prisma.service';
import {
  apiBaseUrl,
  authorizeUrl,
  customerPayload,
  INTUIT_REVOKE_URL,
  INTUIT_TOKEN_URL,
  invoicePayload,
  MAX_SYNC_ATTEMPTS,
  paymentPayload,
  qbString,
  QUICKBOOKS_MINOR_VERSION,
  quickbooksErrorMessage,
  QuickBooksEnvironment,
  redirectUri,
  retryDelayMs,
  totalGapMinor,
} from './quickbooks-mapping';

type Actor = { userId: string };
type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

const ID = 'platform';
const OAUTH_STATE_TTL_MS = 10 * 60_000;
const BATCH = 25;

export class QuickBooksError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** 401 / jeton refusé : reconnexion nécessaire. */
    readonly authFailure = false,
  ) {
    super(message);
  }
}

function b64url(buffer: Buffer) {
  return buffer.toString('base64url');
}

/**
 * Synchronisation comptable CORO → QuickBooks en ligne.
 *
 * - Le fondateur saisit les identifiants de son application Intuit (secret
 *   chiffré en base), puis connecte l'entreprise QuickBooks (OAuth).
 * - Il choisit le produit/service et le code de taxe (TPS/TVQ) des lignes,
 *   puis active la synchronisation : seules les factures émises à partir de
 *   ce moment sont envoyées (jamais l'historique).
 * - Toutes les 5 minutes : pour chaque facture émise, le client (organisation)
 *   puis la facture sont créés dans QuickBooks ; chaque paiement enregistré
 *   y est appliqué ; une facture annulée y est annulée (void). Chaque envoi
 *   est noté dans un journal, avec reprise automatique en cas d'échec.
 * - CORO reste la source : rien n'est jamais lu de QuickBooks pour modifier
 *   une facture CORO. Un total différent (arrondi des taxes) est signalé.
 */
@Injectable()
export class QuickBooksService {
  private readonly logger = new Logger(QuickBooksService.name);
  private running = false;
  /** Remplaçable dans les tests. */
  fetcher: FetchLike = (url, init) => fetch(url, init) as unknown as ReturnType<FetchLike>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  // ── Chiffrement des secrets ────────────────────────────────────────────
  private key() {
    return Buffer.from(crypto.hkdfSync('sha256', requireJwtSecret(), 'coro-quickbooks', 'token-v1', 32));
  }

  encrypt(value: string) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key(), iv);
    const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return `v1:${b64url(iv)}:${b64url(cipher.getAuthTag())}:${b64url(body)}`;
  }

  decrypt(value: string) {
    const [version, iv, tag, body] = value.split(':');
    if (version !== 'v1' || !iv || !tag || !body) throw new Error('QUICKBOOKS_SECRET_UNREADABLE');
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
  }

  // ── État et réglages ───────────────────────────────────────────────────
  private async connection() {
    return this.prisma.quickBooksConnection.findUnique({ where: { id: ID } });
  }

  async status() {
    const c = await this.connection();
    const counts = c?.realmId
      ? await this.prisma.quickBooksSyncRecord.groupBy({ by: ['status'], where: { realmId: c.realmId }, _count: { _all: true } })
      : [];
    const records = c?.realmId
      ? await this.prisma.quickBooksSyncRecord.findMany({
          where: { realmId: c.realmId },
          orderBy: { updatedAt: 'desc' },
          take: 60,
        })
      : [];
    const invoiceIds = records.filter((r) => r.entityType === 'INVOICE' || r.entityType === 'VOID').map((r) => r.coroId);
    const orgIds = records.map((r) => r.organizationId).filter((id): id is string => !!id);
    const [invoices, orgs] = await Promise.all([
      invoiceIds.length ? this.prisma.commercialInvoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, number: true } }) : [],
      orgIds.length ? this.prisma.organization.findMany({ where: { id: { in: Array.from(new Set(orgIds)) } }, select: { id: true, name: true } }) : [],
    ]);
    return {
      redirectUri: redirectUri(),
      environment: (c?.environment ?? 'SANDBOX') as QuickBooksEnvironment,
      credentialsSaved: !!(c?.clientId && c?.clientSecretCipher),
      clientId: c?.clientId ?? null,
      connected: !!(c?.realmId && c?.refreshTokenCipher),
      realmId: c?.realmId ?? null,
      companyName: c?.companyName ?? null,
      connectedAt: c?.connectedAt ?? null,
      refreshExpiresAt: c?.refreshExpiresAt ?? null,
      itemId: c?.itemId ?? null,
      itemName: c?.itemName ?? null,
      taxCodeId: c?.taxCodeId ?? null,
      taxCodeName: c?.taxCodeName ?? null,
      syncEnabled: c?.syncEnabled ?? false,
      syncFrom: c?.syncFrom ?? null,
      lastError: c?.lastError ?? null,
      counts: Object.fromEntries(counts.map((x) => [x.status, x._count._all])),
      records: records.map((r) => ({
        id: r.id,
        entityType: r.entityType,
        status: r.status,
        attempts: r.attempts,
        quickbooksId: r.quickbooksId,
        lastError: r.lastError,
        detail: r.detail,
        syncedAt: r.syncedAt,
        updatedAt: r.updatedAt,
        organizationName: orgs.find((o) => o.id === r.organizationId)?.name ?? null,
        invoiceNumber: invoices.find((i) => i.id === r.coroId)?.number ?? null,
      })),
    };
  }

  async saveCredentials(input: { environment: QuickBooksEnvironment; clientId: string; clientSecret?: string; reason: string }, actor: Actor) {
    const reason = this.audit.normalizeReason(input.reason, true)!;
    const before = await this.connection();
    if (before?.realmId && before.environment !== input.environment)
      throw new BadRequestException('QUICKBOOKS_DISCONNECT_FIRST');
    if (!input.clientSecret && !before?.clientSecretCipher) throw new BadRequestException('QUICKBOOKS_CLIENT_SECRET_REQUIRED');
    const data = {
      environment: input.environment,
      clientId: input.clientId.trim(),
      ...(input.clientSecret ? { clientSecretCipher: this.encrypt(input.clientSecret.trim()) } : {}),
      updatedByUserId: actor.userId,
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.quickBooksConnection.upsert({ where: { id: ID }, create: { id: ID, ...data }, update: data });
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'QUICKBOOKS_CREDENTIALS_SAVED',
        targetType: 'QuickBooksConnection',
        targetId: ID,
        reason,
        afterData: { environment: input.environment, secretChanged: !!input.clientSecret },
      });
    });
    return this.status();
  }

  /** Adresse Intuit où le fondateur autorise CORO (jeton d'état à usage unique, 10 min). */
  async startConnect(actor: Actor) {
    const c = await this.connection();
    if (!c?.clientId || !c.clientSecretCipher) throw new BadRequestException('QUICKBOOKS_CREDENTIALS_REQUIRED');
    const state = crypto.randomBytes(24).toString('base64url');
    await this.prisma.quickBooksConnection.update({
      where: { id: ID },
      data: {
        oauthStateHash: crypto.createHash('sha256').update(state).digest('hex'),
        oauthStateExpiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
        updatedByUserId: actor.userId,
      },
    });
    return { url: authorizeUrl(c.clientId, state) };
  }

  /** Retour d'Intuit : échange le code contre les jetons. Renvoie l'adresse de la page CORO. */
  async completeConnect(query: { code?: string; state?: string; realmId?: string; error?: string }) {
    const page = `${(process.env.FRONTEND_URL?.split(',')[0]?.trim() || 'https://app.getcoro.io').replace(/\/$/, '')}/admin/commercial/quickbooks`;
    const c = await this.connection();
    const stateOk =
      !!query.state &&
      !!c?.oauthStateHash &&
      !!c.oauthStateExpiresAt &&
      c.oauthStateExpiresAt > new Date() &&
      crypto.timingSafeEqual(Buffer.from(crypto.createHash('sha256').update(query.state).digest('hex')), Buffer.from(c.oauthStateHash));
    if (!c || !stateOk) return `${page}?erreur=etat`;
    await this.prisma.quickBooksConnection.update({ where: { id: ID }, data: { oauthStateHash: null, oauthStateExpiresAt: null } });
    if (query.error || !query.code || !query.realmId) return `${page}?erreur=refus`;
    try {
      const tokens = await this.tokenRequest(c, { grant_type: 'authorization_code', code: query.code, redirect_uri: redirectUri() });
      if (c.realmId && c.realmId !== query.realmId) {
        // Autre entreprise QuickBooks : la synchronisation repart à zéro.
        await this.prisma.quickBooksConnection.update({ where: { id: ID }, data: { syncEnabled: false, syncFrom: null, itemId: null, itemName: null, taxCodeId: null, taxCodeName: null } });
      }
      await this.storeTokens(tokens, { realmId: query.realmId, connectedAt: new Date(), lastError: null });
      const info = (await this.api('GET', `/companyinfo/${encodeURIComponent(query.realmId)}`)) as { CompanyInfo?: { CompanyName?: string } };
      await this.prisma.quickBooksConnection.update({ where: { id: ID }, data: { companyName: info.CompanyInfo?.CompanyName ?? null } });
      if (c.updatedByUserId)
        await this.audit.record(this.prisma as never, {
        actorUserId: c.updatedByUserId,
        action: 'QUICKBOOKS_CONNECTED',
        targetType: 'QuickBooksConnection',
        targetId: ID,
        reason: 'Connexion à QuickBooks en ligne autorisée chez Intuit.',
        afterData: { environment: c.environment, realmId: query.realmId, companyName: info.CompanyInfo?.CompanyName ?? null },
      }).catch(() => undefined);
      return `${page}?connecte=1`;
    } catch (error) {
      this.logger.warn(`Connexion QuickBooks échouée : ${error instanceof Error ? error.message : 'erreur'}`);
      await this.prisma.quickBooksConnection.update({ where: { id: ID }, data: { lastError: error instanceof Error ? error.message.slice(0, 500) : 'Connexion échouée' } });
      return `${page}?erreur=jeton`;
    }
  }

  async disconnect(reason: string, actor: Actor) {
    const normalized = this.audit.normalizeReason(reason, true)!;
    const c = await this.connection();
    if (c?.refreshTokenCipher && c.clientId && c.clientSecretCipher) {
      await this.fetcher(INTUIT_REVOKE_URL, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: this.basicAuth(c) },
        body: JSON.stringify({ token: this.decrypt(c.refreshTokenCipher) }),
      }).catch(() => undefined);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.quickBooksConnection.update({
        where: { id: ID },
        data: { accessTokenCipher: null, refreshTokenCipher: null, accessExpiresAt: null, refreshExpiresAt: null, syncEnabled: false, updatedByUserId: actor.userId },
      });
      await this.audit.record(tx, { actorUserId: actor.userId, action: 'QUICKBOOKS_DISCONNECTED', targetType: 'QuickBooksConnection', targetId: ID, reason: normalized });
    });
    return this.status();
  }

  /** Produits/services et codes de taxe de l'entreprise QuickBooks, pour les choisir. */
  async references() {
    const [items, taxCodes] = await Promise.all([
      this.query<{ Id: string; Name: string; Type?: string; Active?: boolean }>("select Id, Name, Type, Active from Item where Type = 'Service' maxresults 200", 'Item'),
      this.query<{ Id: string; Name: string; Description?: string; Active?: boolean }>('select * from TaxCode maxresults 200', 'TaxCode'),
    ]);
    return {
      items: items.filter((i) => i.Active !== false).map((i) => ({ id: i.Id, name: i.Name })),
      taxCodes: taxCodes.filter((t) => t.Active !== false).map((t) => ({ id: t.Id, name: t.Name, description: t.Description ?? null })),
    };
  }

  async saveMapping(
    input: { itemId: string; itemName: string; taxCodeId: string; taxCodeName: string; syncEnabled: boolean; reason: string },
    actor: Actor,
  ) {
    const reason = this.audit.normalizeReason(input.reason, true)!;
    const c = await this.connection();
    if (!c?.realmId || !c.refreshTokenCipher) throw new BadRequestException('QUICKBOOKS_NOT_CONNECTED');
    const turningOn = input.syncEnabled && !c.syncEnabled;
    await this.prisma.$transaction(async (tx) => {
      await tx.quickBooksConnection.update({
        where: { id: ID },
        data: {
          itemId: input.itemId,
          itemName: input.itemName,
          taxCodeId: input.taxCodeId,
          taxCodeName: input.taxCodeName,
          syncEnabled: input.syncEnabled,
          syncFrom: turningOn ? c.syncFrom ?? new Date() : c.syncFrom,
          updatedByUserId: actor.userId,
        },
      });
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        action: 'QUICKBOOKS_SYNC_SETTINGS_CHANGED',
        targetType: 'QuickBooksConnection',
        targetId: ID,
        reason,
        beforeData: { syncEnabled: c.syncEnabled, itemId: c.itemId, taxCodeId: c.taxCodeId },
        afterData: { syncEnabled: input.syncEnabled, itemId: input.itemId, taxCodeId: input.taxCodeId },
      });
    });
    return this.status();
  }

  /** Remet un envoi abandonné ou en écart dans la file. */
  async retry(recordId: string, actor: Actor) {
    const record = await this.prisma.quickBooksSyncRecord.findUnique({ where: { id: recordId } });
    if (!record) throw new BadRequestException('QUICKBOOKS_RECORD_NOT_FOUND');
    await this.prisma.quickBooksSyncRecord.update({
      where: { id: recordId },
      data: { status: record.quickbooksId && record.status === 'MISMATCH' ? 'SYNCED' : 'PENDING', attempts: 0, nextAttemptAt: new Date(), lastError: null },
    });
    this.logger.log(`Envoi QuickBooks ${recordId} remis en file par ${actor.userId}.`);
    return this.status();
  }

  // ── OAuth et appels API ────────────────────────────────────────────────
  private basicAuth(c: { clientId: string | null; clientSecretCipher: string | null }) {
    return `Basic ${Buffer.from(`${c.clientId}:${this.decrypt(c.clientSecretCipher!)}`).toString('base64')}`;
  }

  private async tokenRequest(c: { clientId: string | null; clientSecretCipher: string | null }, form: Record<string, string>) {
    const res = await this.fetcher(INTUIT_TOKEN_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', Authorization: this.basicAuth(c) },
      body: new URLSearchParams(form).toString(),
    });
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      x_refresh_token_expires_in?: number;
    };
    if (!res.ok || !body.access_token || !body.refresh_token)
      throw new QuickBooksError(quickbooksErrorMessage(body, res.status), res.status, res.status === 400 || res.status === 401);
    return body as { access_token: string; refresh_token: string; expires_in?: number; x_refresh_token_expires_in?: number };
  }

  private async storeTokens(
    tokens: { access_token: string; refresh_token: string; expires_in?: number; x_refresh_token_expires_in?: number },
    extra: Record<string, unknown> = {},
  ) {
    const now = Date.now();
    await this.prisma.quickBooksConnection.update({
      where: { id: ID },
      data: {
        accessTokenCipher: this.encrypt(tokens.access_token),
        refreshTokenCipher: this.encrypt(tokens.refresh_token),
        accessExpiresAt: new Date(now + (tokens.expires_in ?? 3600) * 1000),
        refreshExpiresAt: new Date(now + (tokens.x_refresh_token_expires_in ?? 100 * 86400) * 1000),
        ...extra,
      },
    });
  }

  /** Jeton d'accès valide (renouvelé 5 min avant l'échéance). */
  private async accessToken() {
    const c = await this.connection();
    if (!c?.realmId || !c.refreshTokenCipher || !c.clientId || !c.clientSecretCipher) throw new QuickBooksError('QuickBooks non connecté', 0, true);
    if (c.accessTokenCipher && c.accessExpiresAt && c.accessExpiresAt.getTime() - Date.now() > 5 * 60_000)
      return { token: this.decrypt(c.accessTokenCipher), realmId: c.realmId, environment: c.environment as QuickBooksEnvironment };
    const tokens = await this.tokenRequest(c, { grant_type: 'refresh_token', refresh_token: this.decrypt(c.refreshTokenCipher) });
    await this.storeTokens(tokens);
    return { token: tokens.access_token, realmId: c.realmId, environment: c.environment as QuickBooksEnvironment };
  }

  async api(method: 'GET' | 'POST', path: string, body?: unknown, query: Record<string, string> = {}) {
    const { token, realmId, environment } = await this.accessToken();
    const params = new URLSearchParams({ minorversion: QUICKBOOKS_MINOR_VERSION, ...query });
    const url = `${apiBaseUrl(environment)}/v3/company/${encodeURIComponent(realmId)}${path}?${params.toString()}`;
    const res = await this.fetcher(url, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new QuickBooksError(quickbooksErrorMessage(json, res.status), res.status, res.status === 401);
    return json;
  }

  private async query<T>(sql: string, entity: string): Promise<T[]> {
    const json = (await this.api('GET', '/query', undefined, { query: sql })) as { QueryResponse?: Record<string, T[]> };
    return json.QueryResponse?.[entity] ?? [];
  }

  // ── Synchronisation ────────────────────────────────────────────────────
  @Cron('0 */5 * * * *')
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await PlatformMonitor.track('commercial.quickbooks-sync', () => this.sync());
    } finally {
      this.running = false;
    }
  }

  /** Ajoute au journal ce qui reste à envoyer, puis traite la file. */
  async sync(now = new Date()) {
    const c = await this.connection();
    if (!c?.syncEnabled || !c.realmId || !c.itemId || !c.taxCodeId || !c.syncFrom) return { processed: 0 };
    await this.enqueue(c.realmId, c.syncFrom);
    const due = await this.prisma.quickBooksSyncRecord.findMany({
      where: { realmId: c.realmId, status: 'PENDING', nextAttemptAt: { lte: now } },
      orderBy: [{ createdAt: 'asc' }],
      take: BATCH,
    });
    // Ordre : factures avant paiements et annulations (le client est créé avec la facture).
    const rank: Record<string, number> = { INVOICE: 0, PAYMENT: 1, VOID: 2 };
    due.sort((a, b) => (rank[a.entityType] ?? 3) - (rank[b.entityType] ?? 3));
    let processed = 0;
    for (const record of due) {
      try {
        await this.process(record, { itemId: c.itemId, taxCodeId: c.taxCodeId, realmId: c.realmId });
        processed++;
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 500) : 'erreur';
        const authFailure = error instanceof QuickBooksError && error.authFailure;
        const attempts = record.attempts + 1;
        await this.prisma.quickBooksSyncRecord.update({
          where: { id: record.id },
          data: {
            attempts,
            lastError: message,
            status: attempts >= MAX_SYNC_ATTEMPTS ? 'FAILED' : 'PENDING',
            nextAttemptAt: new Date(now.getTime() + retryDelayMs(attempts)),
          },
        });
        if (authFailure) {
          await this.prisma.quickBooksConnection.update({ where: { id: ID }, data: { lastError: `Reconnexion à QuickBooks nécessaire : ${message}` } });
          break;
        }
      }
    }
    if (processed) await this.prisma.quickBooksConnection.update({ where: { id: ID }, data: { lastError: null } });
    return { processed };
  }

  /** Crée les entrées du journal manquantes (factures émises, paiements, annulations) depuis l'activation. */
  async enqueue(realmId: string, syncFrom: Date) {
    const invoices = await this.prisma.commercialInvoice.findMany({
      where: { issuedAt: { gte: syncFrom }, number: { not: null } },
      select: { id: true, organizationId: true, status: true, payments: { where: { status: 'RECORDED' }, select: { id: true } } },
    });
    if (!invoices.length) return 0;
    const existing = await this.prisma.quickBooksSyncRecord.findMany({
      where: { realmId, coroId: { in: [...invoices.map((i) => i.id), ...invoices.flatMap((i) => i.payments.map((p) => p.id))] } },
      select: { entityType: true, coroId: true },
    });
    const has = new Set(existing.map((e) => `${e.entityType}:${e.coroId}`));
    const rows: Prisma.QuickBooksSyncRecordCreateManyInput[] = [];
    for (const invoice of invoices) {
      if (!has.has(`INVOICE:${invoice.id}`)) rows.push({ entityType: 'INVOICE', coroId: invoice.id, organizationId: invoice.organizationId, realmId });
      for (const payment of invoice.payments)
        if (!has.has(`PAYMENT:${payment.id}`)) rows.push({ entityType: 'PAYMENT', coroId: payment.id, organizationId: invoice.organizationId, realmId });
      if (invoice.status === 'CANCELLED' && !has.has(`VOID:${invoice.id}`))
        rows.push({ entityType: 'VOID', coroId: invoice.id, organizationId: invoice.organizationId, realmId });
    }
    if (rows.length) await this.prisma.quickBooksSyncRecord.createMany({ data: rows, skipDuplicates: true });
    return rows.length;
  }

  private async markSynced(id: string, quickbooksId: string, detail?: Record<string, unknown>, mismatch = false) {
    await this.prisma.quickBooksSyncRecord.update({
      where: { id },
      data: {
        quickbooksId,
        status: mismatch ? 'MISMATCH' : 'SYNCED',
        syncedAt: new Date(),
        lastError: null,
        ...(detail ? { detail: detail as Prisma.InputJsonValue } : {}),
      },
    });
  }

  private async process(
    record: { id: string; entityType: string; coroId: string; organizationId: string | null; quickbooksId: string | null },
    refs: { itemId: string; taxCodeId: string; realmId: string },
  ) {
    if (record.entityType === 'INVOICE') return this.syncInvoice(record, refs);
    if (record.entityType === 'PAYMENT') return this.syncPayment(record, refs.realmId);
    if (record.entityType === 'VOID') return this.syncVoid(record, refs.realmId);
    throw new Error(`Type inconnu : ${record.entityType}`);
  }

  /** Client QuickBooks de l'organisation : retrouvé dans le journal, par nom, sinon créé. */
  async ensureCustomer(organizationId: string, realmId: string) {
    const known = await this.prisma.quickBooksSyncRecord.findUnique({
      where: { realmId_entityType_coroId: { realmId, entityType: 'CUSTOMER', coroId: organizationId } },
    });
    if (known?.quickbooksId) return known.quickbooksId;
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, name: true, companyName: true, companyEmail: true, companyPhone: true, companyAddress: true },
    });
    if (!org) throw new Error('Organisation introuvable');
    const payload = customerPayload({ organizationId: org.id, name: org.name, companyName: org.companyName, email: org.companyEmail, phone: org.companyPhone, address: org.companyAddress });
    const found = await this.query<{ Id: string }>(`select Id from Customer where DisplayName = '${qbString(payload.DisplayName)}'`, 'Customer');
    const id = found[0]?.Id ?? ((await this.api('POST', '/customer', payload)) as { Customer: { Id: string } }).Customer.Id;
    await this.prisma.quickBooksSyncRecord.upsert({
      where: { realmId_entityType_coroId: { realmId, entityType: 'CUSTOMER', coroId: organizationId } },
      create: { realmId, entityType: 'CUSTOMER', coroId: organizationId, organizationId, quickbooksId: id, status: 'SYNCED', syncedAt: new Date(), attempts: 1 },
      update: { quickbooksId: id, status: 'SYNCED', syncedAt: new Date(), lastError: null },
    });
    return id;
  }

  private async syncInvoice(record: { id: string; coroId: string; organizationId: string | null }, refs: { itemId: string; taxCodeId: string; realmId: string }) {
    const invoice = await this.prisma.commercialInvoice.findUnique({
      where: { id: record.coroId },
      include: { lines: { orderBy: { displayOrder: 'asc' } } },
    });
    if (!invoice?.number) throw new Error('Facture introuvable ou non émise');
    if (invoice.status === 'CANCELLED') {
      // Annulée avant l'envoi : rien à créer (l'annulation est réglée par l'entrée VOID).
      const sent = await this.query<{ Id: string }>(`select Id from Invoice where DocNumber = '${qbString(invoice.number)}'`, 'Invoice');
      if (!sent[0]) {
        await this.prisma.quickBooksSyncRecord.update({ where: { id: record.id }, data: { status: 'SKIPPED', syncedAt: new Date(), lastError: 'Facture annulée avant l’envoi.' } });
        return;
      }
      await this.markSynced(record.id, sent[0].Id);
      return;
    }
    const customerId = await this.ensureCustomer(invoice.organizationId, refs.realmId);
    // Déjà créée (envoi précédent dont la réponse s'est perdue) : on la retrouve par son numéro.
    const existing = await this.query<{ Id: string; TotalAmt?: number }>(
      `select Id, TotalAmt from Invoice where DocNumber = '${qbString(invoice.number)}'`,
      'Invoice',
    );
    const created = existing[0] ?? ((await this.api('POST', '/invoice', invoicePayload(invoice, { customerId, itemId: refs.itemId, taxCodeId: refs.taxCodeId }))) as { Invoice: { Id: string; TotalAmt?: number } }).Invoice;
    const gap = totalGapMinor(invoice.totalMinor, created.TotalAmt);
    await this.markSynced(record.id, created.Id, { quickbooksTotal: created.TotalAmt ?? null, gapMinor: gap }, gap !== null && gap !== 0);
  }

  private async syncPayment(record: { id: string; coroId: string }, realmId: string) {
    const payment = await this.prisma.commercialPayment.findUnique({ where: { id: record.coroId }, include: { invoice: { select: { id: true, organizationId: true } } } });
    if (!payment) throw new Error('Paiement introuvable');
    const invoiceRecord = await this.prisma.quickBooksSyncRecord.findUnique({
      where: { realmId_entityType_coroId: { realmId, entityType: 'INVOICE', coroId: payment.invoiceId } },
    });
    if (!invoiceRecord?.quickbooksId) throw new Error('Facture pas encore envoyée à QuickBooks');
    const customerId = await this.ensureCustomer(payment.invoice.organizationId, realmId);
    const created = ((await this.api('POST', '/payment', paymentPayload(payment, { customerId, invoiceId: invoiceRecord.quickbooksId }))) as { Payment: { Id: string } }).Payment;
    await this.markSynced(record.id, created.Id);
  }

  private async syncVoid(record: { id: string; coroId: string }, realmId: string) {
    const invoiceRecord = await this.prisma.quickBooksSyncRecord.findUnique({
      where: { realmId_entityType_coroId: { realmId, entityType: 'INVOICE', coroId: record.coroId } },
    });
    if (!invoiceRecord?.quickbooksId) {
      // Pas encore envoyée : on attend que l'entrée de la facture soit réglée.
      if (invoiceRecord && invoiceRecord.status === 'PENDING') throw new Error('Facture pas encore réglée dans QuickBooks');
      await this.prisma.quickBooksSyncRecord.update({ where: { id: record.id }, data: { status: 'SKIPPED', syncedAt: new Date(), lastError: null } });
      return;
    }
    const current = ((await this.api('GET', `/invoice/${encodeURIComponent(invoiceRecord.quickbooksId)}`)) as { Invoice: { Id: string; SyncToken: string } }).Invoice;
    await this.api('POST', '/invoice', { Id: current.Id, SyncToken: current.SyncToken }, { operation: 'void' });
    await this.markSynced(record.id, current.Id);
  }
}
