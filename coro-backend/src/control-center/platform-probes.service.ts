import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as https from 'https';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Sondes de la plateforme pour le centre de contrôle : version en ligne,
 * base de données, stockage (DigitalOcean Spaces), sauvegardes, crédit Brevo.
 * Les appels externes sont mis en cache (30 min) et n'échouent jamais :
 * une sonde indisponible renvoie `available: false` avec une raison.
 */

export type ProbeResult<T> =
  | ({ available: true; measuredAt: string } & T)
  | { available: false; reason: string; measuredAt: string };

const CACHE_MS = 30 * 60 * 1000;
/** Limite de stockage prévue pour CORO (forfait Spaces 250 Go). */
export const STORAGE_LIMIT_BYTES = 250 * 1024 ** 3;
const BACKUP_DEFAULT_PREFIX = 'database-backups/production/';

type Cached = { at: number; value: unknown };

export type CertificateStatus =
  | {
      key: string;
      label: string;
      available: true;
      subject: string;
      issuer: string;
      notAfter: string;
      daysLeft: number;
    }
  | { key: string; label: string; available: false; reason: string };

const CERTIFICATE_FILES = [
  { key: 'coro-ai-server', label: 'Certificat du serveur CORO AI', file: 'coro-production.pem' },
  { key: 'coro-ai-ca', label: 'Autorité de certification CORO AI', file: 'ca.pem' },
] as const;

const DAY_MS = 86_400_000;

export function inspectCertificate(
  key: string,
  label: string,
  path: string,
  now = new Date(),
  read: (path: string) => Buffer = (p) => fs.readFileSync(p),
): CertificateStatus {
  let pem: Buffer;
  try {
    pem = read(path);
  } catch {
    return { key, label, available: false, reason: 'Certificat non installé sur ce serveur' };
  }
  try {
    const cert = new crypto.X509Certificate(pem);
    const notAfter = new Date(cert.validTo);
    if (Number.isNaN(notAfter.getTime())) throw new Error('date');
    const cn = (dn: string) => /CN=([^\n,]+)/.exec(dn)?.[1]?.trim() ?? dn.split('\n')[0];
    return {
      key,
      label,
      available: true,
      subject: cn(cert.subject),
      issuer: cn(cert.issuer),
      notAfter: notAfter.toISOString(),
      daysLeft: Math.floor((notAfter.getTime() - now.getTime()) / DAY_MS),
    };
  } catch {
    return { key, label, available: false, reason: 'Certificat illisible' };
  }
}

/** Seuils d'alerte : 60 jours (important), 14 jours (critique, SMS). */
export const CERTIFICATE_WARN_DAYS = 60;
export const CERTIFICATE_CRITICAL_DAYS = 14;

@Injectable()
export class PlatformProbesService {
  private readonly logger = new Logger(PlatformProbesService.name);
  private readonly cache = new Map<string, Cached>();
  private readonly startedAt = new Date();

  constructor(private readonly prisma: PrismaService) {}

  private async cached<T>(
    key: string,
    compute: () => Promise<T>,
    force = false,
  ): Promise<T> {
    const hit = this.cache.get(key);
    if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
    const value = await compute();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  private unavailable(reason: string) {
    return {
      available: false as const,
      reason,
      measuredAt: new Date().toISOString(),
    };
  }

  /**
   * Certificats CORO AI (IAM Roles Anywhere) montés en lecture seule depuis
   * l'hôte (/etc/coro-ai/pki). Lecture locale, sans appel externe ; seuls le
   * nom, l'émetteur et les dates sont exposés (jamais le contenu).
   */
  certificates(now = new Date()): CertificateStatus[] {
    const base = (process.env.CORO_AI_PKI_DIR?.trim() || '/etc/coro-ai/pki').replace(/\/$/, '');
    return CERTIFICATE_FILES.map(({ key, label, file }) =>
      inspectCertificate(key, label, `${base}/${file}`, now),
    );
  }

  release() {
    const commit = process.env.CORO_RELEASE_COMMIT?.trim() || null;
    const builtAt = process.env.CORO_RELEASE_BUILT_AT?.trim() || null;
    return {
      commit: commit && /^[0-9a-f]{7,40}$/i.test(commit) ? commit : null,
      shortCommit:
        commit && /^[0-9a-f]{7,40}$/i.test(commit) ? commit.slice(0, 7) : null,
      builtAt: builtAt && !Number.isNaN(Date.parse(builtAt)) ? builtAt : null,
      processStartedAt: this.startedAt.toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      node: process.version,
      memoryRssBytes: process.memoryUsage().rss,
    };
  }

  async database(): Promise<ProbeResult<{ sizeBytes: number }>> {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{ size: bigint }>
      >`SELECT pg_database_size(current_database()) AS size`;
      return {
        available: true,
        measuredAt: new Date().toISOString(),
        sizeBytes: Number(rows[0]?.size ?? 0),
      };
    } catch {
      return this.unavailable('Taille de la base non lisible.');
    }
  }

  async brevo(force = false): Promise<
    ProbeResult<{
      smsCredits: number | null;
      emailCredits: number | null;
      plan: string | null;
    }>
  > {
    return this.cached(
      'brevo',
      async () => {
        const apiKey = process.env.BREVO_API_KEY?.trim();
        if (!apiKey)
          return this.unavailable('Clé Brevo non configurée sur ce serveur.');
        try {
          const res = await fetch('https://api.brevo.com/v3/account', {
            headers: { 'api-key': apiKey, accept: 'application/json' },
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok)
            return this.unavailable(`Brevo a répondu ${res.status}.`);
          const body = (await res.json()) as {
            plan?: Array<{
              type?: string;
              credits?: number;
              creditsType?: string;
            }>;
          };
          const plans = Array.isArray(body.plan) ? body.plan : [];
          const sms = plans.find((p) => p.type === 'sms');
          const email = plans.find(
            (p) => p.type !== 'sms' && typeof p.credits === 'number',
          );
          return {
            available: true as const,
            measuredAt: new Date().toISOString(),
            smsCredits: typeof sms?.credits === 'number' ? sms.credits : null,
            emailCredits:
              typeof email?.credits === 'number' ? email.credits : null,
            plan: email?.type ?? null,
          };
        } catch {
          return this.unavailable('Brevo injoignable.');
        }
      },
      force,
    );
  }

  private spacesConfig(bucketOverride?: string) {
    const accessKey = process.env.DO_SPACES_KEY?.trim();
    const secretKey = process.env.DO_SPACES_SECRET?.trim();
    const bucket =
      bucketOverride || process.env.DO_SPACES_BUCKET?.trim() || 'coro-storage';
    const endpoint =
      process.env.DO_SPACES_ENDPOINT?.trim() ||
      'https://tor1.digitaloceanspaces.com';
    let region = 'tor1';
    try {
      region = new URL(endpoint).hostname.split('.')[0] || 'tor1';
    } catch {
      /* défaut */
    }
    if (!accessKey || !secretKey) return null;
    return {
      accessKey,
      secretKey,
      bucket,
      region,
      host: `${bucket}.${region}.digitaloceanspaces.com`,
    };
  }

  /** ListObjectsV2 signé (AWS SigV4), une page. */
  private listPage(
    config: NonNullable<ReturnType<PlatformProbesService['spacesConfig']>>,
    prefix: string,
    continuationToken?: string,
  ): Promise<string> {
    const query: Record<string, string> = {
      'list-type': '2',
      'max-keys': '1000',
    };
    if (prefix) query.prefix = prefix;
    if (continuationToken) query['continuation-token'] = continuationToken;
    const enc = (v: string) =>
      encodeURIComponent(v).replace(
        /[!'()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      );
    const canonicalQuery = Object.keys(query)
      .sort()
      .map((k) => `${enc(k)}=${enc(query[k])}`)
      .join('&');
    const now = new Date();
    const amzDate =
      now
        .toISOString()
        .replace(/[:-]|\.\d{3}/g, '')
        .slice(0, 15) + 'Z';
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = crypto.createHash('sha256').update('').digest('hex');
    const headers: Record<string, string> = {
      host: config.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };
    const signedHeaders = Object.keys(headers).sort().join(';');
    const canonicalHeaders = Object.keys(headers)
      .sort()
      .map((n) => `${n}:${headers[n]}\n`)
      .join('');
    const canonicalRequest = [
      'GET',
      '/',
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');
    const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
    ].join('\n');
    const h = (k: Buffer | string, d: string) =>
      crypto.createHmac('sha256', k).update(d).digest();
    const signingKey = h(
      h(h(h(`AWS4${config.secretKey}`, dateStamp), config.region), 's3'),
      'aws4_request',
    );
    const signature = crypto
      .createHmac('sha256', signingKey)
      .update(stringToSign)
      .digest('hex');
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: config.host,
          path: `/?${canonicalQuery}`,
          method: 'GET',
          timeout: 10_000,
          headers: {
            ...headers,
            Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(Buffer.from(c)));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300)
              resolve(text);
            else reject(new Error(`SPACES_${res.statusCode}`));
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error('SPACES_TIMEOUT')));
      req.on('error', reject);
      req.end();
    });
  }

  private async listAll(
    config: NonNullable<ReturnType<PlatformProbesService['spacesConfig']>>,
    prefix: string,
    maxPages: number,
  ) {
    let token: string | undefined;
    let bytes = 0;
    let count = 0;
    let latest: { key: string; at: string; size: number } | null = null;
    let truncated = false;
    for (let page = 0; page < maxPages; page += 1) {
      const xml = await this.listPage(config, prefix, token);
      for (const block of xml.split('<Contents>').slice(1)) {
        const size = Number(/<Size>(\d+)<\/Size>/.exec(block)?.[1] ?? 0);
        const at =
          /<LastModified>([^<]+)<\/LastModified>/.exec(block)?.[1] ?? '';
        const key = /<Key>([^<]+)<\/Key>/.exec(block)?.[1] ?? '';
        bytes += size;
        count += 1;
        if (at && (!latest || at > latest.at)) latest = { key, at, size };
      }
      const more = /<IsTruncated>true<\/IsTruncated>/.test(xml);
      token = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(
        xml,
      )?.[1];
      if (!more || !token) return { bytes, count, latest, truncated: false };
      truncated = page === maxPages - 1;
    }
    return { bytes, count, latest, truncated };
  }

  async storage(force = false): Promise<
    ProbeResult<{
      usedBytes: number;
      limitBytes: number;
      objectCount: number;
      partial: boolean;
    }>
  > {
    return this.cached(
      'storage',
      async () => {
        const config = this.spacesConfig();
        if (!config)
          return this.unavailable(
            'Accès au stockage non configuré sur ce serveur.',
          );
        try {
          const result = await this.listAll(config, '', 100);
          return {
            available: true as const,
            measuredAt: new Date().toISOString(),
            usedBytes: result.bytes,
            limitBytes: STORAGE_LIMIT_BYTES,
            objectCount: result.count,
            partial: result.truncated,
          };
        } catch (error) {
          this.logger.warn(`Sonde stockage : ${(error as Error).message}`);
          return this.unavailable(
            'Stockage injoignable avec les accès de l’application.',
          );
        }
      },
      force,
    );
  }

  async backups(force = false): Promise<
    ProbeResult<{
      lastBackupAt: string | null;
      lastBackupBytes: number | null;
      backupCount: number;
    }>
  > {
    return this.cached(
      'backups',
      async () => {
        const config = this.spacesConfig(
          process.env.CORO_BACKUP_SPACES_BUCKET?.trim() || undefined,
        );
        if (!config)
          return this.unavailable(
            'Accès au stockage des sauvegardes non configuré.',
          );
        const prefix =
          process.env.CORO_BACKUP_SPACES_PREFIX?.trim() ||
          BACKUP_DEFAULT_PREFIX;
        try {
          const result = await this.listAll(config, prefix, 10);
          if (!result.count)
            return this.unavailable(
              'Aucune sauvegarde visible depuis l’application (dépôt de sauvegardes séparé).',
            );
          return {
            available: true as const,
            measuredAt: new Date().toISOString(),
            lastBackupAt: result.latest?.at ?? null,
            lastBackupBytes: result.latest?.size ?? null,
            backupCount: result.count,
          };
        } catch {
          return this.unavailable(
            'Dépôt des sauvegardes non accessible avec les accès de l’application.',
          );
        }
      },
      force,
    );
  }
}
