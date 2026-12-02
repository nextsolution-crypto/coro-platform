import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { DEMO_DISPLAY_CONTENTS } from './display-content.demo';

export type DisplayContentKindValue = 'COMMUNICATION' | 'SAFETY';

export interface ContentUploadInput {
  kind?: string;
  title?: string;
  sponsored?: boolean;
  advertiserName?: string | null;
  validFrom?: string | null;
  validUntil?: string | null;
  targetClientIds?: string[];
  targetBuildingIds?: string[];
  fileBase64?: string;
}

export interface RotationSettingInput {
  enabled?: boolean;
  includeCoroContent?: boolean;
  planSeconds?: number;
  communicationSeconds?: number;
  safetySeconds?: number;
  coroRevenueSharePercent?: number;
}

export interface ClientContentActor {
  sub: string;
  organizationId: string;
  clientId: string;
  buildingIds: string[];
  displayBuildingIds: string[];
  displayPermissions: string[];
}

export interface AdvisorActor {
  userId: string;
  organizationId: string;
  role?: string;
}

export interface ScreenSession {
  organizationId: string;
  buildingId: string;
  locationId: string;
}

const MAX_BYTES = 8 * 1024 * 1024;
/** Le conseiller qui gère les contenus ou qui publie les plans sur les écrans gère aussi la rotation. */
const ADVISOR_CONTENT_PERMISSIONS = [
  'DISPLAY_CONTENT_MANAGE',
  'DISPLAY_PLAN_PUBLISH',
];
const RASTER_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const ACTIVE_INCIDENT_STATUSES = ['PRE_ALERT', 'ACTIVE', 'CONTAINED'];
const EMERGENCY_COMMAND_TYPES = [
  'ENTER_EMERGENCY',
  'ENTER_EXERCISE',
  'MAINTAIN_EMERGENCY',
  'UPDATE_EMERGENCY_CONTEXT',
];
const CLOSED_COMMAND_STATUSES = [
  'REJECTED',
  'FAILED',
  'STALE',
  'SUPERSEDED',
  'CLOSED',
];

const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');

/** Détecte le format réel d'une image à partir de ses premiers octets. */
export function detectRasterMime(bytes: Buffer): string | null {
  if (
    bytes.length > 8 &&
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (
    bytes.length > 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  )
    return 'image/jpeg';
  if (
    bytes.length > 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

function clampSeconds(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  if (value === undefined || value === null) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new BadRequestException(
      `Durée invalide (entre ${min} et ${max} secondes).`,
    );
  return n;
}

function utcDay(date = new Date()) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

@Injectable()
export class DisplayContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AdminAuditService,
  ) {}

  // ── Validation commune ──────────────────────────────────────────────

  private parseInput(input: ContentUploadInput) {
    const kind = input.kind;
    if (kind !== 'COMMUNICATION' && kind !== 'SAFETY')
      throw new BadRequestException('Type de contenu invalide.');
    const title = (input.title ?? '').trim();
    if (title.length < 3 || title.length > 120)
      throw new BadRequestException('Titre requis (3 à 120 caractères).');
    const sponsored = kind === 'COMMUNICATION' && input.sponsored === true;
    const advertiserName = sponsored
      ? (input.advertiserName ?? '').trim().slice(0, 120) || null
      : null;
    if (sponsored && !advertiserName)
      throw new BadRequestException(
        "Nom de l'annonceur requis pour une publicité.",
      );
    const validFrom = input.validFrom ? new Date(input.validFrom) : null;
    const validUntil = input.validUntil ? new Date(input.validUntil) : null;
    if (
      (validFrom && isNaN(validFrom.getTime())) ||
      (validUntil && isNaN(validUntil.getTime()))
    )
      throw new BadRequestException('Dates de diffusion invalides.');
    if (validFrom && validUntil && validUntil <= validFrom)
      throw new BadRequestException(
        'La fin de diffusion doit suivre le début.',
      );
    return {
      kind: kind as DisplayContentKindValue,
      title,
      sponsored,
      advertiserName,
      validFrom,
      validUntil,
    };
  }

  private decodeImage(fileBase64: string | undefined) {
    if (!fileBase64) throw new BadRequestException('Image requise.');
    const raw = fileBase64.includes(',')
      ? fileBase64.split(',').pop()!
      : fileBase64;
    const bytes = Buffer.from(raw, 'base64');
    if (!bytes.length) throw new BadRequestException('Image vide.');
    if (bytes.length > MAX_BYTES)
      throw new BadRequestException('Image trop lourde (8 Mo maximum).');
    const mimeType = detectRasterMime(bytes);
    if (!mimeType || !RASTER_TYPES.includes(mimeType))
      throw new BadRequestException('Format accepté : PNG, JPEG ou WebP.');
    return { bytes, mimeType };
  }

  private async store(bytes: Buffer, mimeType: string, scope: string) {
    const digest = sha256(bytes);
    const ext = mimeType === 'image/svg+xml' ? 'svg' : mimeType.split('/')[1];
    const storageKey = `display-content/${scope}/${randomUUID()}-${digest.slice(0, 16)}.${ext}`;
    await this.storage.uploadPrivateImmutable(bytes, storageKey, mimeType);
    return { storageKey, sha256: digest, sizeBytes: bytes.length };
  }

  private async readFile(row: {
    storageKey: string;
    sha256: string;
    mimeType: string;
  }) {
    const bytes = await this.storage.downloadPrivate(row.storageKey);
    if (sha256(bytes) !== row.sha256)
      throw new ConflictException('Empreinte du contenu incorrecte.');
    return { bytes, mimeType: row.mimeType, sha256: row.sha256 };
  }

  private publicView<T extends { storageKey?: string }>(row: T) {
    const { storageKey: _storageKey, ...rest } = row;
    return rest;
  }

  // ── Portail client ──────────────────────────────────────────────────

  private requireClientSubmit(actor: ClientContentActor) {
    if (!actor.displayPermissions.includes('DISPLAY_CLIENT_CONTENT_SUBMIT'))
      throw new ForbiddenException(
        "Droit de proposer des contenus d'affichage requis.",
      );
  }

  private clientBuildings(actor: ClientContentActor) {
    const broad = new Set(actor.buildingIds);
    return actor.displayBuildingIds.filter((id) => broad.has(id));
  }

  async clientList(actor: ClientContentActor) {
    this.requireClientSubmit(actor);
    const [rows, setting] = await Promise.all([
      this.prisma.displayContent.findMany({
        where: {
          source: 'CLIENT',
          clientId: actor.clientId,
          organizationId: actor.organizationId,
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.displayRotationSetting.findUnique({
        where: { clientId: actor.clientId },
      }),
    ]);
    return {
      rotation: setting
        ? {
            enabled: setting.enabled,
            planSeconds: setting.planSeconds,
            communicationSeconds: setting.communicationSeconds,
            safetySeconds: setting.safetySeconds,
          }
        : {
            enabled: false,
            planSeconds: 40,
            communicationSeconds: 10,
            safetySeconds: 10,
          },
      contents: rows.map((row) => this.publicView(row)),
      coroContents:
        setting?.enabled && setting.includeCoroContent
          ? (
              await this.prisma.displayContent.findMany({
                where: this.coroForClient(actor.clientId),
                orderBy: { createdAt: 'desc' },
                take: 100,
              })
            ).map((row) => this.publicView(row))
          : [],
    };
  }

  private coroForClient(clientId: string): Prisma.DisplayContentWhereInput {
    return {
      source: 'CORO',
      status: 'APPROVED',
      OR: [
        { targetClientIds: { isEmpty: true } },
        { targetClientIds: { has: clientId } },
      ],
    };
  }

  async clientSubmit(actor: ClientContentActor, input: ContentUploadInput) {
    this.requireClientSubmit(actor);
    const parsed = this.parseInput(input);
    const allowed = new Set(this.clientBuildings(actor));
    const targetBuildingIds = [...new Set(input.targetBuildingIds ?? [])];
    if (targetBuildingIds.some((id) => !allowed.has(id)))
      throw new ForbiddenException('Bâtiment non autorisé.');
    const { bytes, mimeType } = this.decodeImage(input.fileBase64);
    const clientUser = await this.prisma.clientUser.findUnique({
      where: { id: actor.sub },
      select: { firstName: true, lastName: true },
    });
    const stored = await this.store(
      bytes,
      mimeType,
      `client-${actor.clientId}`,
    );
    return this.prisma
      .$transaction(async (tx) => {
        const row = await tx.displayContent.create({
          data: {
            source: 'CLIENT',
            organizationId: actor.organizationId,
            clientId: actor.clientId,
            ...parsed,
            ...stored,
            mimeType,
            targetBuildingIds,
            status: 'PENDING_REVIEW',
            submittedByClientUserId: actor.sub,
            submittedByName:
              `${clientUser?.firstName ?? ''} ${clientUser?.lastName ?? ''}`.trim() ||
              'Client',
          },
        });
        await this.audit.record(tx, {
          actorType: 'CLIENT_USER',
          actorClientUserId: actor.sub,
          organizationId: actor.organizationId,
          action: 'DISPLAY_CONTENT_SUBMITTED',
          targetType: 'DisplayContent',
          targetId: row.id,
          targetLabel: row.title,
          afterData: {
            kind: row.kind,
            sponsored: row.sponsored,
            sha256: row.sha256,
          },
        });
        return row;
      })
      .then(async (row) => {
        await this.notifyReviewers(row.title, actor.organizationId);
        return this.publicView(row);
      });
  }

  async clientRetire(actor: ClientContentActor, id: string) {
    this.requireClientSubmit(actor);
    const row = await this.prisma.displayContent.findFirst({
      where: {
        id,
        source: 'CLIENT',
        clientId: actor.clientId,
        organizationId: actor.organizationId,
      },
    });
    if (!row) throw new NotFoundException('Contenu introuvable.');
    if (row.status === 'RETIRED') return this.publicView(row);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.displayContent.update({
        where: { id },
        data: { status: 'RETIRED' },
      });
      await this.audit.record(tx, {
        actorType: 'CLIENT_USER',
        actorClientUserId: actor.sub,
        organizationId: actor.organizationId,
        action: 'DISPLAY_CONTENT_RETIRED',
        targetType: 'DisplayContent',
        targetId: id,
        targetLabel: row.title,
      });
      return this.publicView(updated);
    });
  }

  async clientFile(actor: ClientContentActor, id: string) {
    this.requireClientSubmit(actor);
    const row = await this.prisma.displayContent.findFirst({
      where: {
        id,
        OR: [
          {
            source: 'CLIENT',
            clientId: actor.clientId,
            organizationId: actor.organizationId,
          },
          this.coroForClient(actor.clientId),
        ],
      },
    });
    if (!row) throw new NotFoundException('Contenu introuvable.');
    return this.readFile(row);
  }

  // ── Super administrateur (CORO) ─────────────────────────────────────

  private async clientNames(ids: string[]) {
    if (!ids.length) return new Map<string, string>();
    const clients = await this.prisma.client.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(clients.map((c) => [c.id, c.name]));
  }

  async adminList(status?: string) {
    const where: Prisma.DisplayContentWhereInput = {};
    if (
      status &&
      ['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'RETIRED'].includes(status)
    )
      where.status = status as Prisma.DisplayContentWhereInput['status'];
    const rows = await this.prisma.displayContent.findMany({
      where,
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const names = await this.clientNames([
      ...new Set(
        rows
          .flatMap((r) => [r.clientId, ...r.targetClientIds])
          .filter(Boolean) as string[],
      ),
    ]);
    return rows.map((row) => ({
      ...this.publicView(row),
      clientName: row.clientId ? (names.get(row.clientId) ?? null) : null,
      targetClientNames: row.targetClientIds.map((id) => names.get(id) ?? id),
    }));
  }

  async adminCreate(userId: string, input: ContentUploadInput) {
    const parsed = this.parseInput(input);
    const { bytes, mimeType } = this.decodeImage(input.fileBase64);
    const targetClientIds = [...new Set(input.targetClientIds ?? [])];
    if (targetClientIds.length) {
      const found = await this.prisma.client.count({
        where: { id: { in: targetClientIds } },
      });
      if (found !== targetClientIds.length)
        throw new BadRequestException('Client ciblé introuvable.');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true },
    });
    const stored = await this.store(bytes, mimeType, 'coro');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.displayContent.create({
        data: {
          source: 'CORO',
          ...parsed,
          ...stored,
          mimeType,
          targetClientIds,
          status: 'APPROVED',
          submittedByUserId: userId,
          submittedByName:
            `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim() || 'CORO',
          reviewedByUserId: userId,
          reviewedAt: new Date(),
          reviewNote: 'Contenu CORO publié par le super administrateur.',
        },
      });
      await this.audit.record(tx, {
        actorUserId: userId,
        action: 'DISPLAY_CONTENT_CORO_PUBLISHED',
        targetType: 'DisplayContent',
        targetId: row.id,
        targetLabel: row.title,
        afterData: {
          kind: row.kind,
          sponsored: row.sponsored,
          targetClientIds,
        },
      });
      return this.publicView(row);
    });
  }

  async adminReview(
    userId: string,
    id: string,
    decision: string,
    note?: string,
  ) {
    if (decision !== 'APPROVE' && decision !== 'REJECT')
      throw new BadRequestException('Décision invalide.');
    const reason = (note ?? '').trim().slice(0, 500);
    if (decision === 'REJECT' && reason.length < 3)
      throw new BadRequestException('Raison du refus requise.');
    const row = await this.prisma.displayContent.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Contenu introuvable.');
    if (row.status !== 'PENDING_REVIEW')
      throw new ConflictException(
        "Ce contenu n'est plus en attente d'approbation.",
      );
    return this.prisma
      .$transaction(async (tx) => {
        const changed = await tx.displayContent.updateMany({
          where: { id, status: 'PENDING_REVIEW' },
          data: {
            status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
            reviewedByUserId: userId,
            reviewedAt: new Date(),
            reviewNote: reason || null,
          },
        });
        if (!changed.count) throw new ConflictException('Décision déjà prise.');
        await this.audit.record(tx, {
          actorUserId: userId,
          organizationId: row.organizationId ?? undefined,
          action:
            decision === 'APPROVE'
              ? 'DISPLAY_CONTENT_APPROVED'
              : 'DISPLAY_CONTENT_REJECTED',
          targetType: 'DisplayContent',
          targetId: id,
          targetLabel: row.title,
          reason: reason || undefined,
        });
        return tx.displayContent.findUniqueOrThrow({ where: { id } });
      })
      .then(async (updated) => {
        if (updated.source === 'CLIENT') await this.notifyAdvisors(updated);
        return this.publicView(updated);
      });
  }

  async adminRetire(userId: string, id: string) {
    const row = await this.prisma.displayContent.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Contenu introuvable.');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.displayContent.update({
        where: { id },
        data: { status: 'RETIRED' },
      });
      await this.audit.record(tx, {
        actorUserId: userId,
        organizationId: row.organizationId ?? undefined,
        action: 'DISPLAY_CONTENT_RETIRED',
        targetType: 'DisplayContent',
        targetId: id,
        targetLabel: row.title,
      });
      return this.publicView(updated);
    });
  }

  async adminFile(id: string) {
    const row = await this.prisma.displayContent.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Contenu introuvable.');
    return this.readFile(row);
  }

  /** Clients ayant au moins un emplacement Display, avec leur réglage de rotation. */
  async adminSettings() {
    const locations = await this.prisma.displayLocation.findMany({
      where: { status: 'ACTIVE' },
      select: { buildingId: true },
    });
    const buildingIds = [...new Set(locations.map((l) => l.buildingId))];
    const buildings = await this.prisma.building.findMany({
      where: { id: { in: buildingIds } },
      select: { id: true, clientId: true },
    });
    const screensByClient = new Map<string, number>();
    for (const loc of locations) {
      const clientId = buildings.find((b) => b.id === loc.buildingId)?.clientId;
      if (clientId)
        screensByClient.set(clientId, (screensByClient.get(clientId) ?? 0) + 1);
    }
    const clientIds = [...screensByClient.keys()];
    const [clients, settings] = await Promise.all([
      this.prisma.client.findMany({
        where: { id: { in: clientIds } },
        select: {
          id: true,
          name: true,
          organizationId: true,
          organization: { select: { name: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.displayRotationSetting.findMany({
        where: { clientId: { in: clientIds } },
      }),
    ]);
    return clients.map((client) => {
      const s = settings.find((x) => x.clientId === client.id);
      return {
        clientId: client.id,
        clientName: client.name,
        organizationName: client.organization?.name ?? null,
        screens: screensByClient.get(client.id) ?? 0,
        enabled: s?.enabled ?? false,
        includeCoroContent: s?.includeCoroContent ?? true,
        planSeconds: s?.planSeconds ?? 40,
        communicationSeconds: s?.communicationSeconds ?? 10,
        safetySeconds: s?.safetySeconds ?? 10,
        coroRevenueSharePercent: s?.coroRevenueSharePercent ?? 0,
        updatedAt: s?.updatedAt ?? null,
      };
    });
  }

  async adminUpdateSetting(
    userId: string,
    clientId: string,
    input: RotationSettingInput,
  ) {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true, name: true, organizationId: true },
    });
    if (!client) throw new NotFoundException('Client introuvable.');
    const current = await this.prisma.displayRotationSetting.findUnique({
      where: { clientId },
    });
    const share =
      input.coroRevenueSharePercent ?? current?.coroRevenueSharePercent ?? 0;
    if (!Number.isInteger(share) || share < 0 || share > 100)
      throw new BadRequestException('Part CORO invalide (0 à 100 %).');
    const data = {
      enabled: input.enabled ?? current?.enabled ?? false,
      includeCoroContent:
        input.includeCoroContent ?? current?.includeCoroContent ?? true,
      planSeconds: clampSeconds(
        input.planSeconds,
        current?.planSeconds ?? 40,
        20,
        600,
      ),
      communicationSeconds: clampSeconds(
        input.communicationSeconds,
        current?.communicationSeconds ?? 10,
        5,
        120,
      ),
      safetySeconds: clampSeconds(
        input.safetySeconds,
        current?.safetySeconds ?? 10,
        5,
        120,
      ),
      coroRevenueSharePercent: share,
      updatedByUserId: userId,
    };
    return this.prisma.$transaction(async (tx) => {
      const saved = await tx.displayRotationSetting.upsert({
        where: { clientId },
        create: { clientId, organizationId: client.organizationId, ...data },
        update: data,
      });
      await this.audit.record(tx, {
        actorUserId: userId,
        organizationId: client.organizationId,
        action: 'DISPLAY_ROTATION_SETTING_UPDATED',
        targetType: 'Client',
        targetId: clientId,
        targetLabel: client.name,
        beforeData: current
          ? {
              enabled: current.enabled,
              planSeconds: current.planSeconds,
              communicationSeconds: current.communicationSeconds,
              safetySeconds: current.safetySeconds,
              coroRevenueSharePercent: current.coroRevenueSharePercent,
            }
          : undefined,
        afterData: {
          enabled: saved.enabled,
          planSeconds: saved.planSeconds,
          communicationSeconds: saved.communicationSeconds,
          safetySeconds: saved.safetySeconds,
          coroRevenueSharePercent: saved.coroRevenueSharePercent,
        },
      });
      return saved;
    });
  }

  /** Rapport de diffusion (base des redevances) sur une période. */
  async adminReport(fromIso?: string, toIso?: string) {
    const to = toIso ? new Date(toIso) : new Date();
    const from = fromIso
      ? new Date(fromIso)
      : new Date(to.getTime() - 30 * 86400000);
    if (isNaN(from.getTime()) || isNaN(to.getTime()))
      throw new BadRequestException('Période invalide.');
    const rows = await this.prisma.displayContentPlay.groupBy({
      by: ['contentId', 'clientId'],
      where: { day: { gte: utcDay(from), lte: utcDay(to) } },
      _sum: { plays: true, seconds: true },
    });
    const contentIds = [...new Set(rows.map((r) => r.contentId))];
    const clientIds = [...new Set(rows.map((r) => r.clientId))];
    const [contents, names, settings] = await Promise.all([
      this.prisma.displayContent.findMany({
        where: { id: { in: contentIds } },
        select: {
          id: true,
          title: true,
          kind: true,
          source: true,
          sponsored: true,
          advertiserName: true,
          clientId: true,
        },
      }),
      this.clientNames(clientIds),
      this.prisma.displayRotationSetting.findMany({
        where: { clientId: { in: clientIds } },
      }),
    ]);
    return {
      from: utcDay(from).toISOString().slice(0, 10),
      to: utcDay(to).toISOString().slice(0, 10),
      rows: rows
        .map((r) => {
          const content = contents.find((c) => c.id === r.contentId);
          return {
            contentId: r.contentId,
            title: content?.title ?? '—',
            kind: content?.kind ?? null,
            source: content?.source ?? null,
            sponsored: content?.sponsored ?? false,
            advertiserName: content?.advertiserName ?? null,
            clientId: r.clientId,
            clientName: names.get(r.clientId) ?? r.clientId,
            plays: r._sum.plays ?? 0,
            seconds: r._sum.seconds ?? 0,
            coroRevenueSharePercent:
              content?.source === 'CLIENT' && content.sponsored
                ? (settings.find((s) => s.clientId === r.clientId)
                    ?.coroRevenueSharePercent ?? 0)
                : content?.source === 'CORO' && content.sponsored
                  ? 100
                  : null,
          };
        })
        .sort((a, b) => b.seconds - a.seconds),
    };
  }

  /** Installe des contenus fictifs « DÉMO » pour un client et active sa rotation. */
  async adminInstallDemo(userId: string, clientId: string) {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true, name: true, organizationId: true },
    });
    if (!client) throw new NotFoundException('Client introuvable.');
    const existing = await this.prisma.displayContent.findMany({
      where: {
        targetClientIds: { has: clientId },
        title: { startsWith: 'DÉMO — ' },
        status: { not: 'RETIRED' },
      },
      select: { title: true },
    });
    const present = new Set(existing.map((e) => e.title));
    let created = 0;
    for (const demo of DEMO_DISPLAY_CONTENTS) {
      if (present.has(demo.title)) continue;
      const bytes = Buffer.from(demo.svg, 'utf8');
      const stored = await this.store(bytes, 'image/svg+xml', 'coro-demo');
      await this.prisma.displayContent.create({
        data: {
          source: 'CORO',
          kind: demo.kind,
          sponsored: demo.sponsored,
          advertiserName: demo.advertiserName,
          title: demo.title,
          ...stored,
          mimeType: 'image/svg+xml',
          targetClientIds: [clientId],
          status: 'APPROVED',
          submittedByUserId: userId,
          submittedByName: 'CORO (démonstration)',
          reviewedByUserId: userId,
          reviewedAt: new Date(),
          reviewNote: 'Contenu fictif de démonstration.',
        },
      });
      created++;
    }
    await this.adminUpdateSetting(userId, clientId, { enabled: true });
    return { created, alreadyPresent: present.size };
  }

  // ── Conseiller (application) ────────────────────────────────────────

  /** Bâtiments Display que le conseiller gère (droit DISPLAY_CONTENT_MANAGE + affectation). */
  private async advisorScope(actor: AdvisorActor, organizationId: string) {
    if (
      !actor?.userId ||
      (actor.organizationId !== organizationId && actor.role !== 'SUPER_ADMIN')
    )
      throw new ForbiddenException('Accès interdit.');
    if (actor.role === 'SUPER_ADMIN') {
      const buildings = await this.prisma.building.findMany({
        where: { organizationId },
        select: { id: true, name: true, clientId: true },
      });
      return buildings;
    }
    const user = await this.prisma.user.findFirst({
      where: {
        id: actor.userId,
        organizationId,
        isActive: true,
        displayPermissions: { hasSome: ADVISOR_CONTENT_PERMISSIONS as never[] },
      },
      select: { displayBuildingIds: true },
    });
    if (!user)
      throw new ForbiddenException(
        'Permission Display requise (contenus ou publication des plans).',
      );
    return this.prisma.building.findMany({
      where: { organizationId, id: { in: user.displayBuildingIds } },
      select: { id: true, name: true, clientId: true },
    });
  }

  async advisorWorkspace(actor: AdvisorActor, organizationId: string) {
    const buildings = await this.advisorScope(actor, organizationId);
    const clientIds = [...new Set(buildings.map((b) => b.clientId))];
    const [clients, settings, contents] = await Promise.all([
      this.prisma.client.findMany({
        where: { id: { in: clientIds }, organizationId },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.displayRotationSetting.findMany({
        where: { clientId: { in: clientIds } },
      }),
      this.prisma.displayContent.findMany({
        where: {
          status: { not: 'RETIRED' },
          OR: [
            { source: 'CLIENT', organizationId, clientId: { in: clientIds } },
            {
              source: 'CORO',
              status: 'APPROVED',
              OR: [
                { targetClientIds: { isEmpty: true } },
                { targetClientIds: { hasSome: clientIds } },
              ],
            },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
    ]);
    return clients.map((client) => {
      const setting = settings.find((x) => x.clientId === client.id);
      const includeCoro = setting?.includeCoroContent ?? true;
      return {
        clientId: client.id,
        clientName: client.name,
        buildings: buildings
          .filter((b) => b.clientId === client.id)
          .map((b) => ({ id: b.id, name: b.name })),
        rotation: {
          enabled: setting?.enabled ?? false,
          planSeconds: setting?.planSeconds ?? 40,
          communicationSeconds: setting?.communicationSeconds ?? 10,
          safetySeconds: setting?.safetySeconds ?? 10,
          includeCoroContent: includeCoro,
        },
        contents: contents
          .filter((c) =>
            c.source === 'CLIENT'
              ? c.clientId === client.id
              : includeCoro &&
                (c.targetClientIds.length === 0 ||
                  c.targetClientIds.includes(client.id)),
          )
          .map((c) => this.publicView(c)),
      };
    });
  }

  async advisorSubmit(
    actor: AdvisorActor,
    organizationId: string,
    clientId: string,
    input: ContentUploadInput,
  ) {
    const buildings = (await this.advisorScope(actor, organizationId)).filter(
      (b) => b.clientId === clientId,
    );
    if (!buildings.length)
      throw new ForbiddenException('Client hors de votre périmètre Display.');
    const parsed = this.parseInput(input);
    const allowed = new Set(buildings.map((b) => b.id));
    const targetBuildingIds = [...new Set(input.targetBuildingIds ?? [])];
    if (targetBuildingIds.some((id) => !allowed.has(id)))
      throw new ForbiddenException('Bâtiment non autorisé.');
    const { bytes, mimeType } = this.decodeImage(input.fileBase64);
    const user = await this.prisma.user.findUnique({
      where: { id: actor.userId },
      select: { firstName: true, lastName: true },
    });
    const stored = await this.store(bytes, mimeType, `client-${clientId}`);
    const approvedDirectly = actor.role === 'SUPER_ADMIN';
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.displayContent.create({
        data: {
          source: 'CLIENT',
          organizationId,
          clientId,
          ...parsed,
          ...stored,
          mimeType,
          targetBuildingIds,
          status: approvedDirectly ? 'APPROVED' : 'PENDING_REVIEW',
          submittedByUserId: actor.userId,
          submittedByName:
            `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim() ||
            'Conseiller',
          ...(approvedDirectly
            ? {
                reviewedByUserId: actor.userId,
                reviewedAt: new Date(),
                reviewNote: 'Ajouté et approuvé par CORO.',
              }
            : {}),
        },
      });
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        organizationId,
        action: 'DISPLAY_CONTENT_SUBMITTED',
        targetType: 'DisplayContent',
        targetId: created.id,
        targetLabel: created.title,
        afterData: {
          clientId,
          kind: created.kind,
          sponsored: created.sponsored,
          sha256: created.sha256,
        },
      });
      return created;
    });
    if (!approvedDirectly)
      await this.notifyReviewers(row.title, organizationId);
    return this.publicView(row);
  }

  private async advisorContent(
    actor: AdvisorActor,
    organizationId: string,
    id: string,
  ) {
    const buildings = await this.advisorScope(actor, organizationId);
    const clientIds = buildings.map((b) => b.clientId);
    const row = await this.prisma.displayContent.findFirst({
      where: {
        id,
        OR: [
          { source: 'CLIENT', organizationId, clientId: { in: clientIds } },
          { source: 'CORO', status: 'APPROVED' },
        ],
      },
    });
    if (!row) throw new NotFoundException('Contenu introuvable.');
    return row;
  }

  async advisorFile(actor: AdvisorActor, organizationId: string, id: string) {
    return this.readFile(await this.advisorContent(actor, organizationId, id));
  }

  async advisorRetire(actor: AdvisorActor, organizationId: string, id: string) {
    const row = await this.advisorContent(actor, organizationId, id);
    if (row.source !== 'CLIENT')
      throw new ForbiddenException('Seul CORO retire ses contenus.');
    if (row.status === 'RETIRED') return this.publicView(row);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.displayContent.update({
        where: { id },
        data: { status: 'RETIRED' },
      });
      await this.audit.record(tx, {
        actorUserId: actor.userId,
        organizationId,
        action: 'DISPLAY_CONTENT_RETIRED',
        targetType: 'DisplayContent',
        targetId: id,
        targetLabel: row.title,
      });
      return this.publicView(updated);
    });
  }

  // ── Notifications (application) ─────────────────────────────────────

  /** Prévient les super administrateurs qu'un contenu attend l'approbation de CORO. */
  async notifyReviewers(title: string, organizationId: string) {
    try {
      const admins = await this.prisma.user.findMany({
        where: { role: 'SUPER_ADMIN', isActive: true },
        select: { id: true, organizationId: true },
      });
      if (!admins.length) return;
      await this.prisma.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          organizationId: a.organizationId ?? organizationId,
          type: 'DISPLAY_CONTENT_REVIEW',
          title: "Contenu d'affichage à approuver",
          message: title,
          link: '/admin/display-content',
        })),
      });
    } catch {
      // Une notification manquée ne bloque jamais le dépôt : la file d'approbation reste la référence.
    }
  }

  /** Prévient les conseillers du client de la décision de CORO. */
  private async notifyAdvisors(row: {
    title: string;
    status: string;
    organizationId: string | null;
    clientId: string | null;
    reviewNote: string | null;
  }) {
    if (!row.organizationId || !row.clientId) return;
    try {
      const buildings = await this.prisma.building.findMany({
        where: { clientId: row.clientId },
        select: { id: true },
      });
      const advisors = await this.prisma.user.findMany({
        where: {
          organizationId: row.organizationId,
          isActive: true,
          displayPermissions: {
            hasSome: ADVISOR_CONTENT_PERMISSIONS as never[],
          },
          displayBuildingIds: { hasSome: buildings.map((b) => b.id) },
        },
        select: { id: true },
      });
      if (!advisors.length) return;
      const refused = row.status === 'REJECTED';
      await this.prisma.notification.createMany({
        data: advisors.map((a) => ({
          userId: a.id,
          organizationId: row.organizationId!,
          type: refused
            ? 'DISPLAY_CONTENT_REJECTED'
            : 'DISPLAY_CONTENT_APPROVED',
          title: refused
            ? "Contenu d'affichage refusé par CORO"
            : "Contenu d'affichage approuvé par CORO",
          message:
            refused && row.reviewNote
              ? `${row.title} — ${row.reviewNote}`
              : row.title,
          link: '/display',
        })),
      });
    } catch {
      // Sans effet sur la décision elle-même.
    }
  }

  // ── Écrans ──────────────────────────────────────────────────────────

  private async emergencyHold(session: ScreenSession) {
    const [incident, command] = await Promise.all([
      this.prisma.incidentEvent.findFirst({
        where: {
          buildingId: session.buildingId,
          status: { in: ACTIVE_INCIDENT_STATUSES as never[] },
        },
        select: { id: true },
      }),
      this.prisma.displayOperationalCommand.findFirst({
        where: {
          organizationId: session.organizationId,
          buildingId: session.buildingId,
          type: { in: EMERGENCY_COMMAND_TYPES as never[] },
          closedAt: null,
          status: { notIn: CLOSED_COMMAND_STATUSES as never[] },
        },
        select: { id: true },
      }),
    ]);
    return Boolean(incident || command);
  }

  private eligibleWhere(
    clientId: string,
    buildingId: string,
    includeCoro: boolean,
    now: Date,
  ): Prisma.DisplayContentWhereInput {
    const window: Prisma.DisplayContentWhereInput[] = [
      { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
      { OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
      {
        OR: [
          { targetBuildingIds: { isEmpty: true } },
          { targetBuildingIds: { has: buildingId } },
        ],
      },
    ];
    const sources: Prisma.DisplayContentWhereInput[] = [
      { source: 'CLIENT', clientId },
    ];
    if (includeCoro)
      sources.push({
        source: 'CORO',
        OR: [
          { targetClientIds: { isEmpty: true } },
          { targetClientIds: { has: clientId } },
        ],
      });
    return { status: 'APPROVED', AND: [...window, { OR: sources }] };
  }

  private async screenClient(session: ScreenSession) {
    const building = await this.prisma.building.findUnique({
      where: { id: session.buildingId },
      select: { clientId: true },
    });
    return building?.clientId ?? null;
  }

  /** Rotation à diffuser sur un écran ; null si désactivée ou si une urgence/exercice est en cours. */
  async forScreen(session: ScreenSession, contentPath: (id: string) => string) {
    const clientId = await this.screenClient(session);
    if (!clientId) return { rotation: null, emergencyHold: false };
    const setting = await this.prisma.displayRotationSetting.findUnique({
      where: { clientId },
    });
    if (!setting?.enabled) return { rotation: null, emergencyHold: false };
    if (await this.emergencyHold(session))
      return { rotation: null, emergencyHold: true };
    const rows = await this.prisma.displayContent.findMany({
      where: this.eligibleWhere(
        clientId,
        session.buildingId,
        setting.includeCoroContent,
        new Date(),
      ),
      orderBy: [{ source: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, kind: true, sha256: true, mimeType: true },
      take: 50,
    });
    const item = (r: (typeof rows)[number]) => ({
      id: r.id,
      sha256: r.sha256,
      mimeType: r.mimeType,
      contentPath: contentPath(r.id),
    });
    return {
      emergencyHold: false,
      rotation: {
        planSeconds: setting.planSeconds,
        communicationSeconds: setting.communicationSeconds,
        safetySeconds: setting.safetySeconds,
        communication: rows.filter((r) => r.kind === 'COMMUNICATION').map(item),
        safety: rows.filter((r) => r.kind === 'SAFETY').map(item),
      },
    };
  }

  async screenFile(session: ScreenSession, contentId: string) {
    const clientId = await this.screenClient(session);
    if (!clientId) throw new NotFoundException('Contenu indisponible.');
    const setting = await this.prisma.displayRotationSetting.findUnique({
      where: { clientId },
    });
    const row = await this.prisma.displayContent.findFirst({
      where: {
        id: contentId,
        ...this.eligibleWhere(
          clientId,
          session.buildingId,
          setting?.includeCoroContent ?? true,
          new Date(),
        ),
      },
    });
    if (!row || !setting?.enabled)
      throw new NotFoundException('Contenu indisponible.');
    return this.readFile(row);
  }

  /** Enregistre la preuve de diffusion envoyée par un écran (agrégée par jour). */
  async recordPlays(
    session: ScreenSession,
    items: Array<{ contentId?: unknown; plays?: unknown; seconds?: unknown }>,
  ) {
    if (!Array.isArray(items) || items.length > 50)
      throw new BadRequestException('Relevé de diffusion invalide.');
    const clientId = await this.screenClient(session);
    if (!clientId) return { accepted: 0 };
    const clean = items
      .map((i) => ({
        contentId: typeof i.contentId === 'string' ? i.contentId : '',
        plays: Number(i.plays),
        seconds: Number(i.seconds),
      }))
      .filter(
        (i) =>
          i.contentId &&
          Number.isInteger(i.plays) &&
          i.plays > 0 &&
          i.plays <= 2000 &&
          Number.isInteger(i.seconds) &&
          i.seconds >= 0 &&
          i.seconds <= 86400,
      );
    if (!clean.length) return { accepted: 0 };
    const known = await this.prisma.displayContent.findMany({
      where: { id: { in: clean.map((c) => c.contentId) } },
      select: { id: true },
    });
    const knownIds = new Set(known.map((k) => k.id));
    const day = utcDay();
    let accepted = 0;
    for (const item of clean) {
      if (!knownIds.has(item.contentId)) continue;
      await this.prisma.displayContentPlay.upsert({
        where: {
          contentId_locationId_day: {
            contentId: item.contentId,
            locationId: session.locationId,
            day,
          },
        },
        create: {
          contentId: item.contentId,
          organizationId: session.organizationId,
          clientId,
          buildingId: session.buildingId,
          locationId: session.locationId,
          day,
          plays: item.plays,
          seconds: item.seconds,
        },
        update: {
          plays: { increment: item.plays },
          seconds: { increment: item.seconds },
        },
      });
      accepted++;
    }
    return { accepted };
  }
}
