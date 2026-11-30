import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Mandats documentaires entre organisations.
 *
 * Le client (organisation propriétaire) confie à une organisation partenaire
 * la production de ses documents de conformité pour certains bâtiments :
 * 1. le propriétaire crée le mandat et obtient un code d'invitation ;
 * 2. l'administrateur du partenaire accepte le code dans son app ;
 * 3. il associe chaque bâtiment couvert à un bâtiment de son organisation
 *    (existant ou créé à partir de la fiche du client) ;
 * 4. chaque plan qu'il approuve se publie dans les documents du bâtiment du
 *    client (PartnerMandatePublicationService) ;
 * 5. le client ou son conseiller peut révoquer, le partenaire peut mettre fin.
 * Les organisations restent étanches : le partenaire ne voit que ce que le
 * mandat lui confie (client, bâtiments couverts, journal).
 */
export const PARTNER_PLAN_TYPES = ['PMU', 'PSI', 'PCA', 'PGC', 'PRA', 'PUE'] as const;
const INVITATION_DAYS = 14;
const MIN_REASON = 8;

export type MandateActor = {
  type: 'USER' | 'CLIENT_USER';
  id: string;
  organizationId: string;
  role: string;
  clientId?: string | null;
};

const hashCode = (code: string) =>
  createHash('sha256').update(code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

/** Code lisible à transmettre au partenaire : CORO-XXXX-XXXX-XXXX. */
function newInvitationCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(12);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return `CORO-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

const isAdmin = (actor: MandateActor) =>
  actor.type === 'USER' && ['ADMIN', 'SUPER_ADMIN'].includes(actor.role);

@Injectable()
export class PartnerMandatesService {
  constructor(private readonly prisma: PrismaService) {}

  // ── Lecture ─────────────────────────────────────────────────────────────

  /** Mandats accordés par l'organisation (côté client propriétaire). */
  async listGranted(actor: MandateActor, clientId?: string) {
    const where: any = { ownerOrganizationId: actor.organizationId };
    if (actor.type === 'CLIENT_USER') where.ownerClientId = actor.clientId;
    else if (clientId) where.ownerClientId = clientId;
    const mandates = await this.prisma.partnerMandate.findMany({
      where,
      include: { buildings: true, events: { orderBy: { createdAt: 'desc' }, take: 50 } },
      orderBy: { createdAt: 'desc' },
    });
    let visible = mandates;
    // Gestionnaire de bâtiment : seulement les mandats qui touchent ses bâtiments.
    if (actor.type === 'CLIENT_USER' && actor.role !== 'CLIENT_CORPORATE') {
      const user = await this.prisma.clientUser.findFirst({
        where: { id: actor.id, organizationId: actor.organizationId },
        select: { buildingIds: true },
      });
      const mine = new Set(user?.buildingIds ?? []);
      visible = mandates.filter((m) => m.buildings.some((b) => mine.has(b.ownerBuildingId)));
    }
    const [orgNames, buildings, clients] = await Promise.all([
      this.organizationNames(visible.map((m) => m.producerOrganizationId)),
      this.prisma.building.findMany({
        where: { id: { in: visible.flatMap((m) => m.buildings.map((b) => b.ownerBuildingId)) }, organizationId: actor.organizationId },
        select: { id: true, name: true, address: true, city: true },
      }),
      this.prisma.client.findMany({
        where: { id: { in: visible.map((m) => m.ownerClientId) }, organizationId: actor.organizationId },
        select: { id: true, name: true },
      }),
    ]);
    const buildingById = new Map(buildings.map((b) => [b.id, b]));
    const clientById = new Map(clients.map((c) => [c.id, c.name]));
    return visible.map((m) => ({
      id: m.id,
      status: m.status,
      clientId: m.ownerClientId,
      clientName: clientById.get(m.ownerClientId) ?? '',
      partnerName: m.producerOrganizationId ? orgNames.get(m.producerOrganizationId) ?? 'Organisation partenaire' : null,
      documentTypes: m.documentTypes,
      note: m.note,
      invitationPending: m.status === 'PENDING' && !!m.invitationCodeHash,
      invitationExpiresAt: m.invitationExpiresAt,
      createdByName: m.createdByName,
      createdAt: m.createdAt,
      acceptedAt: m.acceptedAt,
      acceptedByName: m.acceptedByName,
      closedAt: m.closedAt,
      closedByName: m.closedByName,
      closingReason: m.closingReason,
      buildings: m.buildings.map((b) => ({
        id: b.id,
        buildingId: b.ownerBuildingId,
        name: buildingById.get(b.ownerBuildingId)?.name ?? 'Bâtiment',
        address: [buildingById.get(b.ownerBuildingId)?.address, buildingById.get(b.ownerBuildingId)?.city].filter(Boolean).join(', '),
        linked: !!b.producerBuildingId,
      })),
      events: m.events.map((e) => this.publicEvent(e)),
    }));
  }

  /**
   * Plans en vigueur publiés par des partenaires mandatés, pour les bâtiments
   * accessibles au compte client (page Conformité du portail).
   */
  async listPublishedPlans(actor: MandateActor) {
    if (actor.type !== 'CLIENT_USER' || !actor.clientId) throw new ForbiddenException('Réservé au portail client');
    const user = await this.prisma.clientUser.findFirst({
      where: { id: actor.id, organizationId: actor.organizationId },
      select: { buildingIds: true },
    });
    const buildings = await this.prisma.building.findMany({
      where: {
        organizationId: actor.organizationId,
        clientId: actor.clientId,
        ...(actor.role === 'CLIENT_MANAGER' ? { id: { in: user?.buildingIds ?? [] } } : {}),
      },
      select: { id: true, name: true },
    });
    if (!buildings.length) return [];
    const names = new Map(buildings.map((b) => [b.id, b.name]));
    const files = await this.prisma.projectFile.findMany({
      where: {
        organizationId: actor.organizationId,
        buildingId: { in: buildings.map((b) => b.id) },
        partnerMandateId: { not: null },
        lifecycleState: 'APPROVED',
        visibility: 'shared',
      },
      select: { id: true, name: true, buildingId: true, producedByOrganizationName: true, approvedAt: true },
      orderBy: { approvedAt: 'desc' },
      take: 200,
    });
    return files.map((f) => ({
      id: f.id,
      name: f.name.replace(/\.pdf$/i, ''),
      buildingId: f.buildingId,
      buildingName: names.get(f.buildingId!) ?? '',
      producedBy: f.producedByOrganizationName,
      approvedAt: f.approvedAt,
    }));
  }

  /** Mandats reçus par l'organisation partenaire. */
  async listReceived(actor: MandateActor) {
    if (actor.type !== 'USER') throw new ForbiddenException('Réservé aux organisations partenaires');
    const mandates = await this.prisma.partnerMandate.findMany({
      where: { producerOrganizationId: actor.organizationId },
      include: { buildings: true, events: { orderBy: { createdAt: 'desc' }, take: 50 } },
      orderBy: { createdAt: 'desc' },
    });
    return Promise.all(mandates.map((m) => this.receivedView(m, actor.organizationId)));
  }

  private async receivedView(m: any, producerOrganizationId: string) {
    const [owner, client, ownerBuildings, producerBuildings] = await Promise.all([
      this.organizationNames([m.ownerOrganizationId]),
      this.prisma.client.findFirst({ where: { id: m.ownerClientId, organizationId: m.ownerOrganizationId }, select: { name: true } }),
      this.prisma.building.findMany({
        where: { id: { in: m.buildings.map((b: any) => b.ownerBuildingId) }, organizationId: m.ownerOrganizationId },
        select: { id: true, name: true, address: true, city: true, province: true, postalCode: true, floors: true, units: true, buildingType: true },
      }),
      this.prisma.building.findMany({
        where: { id: { in: m.buildings.map((b: any) => b.producerBuildingId).filter(Boolean) }, organizationId: producerOrganizationId },
        select: { id: true, name: true },
      }),
    ]);
    const ownerById = new Map(ownerBuildings.map((b) => [b.id, b]));
    const producerById = new Map(producerBuildings.map((b) => [b.id, b.name]));
    return {
      id: m.id,
      status: m.status,
      ownerName: owner.get(m.ownerOrganizationId) ?? 'Organisation',
      clientName: client?.name ?? '',
      documentTypes: m.documentTypes,
      note: m.note,
      acceptedAt: m.acceptedAt,
      closedAt: m.closedAt,
      closedByName: m.closedByName,
      closingReason: m.closingReason,
      buildings: m.buildings.map((b: any) => {
        const ob = ownerById.get(b.ownerBuildingId);
        return {
          id: b.id,
          name: ob?.name ?? 'Bâtiment',
          address: [ob?.address, ob?.city, ob?.province].filter(Boolean).join(', '),
          producerBuildingId: b.producerBuildingId,
          producerBuildingName: b.producerBuildingId ? producerById.get(b.producerBuildingId) ?? null : null,
        };
      }),
      events: m.events.map((e: any) => this.publicEvent(e)),
    };
  }

  /** Aperçu avant acceptation, à partir du code d'invitation. */
  async preview(actor: MandateActor, code: string) {
    const mandate = await this.byCode(actor, code);
    const view = await this.receivedView(mandate, actor.organizationId);
    return { ...view, status: 'PENDING' as const, events: [] };
  }

  // ── Côté propriétaire ───────────────────────────────────────────────────

  async create(
    actor: MandateActor,
    body: { clientId?: string; buildingIds?: string[]; documentTypes?: string[]; note?: string },
  ) {
    this.assertOwnerManager(actor);
    const clientId = actor.type === 'CLIENT_USER' ? actor.clientId! : body.clientId;
    if (!clientId) throw new BadRequestException('Client requis');
    const client = await this.prisma.client.findFirst({
      where: { id: clientId, organizationId: actor.organizationId, isActive: true },
      select: { id: true },
    });
    if (!client) throw new NotFoundException('Client introuvable');
    const ids = [...new Set((body.buildingIds ?? []).filter((id) => typeof id === 'string'))];
    if (!ids.length) throw new BadRequestException('Choisissez au moins un bâtiment');
    const buildings = await this.prisma.building.findMany({
      where: { id: { in: ids }, clientId, organizationId: actor.organizationId, isActive: true },
      select: { id: true },
    });
    if (buildings.length !== ids.length) throw new BadRequestException('Bâtiment hors du client');
    const documentTypes = [...new Set((body.documentTypes ?? []).filter((t) => (PARTNER_PLAN_TYPES as readonly string[]).includes(t)))];
    const code = newInvitationCode();
    const name = await this.actorName(actor);
    const mandate = await this.prisma.partnerMandate.create({
      data: {
        ownerOrganizationId: actor.organizationId,
        ownerClientId: clientId,
        documentTypes,
        note: typeof body.note === 'string' ? body.note.trim().slice(0, 500) || null : null,
        invitationCodeHash: hashCode(code),
        invitationExpiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
        createdByType: actor.type,
        createdById: actor.id,
        createdByName: name,
        buildings: { create: ids.map((ownerBuildingId) => ({ ownerBuildingId })) },
        events: {
          create: {
            organizationId: actor.organizationId,
            action: 'CREATED',
            actorType: actor.type,
            actorId: actor.id,
            actorName: name,
            metadata: { buildingCount: ids.length, documentTypes },
          },
        },
      },
    });
    // Le code n'est montré qu'une fois ; seule son empreinte est conservée.
    return { id: mandate.id, invitationCode: code, invitationExpiresAt: mandate.invitationExpiresAt };
  }

  async regenerateCode(actor: MandateActor, id: string) {
    this.assertOwnerManager(actor);
    const mandate = await this.ownerMandate(actor, id);
    if (mandate.status !== 'PENDING') throw new ConflictException('Le mandat a déjà été accepté ou fermé');
    const code = newInvitationCode();
    const name = await this.actorName(actor);
    const updated = await this.prisma.partnerMandate.update({
      where: { id },
      data: {
        invitationCodeHash: hashCode(code),
        invitationExpiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
        events: { create: { organizationId: actor.organizationId, action: 'CODE_REGENERATED', actorType: actor.type, actorId: actor.id, actorName: name } },
      },
    });
    return { id, invitationCode: code, invitationExpiresAt: updated.invitationExpiresAt };
  }

  async revoke(actor: MandateActor, id: string, reason?: string) {
    this.assertOwnerManager(actor);
    const why = this.reason(reason);
    const mandate = await this.ownerMandate(actor, id);
    if (mandate.status === 'REVOKED' || mandate.status === 'ENDED') return { id, status: mandate.status };
    const name = await this.actorName(actor);
    await this.prisma.partnerMandate.update({
      where: { id },
      data: {
        status: 'REVOKED',
        invitationCodeHash: null,
        closedAt: new Date(),
        closedByType: actor.type,
        closedByName: name,
        closingReason: why,
        events: { create: { organizationId: actor.organizationId, action: 'REVOKED', actorType: actor.type, actorId: actor.id, actorName: name, metadata: { reason: why } } },
      },
    });
    return { id, status: 'REVOKED' };
  }

  // ── Côté partenaire ─────────────────────────────────────────────────────

  async accept(actor: MandateActor, code: string) {
    if (!isAdmin(actor)) throw new ForbiddenException('Réservé à un administrateur de l’organisation');
    const mandate = await this.byCode(actor, code);
    const name = await this.actorName(actor);
    const changed = await this.prisma.partnerMandate.updateMany({
      where: { id: mandate.id, status: 'PENDING', invitationCodeHash: mandate.invitationCodeHash },
      data: {
        status: 'ACTIVE',
        producerOrganizationId: actor.organizationId,
        invitationCodeHash: null,
        acceptedById: actor.id,
        acceptedByName: name,
        acceptedAt: new Date(),
      },
    });
    if (changed.count !== 1) throw new ConflictException('Ce code vient d’être utilisé');
    await this.prisma.partnerMandateEvent.create({
      data: { mandateId: mandate.id, organizationId: actor.organizationId, action: 'ACCEPTED', actorType: actor.type, actorId: actor.id, actorName: name },
    });
    return { id: mandate.id, status: 'ACTIVE' };
  }

  /**
   * Associe un bâtiment couvert à un bâtiment de l'organisation partenaire :
   * un bâtiment existant, ou un bâtiment créé à partir de la fiche du client.
   */
  async linkBuilding(
    actor: MandateActor,
    id: string,
    linkId: string,
    body: { producerBuildingId?: string; create?: boolean },
  ) {
    if (!isAdmin(actor)) throw new ForbiddenException('Réservé à un administrateur de l’organisation');
    const mandate = await this.prisma.partnerMandate.findFirst({
      where: { id, producerOrganizationId: actor.organizationId, status: 'ACTIVE' },
      include: { buildings: true },
    });
    if (!mandate) throw new NotFoundException('Mandat actif introuvable');
    const link = mandate.buildings.find((b) => b.id === linkId);
    if (!link) throw new NotFoundException('Bâtiment hors du mandat');
    let producerBuildingId = body.producerBuildingId;
    if (body.create) {
      producerBuildingId = await this.copyBuilding(mandate, link.ownerBuildingId, actor.organizationId);
    } else {
      const own = await this.prisma.building.findFirst({
        where: { id: producerBuildingId ?? '', organizationId: actor.organizationId, isActive: true },
        select: { id: true },
      });
      if (!own) throw new BadRequestException('Bâtiment introuvable dans votre organisation');
    }
    const name = await this.actorName(actor);
    await this.prisma.partnerMandateBuilding.update({
      where: { id: link.id },
      data: { producerBuildingId, mappedAt: new Date() },
    });
    await this.prisma.partnerMandateEvent.create({
      data: { mandateId: id, organizationId: actor.organizationId, action: 'BUILDING_LINKED', actorType: actor.type, actorId: actor.id, actorName: name, metadata: { linkId, created: !!body.create } },
    });
    return { id: link.id, producerBuildingId };
  }

  async end(actor: MandateActor, id: string, reason?: string) {
    if (!isAdmin(actor)) throw new ForbiddenException('Réservé à un administrateur de l’organisation');
    const why = this.reason(reason);
    const mandate = await this.prisma.partnerMandate.findFirst({
      where: { id, producerOrganizationId: actor.organizationId },
    });
    if (!mandate) throw new NotFoundException('Mandat introuvable');
    if (mandate.status !== 'ACTIVE') return { id, status: mandate.status };
    const name = await this.actorName(actor);
    await this.prisma.partnerMandate.update({
      where: { id },
      data: {
        status: 'ENDED',
        closedAt: new Date(),
        closedByType: actor.type,
        closedByName: name,
        closingReason: why,
        events: { create: { organizationId: actor.organizationId, action: 'ENDED', actorType: actor.type, actorId: actor.id, actorName: name, metadata: { reason: why } } },
      },
    });
    return { id, status: 'ENDED' };
  }

  // ── Outils ──────────────────────────────────────────────────────────────

  private async copyBuilding(mandate: { ownerOrganizationId: string; ownerClientId: string }, ownerBuildingId: string, producerOrganizationId: string) {
    const [source, ownerClient] = await Promise.all([
      this.prisma.building.findFirst({
        where: { id: ownerBuildingId, organizationId: mandate.ownerOrganizationId },
        select: { name: true, address: true, city: true, province: true, postalCode: true, floors: true, units: true, buildingType: true, timeZone: true, latitude: true, longitude: true },
      }),
      this.prisma.client.findFirst({
        where: { id: mandate.ownerClientId, organizationId: mandate.ownerOrganizationId },
        select: { name: true, address: true, city: true, province: true },
      }),
    ]);
    if (!source || !ownerClient) throw new NotFoundException('Fiche du client introuvable');
    // Client du partenaire : réutilisé s'il porte déjà ce nom, sinon créé.
    const existing = await this.prisma.client.findFirst({
      where: { organizationId: producerOrganizationId, name: { equals: ownerClient.name, mode: 'insensitive' }, isActive: true },
      select: { id: true },
    });
    const clientId =
      existing?.id ??
      (await this.prisma.client.create({
        data: { organizationId: producerOrganizationId, name: ownerClient.name, address: ownerClient.address, city: ownerClient.city, province: ownerClient.province },
        select: { id: true },
      })).id;
    const created = await this.prisma.building.create({
      data: {
        name: source.name,
        address: source.address,
        city: source.city,
        province: source.province,
        postalCode: source.postalCode,
        floors: source.floors,
        units: source.units,
        buildingType: source.buildingType,
        timeZone: source.timeZone,
        latitude: source.latitude,
        longitude: source.longitude,
        organizationId: producerOrganizationId,
        clientId,
      },
      select: { id: true },
    });
    return created.id;
  }

  private async byCode(actor: MandateActor, code: string) {
    if (actor.type !== 'USER') throw new ForbiddenException('Réservé aux organisations partenaires');
    if (typeof code !== 'string' || code.replace(/[^A-Za-z0-9]/g, '').length < 12)
      throw new BadRequestException('Code d’invitation invalide');
    const mandate = await this.prisma.partnerMandate.findFirst({
      where: { invitationCodeHash: hashCode(code), status: 'PENDING' },
      include: { buildings: true },
    });
    if (!mandate) throw new NotFoundException('Code d’invitation introuvable ou déjà utilisé');
    if (mandate.invitationExpiresAt && mandate.invitationExpiresAt <= new Date())
      throw new ConflictException('Code d’invitation expiré : demandez-en un nouveau au client');
    if (mandate.ownerOrganizationId === actor.organizationId)
      throw new ConflictException('Ce mandat a été créé par votre propre organisation');
    return mandate;
  }

  private async ownerMandate(actor: MandateActor, id: string) {
    const mandate = await this.prisma.partnerMandate.findFirst({
      where: {
        id,
        ownerOrganizationId: actor.organizationId,
        ...(actor.type === 'CLIENT_USER' ? { ownerClientId: actor.clientId ?? '' } : {}),
      },
    });
    if (!mandate) throw new NotFoundException('Mandat introuvable');
    return mandate;
  }

  /** Conseiller administrateur, ou compte corporatif du client. */
  private assertOwnerManager(actor: MandateActor) {
    if (actor.type === 'CLIENT_USER' ? actor.role !== 'CLIENT_CORPORATE' || !actor.clientId : !isAdmin(actor))
      throw new ForbiddenException('Seul le responsable du client ou un administrateur peut gérer les mandats');
  }

  private reason(reason?: string) {
    const why = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
    if (why.length < MIN_REASON) throw new BadRequestException('Indiquez un motif (8 caractères au moins)');
    return why;
  }

  private async actorName(actor: MandateActor) {
    const person =
      actor.type === 'USER'
        ? await this.prisma.user.findFirst({ where: { id: actor.id }, select: { firstName: true, lastName: true } })
        : await this.prisma.clientUser.findFirst({ where: { id: actor.id }, select: { firstName: true, lastName: true } });
    return `${person?.firstName ?? ''} ${person?.lastName ?? ''}`.trim() || 'Utilisateur';
  }

  private async organizationNames(ids: (string | null | undefined)[]) {
    const unique = [...new Set(ids.filter((id): id is string => !!id))];
    if (!unique.length) return new Map<string, string>();
    const orgs = await this.prisma.organization.findMany({
      where: { id: { in: unique } },
      select: { id: true, name: true, companyName: true },
    });
    return new Map(orgs.map((o) => [o.id, o.companyName || o.name]));
  }

  private publicEvent(e: { action: string; actorName: string; createdAt: Date; metadata: any }) {
    const m = e.metadata && typeof e.metadata === 'object' ? e.metadata : {};
    return {
      action: e.action,
      actorName: e.actorName,
      createdAt: e.createdAt,
      documentName: typeof m.documentName === 'string' ? m.documentName : undefined,
      reason: typeof m.reason === 'string' ? m.reason : undefined,
    };
  }
}
