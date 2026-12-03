import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

export const REQUEST_TYPES = [
  'NEW_SCREEN',
  'PLAN_CHANGE',
  'MOVE_SCREEN',
  'REMOVE_SCREEN',
  'SCREEN_DOWN',
  'OTHER',
] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];
const OPEN_STATUSES = ['RECEIVED', 'PLANNED', 'IN_PROGRESS'];
const TYPE_LABELS: Record<RequestType, string> = {
  NEW_SCREEN: 'Nouvel écran',
  PLAN_CHANGE: 'Modification du plan',
  MOVE_SCREEN: 'Déplacement d’un écran',
  REMOVE_SCREEN: 'Retrait d’un écran',
  SCREEN_DOWN: 'Écran en panne',
  OTHER: 'Autre demande',
};
const STATUS_LABELS: Record<string, string> = {
  RECEIVED: 'Reçue',
  PLANNED: 'Planifiée',
  IN_PROGRESS: 'En cours',
  DONE: 'Terminée',
  REFUSED: 'Refusée',
  CANCELLED: 'Annulée',
};
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export interface ClientRequestActor {
  sub: string;
  organizationId: string;
  clientId: string;
  buildingIds: string[];
  displayBuildingIds: string[];
  displayPermissions: string[];
}

export interface ClientRequestInput {
  type?: string;
  buildingId?: string;
  locationId?: string | null;
  publicationId?: string | null;
  pointX?: number | null;
  pointY?: number | null;
  floorLabel?: string | null;
  desiredPlace?: string | null;
  description?: string;
  photoBase64?: string | null;
}

export interface RequestUpdateInput {
  status?: string;
  plannedFor?: string | null;
  refusalReason?: string | null;
}

function detectPhoto(bytes: Buffer): string | null {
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

/** Demandes de mise en service CORO Display : le client demande, CORO réalise. */
@Injectable()
export class DisplayServiceRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AdminAuditService,
  ) {}

  typeLabel(type: string) {
    return TYPE_LABELS[type as RequestType] ?? type;
  }

  // ── Portail client ──────────────────────────────────────────────────

  private clientBuildings(actor: ClientRequestActor) {
    if (!actor.displayPermissions.includes('DISPLAY_CLIENT_PLAN_READ'))
      throw new ForbiddenException('Accès CORO Display requis.');
    const broad = new Set(actor.buildingIds);
    return actor.displayBuildingIds.filter((id) => broad.has(id));
  }

  async clientList(actor: ClientRequestActor) {
    this.clientBuildings(actor);
    const rows = await this.prisma.displayServiceRequest.findMany({
      where: { clientId: actor.clientId, organizationId: actor.organizationId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    return rows.map((r) => this.clientView(r));
  }

  private clientView<T extends { photoStorageKey: string | null }>(r: T) {
    const {
      photoStorageKey,
      billingAmountCents: _amount,
      billingNote: _note,
      billedAt: _billedAt,
      billedByUserId: _billedBy,
      billable: _billable,
      ...rest
    } = r as T & {
      billingAmountCents?: unknown;
      billingNote?: unknown;
      billedAt?: unknown;
      billedByUserId?: unknown;
      billable?: unknown;
    };
    return { ...rest, hasPhoto: Boolean(photoStorageKey) };
  }

  private async nextReference(tx: {
    displayServiceRequest: { count: (a: unknown) => Promise<number> };
  }) {
    const year = new Date().getFullYear();
    const count = await tx.displayServiceRequest.count({
      where: { reference: { startsWith: `DS-${year}-` } },
    } as never);
    return `DS-${year}-${String(count + 1).padStart(3, '0')}`;
  }

  async clientCreate(actor: ClientRequestActor, input: ClientRequestInput) {
    const allowed = new Set(this.clientBuildings(actor));
    const type = input.type as RequestType;
    if (!REQUEST_TYPES.includes(type))
      throw new BadRequestException('Type de demande invalide.');
    if (!input.buildingId || !allowed.has(input.buildingId))
      throw new ForbiddenException('Bâtiment non autorisé.');
    const description = (input.description ?? '').trim();
    if (description.length < 5 || description.length > 3000)
      throw new BadRequestException(
        'Décrivez votre demande (5 à 3000 caractères).',
      );
    if (
      ['PLAN_CHANGE', 'MOVE_SCREEN', 'REMOVE_SCREEN', 'SCREEN_DOWN'].includes(
        type,
      ) &&
      !input.locationId
    )
      throw new BadRequestException('Choisissez l’écran concerné.');
    if (input.locationId) {
      const location = await this.prisma.displayLocation.findFirst({
        where: {
          id: input.locationId,
          buildingId: input.buildingId,
          organizationId: actor.organizationId,
        },
        select: { id: true },
      });
      if (!location) throw new NotFoundException('Écran introuvable.');
    }
    const point =
      input.pointX != null && input.pointY != null
        ? { x: Number(input.pointX), y: Number(input.pointY) }
        : null;
    if (
      point &&
      !(point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)
    )
      throw new BadRequestException('Point sur le plan invalide.');

    let photo: { key: string; mime: string } | null = null;
    if (input.photoBase64) {
      const raw = input.photoBase64.includes(',')
        ? input.photoBase64.split(',').pop()!
        : input.photoBase64;
      const bytes = Buffer.from(raw, 'base64');
      if (!bytes.length || bytes.length > MAX_PHOTO_BYTES)
        throw new BadRequestException('Photo trop lourde (8 Mo maximum).');
      const mime = detectPhoto(bytes);
      if (!mime) throw new BadRequestException('Photo : PNG, JPEG ou WebP.');
      const digest = createHash('sha256').update(bytes).digest('hex');
      const key = `tenant-${actor.organizationId}/display-requests/${randomUUID()}-${digest.slice(0, 16)}.${mime.split('/')[1]}`;
      await this.storage.uploadPrivateImmutable(bytes, key, mime);
      photo = { key, mime };
    }
    const clientUser = await this.prisma.clientUser.findUnique({
      where: { id: actor.sub },
      select: { firstName: true, lastName: true },
    });
    const name =
      `${clientUser?.firstName ?? ''} ${clientUser?.lastName ?? ''}`.trim() ||
      'Client';
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('display-service-request-reference', 0))`;
      const row = await tx.displayServiceRequest.create({
        data: {
          reference: await this.nextReference(tx as never),
          organizationId: actor.organizationId,
          clientId: actor.clientId,
          buildingId: input.buildingId!,
          locationId: input.locationId ?? null,
          publicationId: input.publicationId ?? null,
          pointX: point?.x ?? null,
          pointY: point?.y ?? null,
          type,
          floorLabel: (input.floorLabel ?? '').trim().slice(0, 120) || null,
          desiredPlace: (input.desiredPlace ?? '').trim().slice(0, 300) || null,
          description,
          photoStorageKey: photo?.key ?? null,
          photoMimeType: photo?.mime ?? null,
          requestedByClientUserId: actor.sub,
          requestedByName: name,
        },
        include: { messages: true },
      });
      await this.audit.record(tx, {
        actorType: 'CLIENT_USER',
        actorClientUserId: actor.sub,
        organizationId: actor.organizationId,
        action: 'DISPLAY_SERVICE_REQUEST_CREATED',
        targetType: 'DisplayServiceRequest',
        targetId: row.id,
        targetLabel: `${row.reference} — ${TYPE_LABELS[type]}`,
      });
      return row;
    });
    await this.notifyCoro(
      `${created.reference} — ${TYPE_LABELS[type]}`,
      'Nouvelle demande Display',
      actor.organizationId,
    );
    return this.clientView(created);
  }

  private async clientRequest(actor: ClientRequestActor, id: string) {
    this.clientBuildings(actor);
    const row = await this.prisma.displayServiceRequest.findFirst({
      where: {
        id,
        clientId: actor.clientId,
        organizationId: actor.organizationId,
      },
    });
    if (!row) throw new NotFoundException('Demande introuvable.');
    return row;
  }

  async clientMessage(actor: ClientRequestActor, id: string, body?: string) {
    const row = await this.clientRequest(actor, id);
    const text = (body ?? '').trim();
    if (text.length < 1 || text.length > 2000)
      throw new BadRequestException('Message vide ou trop long.');
    const clientUser = await this.prisma.clientUser.findUnique({
      where: { id: actor.sub },
      select: { firstName: true, lastName: true },
    });
    await this.prisma.displayServiceRequestMessage.create({
      data: {
        requestId: row.id,
        authorType: 'CLIENT',
        authorName:
          `${clientUser?.firstName ?? ''} ${clientUser?.lastName ?? ''}`.trim() ||
          'Client',
        body: text,
      },
    });
    await this.prisma.displayServiceRequest.update({
      where: { id: row.id },
      data: { updatedAt: new Date() },
    });
    await this.notifyCoro(
      `${row.reference} — ${text.slice(0, 120)}`,
      'Message du client (Display)',
      actor.organizationId,
    );
    return { ok: true };
  }

  async clientCancel(actor: ClientRequestActor, id: string) {
    const row = await this.clientRequest(actor, id);
    if (row.status !== 'RECEIVED')
      throw new ConflictException(
        'Seule une demande pas encore planifiée peut être annulée.',
      );
    await this.prisma.displayServiceRequest.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
    return { ok: true };
  }

  async clientPhoto(actor: ClientRequestActor, id: string) {
    return this.readPhoto(await this.clientRequest(actor, id));
  }

  private async readPhoto(row: {
    photoStorageKey: string | null;
    photoMimeType: string | null;
  }) {
    if (!row.photoStorageKey || !row.photoMimeType)
      throw new NotFoundException('Aucune photo.');
    const bytes = await this.storage.downloadPrivate(row.photoStorageKey);
    return {
      bytes,
      mimeType: row.photoMimeType,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  }

  // ── CORO (super administrateur) ─────────────────────────────────────

  async adminList(scope?: string) {
    const where =
      scope === 'open'
        ? { status: { in: OPEN_STATUSES as never[] } }
        : scope === 'billing'
          ? { billable: true }
          : {};
    const rows = await this.prisma.displayServiceRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    const [clients, buildings, locations] = await Promise.all([
      this.prisma.client.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.clientId))] } },
        select: { id: true, name: true },
      }),
      this.prisma.building.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.buildingId))] } },
        select: { id: true, name: true },
      }),
      this.prisma.displayLocation.findMany({
        where: {
          id: { in: rows.map((r) => r.locationId).filter(Boolean) as string[] },
        },
        select: {
          id: true,
          label: true,
          floorId: true,
          floor: { select: { name: true } },
        },
      }),
    ]);
    const urgency = (r: { status: string; type: string }) =>
      OPEN_STATUSES.includes(r.status) ? (r.type === 'SCREEN_DOWN' ? 0 : 1) : 2;
    return rows
      .map((r) => {
        const { photoStorageKey, ...rest } = r;
        const location = locations.find((l) => l.id === r.locationId);
        return {
          ...rest,
          hasPhoto: Boolean(photoStorageKey),
          clientName: clients.find((c) => c.id === r.clientId)?.name ?? '—',
          buildingName:
            buildings.find((b) => b.id === r.buildingId)?.name ?? '—',
          locationLabel: location?.label ?? null,
          floorId: location?.floorId ?? null,
          floorName: location?.floor.name ?? null,
        };
      })
      .sort(
        (a, b) =>
          urgency(a) - urgency(b) ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      );
  }

  async adminUpdate(userId: string, id: string, input: RequestUpdateInput) {
    const row = await this.prisma.displayServiceRequest.findUnique({
      where: { id },
    });
    if (!row) throw new NotFoundException('Demande introuvable.');
    const status = input.status;
    if (
      !status ||
      !['PLANNED', 'IN_PROGRESS', 'DONE', 'REFUSED'].includes(status)
    )
      throw new BadRequestException('Statut invalide.');
    if (!OPEN_STATUSES.includes(row.status))
      throw new ConflictException('Cette demande est déjà fermée.');
    const plannedFor = input.plannedFor ? new Date(input.plannedFor) : null;
    if (status === 'PLANNED' && (!plannedFor || isNaN(plannedFor.getTime())))
      throw new BadRequestException('Indiquez la date prévue.');
    const refusalReason = (input.refusalReason ?? '').trim().slice(0, 1000);
    if (status === 'REFUSED' && refusalReason.length < 3)
      throw new BadRequestException('Raison du refus requise.');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.displayServiceRequest.update({
        where: { id },
        data: {
          status: status as never,
          ...(status === 'PLANNED' ? { plannedFor } : {}),
          ...(status === 'REFUSED' ? { refusalReason } : {}),
          ...(status === 'DONE'
            ? {
                completedAt: new Date(),
                billable: row.type === 'NEW_SCREEN' ? true : row.billable,
              }
            : {}),
        },
      });
      await this.audit.record(tx, {
        actorUserId: userId,
        organizationId: row.organizationId,
        action: 'DISPLAY_SERVICE_REQUEST_STATUS',
        targetType: 'DisplayServiceRequest',
        targetId: id,
        targetLabel: row.reference,
        beforeData: { status: row.status },
        afterData: { status, plannedFor: plannedFor?.toISOString() ?? null },
        reason: refusalReason || undefined,
      });
      return updated;
    });
  }

  /** Appelé à la publication par l'assistant : la demande liée passe à Terminée. */
  async completeFromPublication(
    userId: string,
    id: string,
    publicationId: string,
    locationId: string,
  ) {
    const row = await this.prisma.displayServiceRequest.findUnique({
      where: { id },
    });
    if (!row || !OPEN_STATUSES.includes(row.status)) return null;
    const updated = await this.prisma.displayServiceRequest.update({
      where: { id },
      data: {
        status: 'DONE',
        completedAt: new Date(),
        completedPublicationId: publicationId,
        locationId: row.locationId ?? locationId,
        billable: row.type === 'NEW_SCREEN' ? true : row.billable,
      },
    });
    await this.prisma.displayServiceRequestMessage.create({
      data: {
        requestId: id,
        authorType: 'CORO',
        authorName: 'CORO',
        body: 'Le plan est en ligne sur l’écran. La demande est terminée.',
      },
    });
    await this.prisma.$transaction((tx) =>
      this.audit.record(tx, {
        actorUserId: userId,
        organizationId: row.organizationId,
        action: 'DISPLAY_SERVICE_REQUEST_COMPLETED',
        targetType: 'DisplayServiceRequest',
        targetId: id,
        targetLabel: row.reference,
        afterData: { publicationId },
      }),
    );
    return updated;
  }

  async adminMessage(userId: string, id: string, body?: string) {
    const row = await this.prisma.displayServiceRequest.findUnique({
      where: { id },
    });
    if (!row) throw new NotFoundException('Demande introuvable.');
    const text = (body ?? '').trim();
    if (text.length < 1 || text.length > 2000)
      throw new BadRequestException('Message vide ou trop long.');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true },
    });
    await this.prisma.displayServiceRequestMessage.create({
      data: {
        requestId: id,
        authorType: 'CORO',
        authorName:
          `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim() || 'CORO',
        body: text,
      },
    });
    await this.prisma.displayServiceRequest.update({
      where: { id },
      data: { updatedAt: new Date() },
    });
    return { ok: true };
  }

  async adminPhoto(id: string) {
    const row = await this.prisma.displayServiceRequest.findUnique({
      where: { id },
    });
    if (!row) throw new NotFoundException('Demande introuvable.');
    return this.readPhoto(row);
  }

  async adminBilling(
    userId: string,
    id: string,
    input: {
      billable?: boolean;
      amountCents?: number | null;
      note?: string | null;
      billed?: boolean;
    },
  ) {
    const row = await this.prisma.displayServiceRequest.findUnique({
      where: { id },
    });
    if (!row) throw new NotFoundException('Demande introuvable.');
    const amount =
      input.amountCents == null
        ? row.billingAmountCents
        : Number(input.amountCents);
    if (
      amount != null &&
      (!Number.isInteger(amount) || amount < 0 || amount > 100_000_000)
    )
      throw new BadRequestException('Montant invalide.');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.displayServiceRequest.update({
        where: { id },
        data: {
          billable: input.billable ?? row.billable,
          billingAmountCents: amount,
          billingNote:
            input.note === undefined
              ? row.billingNote
              : (input.note ?? '').trim().slice(0, 500) || null,
          ...(input.billed === true
            ? { billedAt: new Date(), billedByUserId: userId }
            : {}),
          ...(input.billed === false
            ? { billedAt: null, billedByUserId: null }
            : {}),
        },
      });
      await this.audit.record(tx, {
        actorUserId: userId,
        organizationId: row.organizationId,
        action: 'DISPLAY_SERVICE_REQUEST_BILLING',
        targetType: 'DisplayServiceRequest',
        targetId: id,
        targetLabel: row.reference,
        afterData: {
          billable: updated.billable,
          amountCents: updated.billingAmountCents,
          billed: Boolean(updated.billedAt),
        },
      });
      return updated;
    });
  }

  // ── Notifications ───────────────────────────────────────────────────

  private async notifyCoro(
    message: string,
    title: string,
    organizationId: string,
  ) {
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
          type: 'DISPLAY_SERVICE_REQUEST',
          title,
          message,
          link: '/admin/display',
        })),
      });
    } catch {
      // La file des demandes reste la référence si une notification échoue.
    }
  }

  statusLabel(status: string) {
    return STATUS_LABELS[status] ?? status;
  }
}
