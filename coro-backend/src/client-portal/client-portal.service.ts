import { buildVersionHistory } from '../versions/version-history';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException, Optional } from '@nestjs/common';
import {
  CoroActorType,
  IncidentPermission,
  PopulationAlertType,
  PopulationPermission,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CORPORATE_INCIDENT_PERMISSIONS } from '../occupancy/incident.service';
import { ExportService } from '../export/export.service';
import { StorageService } from '../storage/storage.service';
import { EmailService } from './email.service';
import { BookingsService } from '../bookings/bookings.service';
import { toCustomerSafeBooking } from '../bookings/customer-safe-booking-projection';
import { NotificationsService } from '../notifications/notifications.service';
import { PopulationService } from '../population/population.service';
import { CreatePopulationFollowUpDto } from '../population/dto/create-population-follow-up.dto';
import { ConfigurePopulationProgramDto } from '../population/dto/population-program.dto';
import { CreatePopulationAlertDraftDto } from '../population/dto/create-population-alert-draft.dto';
import type { PopulationDirectionalPreviewQueryDto } from '../population/dto/population-directional-targeting.dto';
import {
  ReviewPopulationDispersionBasisDto,
  SetPopulationImpactZoneApprovalDto,
  UpdatePopulationDispersionBasisDto,
  UpdatePopulationImpactZoneGovernanceDto,
} from '../population/dto/population-dispersion-governance.dto';
import { UpdatePopulationAlertDraftDto } from '../population/dto/update-population-alert-draft.dto';
import { ClosePopulationOperationalEventDto } from '../population/dto/close-population-operational-event.dto';
import { PopulationEvidenceService } from '../population/population-evidence.service';
import { PopulationEvidenceReportService } from '../population/population-evidence-report.service';
import { ClientPilotPolicyService } from './client-pilot-policy.service';

/** Champs d'un projet visibles par un utilisateur client (audit M4-02). */
const CLIENT_PROJECT_BUILDING_SELECT = {
  id: true,
  name: true,
  address: true,
  city: true,
  province: true,
  timeZone: true,
} as const;

const CLIENT_PROJECT_LIST_SELECT = {
  id: true,
  name: true,
  documentType: true,
  status: true,
  year: true,
  progress: true,
  buildingId: true,
  clientId: true,
  approvedAt: true,
  createdAt: true,
  updatedAt: true,
  client: { select: { id: true, name: true } },
  building: { select: CLIENT_PROJECT_BUILDING_SELECT },
  user: { select: { firstName: true, lastName: true } },
  signatures: {
    select: { id: true, fullName: true, signedAt: true },
    orderBy: { signedAt: 'desc' as const },
  },
} as const;

const CLIENT_PROJECT_DETAIL_SELECT = {
  ...CLIENT_PROJECT_LIST_SELECT,
  exportedPdfFr: true,
  exportedPdfEn: true,
  officialPdfFr: true,
  officialPdfEn: true,
  approvedBy: { select: { firstName: true, lastName: true } },
  signatures: {
    select: { id: true, fullName: true, email: true, signedAt: true, comment: true },
    orderBy: { signedAt: 'desc' as const },
  },
} as const;

import { PdfSealService } from '../pdf-seal/pdf-seal.service';
import { defaultModuleOrder } from '../export/module-order';
@Injectable()
export class ClientPortalService {
  constructor(
    private prisma: PrismaService,
    private exportService: ExportService,
    private storageService: StorageService,
    private emailService: EmailService,
    private bookingsService: BookingsService,
    private notificationsService: NotificationsService,
    private populationService: PopulationService,
    private populationEvidenceService: PopulationEvidenceService,
    private populationEvidenceReportService: PopulationEvidenceReportService,
    private pilotPolicy: ClientPilotPolicyService = new ClientPilotPolicyService(),
    @Optional() private pdfSeal?: PdfSealService,
  ) {}

  /** Sceau CORO (M8-04) : signature + horodatage ; jeton gardé à côté du PDF. */
  private async sealOfficialPdf(
    bytes: Buffer,
    context: { organizationId: string; projectId: string; projectVersionId: string; language: 'fr' | 'en'; versionNumber?: number },
  ): Promise<Buffer> {
    if (!this.pdfSeal) return bytes;
    const sealed = await this.pdfSeal.seal(bytes, {
      reason: context.language === 'fr'
        ? `Version approuvée${context.versionNumber ? ` v${context.versionNumber}` : ''} — document officiel CORO`
        : `Approved version${context.versionNumber ? ` v${context.versionNumber}` : ''} — CORO official document`,
    });
    if (sealed.timestampToken)
      await this.storageService
        .uploadPrivateImmutable(
          sealed.timestampToken,
          `tenant-${context.organizationId}/official-pdf-timestamps/${context.projectId}/${context.projectVersionId}-${context.language}-${sealed.sha256}.tsr`,
          'application/timestamp-reply',
        )
        .catch(() => undefined);
    return sealed.pdf;
  }

  getPilotPolicy(organizationId: string) {
    return this.pilotPolicy.getPolicy(organizationId);
  }

  assertPilotOperationAllowed(
    organizationId: string,
    operation:
      | 'DOCUMENT_SIGNATURE'
      | 'OFFICIAL_PDF'
      | 'EXTERNAL_INVITATION'
      | 'EXTERNAL_EMPLOYEE_EMAIL'
      | 'ARCHIVED_PROJECT_MUTATION',
  ) {
    this.pilotPolicy.assertAllowed(organizationId, operation);
  }

  private assertKnownProjectMutationAllowed(
    project: { status?: string | null },
    clientUser: { organizationId: string },
  ) {
    if (project.status === 'ARCHIVED') {
      this.pilotPolicy.assertAllowed(
        clientUser.organizationId,
        'ARCHIVED_PROJECT_MUTATION',
      );
    }
  }

  async generatePopulationEvidence(
    buildingId: string,
    eventId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );
    return this.populationEvidenceService.generateV1(
      buildingId,
      actor.organizationId,
      eventId,
      { type: CoroActorType.CLIENT_USER, id: actor.sub! },
    );
  }

  async getPopulationEvidenceForEvent(
    buildingId: string,
    eventId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationEvidenceService.getForEvent(
      buildingId,
      actor.organizationId,
      eventId,
    );
  }

  async getPopulationEvidenceById(
    buildingId: string,
    evidenceId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationEvidenceService.getById(
      buildingId,
      actor.organizationId,
      evidenceId,
    );
  }

  async generatePopulationEvidenceManifest(
    buildingId: string,
    evidenceId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );
    return this.populationEvidenceService.generateManifestV1(
      buildingId,
      actor.organizationId,
      evidenceId,
      { type: CoroActorType.CLIENT_USER, id: actor.sub! },
    );
  }

  async getPopulationEvidenceManifest(
    buildingId: string,
    evidenceId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationEvidenceService.getManifest(
      buildingId,
      actor.organizationId,
      evidenceId,
    );
  }

  async verifyPopulationEvidence(
    buildingId: string,
    evidenceId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationEvidenceService.verify(
      buildingId,
      actor.organizationId,
      evidenceId,
    );
  }

  async generatePopulationEvidenceReport(
    buildingId: string,
    evidenceId: string,
    actor: any,
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );
    return this.populationEvidenceReportService.generate(
      buildingId,
      actor.organizationId,
      evidenceId,
      { type: CoroActorType.CLIENT_USER, id: actor.sub! },
    );
  }

  async getPopulationEvidenceReport(
    buildingId: string,
    evidenceId: string,
    actor: any,
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationEvidenceReportService.get(
      buildingId,
      actor.organizationId,
      evidenceId,
    );
  }

  async downloadPopulationEvidenceReport(
    buildingId: string,
    evidenceId: string,
    actor: any,
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationEvidenceReportService.download(
      buildingId,
      actor.organizationId,
      evidenceId,
    );
  }

  async assertPopulationPermission(
    actor: { sub?: string; organizationId: string },
    permission: PopulationPermission,
  ) {
    if (!actor.sub) {
      throw new ForbiddenException('Identite utilisateur requise');
    }

    const authorized = await this.prisma.clientUser.findFirst({
      where: {
        id: actor.sub,
        organizationId: actor.organizationId,
        isActive: true,
        populationPermissions: { has: permission },
      },
      select: { id: true },
    });

    if (!authorized) {
      throw new ForbiddenException('Permission Population requise');
    }
  }

  /**
   * Vérifie qu'un utilisateur du portail client peut accéder à un bâtiment.
   *
   * Sécurité :
   * - le bâtiment doit appartenir à la même organisation;
   * - un CLIENT_MANAGER ne peut accéder qu'aux bâtiments explicitement
   *   autorisés dans buildingIds;
   * - un CLIENT_MANAGER sans buildingIds ne peut accéder à aucun bâtiment;
   * - aucune donnée métier du bâtiment n'est retournée avant validation.
   */
  async assertBuildingAccess(
    buildingId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    const building = await this.prisma.building.findFirst({
      where: {
        id: buildingId,
        organizationId: actor.organizationId,
        // Tout utilisateur du portail est limité aux bâtiments de son client.
        clientId: actor.clientId,
      },
      select: {
        id: true,
        clientId: true,
      },
    });

    if (!building) {
      throw new NotFoundException('Bâtiment introuvable');
    }

    if (actor.role === 'CLIENT_MANAGER') {
      if (!(actor.buildingIds ?? []).includes(building.id)) {
        throw new ForbiddenException('Accès refusé à ce bâtiment');
      }
    }

    return building;
  }

  async assertEmployeeAccess(
    buildingId: string,
    employeeId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    const employee = await this.prisma.buildingEmployee.findFirst({
      where: {
        id: employeeId,
        buildingId,
        organizationId: actor.organizationId,
      },
      select: { id: true },
    });
    if (!employee) throw new NotFoundException('Employé introuvable');
  }

  async assertEvacuationAccess(
    buildingId: string,
    evacuationId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    const evacuation = await this.prisma.evacuationEvent.findFirst({
      where: { id: evacuationId, buildingId },
      select: { id: true },
    });
    if (!evacuation) throw new NotFoundException('Évacuation introuvable');
  }

  async assertIncidentPermission(
    actor: { sub?: string; id?: string; organizationId: string },
    permission: IncidentPermission,
  ) {
    const actorId = actor.sub || actor.id;
    if (!actorId) throw new ForbiddenException('Identite client requise.');
    // Les comptes de gestion (corporatif, gestionnaire) ont d'office les
    // autorités Incident de base (décision du 5 déc. 2026) ; la portée par
    // bâtiment est vérifiée ensuite. L'équipe de sécurité suit son profil.
    const authorized = await this.prisma.clientUser.findFirst({
      where: {
        id: actorId,
        organizationId: actor.organizationId,
        isActive: true,
        OR: [
          { incidentPermissions: { has: permission } },
          ...(CORPORATE_INCIDENT_PERMISSIONS.includes(permission)
            ? [{ role: { in: ['CLIENT_CORPORATE' as const, 'CLIENT_MANAGER' as const] }, securityRole: null }]
            : []),
        ],
      },
      select: { id: true },
    });
    if (!authorized) {
      throw new ForbiddenException(
        `Permission incident requise: ${permission}.`,
      );
    }
  }

  async assertIncidentAccess(
    incidentId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    const incident = await this.prisma.incidentEvent.findFirst({
      where: { id: incidentId, organizationId: actor.organizationId },
      select: { buildingId: true },
    });
    if (!incident) throw new NotFoundException('Incident introuvable');
    await this.assertBuildingAccess(incident.buildingId, actor);
  }

  async assertIncidentTaskAccess(
    taskId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    const task = await this.prisma.incidentTask.findFirst({
      where: {
        id: taskId,
        incidentEvent: { organizationId: actor.organizationId },
      },
      select: { incidentEvent: { select: { buildingId: true } } },
    });
    if (!task) throw new NotFoundException('Tâche incident introuvable');
    await this.assertBuildingAccess(task.incidentEvent.buildingId, actor);
  }

  /**
   * Retourne l'état RUE / Sentinelle Population d'un bâtiment accessible
   * depuis le portail client.
   *
   * IMPORTANT :
   * - l'autorisation bâtiment est vérifiée avant toute lecture du profil RUE;
   * - un bâtiment industriel n'est jamais considéré comme admissible
   *   simplement à cause de son buildingType;
   * - l'admissibilité réglementaire et l'activation du module Population
   *   restent deux notions distinctes.
   */
  async getPopulationStatus(
    buildingId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);

    const profile = await this.prisma.rueFacilityProfile.findUnique({
      where: { buildingId },
      select: {
        assessmentStatus: true,
        populationEnabled: true,
        populationProgram: {
          select: {
            status: true,
            deliveryMode: true,
            governanceMode: true,
            // Nombre de citoyens inscrits et actifs, affiché à l'accueil.
            _count: {
              select: { subscribers: { where: { status: 'ACTIVE' } } },
            },
          },
        },
      },
    });

    if (!profile) {
      return {
        eligible: false,
        rueStatus: 'NOT_ASSESSED' as const,
        populationEnabled: false,
        programStatus: 'NOT_CONFIGURED' as const,
        deliveryMode: 'SANDBOX' as const,
        governanceMode: 'STANDARD' as const,
        activeSubscriberCount: 0,
        populationPermissions: [],
      };
    }

    const eligible = profile.assessmentStatus === 'CONFIRMED_SUBJECT';

    return {
      eligible,
      rueStatus: profile.assessmentStatus,
      populationEnabled: profile.populationEnabled,
      programStatus:
        profile.populationProgram?.status ?? ('NOT_CONFIGURED' as const),
      deliveryMode:
        profile.populationProgram?.deliveryMode ?? ('SANDBOX' as const),
      governanceMode:
        profile.populationProgram?.governanceMode ?? ('STANDARD' as const),
      activeSubscriberCount:
        profile.populationProgram?._count?.subscribers ?? 0,
      populationPermissions: actor.sub
        ? ((
            await this.prisma.clientUser.findUnique({
              where: { id: actor.sub },
              select: { populationPermissions: true },
            })
          )?.populationPermissions ?? [])
        : [],
    };
  }

  /**
   * Retourne la configuration Sentinelle Population d'un bâtiment
   * accessible depuis le portail client.
   *
   * L'autorisation du bâtiment est vérifiée ici avant toute délégation
   * au domaine Population.
   */
  async getPopulationConfiguration(
    buildingId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationService.getProgramConfiguration(buildingId);
  }

  async configurePopulationProgram(
    buildingId: string,
    dto: ConfigurePopulationProgramDto,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );
    return this.populationService.configureProgram(buildingId, dto);
  }

  async markPopulationReady(
    buildingId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );
    return this.populationService.markReady(buildingId);
  }

  async activatePopulationProgram(
    buildingId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_APPROVE,
    );
    return this.populationService.activateProgram(buildingId);
  }

  async suspendPopulationProgram(
    buildingId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_APPROVE,
    );
    return this.populationService.suspendProgram(buildingId);
  }

  async archivePopulationProgram(
    buildingId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_APPROVE,
    );
    return this.populationService.archiveProgram(buildingId);
  }

  /**
   * Retourne les scénarios RUE disponibles pour Sentinelle Population.
   *
   * Sécurité :
   * - l'accès au bâtiment est validé avant toute délégation;
   * - le domaine Population vérifie ensuite l'admissibilité RUE;
   * - aucune donnée d'abonné n'est exposée.
   */
  async getPopulationScenarios(
    buildingId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);

    return this.populationService.getAvailableScenarios(buildingId);
  }

  async updatePopulationDispersionBasis(
    buildingId: string,
    scenarioId: string,
    dto: UpdatePopulationDispersionBasisDto,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );
    return this.populationService.updateDispersionBasis(
      buildingId,
      scenarioId,
      dto,
    );
  }

  async reviewPopulationDispersionBasis(
    buildingId: string,
    scenarioId: string,
    dto: ReviewPopulationDispersionBasisDto,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_APPROVE,
    );
    return this.populationService.reviewDispersionBasis(
      buildingId,
      scenarioId,
      dto,
      { type: CoroActorType.CLIENT_USER, id: actor.sub! },
    );
  }

  async updatePopulationImpactZoneGovernance(
    buildingId: string,
    scenarioId: string,
    zoneId: string,
    dto: UpdatePopulationImpactZoneGovernanceDto,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );
    return this.populationService.updateImpactZoneGovernance(
      buildingId,
      scenarioId,
      zoneId,
      dto,
    );
  }

  async setPopulationImpactZoneApproval(
    buildingId: string,
    scenarioId: string,
    zoneId: string,
    dto: SetPopulationImpactZoneApprovalDto,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_APPROVE,
    );
    return this.populationService.setImpactZoneAlertingApproval(
      buildingId,
      scenarioId,
      zoneId,
      dto,
      { type: CoroActorType.CLIENT_USER, id: actor.sub! },
    );
  }

  /**
   * Retourne l'aperçu agrégé de la population ciblée
   * par les zones d'impact d'un scénario RUE.
   *
   * Sécurité :
   * - l'accès au bâtiment est validé avant toute délégation;
   * - le domaine Population vérifie ensuite que le programme est opérationnel;
   * - aucune donnée nominative d'abonné n'est retournée.
   */
  async getPopulationScenarioPreview(
    buildingId: string,
    scenarioId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
    query: PopulationDirectionalPreviewQueryDto = {},
  ) {
    await this.assertBuildingAccess(buildingId, actor);

    return Object.values(query).some((value) => value !== undefined)
      ? this.populationService.getScenarioPopulationPreview(
          buildingId,
          scenarioId,
          query,
        )
      : this.populationService.getScenarioPopulationPreview(
          buildingId,
          scenarioId,
        );
  }

  async createPopulationAlertDraft(
    buildingId: string,
    dto: CreatePopulationAlertDraftDto,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );

    if (!actor.sub) {
      throw new ForbiddenException(
        'Identité de l’utilisateur client introuvable',
      );
    }

    return this.populationService.createAlertDraft(buildingId, dto, {
      type: 'CLIENT_USER',
      id: actor.sub,
    });
  }

  async getPopulationAlert(
    buildingId: string,
    alertId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);

    return this.populationService.getAlert(buildingId, alertId);
  }

  async getPopulationAlertDeliveryStatus(
    buildingId: string,
    alertId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);

    return this.populationService.getAlertDeliveryStatus(buildingId, alertId);
  }

  async getPopulationAlertLivePreflight(
    buildingId: string,
    alertId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_SEND,
    );
    return this.populationService.getAlertLivePreflight(buildingId, alertId);
  }

  async updatePopulationAlertDraft(
    buildingId: string,
    alertId: string,
    dto: UpdatePopulationAlertDraftDto,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );

    return this.populationService.updateAlertDraft(buildingId, alertId, dto);
  }

  async refreshPopulationAlertDraftTargeting(
    buildingId: string,
    alertId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );

    return this.populationService.refreshAlertDraftTargeting(
      buildingId,
      alertId,
    );
  }

  async markPopulationAlertReady(
    buildingId: string,
    alertId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );

    return this.populationService.markAlertDraftReady(buildingId, alertId, {
      type: 'CLIENT_USER',
      id: actor.sub!,
    });
  }

  async approvePopulationAlert(
    buildingId: string,
    alertId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_APPROVE,
    );

    if (!actor.sub) {
      throw new ForbiddenException(
        'Identité de l’utilisateur client introuvable',
      );
    }

    return this.populationService.approveAlert(buildingId, alertId, {
      type: 'CLIENT_USER',
      id: actor.sub,
    });
  }

  async freezePopulationAlertRecipients(
    buildingId: string,
    alertId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_SEND,
    );

    return this.populationService.freezeAlertRecipients(buildingId, alertId, {
      type: 'CLIENT_USER',
      id: actor.sub!,
    });
  }

  /**
   * DÃ©clenche la diffusion d'une alerte Sentinelle Population.
   *
   * SÃ©curitÃ© :
   * - l'accÃ¨s au bÃ¢timent est validÃ© avant toute dÃ©lÃ©gation;
   * - les primitives internes de claim et de diffusion ne sont jamais
   *   exposÃ©es directement au portail client;
   * - PopulationService conserve la responsabilitÃ© des invariants mÃ©tier :
   *   approbation humaine, freeze des destinataires et cycle d'envoi.
   */
  async sendPopulationAlert(
    buildingId: string,
    alertId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_SEND,
    );

    return this.populationService.sendAlert(buildingId, alertId, {
      type: 'CLIENT_USER',
      id: actor.sub!,
    });
  }

  /**
   * Crée un nouveau brouillon UPDATE dans le cycle
   * historique d'un incident Population.
   */
  async createPopulationIncidentUpdateDraft(
    buildingId: string,
    incidentEventId: string,
    dto: CreatePopulationFollowUpDto,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );

    if (!actor.sub) {
      throw new ForbiddenException('Identité utilisateur requise');
    }

    return this.populationService.createIncidentFollowUpDraft(
      buildingId,
      actor.organizationId,
      incidentEventId,
      dto.sourceAlertId,
      PopulationAlertType.UPDATE,
      {
        clientIntentId: dto.clientIntentId,
        titleFR: dto.titleFR,
        titleEN: dto.titleEN,
        messageFR: dto.messageFR,
        messageEN: dto.messageEN,
        instructionFR: dto.instructionFR,
        instructionEN: dto.instructionEN,
      },
      {
        type: 'CLIENT_USER',
        id: actor.sub,
      },
    );
  }

  /**
   * Crée le brouillon ALL_CLEAR d'un incident.
   */
  async createPopulationIncidentAllClearDraft(
    buildingId: string,
    incidentEventId: string,
    dto: CreatePopulationFollowUpDto,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );

    if (!actor.sub) {
      throw new ForbiddenException('Identité utilisateur requise');
    }

    return this.populationService.createIncidentFollowUpDraft(
      buildingId,
      actor.organizationId,
      incidentEventId,
      dto.sourceAlertId,
      PopulationAlertType.ALL_CLEAR,
      {
        clientIntentId: dto.clientIntentId,
        titleFR: dto.titleFR,
        titleEN: dto.titleEN,
        messageFR: dto.messageFR,
        messageEN: dto.messageEN,
        instructionFR: dto.instructionFR,
        instructionEN: dto.instructionEN,
      },
      {
        type: 'CLIENT_USER',
        id: actor.sub,
      },
    );
  }

  async createPopulationOperationalEventFollowUpDraft(
    buildingId: string,
    eventId: string,
    type: PopulationAlertType,
    dto: CreatePopulationFollowUpDto,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );
    if (!actor.sub) {
      throw new ForbiddenException('Identité utilisateur requise');
    }
    return this.populationService.createOperationalFollowUpDraft(
      buildingId,
      actor.organizationId,
      eventId,
      dto.sourceAlertId,
      type,
      dto,
      { type: 'CLIENT_USER', id: actor.sub },
    );
  }

  async getActivePopulationOperationalEvent(
    buildingId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationService.getActiveOperationalEvent(
      buildingId,
      actor.organizationId,
    );
  }

  async getPopulationOperationalEvent(
    buildingId: string,
    eventId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationService.getOperationalEvent(
      buildingId,
      actor.organizationId,
      eventId,
    );
  }

  async getPopulationOperationalEventAlerts(
    buildingId: string,
    eventId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationService.listOperationalEventAlerts(
      buildingId,
      actor.organizationId,
      eventId,
    );
  }

  async getPopulationLegacyActiveAlerts(
    buildingId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationService.listLegacyActiveAlerts(
      buildingId,
      actor.organizationId,
    );
  }

  async getPopulationOperationalEventHistory(buildingId: string, actor: any) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationService.listOperationalEvents(
      buildingId,
      actor.organizationId,
    );
  }

  async getPopulationLegacyAlertHistory(buildingId: string, actor: any) {
    await this.assertBuildingAccess(buildingId, actor);
    return this.populationService.listLegacyAlertHistory(
      buildingId,
      actor.organizationId,
    );
  }

  async closePopulationOperationalEvent(
    buildingId: string,
    eventId: string,
    dto: ClosePopulationOperationalEventDto,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );
    if (!actor.sub) {
      throw new ForbiddenException('Identité utilisateur requise');
    }
    return this.populationService.closeOperationalEvent(
      buildingId,
      actor.organizationId,
      eventId,
      dto,
      { type: 'CLIENT_USER', id: actor.sub },
    );
  }

  /**
   * Retourne la chronologie Population d'un incident.
   */
  async getPopulationIncidentAlertHistory(
    buildingId: string,
    incidentEventId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);

    return this.populationService.getIncidentAlertHistory(
      buildingId,
      incidentEventId,
    );
  }

  /**
   * Clôture une communication Population ACTIVE.
   */
  async endPopulationAlert(
    buildingId: string,
    alertId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );

    return this.populationService.endAlert(buildingId, alertId, {
      type: 'CLIENT_USER',
      id: actor.sub!,
    });
  }

  /**
   * Annule une communication Population qui n'a pas encore
   * commencé sa diffusion.
   */
  async cancelPopulationAlert(
    buildingId: string,
    alertId: string,
    actor: {
      sub?: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    await this.assertBuildingAccess(buildingId, actor);
    await this.assertPopulationPermission(
      actor,
      PopulationPermission.POPULATION_PREPARE,
    );

    return this.populationService.cancelAlert(buildingId, alertId, {
      type: 'CLIENT_USER',
      id: actor.sub!,
    });
  }

  async getProjects(
    clientId: string,
    organizationId: string,
    role: string,
    buildingIds?: string[],
  ) {
    const where: any = { organizationId, clientId };

    if (role === 'CLIENT_MANAGER') {
      where.buildingId = { in: buildingIds ?? [] };
    }

    // Projection limitée à ce que le portail affiche (audit M4-02) : plus
    // de configuration entière, de fiche client complète, de courriels de
    // conseillers ni d'adresse IP de signature.
    const projects = await this.prisma.project.findMany({
      where,
      select: CLIENT_PROJECT_LIST_SELECT,
      orderBy: { updatedAt: 'desc' },
    });

    return projects;
  }

  async getProject(
    projectId: string,
    clientId: string,
    organizationId: string,
    role: string,
    buildingIds?: string[],
  ) {
    const project = await this.prisma.project.findFirst({
      where: {
        id: projectId,
        organizationId,
        clientId,
        ...(role === 'CLIENT_MANAGER'
          ? { buildingId: { in: buildingIds ?? [] } }
          : {}),
      },
      select: CLIENT_PROJECT_DETAIL_SELECT,
    });

    return project;
  }

  async assertProjectAccess(
    projectId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    const project = await this.prisma.project.findFirst({
      where: {
        id: projectId,
        organizationId: actor.organizationId,
        ...(actor.role === 'CLIENT_MANAGER'
          ? {
              clientId: actor.clientId,
              buildingId: { in: actor.buildingIds ?? [] },
            }
          : actor.role === 'CLIENT_CORPORATE'
            ? { clientId: actor.clientId }
            : { id: '__CLIENT_ROLE_NOT_AUTHORIZED__' }),
      },
      select: {
        id: true,
        organizationId: true,
        clientId: true,
        buildingId: true,
        status: true,
      },
    });

    if (!project) throw new NotFoundException('Projet introuvable');
    return project;
  }

  async getActivities(
    clientId: string,
    organizationId: string,
    role: string,
    buildingIds?: string[],
  ) {
    const projects = await this.prisma.project.findMany({
      where: {
        organizationId,
        clientId,
        ...(role === 'CLIENT_MANAGER'
          ? { buildingId: { in: buildingIds ?? [] } }
          : {}),
      },
      select: { id: true },
    });

    const projectIds = projects.map((p) => p.id);

    return this.prisma.projectActivity.findMany({
      where: {
        projectId: { in: projectIds },
        organizationId,
        clientVisible: true,
      },
      include: {
        bookings: {
          where: {
            status: { in: ['DEMANDEE', 'CONFIRMEE', 'REPORTEE', 'REASSIGNEE'] },
          },
          select: {
            id: true,
            status: true,
            requestedDate: true,
            reportedDate: true,
          },
          // La réservation active la plus récente fait foi.
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        project: {
          include: {
            client: true,
            building: true,
          },
        },
      },
      orderBy: { scheduledDate: 'asc' },
    });
  }

  async signDocument(
    projectId: string,
    clientUser: any,
    data: { fullName: string; comment?: string; ipAddress?: string },
  ) {
    const accessibleProject = await this.assertProjectAccess(
      projectId,
      clientUser,
    );
    this.pilotPolicy.assertAllowed(
      clientUser.organizationId,
      'DOCUMENT_SIGNATURE',
    );
    this.assertKnownProjectMutationAllowed(accessibleProject, clientUser);
    // La signature doit toujours être rattachée à la version documentaire
    // actuellement approuvée. Une signature d'une ancienne version ne doit
    // jamais rendre la nouvelle version "signée".
    const latestVersion = await this.prisma.projectVersion.findFirst({
      where: { projectId },
      orderBy: { versionNumber: 'desc' },
    });

    if (!latestVersion) {
      throw new Error(
        'Aucune version approuvée n’est disponible pour ce document.',
      );
    }

    const existing = await this.prisma.documentSignature.findFirst({
      where: {
        projectId,
        projectVersionId: latestVersion.id,
        clientUserId: clientUser.sub,
      },
    });

    if (existing) {
      const status = await this.getSignatureStatus(projectId, clientUser);

      if (status.status !== 'READY') {
        void this.generateOfficialPdfs(projectId).catch((e) => {
          console.error('Erreur finalisation PDF officiel (reprise):', e);
        });
      }

      return {
        signature: existing,
        status: status.status === 'READY' ? 'READY' : 'PROCESSING',
      };
    }

    const signedAt = new Date();

    const signature = await this.prisma.documentSignature.create({
      data: {
        projectId,
        projectVersionId: latestVersion.id,
        clientUserId: clientUser.sub,
        fullName: data.fullName,
        email: clientUser.email,
        signedAt,
        comment: data.comment,
        ipAddress: data.ipAddress,
      },
    });

    try {
      const snap = (latestVersion.snapshot as any) || {};

      await this.prisma.projectVersion.update({
        where: { id: latestVersion.id },
        data: {
          label: `v${latestVersion.versionNumber} — signé`,
          snapshot: {
            ...snap,
            signedBy: data.fullName,
            signedAt: signedAt.toISOString(),
            signedEmail: clientUser.email,
            signatureId: signature.id,
          },
        },
      });
    } catch (e) {
      console.error('Erreur mise à jour version après signature:', e);
    }

    void this.generateOfficialPdfs(projectId).catch((e) => {
      console.error('Erreur régénération PDF officiel:', e);
    });

    void (async () => {
      try {
        const fullProject = await this.prisma.project.findUnique({
          where: { id: projectId },
          include: { client: true, user: true },
        });

        if (fullProject?.user?.email) {
          await this.emailService.sendDocumentSigned({
            toEmail: fullProject.user.email,
            toName: `${fullProject.user.firstName} ${fullProject.user.lastName}`,
            projectName: fullProject.name,
            clientName: fullProject.client.name,
            signerName: data.fullName,
            portalUrl: 'https://app.getcoro.io',
          });
        }
      } catch (e) {
        console.error('Erreur email signature:', e);
      }
    })();

    return {
      signature,
      status: 'PROCESSING',
    };
  }

  async getSignatureStatus(projectId: string, clientUser: any) {
    await this.assertProjectAccess(projectId, clientUser);
    // A status response can contain directly usable official-document URLs.
    // Treat it as part of the official-PDF retrieval boundary, not as harmless
    // project metadata.
    this.pilotPolicy.assertAllowed(clientUser.organizationId, 'OFFICIAL_PDF');
    const latestVersion = await this.prisma.projectVersion.findFirst({
      where: { projectId },
      orderBy: { versionNumber: 'desc' },
      select: { id: true },
    });

    if (!latestVersion) {
      return {
        status: 'NOT_SIGNED' as const,
        signature: null,
        officialPdfFr: null,
        officialPdfEn: null,
      };
    }

    const [signature, project] = await Promise.all([
      this.prisma.documentSignature.findFirst({
        where: {
          projectId,
          projectVersionId: latestVersion.id,
          clientUserId: clientUser.sub,
        },
      }),
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: {
          officialPdfFr: true,
          officialPdfEn: true,
          exportedAt: true,
          progress: true,
        },
      }),
    ]);

    if (!signature) {
      return {
        status: 'NOT_SIGNED' as const,
        signature: null,
        officialPdfFr: null,
        officialPdfEn: null,
      };
    }

    const ready = !!project?.officialPdfFr && !!project?.officialPdfEn;

    return {
      status: ready ? ('READY' as const) : ('PROCESSING' as const),
      signature,
      officialPdfFr: project?.officialPdfFr ?? null,
      officialPdfEn: project?.officialPdfEn ?? null,
      exportedAt: project?.exportedAt ?? null,
      progress: project?.progress ?? null,
    };
  }

  async retryOfficialPdfGeneration(projectId: string, clientUser: any) {
    const accessibleProject = await this.assertProjectAccess(
      projectId,
      clientUser,
    );
    this.pilotPolicy.assertAllowed(clientUser.organizationId, 'OFFICIAL_PDF');
    this.assertKnownProjectMutationAllowed(accessibleProject, clientUser);
    const latestVersion = await this.prisma.projectVersion.findFirst({
      where: { projectId },
      orderBy: { versionNumber: 'desc' },
      select: { id: true },
    });

    if (!latestVersion) {
      throw new Error(
        'Aucune version approuvée n’est disponible pour ce document.',
      );
    }

    const signature = await this.prisma.documentSignature.findFirst({
      where: {
        projectId,
        projectVersionId: latestVersion.id,
        clientUserId: clientUser.sub,
      },
    });

    if (!signature) {
      throw new Error(
        'Le document doit être signé avant de générer le PDF officiel.',
      );
    }

    const current = await this.getSignatureStatus(projectId, clientUser);
    if (current.status === 'READY') return current;

    void this.generateOfficialPdfs(projectId).catch((e) => {
      console.error('Erreur nouvelle tentative PDF officiel:', e);
    });

    return {
      ...current,
      status: 'PROCESSING' as const,
    };
  }

  private async generateOfficialPdfs(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        organizationId: true,
        documentType: true,
        officialPdfFr: true,
        officialPdfEn: true,
      },
    });

    if (!project) {
      throw new Error('Projet introuvable');
    }

    if (project.officialPdfFr && project.officialPdfEn) {
      return {
        status: 'READY' as const,
        officialPdfFr: project.officialPdfFr,
        officialPdfEn: project.officialPdfEn,
      };
    }

    const latestVersion = await this.prisma.projectVersion.findFirst({
      where: { projectId },
      orderBy: { versionNumber: 'desc' },
      select: { id: true },
    });

    if (!latestVersion) {
      throw new Error(
        'Aucune version approuvée n’est disponible pour ce document.',
      );
    }

    const signature = await this.prisma.documentSignature.findFirst({
      where: {
        projectId,
        projectVersionId: latestVersion.id,
      },
      orderBy: { signedAt: 'asc' },
    });

    if (!signature) {
      throw new Error(
        'La version courante doit être signée avant de générer le PDF officiel.',
      );
    }

    // PDF officiel signé : rendu depuis le snapshot approuvé (M1-01), avec
    // version approuvée, approbateur et empreinte (M1-05).
    const result = await this.exportService.generateLatestApprovedPdf(
      projectId,
      project.organizationId,
      {
        selectedModules: defaultModuleOrder(project.documentType),
        moduleOrder: defaultModuleOrder(project.documentType),
        language: 'both',
      },
    );

    if (!result.fr || !result.en) {
      throw new Error(
        'La génération officielle doit produire les versions FR et EN.',
      );
    }

    const sealContext = {
      organizationId: project.organizationId,
      projectId,
      projectVersionId: latestVersion.id,
      versionNumber: (latestVersion as { versionNumber?: number }).versionNumber,
    };
    const [sealedFr, sealedEn] = await Promise.all([
      this.sealOfficialPdf(result.fr, { ...sealContext, language: 'fr' }),
      this.sealOfficialPdf(result.en, { ...sealContext, language: 'en' }),
    ]);
    const [officialPdfFr, officialPdfEn] = await Promise.all([
      this.storageService.storeOfficialPdfImmutable({
        organizationId: project.organizationId,
        projectId,
        projectVersionId: latestVersion.id,
        language: 'fr',
        bytes: sealedFr,
      }),
      this.storageService.storeOfficialPdfImmutable({
        organizationId: project.organizationId,
        projectId,
        projectVersionId: latestVersion.id,
        language: 'en',
        bytes: sealedEn,
      }),
    ]);

    await this.prisma.project.update({
      where: { id: projectId },
      data: {
        officialPdfFr,
        officialPdfEn,
        exportedAt: new Date(),
        progress: 100,
      },
    });

    return {
      status: 'READY' as const,
      officialPdfFr,
      officialPdfEn,
    };
  }

  async downloadOfficialPdf(reference: string): Promise<Buffer> {
    return this.storageService.downloadOfficialPdfReference(reference);
  }

  async refuseDocument(projectId: string, clientUser: any, comment: string) {
    if (!['CLIENT_MANAGER', 'CLIENT_CORPORATE'].includes(clientUser.role)) {
      throw new ForbiddenException('Permission de refus documentaire requise');
    }
    const refusalComment = comment?.trim();
    if (!refusalComment) {
      throw new BadRequestException('Un motif de refus est requis');
    }

    const accessibleProject = await this.assertProjectAccess(
      projectId,
      clientUser,
    );
    this.assertKnownProjectMutationAllowed(accessibleProject, clientUser);
    const project = await this.prisma.project.findFirst({
      where: {
        id: projectId,
        organizationId: clientUser.organizationId,
        clientId: clientUser.clientId,
        ...(clientUser.role === 'CLIENT_MANAGER'
          ? { buildingId: { in: clientUser.buildingIds ?? [] } }
          : {}),
      },
      include: { client: true, building: true, user: true },
    });

    if (!project) throw new NotFoundException('Projet introuvable');
    if (project.status === 'IN_PROGRESS') {
      return { success: true, alreadyRefused: true };
    }
    if (!['VALIDATED', 'EXPORTED'].includes(project.status)) {
      throw new ConflictException(
        "L'état du projet ne permet pas un refus documentaire",
      );
    }

    const transitioned = await this.prisma.$transaction(async (tx) => {
      const update = await tx.project.updateMany({
        where: {
          id: projectId,
          organizationId: clientUser.organizationId,
          status: { in: ['VALIDATED', 'EXPORTED'] },
        },
        data: { status: 'IN_PROGRESS' },
      });
      if (update.count !== 1) return false;
      await tx.projectComment.create({
        data: {
          projectId,
          actorType: 'CLIENT_USER',
          clientUserId: clientUser.sub,
          organizationId: project.organizationId,
          contenu: `[Refus client] ${refusalComment}`,
        },
      });
      return true;
    });
    if (!transitioned) return { success: true, alreadyRefused: true };

    // Notifier le conseiller par email
    try {
      if (project.user?.email) {
        await this.emailService.sendDocumentRefused({
          toEmail: project.user.email,
          toName: `${project.user.firstName} ${project.user.lastName}`,
          projectName: project.name,
          clientName: project.client.name,
          comment: refusalComment,
          portalUrl: 'https://app.getcoro.io',
        });
      }
    } catch (e) {
      console.error('Erreur email refus:', e);
    }

    // Notifier le conseiller in-app
    try {
      await this.notificationsService.create({
        userId: project.userId,
        organizationId: project.organizationId,
        type: 'RETOUR_REVISION',
        title: 'Refus client — révision requise',
        message: `Le client a refusé le document "${project.name}". Motif : ${refusalComment}`,
        projectId: project.id,
      });
    } catch (e) {
      console.error('Erreur notification refus:', e);
    }

    return { success: true, alreadyRefused: false };
  }

  async addComment(projectId: string, clientUser: any, contenu: string) {
    const accessibleProject = await this.assertProjectAccess(
      projectId,
      clientUser,
    );
    this.assertKnownProjectMutationAllowed(accessibleProject, clientUser);
    return this.prisma.projectComment.create({
      data: {
        projectId,
        actorType: 'CLIENT_USER',
        clientUserId: clientUser.sub,
        organizationId: clientUser.organizationId,
        contenu: `[Portail client] ${contenu}`,
      },
    });
  }

  async getComments(projectId: string, clientUser: any) {
    await this.assertProjectAccess(projectId, clientUser);
    const comments = await this.prisma.projectComment.findMany({
      where: { projectId },
      include: {
        user: { select: { firstName: true, lastName: true, role: true } },
        clientUser: { select: { firstName: true, lastName: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return comments.map(({ clientUser: clientAuthor, ...comment }) => ({
      ...comment,
      user: comment.user ?? clientAuthor,
    }));
  }

  async getDashboard(
    clientId: string,
    organizationId: string,
    role: string,
    buildingIds?: string[],
  ) {
    const projects = await this.getProjects(
      clientId,
      organizationId,
      role,
      buildingIds,
    );
    const activities = await this.getActivities(
      clientId,
      organizationId,
      role,
      buildingIds,
    );

    // Récupérer les bâtiments accessibles
    const buildingWhere: any = { clientId, organizationId };
    if (role === 'CLIENT_MANAGER') buildingWhere.id = { in: buildingIds ?? [] };
    const buildings = await this.prisma.building.findMany({
      where: buildingWhere,
      select: {
        id: true,
        name: true,
        address: true,
        city: true,
        province: true,
        buildingType: true,
        floors: true,
      },
      orderBy: { name: 'asc' },
    });

    // Enrichir chaque bâtiment avec ses projets
    const buildingsWithProjects = buildings.map((building) => {
      const buildingProjects = projects.filter(
        (p) => p.buildingId === building.id,
      );
      return {
        ...building,
        projectCount: buildingProjects.length,
        validatedCount: buildingProjects.filter(
          (p) => p.status === 'VALIDATED' || p.status === 'EXPORTED',
        ).length,
        activeCount: buildingProjects.filter(
          (p) => p.status === 'IN_PROGRESS' || p.status === 'REVIEW',
        ).length,
      };
    });

    const now = new Date();
    const upcoming = activities
      .filter((a) => {
        if (!a.scheduledDate) return false;
        const date = new Date(a.scheduledDate);
        return date >= now && a.status !== 'fait';
      })
      .slice(0, 5);
    const stats = {
      total: projects.length,
      validated: projects.filter((p) => p.status === 'VALIDATED').length,
      inProgress: projects.filter((p) => p.status === 'IN_PROGRESS').length,
      review: projects.filter((p) => p.status === 'REVIEW').length,
      signed: projects.filter((p) => p.signatures.length > 0).length,
    };
    return {
      stats,
      projects: projects.slice(0, 5),
      upcomingActivities: upcoming,
      buildings: buildingsWithProjects,
    };
  }

  async trackEngagement(
    data: {
      projectId: string;
      clientUserId: string;
      event: string;
      device?: string;
      duration?: number;
    },
    clientUser: any,
  ) {
    await this.assertProjectAccess(data.projectId, clientUser);
    return this.prisma.documentEngagement.create({
      data: {
        projectId: data.projectId,
        clientUserId: data.clientUserId,
        event: data.event,
        device: data.device,
        duration: data.duration,
      },
    });
  }

  async getEngagement(projectId: string, clientUser: any) {
    await this.assertProjectAccess(projectId, clientUser);
    return this.getEngagementForAuthorizedProject(projectId);
  }

  async getEngagementForAuthorizedProject(projectId: string) {
    const engagements = await this.prisma.documentEngagement.findMany({
      where: { projectId },
      include: {
        clientUser: {
          select: { firstName: true, lastName: true, email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const opened = engagements.filter((e) => e.event === 'opened');
    const viewed = engagements.filter((e) => e.event === 'viewed');
    const downloaded = engagements.filter((e) => e.event === 'downloaded');

    const firstOpen =
      opened.length > 0 ? opened[opened.length - 1].createdAt : null;
    const lastOpen = opened.length > 0 ? opened[0].createdAt : null;
    const totalDuration = viewed.reduce((acc, e) => acc + (e.duration || 0), 0);
    const devices = engagements.map((e) => e.device).filter(Boolean);
    const dominantDevice =
      devices.length > 0
        ? Object.entries(
            devices.reduce((acc: any, d) => {
              acc[d!] = (acc[d!] || 0) + 1;
              return acc;
            }, {}),
          ).sort((a: any, b: any) => b[1] - a[1])[0][0]
        : null;

    const daysSinceExport = firstOpen
      ? Math.floor(
          (new Date().getTime() - new Date(firstOpen).getTime()) /
            (1000 * 60 * 60 * 24),
        )
      : null;

    const signature = await this.prisma.documentSignature.findFirst({
      where: { projectId },
      orderBy: { signedAt: 'desc' },
    });

    const consulted = [...viewed, ...downloaded].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
    return {
      lastConsultedAt: consulted[0]?.createdAt ?? null,
      totalOpens: opened.length,
      totalViews: viewed.length,
      totalDownloads: downloaded.length,
      firstOpenedAt: firstOpen,
      lastOpenedAt: lastOpen,
      totalDurationSeconds: totalDuration,
      dominantDevice,
      daysSinceFirstOpen: daysSinceExport,
      engagements: engagements.slice(0, 10),
      status: signature
        ? 'signed'
        : opened.length === 0
          ? 'not_opened'
          : downloaded.length > 0
            ? 'downloaded'
            : viewed.length > 0
              ? 'viewed'
              : 'opened',
      signature: signature
        ? {
            fullName: signature.fullName,
            email: signature.email,
            signedAt: signature.signedAt,
            comment: signature.comment,
          }
        : null,
    };
  }

  async createBookingFromClient(data: {
    projectId: string;
    clientUserId: string;
    activityType: string;
    requestedDate?: Date;
    requestedLocalDateTime?: string;
    duration: number;
    participants?: number;
    comment?: string;
    actor: {
      sub: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    };
  }) {
    const accessibleProject = await this.assertBookingProjectAccess(
      data.projectId,
      data.actor,
    );
    this.assertKnownProjectMutationAllowed(accessibleProject, data.actor);
    const booking = await this.bookingsService.createBooking(data);
    return toCustomerSafeBooking(booking);
  }

  async createBookingForActivity(data: {
    activityId: string;
    actor: {
      sub: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    };
    requestedDate?: Date;
    requestedLocalDateTime?: string;
    duration: number;
    participants?: number;
    comment?: string;
  }) {
    const activity = await this.prisma.projectActivity.findFirst({
      where: { id: data.activityId, organizationId: data.actor.organizationId },
      include: { project: true },
    });
    if (
      !activity ||
      activity.project.clientId !== data.actor.clientId ||
      (data.actor.role === 'CLIENT_MANAGER' &&
        !(data.actor.buildingIds ?? []).includes(activity.project.buildingId))
    ) {
      throw new ForbiddenException('Activité inaccessible');
    }
    this.assertKnownProjectMutationAllowed(activity.project, data.actor);
    if (
      !activity.clientVisible ||
      !activity.clientBookable ||
      ['fait', 'termine', 'annule'].includes(activity.status)
    ) {
      throw new ForbiddenException('Activité non réservable');
    }
    const booking = await this.bookingsService.createBooking({
      projectId: activity.projectId,
      activityId: activity.id,
      clientUserId: data.actor.sub,
      activityType: activity.type.startsWith('exercice')
        ? 'exercice'
        : activity.type.startsWith('formation')
          ? 'formation'
          : activity.type === 'creation_document'
            ? 'revision'
            : 'autre',
      requestedDate: data.requestedDate,
      requestedLocalDateTime: data.requestedLocalDateTime,
      duration: data.duration,
      participants: data.participants,
      comment: data.comment,
    });
    return toCustomerSafeBooking(booking);
  }

  private async assertBookingProjectAccess(
    projectId: string,
    actor: {
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
  ) {
    const project = await this.getProject(
      projectId,
      actor.clientId,
      actor.organizationId,
      actor.role,
      actor.buildingIds,
    );
    if (
      !project ||
      (actor.role === 'CLIENT_MANAGER' &&
        !(actor.buildingIds ?? []).includes(project.buildingId))
    ) {
      throw new ForbiddenException('Projet inaccessible');
    }
    return project;
  }

  async cancelBookingFromClient(
    bookingId: string,
    actor: {
      sub: string;
      clientId: string;
      organizationId: string;
      role: string;
      buildingIds?: string[];
    },
    reason?: string,
  ) {
    const booking = await this.bookingsService.getBookingForClientCancellation(
      bookingId,
      actor.sub,
      actor.organizationId,
    );
    const accessibleProject = await this.assertBookingProjectAccess(
      booking.projectId,
      actor,
    );
    this.assertKnownProjectMutationAllowed(accessibleProject, actor);
    return this.bookingsService.cancelBooking(
      bookingId,
      {
        type: 'CLIENT',
        id: actor.sub,
        role: actor.role,
        organizationId: actor.organizationId,
      },
      reason,
    );
  }

  async getBookingsForClient(clientUserId: string) {
    const bookings =
      await this.bookingsService.getBookingsForClient(clientUserId);
    return bookings.map(toCustomerSafeBooking);
  }

  // ── Historique des versions (côté portail client et côté org) ─────────────

  async getProjectVersionHistory(projectId: string, clientUser: any) {
    await this.assertProjectAccess(projectId, clientUser);
    const history = await buildVersionHistory(this.prisma as any, projectId);
    return history.map((v) => ({
      ...v,
      statusCode: v.status,
      // Libellé lisible (compatibilité avec l'affichage existant).
      status:
        v.status === 'SIGNED'
          ? 'SIGNÉ'
          : v.status === 'REFUSED'
            ? 'REFUSÉ'
            : v.status === 'REOPENED'
              ? 'RETIRÉ POUR MISE À JOUR'
              : 'EN ATTENTE DE SIGNATURE',
    }));
  }

  async getBuildings(
    clientId: string,
    organizationId: string,
    role: string,
    buildingIds?: string[],
  ) {
    const where: any = { organizationId, clientId };
    if (role === 'CLIENT_MANAGER') {
      where.id = { in: buildingIds ?? [] };
    }
    const buildings = await this.prisma.building.findMany({
      where,
      include: {
        _count: { select: { projects: true } },
        projects: {
          select: {
            id: true,
            name: true,
            documentType: true,
            status: true,
            year: true,
            updatedAt: true,
          },
          orderBy: { updatedAt: 'desc' },
        },
      },
      orderBy: { name: 'asc' },
    });
    return buildings.map((b) => ({
      id: b.id,
      name: b.name,
      address: b.address,
      city: b.city,
      province: b.province,
      latitude: b.latitude,
      longitude: b.longitude,
      photoBase64: b.photoBase64,
      responsableFirstName: b.responsableFirstName,
      responsableLastName: b.responsableLastName,
      responsableTitre: b.responsableTitre,
      buildingType: b.buildingType,
      floors: b.floors,
      projectCount: b.projects.length,
      validatedCount: b.projects.filter((p) => p.status === 'VALIDATED').length,
      activeCount: b.projects.filter((p) =>
        ['DRAFT', 'IN_PROGRESS'].includes(p.status),
      ).length,
      projects: b.projects,
    }));
  }

  async getBuildingsReadiness(
    clientId: string,
    organizationId: string,
    role: string,
    buildingIds?: string[],
  ) {
    const where: any = { organizationId, clientId };
    if (role === 'CLIENT_MANAGER') {
      where.id = { in: buildingIds ?? [] };
    }

    const buildings = await this.prisma.building.findMany({
      where,
      select: { id: true, name: true },
    });

    const buildingIdsList = buildings.map((b) => b.id);

    const [allMembers, presentRecords] = await Promise.all([
      this.prisma.buildingEmployee.findMany({
        where: {
          buildingId: { in: buildingIdsList },
          isActive: true,
          isEmergencyMember: true,
        },
        include: { emergencyRoles: { orderBy: { priority: 'asc' } } },
      }),
      this.prisma.occupancyRecord.findMany({
        where: {
          buildingId: { in: buildingIdsList },
          status: 'IN',
          type: 'EMPLOYE',
          checkedInAt: {
            gte: (() => {
              const d = new Date();
              d.setHours(0, 0, 0, 0);
              return d;
            })(),
          },
        },
        select: { buildingId: true, employeeId: true },
      }),
    ]);

    const ROLE_TYPES = [
      'COORDINATOR',
      'EPI',
      'ASSEMBLY_WARDEN',
      'SEARCHER',
      'EXIT_WARDEN',
      'PNA_ESCORT',
      'FIRST_AIDER',
      'SECTOR_WARDEN',
      'BRIGADIER',
      'MECHANICAL_LEAD',
    ];

    return buildings.map((building) => {
      const members = allMembers.filter((m) => m.buildingId === building.id);
      const presentIds = new Set(
        presentRecords
          .filter((r) => r.buildingId === building.id)
          .map((r) => r.employeeId)
          .filter(Boolean),
      );

      if (members.length === 0) {
        return {
          buildingId: building.id,
          status: 'NO_TEAM',
          readinessIndex: null,
          presentMembers: 0,
          totalMembers: 0,
        };
      }

      const rolesConfigured = ROLE_TYPES.filter((rt) =>
        members.some((m) => m.emergencyRoles.some((r) => r.role === rt)),
      );
      const rolesCovered = rolesConfigured.filter((rt) =>
        members
          .filter((m) => m.emergencyRoles.some((r) => r.role === rt))
          .some((m) => presentIds.has(m.id)),
      );

      const readinessIndex =
        rolesConfigured.length > 0
          ? Math.round((rolesCovered.length / rolesConfigured.length) * 100)
          : 100;
      const status =
        readinessIndex === 100
          ? 'READY'
          : readinessIndex >= 60
            ? 'REDUCED'
            : 'CRITICAL';

      return {
        buildingId: building.id,
        status,
        readinessIndex,
        presentMembers: members.filter((m) => presentIds.has(m.id)).length,
        totalMembers: members.length,
      };
    });
  }

  /** Nouveautés CORO destinées aux clients (page « Nouveautés » du portail). */
  async getPlatformNews() {
    return this.prisma.changelogEntry.findMany({
      where: { audience: { in: ['CLIENTS', 'ALL'] }, entryDate: { lte: new Date() } },
      orderBy: { entryDate: 'desc' },
      take: 100,
      select: { id: true, title: true, description: true, entryDate: true, kind: true },
    });
  }

  async getClientNotifications(
    clientId: string,
    organizationId: string,
    role: string,
    buildingIds?: string[],
  ) {
    const where: any = { organizationId, clientId };
    if (role === 'CLIENT_MANAGER') {
      where.buildingId = { in: buildingIds ?? [] };
    }

    const projects = await this.prisma.project.findMany({
      where,
      include: {
        building: { select: { name: true } },
        // Seule la version en vigueur compte : une signature d'une version
        // antérieure ne vaut pas pour la nouvelle.
        projectVersions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          select: { signatures: { select: { id: true } } },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const notifications: any[] = [];
    const now = new Date();

    for (const p of projects) {
      // Document validé et non signé
      if (p.status === 'VALIDATED') {
        const isSigned = (p.projectVersions?.[0]?.signatures?.length ?? 0) > 0;
        if (!isSigned) {
          notifications.push({
            id: `sign-${p.id}`,
            type: 'TO_SIGN',
            priority: 'HIGH',
            title: 'Document à signer',
            message: p.name.startsWith(p.documentType) ? p.name : `${p.documentType} — ${p.name}`,
            building: p.building?.name || '',
            projectId: p.id,
            href: `/documents/${p.id}`,
            createdAt: p.updatedAt,
          });
        }
      }

      // Document récemment validé (moins de 7 jours) — sauf s'il est déjà
      // signalé « à signer » (une seule carte par document).
      const toSign = notifications.some((n) => n.id === `sign-${p.id}`);
      if (p.status === 'VALIDATED' && p.approvedAt && !toSign) {
        const daysSince = Math.floor(
          (now.getTime() - new Date(p.approvedAt).getTime()) /
            (1000 * 60 * 60 * 24),
        );
        if (daysSince <= 7) {
          notifications.push({
            id: `new-${p.id}`,
            type: 'NEW_DOCUMENT',
            priority: 'MEDIUM',
            title: 'Nouveau document disponible',
            message: `${p.name.startsWith(p.documentType) ? p.name : `${p.documentType} — ${p.name}`} vient d'être approuvé`,
            building: p.building?.name || '',
            projectId: p.id,
            href: `/documents/${p.id}`,
            createdAt: p.approvedAt,
          });
        }
      }

      // Document en révision depuis plus de 30 jours
      if (p.status === 'IN_PROGRESS') {
        const daysSince = Math.floor(
          (now.getTime() - new Date(p.updatedAt).getTime()) /
            (1000 * 60 * 60 * 24),
        );
        if (daysSince >= 30) {
          notifications.push({
            id: `stale-${p.id}`,
            type: 'STALE',
            priority: 'LOW',
            title: 'Mise à jour en cours',
            message: `${p.name.startsWith(p.documentType) ? p.name : `${p.documentType} — ${p.name}`} — en préparation par votre conseiller depuis ${daysSince} jours`,
            building: p.building?.name || '',
            projectId: p.id,
            href: `/documents/${p.id}`,
            createdAt: p.updatedAt,
          });
        }
      }
    }

    // Réponses aux demandes de réservation des 14 derniers jours.
    const recentBookings = await this.prisma.booking.findMany({
      where: {
        projectId: { in: projects.map((p) => p.id) },
        status: { in: ['CONFIRMEE', 'REASSIGNEE', 'REPORTEE', 'REFUSEE'] },
        updatedAt: { gte: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000) },
      },
      select: {
        id: true, status: true, requestedDate: true, reportedDate: true, updatedAt: true, projectId: true, activityId: true,
        activity: { select: { label: true, customLabel: true } },
        project: { select: { building: { select: { name: true, timeZone: true } } } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    });
    // Rappel des rendez-vous des 7 prochains jours (date planifiée ou date
    // de la réservation active).
    const soon = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const upcoming = await this.prisma.projectActivity.findMany({
      where: {
        organizationId,
        projectId: { in: projects.map((p) => p.id) },
        clientVisible: true,
        status: { in: ['a_faire', 'reporte'] },
      },
      select: {
        id: true, label: true, customLabel: true, scheduledDate: true, projectId: true,
        bookings: {
          where: { status: { in: ['CONFIRMEE', 'REASSIGNEE', 'REPORTEE'] } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { requestedDate: true, reportedDate: true },
        },
        project: { select: { building: { select: { name: true, timeZone: true } } } },
      },
      take: 100,
    });
    const reminded = new Set<string>();
    for (const a of upcoming) {
      const date = a.scheduledDate ?? a.bookings[0]?.reportedDate ?? a.bookings[0]?.requestedDate;
      if (!date || date < now || date > soon) continue;
      reminded.add(a.id);
      notifications.push({
        id: `upcoming-${a.id}`,
        type: 'UPCOMING_ACTIVITY',
        priority: 'MEDIUM',
        title: 'Rendez-vous à venir',
        message: `${a.customLabel || a.label} — ${date.toLocaleString('fr-CA', {
          weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
          timeZone: a.project?.building?.timeZone || 'America/Toronto',
        })}`,
        building: a.project?.building?.name || '',
        projectId: a.projectId,
        href: '/activities',
        createdAt: date,
      });
    }

    for (const b of recentBookings) {
      // Le rappel remplace la confirmation du même rendez-vous.
      if (b.activityId && reminded.has(b.activityId) && b.status !== 'REFUSEE') continue;
      const when = (b.reportedDate ?? b.requestedDate).toLocaleString('fr-CA', {
        day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
        timeZone: b.project?.building?.timeZone || 'America/Toronto',
      });
      const label = b.activity?.customLabel || b.activity?.label || 'Rendez-vous';
      const refused = b.status === 'REFUSEE';
      notifications.push({
        id: `booking-${b.id}-${b.status}`,
        type: refused ? 'BOOKING_REFUSED' : 'BOOKING_CONFIRMED',
        priority: refused ? 'HIGH' : 'MEDIUM',
        title: refused ? 'Demande de rendez-vous refusée'
          : b.status === 'REPORTEE' ? 'Rendez-vous reporté' : 'Rendez-vous confirmé',
        message: refused ? `${label} — proposez une autre date` : `${label} — ${when}`,
        building: b.project?.building?.name || '',
        projectId: b.projectId,
        href: '/activities',
        createdAt: b.updatedAt,
      });
    }

    // Changement de conseiller sur un rendez-vous à venir (départ ou réaffectation, 14 jours).
    const reassignments = await this.prisma.bookingNotification.findMany({
      where: {
        type: 'reassignation',
        sentAt: { gte: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000) },
        booking: {
          projectId: { in: projects.map((p) => p.id) },
          status: { in: ['DEMANDEE', 'CONFIRMEE', 'REPORTEE', 'REASSIGNEE'] },
        },
      },
      select: {
        id: true, sentAt: true,
        booking: {
          select: {
            id: true, projectId: true, requestedDate: true, reportedDate: true,
            assignedUser: { select: { firstName: true, lastName: true } },
            activity: { select: { label: true, customLabel: true } },
            project: { select: { building: { select: { name: true, timeZone: true } } } },
          },
        },
      },
      orderBy: { sentAt: 'desc' },
      take: 20,
    });
    const seenReassigned = new Set<string>();
    for (const r of reassignments) {
      const b = r.booking;
      if (seenReassigned.has(b.id)) continue;
      seenReassigned.add(b.id);
      const date = b.reportedDate ?? b.requestedDate;
      if (date < now) continue;
      const when = date.toLocaleString('fr-CA', {
        day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
        timeZone: b.project?.building?.timeZone || 'America/Toronto',
      });
      const advisorName = `${b.assignedUser?.firstName ?? ''} ${b.assignedUser?.lastName ?? ''}`.trim();
      notifications.push({
        id: `advisor-change-${b.id}`,
        type: 'ADVISOR_CHANGED',
        priority: 'MEDIUM',
        title: 'Changement de conseiller',
        message: `${b.activity?.customLabel || b.activity?.label || 'Rendez-vous'} — ${when}${advisorName ? ` · avec ${advisorName}` : ''}`,
        building: b.project?.building?.name || '',
        projectId: b.projectId,
        href: '/activities',
        createdAt: r.sentAt,
      });
    }

    // CORO Display : suivi des demandes de mise en service du client (14 jours).
    const displayRequests = await this.prisma.displayServiceRequest.findMany({
      where: {
        clientId,
        organizationId,
        status: { in: ['PLANNED', 'IN_PROGRESS', 'DONE', 'REFUSED'] },
        updatedAt: { gte: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000) },
      },
      orderBy: { updatedAt: 'desc' },
      take: 10,
      select: { id: true, reference: true, status: true, plannedFor: true, refusalReason: true, updatedAt: true },
    });
    for (const r of displayRequests) {
      const label =
        r.status === 'PLANNED'
          ? `planifiée${r.plannedFor ? ` le ${r.plannedFor.toLocaleDateString('fr-CA', { timeZone: 'America/Toronto' })}` : ''}`
          : r.status === 'IN_PROGRESS'
            ? 'en cours'
            : r.status === 'DONE'
              ? 'terminée'
              : `refusée${r.refusalReason ? ` — ${r.refusalReason}` : ''}`;
      notifications.push({
        id: `display-request-${r.id}-${r.status}`,
        type: r.status === 'REFUSED' ? 'DISPLAY_REQUEST_REFUSED' : r.status === 'DONE' ? 'DISPLAY_REQUEST_DONE' : 'DISPLAY_REQUEST_UPDATED',
        priority: r.status === 'REFUSED' ? 'MEDIUM' : 'LOW',
        title: 'Demande CORO Display',
        message: `${r.reference} ${label}`,
        building: '',
        projectId: null,
        href: '/display',
        createdAt: r.updatedAt,
      });
    }

    // CORO Display : décisions de CORO sur les contenus d'affichage du client (14 jours).
    const displayDecisions = await this.prisma.displayContent.findMany({
      where: {
        source: 'CLIENT',
        clientId,
        organizationId,
        status: { in: ['APPROVED', 'REJECTED'] },
        reviewedAt: { gte: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000) },
      },
      orderBy: { reviewedAt: 'desc' },
      take: 10,
      select: { id: true, title: true, status: true, reviewedAt: true, reviewNote: true },
    });
    for (const d of displayDecisions) {
      const refused = d.status === 'REJECTED';
      notifications.push({
        id: `display-content-${d.id}-${d.status}`,
        type: refused ? 'DISPLAY_CONTENT_REJECTED' : 'DISPLAY_CONTENT_APPROVED',
        priority: refused ? 'MEDIUM' : 'LOW',
        title: refused ? "Contenu d'affichage refusé" : "Contenu d'affichage approuvé",
        message: refused && d.reviewNote ? `${d.title} — ${d.reviewNote}` : d.title,
        building: '',
        projectId: null,
        href: '/display',
        createdAt: d.reviewedAt!,
      });
    }

    // Nouveautés CORO destinées aux clients, publiées depuis 14 jours.
    const recentNews = await this.prisma.changelogEntry.findMany({
      where: {
        audience: { in: ['CLIENTS', 'ALL'] },
        entryDate: { lte: now, gte: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000) },
      },
      orderBy: { entryDate: 'desc' },
      take: 5,
      select: { id: true, title: true, entryDate: true },
    });
    for (const n of recentNews) {
      notifications.push({
        id: `news-${n.id}`,
        type: 'PLATFORM_NEWS',
        priority: 'LOW',
        title: 'Nouveauté CORO',
        message: n.title,
        building: '',
        projectId: null,
        href: '/nouveautes',
        createdAt: n.entryDate,
      });
    }

    return notifications.sort((a, b) => {
      const priority = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      return (
        (priority[a.priority as keyof typeof priority] || 0) -
        (priority[b.priority as keyof typeof priority] || 0)
      );
    });
  }
}
