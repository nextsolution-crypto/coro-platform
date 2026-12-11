import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AccountabilityActor, OccupancyService } from './occupancy.service';
import { PresenceFlowService } from './presence-flow.service';

// Points de rassemblement Sentinelle (lot 2, décision du 8 déc. 2026).
//
// Chaque point a un QR affiché sur place. Pendant une évacuation, chacun le
// scanne avec son téléphone : un téléphone déjà reconnu confirme en un geste,
// sinon l'employé tape son NIP. Chacun peut aussi recevoir un lien personnel
// (SMS ou courriel) pour se déclarer en sécurité ou demander de l'aide. Le
// responsable scanne le QR personnel de ceux qui ne peuvent pas le faire et
// ne s'occupe que des personnes encore à retrouver.

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

/** Lien personnel valable au plus 12 h, et seulement pendant l'évacuation. */
export const SELF_LINK_TTL_MS = 12 * 60 * 60_000;
const SELF_LINK_ISSUE_PARALLELISM = 25;
const MAX_POINTS_PER_BUILDING = 20;

export type SelfStatus = 'SAFE' | 'HELP';

const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

export function cleanFloors(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const floor = text(item, 40);
    if (floor && !seen.has(floor.toLowerCase())) {
      seen.add(floor.toLowerCase());
      result.push(floor);
    }
    if (result.length >= 200) break;
  }
  return result;
}

function selfStatusToAccountability(status: unknown) {
  if (status === 'SAFE') return 'PRESENT' as const;
  if (status === 'HELP') return 'INJURED' as const;
  throw new BadRequestException('Réponse invalide');
}

@Injectable()
export class AssemblyPointService {
  private readonly logger = new Logger(AssemblyPointService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly occupancy: OccupancyService,
    private readonly presence: PresenceFlowService,
  ) {}

  // ── Configuration (portail ; accès au bâtiment vérifié par l'appelant) ────

  async list(buildingId: string, organizationId: string) {
    return this.prisma.assemblyPoint.findMany({
      where: { buildingId, organizationId, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, name: true, location: true, floors: true, publicToken: true, sortOrder: true },
    });
  }

  async create(buildingId: string, organizationId: string, body: any) {
    const building = await this.prisma.building.findFirst({ where: { id: buildingId, organizationId } });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    const name = text(body?.name, 80);
    if (!name || name.length < 2) throw new BadRequestException('Nom du point requis (2 caractères minimum).');
    const count = await this.prisma.assemblyPoint.count({ where: { buildingId, isActive: true } });
    if (count >= MAX_POINTS_PER_BUILDING) throw new ConflictException('Nombre maximal de points atteint pour ce bâtiment.');
    return this.prisma.assemblyPoint.create({
      data: {
        buildingId,
        organizationId,
        name,
        location: text(body?.location, 200),
        floors: cleanFloors(body?.floors),
        sortOrder: Number.isInteger(body?.sortOrder) ? body.sortOrder : count,
      },
      select: { id: true, name: true, location: true, floors: true, publicToken: true, sortOrder: true },
    });
  }

  async update(buildingId: string, organizationId: string, pointId: string, body: any) {
    const point = await this.prisma.assemblyPoint.findFirst({
      where: { id: pointId, buildingId, organizationId, isActive: true },
    });
    if (!point) throw new NotFoundException('Point de rassemblement introuvable');
    const name = body?.name === undefined ? point.name : text(body.name, 80);
    if (!name || name.length < 2) throw new BadRequestException('Nom du point requis (2 caractères minimum).');
    return this.prisma.assemblyPoint.update({
      where: { id: point.id },
      data: {
        name,
        ...(body?.location !== undefined ? { location: text(body.location, 200) } : {}),
        ...(body?.floors !== undefined ? { floors: cleanFloors(body.floors) } : {}),
        ...(Number.isInteger(body?.sortOrder) ? { sortOrder: body.sortOrder } : {}),
      },
      select: { id: true, name: true, location: true, floors: true, publicToken: true, sortOrder: true },
    });
  }

  /** Retire le point (les évacuations passées gardent leur trace). */
  async remove(buildingId: string, organizationId: string, pointId: string) {
    const updated = await this.prisma.assemblyPoint.updateMany({
      where: { id: pointId, buildingId, organizationId, isActive: true },
      data: { isActive: false, publicToken: randomUUID() },
    });
    if (updated.count !== 1) throw new NotFoundException('Point de rassemblement introuvable');
    return { removed: true };
  }

  /** Nouveau QR : l'ancienne affiche cesse de fonctionner. */
  async regenerate(buildingId: string, organizationId: string, pointId: string) {
    const point = await this.prisma.assemblyPoint.findFirst({
      where: { id: pointId, buildingId, organizationId, isActive: true },
      select: { id: true },
    });
    if (!point) throw new NotFoundException('Point de rassemblement introuvable');
    return this.prisma.assemblyPoint.update({
      where: { id: point.id },
      data: { publicToken: randomUUID() },
      select: { id: true, name: true, location: true, floors: true, publicToken: true, sortOrder: true },
    });
  }

  /** Vérifie qu'un point appartient au bâtiment (confirmations du responsable). */
  async assertPointOfBuilding(buildingId: string, organizationId: string, pointId: unknown) {
    if (pointId === undefined || pointId === null || pointId === '') return null;
    if (typeof pointId !== 'string') throw new BadRequestException('Point de rassemblement inconnu');
    const point = await this.prisma.assemblyPoint.findFirst({
      where: { id: pointId, buildingId, organizationId, isActive: true },
      select: { id: true },
    });
    if (!point) throw new BadRequestException('Point de rassemblement inconnu');
    return point.id;
  }

  // ── QR du point, scanné par chacun ───────────────────────────────────────

  private async resolvePoint(token: string) {
    if (typeof token !== 'string' || !/^[0-9a-f-]{36}$/.test(token)) throw new NotFoundException('QR inconnu');
    const point = await this.prisma.assemblyPoint.findFirst({
      where: { publicToken: token, isActive: true },
      select: { id: true, name: true, location: true, buildingId: true, organizationId: true },
    });
    if (!point) throw new NotFoundException('QR inconnu ou remplacé');
    const building = await this.prisma.building.findUnique({
      where: { id: point.buildingId },
      select: { id: true, name: true, organizationId: true },
    });
    if (!building) throw new NotFoundException('QR inconnu');
    const evacuation = await this.prisma.evacuationEvent.findFirst({
      where: { buildingId: point.buildingId, organizationId: point.organizationId, status: 'ACTIVE' },
      orderBy: { triggeredAt: 'desc' },
      select: { id: true, triggeredAt: true },
    });
    return { point, building, evacuation };
  }

  /** Ce que voit le téléphone en scannant le QR du point. */
  async publicPointInfo(token: string, deviceToken?: string) {
    const { point, building, evacuation } = await this.resolvePoint(token);
    let recognized: { firstName: string } | null = null;
    if (evacuation && deviceToken) {
      const employee = await this.presence.identifyEmployeeForBuilding(
        building,
        { deviceToken },
        { label: `Point ${point.name}`, kioskRef: `assembly:${point.id}` },
      );
      if (employee) recognized = { firstName: employee.firstName };
    }
    return {
      buildingName: building.name,
      pointName: point.name,
      pointLocation: point.location,
      evacuationActive: !!evacuation,
      recognized,
    };
  }

  /** « Je suis en sécurité » ou « J'ai besoin d'aide » au point. */
  async confirmAtPoint(token: string, body: any, deviceToken?: string) {
    const target = selfStatusToAccountability(body?.status);
    const { point, building, evacuation } = await this.resolvePoint(token);
    if (!evacuation) throw new GoneException('Aucune évacuation en cours dans ce bâtiment.');
    const employee = await this.presence.identifyEmployeeForBuilding(
      building,
      { deviceToken, pin: typeof body?.pin === 'string' ? body.pin : undefined },
      { label: `Point ${point.name}`, kioskRef: `assembly:${point.id}` },
    );
    if (!employee) throw new BadRequestException('Tapez votre NIP pour vous identifier.');
    const checkin = await this.prisma.evacuationCheckIn.findFirst({
      where: { evacuationEventId: evacuation.id, occupantRecord: { employeeId: employee.id } },
      select: { occupantRecordId: true, status: true },
    });
    if (!checkin) {
      // Pas pointé à l'entrée : la personne n'est pas dans la liste figée.
      return { recorded: false, firstName: employee.firstName, reason: 'NOT_IN_REGISTER' };
    }
    await this.occupancy.setAccountabilityStatus(
      {
        evacuationEventId: evacuation.id,
        occupantRecordId: checkin.occupantRecordId,
        status: target,
        assemblyPointId: point.id,
        source: 'MUSTER_QR',
        note: target === 'INJURED' ? `Demande d’aide signalée par la personne au point ${point.name}` : null,
      },
      building.organizationId,
      selfActor(employee, `QR du point ${point.name}`),
    );
    return { recorded: true, firstName: employee.firstName, status: body.status, pointName: point.name };
  }

  // ── Lien personnel (SMS ou courriel) ──────────────────────────────────────

  /**
   * Crée un lien personnel pour chaque employé de la liste figée qui n'en a
   * pas encore. Renvoie les jetons en clair (seule l'empreinte est gardée) :
   * l'appelant les envoie aussitôt et ne les conserve pas.
   */
  async issueSelfLinks(evacuationEventId: string) {
    const checkins = await this.prisma.evacuationCheckIn.findMany({
      where: { evacuationEventId, selfTokenHash: null, occupantRecord: { employeeId: { not: null } } },
      select: { id: true, occupantRecord: { select: { employeeId: true } } },
    });
    const links: { employeeId: string; token: string }[] = [];
    // Grands bâtiments : par paquets en parallèle (2 000 liens en moins d'une
    // seconde) plutôt qu'une requête après l'autre avant le premier SMS.
    for (let i = 0; i < checkins.length; i += SELF_LINK_ISSUE_PARALLELISM) {
      const batch = checkins.slice(i, i + SELF_LINK_ISSUE_PARALLELISM);
      const issued = await Promise.all(
        batch.map(async (checkin) => {
          const token = randomBytes(24).toString('base64url');
          const claimed = await this.prisma.evacuationCheckIn.updateMany({
            where: { id: checkin.id, selfTokenHash: null },
            data: { selfTokenHash: digest(token) },
          });
          return claimed.count === 1 && checkin.occupantRecord.employeeId
            ? { employeeId: checkin.occupantRecord.employeeId, token }
            : null;
        }),
      );
      for (const link of issued) if (link) links.push(link);
    }
    return links;
  }

  private async resolveSelfLink(token: string) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(token)) throw new NotFoundException('Lien inconnu');
    const checkin = await this.prisma.evacuationCheckIn.findFirst({
      where: { selfTokenHash: digest(token) },
      select: {
        occupantRecordId: true,
        status: true,
        assemblyPointId: true,
        occupantRecord: { select: { firstName: true, lastName: true } },
        evacuationEvent: {
          select: {
            id: true,
            status: true,
            triggeredAt: true,
            organizationId: true,
            buildingId: true,
            building: { select: { name: true } },
          },
        },
      },
    });
    if (!checkin) throw new NotFoundException('Lien inconnu');
    const event = checkin.evacuationEvent;
    const expired =
      event.status !== 'ACTIVE' || Date.now() - new Date(event.triggeredAt).getTime() > SELF_LINK_TTL_MS;
    return { checkin, event, expired };
  }

  async selfLinkInfo(token: string) {
    const { checkin, event, expired } = await this.resolveSelfLink(token);
    const points = expired
      ? []
      : await this.prisma.assemblyPoint.findMany({
          where: { buildingId: event.buildingId, organizationId: event.organizationId, isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, name: true, location: true },
        });
    return {
      firstName: checkin.occupantRecord.firstName,
      buildingName: event.building.name,
      active: !expired,
      status: checkin.status,
      assemblyPointId: checkin.assemblyPointId,
      points,
    };
  }

  async confirmSelfLink(token: string, body: any) {
    // « En sécurité ailleurs » (pas au point) : compté, mais pas au rassemblement.
    const target =
      body?.status === 'SAFE' && body?.elsewhere === true ? ('SAFE_ELSEWHERE' as const) : selfStatusToAccountability(body?.status);
    const { checkin, event, expired } = await this.resolveSelfLink(token);
    if (expired) throw new GoneException('Cette évacuation est terminée.');
    let assemblyPointId: string | null = null;
    let pointName: string | null = null;
    if (target !== 'SAFE_ELSEWHERE' && typeof body?.assemblyPointId === 'string' && body.assemblyPointId) {
      const point = await this.prisma.assemblyPoint.findFirst({
        where: { id: body.assemblyPointId, buildingId: event.buildingId, organizationId: event.organizationId, isActive: true },
        select: { id: true, name: true },
      });
      if (!point) throw new BadRequestException('Point de rassemblement inconnu');
      assemblyPointId = point.id;
      pointName = point.name;
    }
    const where = pointName ? ` au point ${pointName}` : '';
    await this.occupancy.setAccountabilityStatus(
      {
        evacuationEventId: event.id,
        occupantRecordId: checkin.occupantRecordId,
        status: target,
        assemblyPointId,
        source: 'SELF_LINK',
        note: target === 'INJURED' ? `Demande d’aide signalée par la personne${where}` : null,
      },
      event.organizationId,
      selfActor(
        { id: null, firstName: checkin.occupantRecord.firstName, lastName: checkin.occupantRecord.lastName },
        'lien personnel',
      ),
    );
    return { recorded: true, status: body.status, pointName };
  }

  // ── QR personnel scanné par le responsable ───────────────────────────────

  async wardenScan(
    buildingId: string,
    evacuationId: string,
    organizationId: string,
    body: any,
    actor: AccountabilityActor,
  ) {
    const qrToken = text(body?.qrToken, 200);
    if (!qrToken) throw new BadRequestException('Code illisible');
    let assemblyPointId: string | null = null;
    if (typeof body?.assemblyPointId === 'string' && body.assemblyPointId) {
      const point = await this.prisma.assemblyPoint.findFirst({
        where: { id: body.assemblyPointId, buildingId, organizationId, isActive: true },
        select: { id: true },
      });
      if (!point) throw new BadRequestException('Point de rassemblement inconnu');
      assemblyPointId = point.id;
    }
    // Employé (QR personnel) ou visiteur (QR d'invitation) de ce bâtiment.
    const employee = await this.prisma.buildingEmployee.findFirst({
      where: { qrToken, buildingId, organizationId },
      select: { id: true },
    });
    const invitation = employee
      ? null
      : await this.prisma.visitorInvitation.findFirst({
          where: { qrToken, buildingId, organizationId },
          select: { firstName: true, lastName: true },
        });
    // Visiteur : QR de l'invitation gardé sur sa présence ; pour les présences
    // créées avant ce changement, même nom parmi les visiteurs de la liste.
    const visitorMatch = invitation
      ? {
          type: 'VISITEUR' as const,
          OR: [{ qrToken }, { qrToken: null, firstName: invitation.firstName, lastName: invitation.lastName }],
        }
      : null;
    const checkin = await this.prisma.evacuationCheckIn.findFirst({
      where: {
        evacuationEventId: evacuationId,
        evacuationEvent: { organizationId, buildingId, status: 'ACTIVE' },
        occupantRecord: employee ? { employeeId: employee.id } : (visitorMatch ?? { qrToken }),
      },
      select: { occupantRecordId: true, occupantRecord: { select: { firstName: true, lastName: true, type: true } } },
    });
    if (!checkin) {
      return { recorded: false, reason: employee || invitation ? 'NOT_IN_REGISTER' : 'UNKNOWN_CODE' };
    }
    await this.occupancy.setAccountabilityStatus(
      {
        evacuationEventId: evacuationId,
        occupantRecordId: checkin.occupantRecordId,
        status: 'PRESENT',
        assemblyPointId,
        source: 'WARDEN_SCAN',
      },
      organizationId,
      actor,
    );
    return {
      recorded: true,
      occupantRecordId: checkin.occupantRecordId,
      name: `${checkin.occupantRecord.firstName} ${checkin.occupantRecord.lastName}`.trim(),
      type: checkin.occupantRecord.type,
    };
  }
}

function selfActor(person: { id: string | null; firstName: string; lastName: string }, via: string): AccountabilityActor {
  return {
    type: 'SELF',
    id: person.id,
    name: `${person.firstName} ${person.lastName}`.trim().slice(0, 100) + ` (${via})`,
  };
}
