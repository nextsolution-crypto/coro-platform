import { TrainingQuestionnairesService } from '../training-questionnaires/training-questionnaires.service';
import { Throttle } from '@nestjs/throttler';
import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  Res,
  UploadedFile,
  UseInterceptors,
  ForbiddenException,
  UsePipes,
  ValidationPipe,
  Optional,
  NotFoundException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ClientPortalService } from './client-portal.service';
import { ExportService } from '../export/export.service';
import { ConfigurePopulationProgramDto } from '../population/dto/population-program.dto';
import { CreatePopulationAlertDraftDto } from '../population/dto/create-population-alert-draft.dto';
import { PopulationDirectionalPreviewQueryDto } from '../population/dto/population-directional-targeting.dto';
import {
  ReviewPopulationDispersionBasisDto,
  SetPopulationImpactZoneApprovalDto,
  UpdatePopulationDispersionBasisDto,
  UpdatePopulationImpactZoneGovernanceDto,
} from '../population/dto/population-dispersion-governance.dto';
import { CreatePopulationFollowUpDto } from '../population/dto/create-population-follow-up.dto';
import { UpdatePopulationAlertDraftDto } from '../population/dto/update-population-alert-draft.dto';
import { ClosePopulationOperationalEventDto } from '../population/dto/close-population-operational-event.dto';
import { IncidentPermission, PopulationAlertType } from '@prisma/client';
import { ClientJwtGuard } from './client-jwt.guard';
import {
  CancelBookingDto,
  CreateBookingDto,
  CreateActivityBookingDto,
} from '../bookings/booking.dto';
import { IncidentService } from '../occupancy/incident.service';
import { IncidentHistoryQueryDto } from '../occupancy/incident-history.dto';
import {
  AddIncidentLogDto,
  ContainIncidentDto,
  ResolveIncidentDto,
  UpdateIncidentRexDto,
} from '../occupancy/incident-detail.dto';
import { TriggerIncidentDto } from '../occupancy/incident-trigger.dto';
import {
  ActivateIncidentPcaDto,
  ConfigureIncidentEscalationDto,
  ReassignIncidentTaskDto,
  SendIncidentAccessDto,
  TriggerIncidentPanicDto,
} from '../occupancy/incident-command.dto';
import { OccupancyEmployeesService } from '../occupancy/occupancy-employees.service';
import { OccupancyService } from '../occupancy/occupancy.service';
import {
  AccountForOccupantDto,
  TriggerEvacuationDto,
} from '../occupancy/occupancy.dto';
import { CorrectiveActionsService } from '../occupancy/corrective-actions.service';
import {
  CreateCorrectiveActionDto,
  MaterializeExerciseActionDto,
  UpdateCorrectiveActionDto,
} from '../occupancy/dto/corrective-action.dto';
import { CorrectiveActionActor } from '../occupancy/corrective-actions.service';
import { CorrectiveActionEvidenceService } from '../occupancy/corrective-action-evidence.service';
import {
  CloseCorrectiveActionDto,
  CompleteCorrectiveActionDto,
  CreateFileEvidenceDto,
  CreateLinkEvidenceDto,
  CreateNoteEvidenceDto,
  CreateSystemReferenceEvidenceDto,
  VerifyCorrectiveActionDto,
  WithdrawEvidenceDto,
} from '../occupancy/dto/corrective-action-evidence.dto';

interface CorrectiveActionRequest {
  clientUser: CorrectiveActionActor;
}

import { KioskHealthService } from '../occupancy/kiosk-health.service';
import { AssemblyPointService } from '../occupancy/assembly-point.service';
import { FamilyEntitlementService } from '../capability-entitlements/family-entitlement.service';
import { capabilityEnforcementMode } from '../capability-entitlements/family-entitlement';

@Controller('client-portal')
@UseGuards(ClientJwtGuard)
export class ClientPortalController {
  constructor(
    private clientPortalService: ClientPortalService,
    private incidentService: IncidentService,
    private occupancyEmployeesService: OccupancyEmployeesService,
    private occupancyService: OccupancyService,
    private correctiveActionsService: CorrectiveActionsService,
    private correctiveActionEvidenceService: CorrectiveActionEvidenceService,
    @Optional() private familyEntitlements?: FamilyEntitlementService,
    @Optional() private trainingQuestionnaires?: TrainingQuestionnairesService,
    @Optional() private exportService?: ExportService,
    @Optional() private kioskHealth?: KioskHealthService,
    @Optional() private assemblyPoints?: AssemblyPointService,
  ) {}

  /** M11-01 — families in the client's contract, so the portal hides the rest. */
  @Get('entitlements')
  async getEntitlements(@Request() req: any) {
    const mode = capabilityEnforcementMode();
    const families = this.familyEntitlements
      ? await this.familyEntitlements.familiesFor({
          organizationId: req.clientUser.organizationId,
          clientId: req.clientUser.clientId,
        })
      : null;
    return { mode, families, hideOutsideContract: mode === 'ENFORCE' };
  }

  @Get('dashboard')
  async getDashboard(@Request() req: any) {
    return this.clientPortalService.getDashboard(
      req.clientUser.clientId,
      req.clientUser.organizationId,
      req.clientUser.role,
      req.clientUser.buildingIds,
    );
  }

  @Get('pilot-policy')
  getPilotPolicy(@Request() req: any) {
    return this.clientPortalService.getPilotPolicy(
      req.clientUser.organizationId,
    );
  }

  @Get('projects')
  async getProjects(@Request() req: any) {
    return this.clientPortalService.getProjects(
      req.clientUser.clientId,
      req.clientUser.organizationId,
      req.clientUser.role,
      req.clientUser.buildingIds,
    );
  }

  @Get('projects/:id')
  async getProject(@Param('id') id: string, @Request() req: any) {
    const project: any = await this.clientPortalService.getProject(
      id,
      req.clientUser.clientId,
      req.clientUser.organizationId,
      req.clientUser.role,
      req.clientUser.buildingIds,
    );
    if (!project) return project;
    // Les références de stockage ne quittent jamais le serveur : le portail sait seulement
    // si un PDF existe, et le lit par les routes authentifiées ci-dessous.
    const available = (value: unknown) => (value ? 'available' : null);
    return {
      ...project,
      exportedPdfFr: available(project.exportedPdfFr),
      exportedPdfEn: available(project.exportedPdfEn),
      officialPdfFr: available(project.officialPdfFr),
      officialPdfEn: available(project.officialPdfEn),
    };
  }

  /** Aperçu PDF du plan approuvé (FR/EN), servi après vérification des droits du client. */
  @Get('projects/:id/preview/:lang')
  async downloadApprovedPreviewPdf(
    @Param('id') id: string,
    @Param('lang') lang: string,
    @Request() req: any,
    @Res() res: Response,
  ) {
    const normalizedLang = lang.toLowerCase();
    if (!['fr', 'en'].includes(normalizedLang)) {
      return res.status(400).json({ message: 'Langue invalide' });
    }
    const project = await this.clientPortalService.getProject(
      id,
      req.clientUser.clientId,
      req.clientUser.organizationId,
      req.clientUser.role,
      req.clientUser.buildingIds,
    );
    if (!project) return res.status(404).json({ message: 'Projet introuvable' });
    const reference =
      normalizedLang === 'fr' ? project.exportedPdfFr : project.exportedPdfEn;
    if (!reference) {
      return res.status(404).json({ message: 'Aperçu PDF non disponible' });
    }
    try {
      const pdfBuffer = await this.clientPortalService.downloadOfficialPdf(reference);
      res.set({
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdfBuffer.length),
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.send(pdfBuffer);
    } catch {
      return res.status(502).json({ message: 'Aperçu PDF momentanément indisponible' });
    }
  }

  @Get('activities')
  async getActivities(@Request() req: any) {
    return this.clientPortalService.getActivities(
      req.clientUser.clientId,
      req.clientUser.organizationId,
      req.clientUser.role,
      req.clientUser.buildingIds,
    );
  }

  // Client Portal Sentinelle facade. Platform /occupancy routes deliberately
  // retain their platform JWT boundary; every client operation is scoped here.
  @Get('buildings/:buildingId/sentinelle/kiosk-token')
  async getSentinelleKioskToken(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.occupancyService.getOrCreateKioskToken(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  // Lectures Sentinelle authentifiées : remplacent les anciennes routes
  // publiques par jeton de borne (constats M3-01 / M4-05).
  @Get('buildings/:buildingId/sentinelle/occupancy/current')
  async getSentinelleCurrentOccupancy(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    return this.occupancyService.getCurrentOccupants(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  // État et journal de la borne (mode dégradé Sentinelle, déc. 2026).
  @Get('buildings/:buildingId/sentinelle/kiosk-health')
  async getSentinelleKioskHealth(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    if (!this.kioskHealth) return { configured: false };
    return this.kioskHealth.getKioskHealth(buildingId, req.clientUser.organizationId);
  }

  @Get('buildings/:buildingId/sentinelle/occupancy/history')
  async getSentinelleOccupancyHistory(
    @Param('buildingId') buildingId: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    return this.occupancyService.getHistory(
      buildingId,
      req.clientUser.organizationId,
      from,
      to,
    );
  }

  @Get('buildings/:buildingId/sentinelle/readiness-enriched')
  async getSentinelleReadinessEnriched(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    const kiosk = await this.occupancyService.getOrCreateKioskToken(
      buildingId,
      req.clientUser.organizationId,
    );
    return this.occupancyService.getReadinessEnriched(buildingId, kiosk.token);
  }

  /** Formations du bâtiment : séances de questionnaire et résultats des participants. */
  @Get('buildings/:buildingId/trainings')
  async getBuildingTrainings(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    if (!this.trainingQuestionnaires) return { analysis: null, sessions: [] };
    return this.trainingQuestionnaires.buildingSessions(buildingId, req.clientUser.organizationId);
  }

  @Get('buildings/:buildingId/sentinelle/alarm-token')
  async getSentinelleAlarmToken(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.occupancyService.getOrCreateAlarmToken(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  @Post('buildings/:buildingId/sentinelle/alarm-token/regenerate')
  async regenerateSentinelleAlarmToken(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.occupancyService.regenerateAlarmToken(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  @Post('buildings/:buildingId/sentinelle/alarm-token/stop-supervision')
  async stopSentinelleAlarmBridgeSupervision(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.occupancyService.stopAlarmBridgeSupervision(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  @Get('buildings/:buildingId/sentinelle/evacuation/active')
  async getSentinelleActiveEvacuation(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.occupancyService.getActiveEvacuation(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  @Post('buildings/:buildingId/sentinelle/evacuation/trigger')
  async triggerSentinelleEvacuation(
    @Param('buildingId') buildingId: string,
    @Body() body: Omit<TriggerEvacuationDto, 'buildingId'>,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.occupancyService.triggerEvacuation(
      { ...body, buildingId },
      req.clientUser.organizationId,
    );
  }

  @Post('buildings/:buildingId/sentinelle/evacuations/:evacuationId/account')
  async accountForSentinelleOccupant(
    @Param('buildingId') buildingId: string,
    @Param('evacuationId') evacuationId: string,
    @Body() body: Omit<AccountForOccupantDto, 'evacuationEventId'>,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertEvacuationAccess(
      buildingId,
      evacuationId,
      req.clientUser,
    );
    const actor = await this.occupancyService.resolveClientActor(
      req.clientUser.sub || req.clientUser.id,
      req.clientUser.organizationId,
    );
    const status = (body as any)?.status;
    if (status) {
      return this.occupancyService.setAccountabilityStatus(
        {
          evacuationEventId: evacuationId,
          occupantRecordId: body.occupantRecordId,
          status,
          note: (body as any).note,
          lastKnownLocation: (body as any).lastKnownLocation,
          reportedToFire: (body as any).reportedToFire === true,
          // Point où le responsable confirme la personne (lot 2).
          ...((body as any).assemblyPointId && this.assemblyPoints
            ? {
                assemblyPointId: await this.assemblyPoints.assertPointOfBuilding(
                  buildingId,
                  req.clientUser.organizationId,
                  (body as any).assemblyPointId,
                ),
              }
            : {}),
        },
        req.clientUser.organizationId,
        actor,
      );
    }
    return this.occupancyService.accountForOccupant(
      { ...body, evacuationEventId: evacuationId },
      req.clientUser.organizationId,
      actor,
    );
  }

  @Post('buildings/:buildingId/sentinelle/evacuations/:evacuationId/group-evacuated')
  async declareGroupEvacuated(
    @Param('buildingId') buildingId: string,
    @Param('evacuationId') evacuationId: string,
    @Body() body: { floor?: string; company?: string | null; assemblyPointId?: string | null },
    @Request() req: any,
  ) {
    await this.clientPortalService.assertEvacuationAccess(buildingId, evacuationId, req.clientUser);
    const actor = await this.occupancyService.resolveClientActor(
      req.clientUser.sub || req.clientUser.id,
      req.clientUser.organizationId,
    );
    const assemblyPointId = this.assemblyPoints
      ? await this.assemblyPoints.assertPointOfBuilding(buildingId, req.clientUser.organizationId, body?.assemblyPointId)
      : null;
    return this.occupancyService.declareGroupEvacuated(
      evacuationId,
      req.clientUser.organizationId,
      { floor: String(body?.floor ?? ''), company: body?.company ?? null, assemblyPointId },
      actor,
    );
  }

  // QR personnel (badge, téléphone, invitation) scanné par le responsable au
  // point de rassemblement (lot 2).
  @Post('buildings/:buildingId/sentinelle/evacuations/:evacuationId/scan')
  async scanAtAssemblyPoint(
    @Param('buildingId') buildingId: string,
    @Param('evacuationId') evacuationId: string,
    @Body() body: { qrToken?: string; assemblyPointId?: string | null },
    @Request() req: any,
  ) {
    await this.clientPortalService.assertEvacuationAccess(buildingId, evacuationId, req.clientUser);
    if (!this.assemblyPoints) throw new NotFoundException();
    const actor = await this.occupancyService.resolveClientActor(
      req.clientUser.sub || req.clientUser.id,
      req.clientUser.organizationId,
    );
    return this.assemblyPoints.wardenScan(buildingId, evacuationId, req.clientUser.organizationId, body, actor);
  }

  // Points de rassemblement d'un bâtiment (lot 2).
  @Get('buildings/:buildingId/sentinelle/assembly-points')
  async listAssemblyPoints(@Param('buildingId') buildingId: string, @Request() req: any) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    return this.assemblyPoints ? this.assemblyPoints.list(buildingId, req.clientUser.organizationId) : [];
  }

  @Post('buildings/:buildingId/sentinelle/assembly-points')
  async createAssemblyPoint(@Param('buildingId') buildingId: string, @Body() body: any, @Request() req: any) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    if (!this.assemblyPoints) throw new NotFoundException();
    return this.assemblyPoints.create(buildingId, req.clientUser.organizationId, body);
  }

  @Put('buildings/:buildingId/sentinelle/assembly-points/:pointId')
  async updateAssemblyPoint(
    @Param('buildingId') buildingId: string,
    @Param('pointId') pointId: string,
    @Body() body: any,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    if (!this.assemblyPoints) throw new NotFoundException();
    return this.assemblyPoints.update(buildingId, req.clientUser.organizationId, pointId, body);
  }

  @Delete('buildings/:buildingId/sentinelle/assembly-points/:pointId')
  async removeAssemblyPoint(
    @Param('buildingId') buildingId: string,
    @Param('pointId') pointId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    if (!this.assemblyPoints) throw new NotFoundException();
    return this.assemblyPoints.remove(buildingId, req.clientUser.organizationId, pointId);
  }

  @Post('buildings/:buildingId/sentinelle/assembly-points/:pointId/regenerate')
  async regenerateAssemblyPoint(
    @Param('buildingId') buildingId: string,
    @Param('pointId') pointId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    if (!this.assemblyPoints) throw new NotFoundException();
    return this.assemblyPoints.regenerate(buildingId, req.clientUser.organizationId, pointId);
  }

  @Put('buildings/:buildingId/sentinelle/evacuations/:evacuationId/resolve')
  async resolveSentinelleEvacuation(
    @Param('buildingId') buildingId: string,
    @Param('evacuationId') evacuationId: string,
    @Body() body: { closureReason?: string },
    @Request() req: any,
  ) {
    await this.clientPortalService.assertEvacuationAccess(
      buildingId,
      evacuationId,
      req.clientUser,
    );
    const actor = await this.occupancyService.resolveClientActor(
      req.clientUser.sub || req.clientUser.id,
      req.clientUser.organizationId,
    );
    return this.occupancyService.resolveEvacuation(
      evacuationId,
      req.clientUser.organizationId,
      { closureReason: body?.closureReason, actorName: actor.name },
    );
  }

  @Get('buildings/:buildingId/sentinelle/evacuations')
  async getSentinelleEvacuationHistory(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.occupancyService.getEvacuationHistory(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  @Get('buildings/:buildingId/sentinelle/evacuations/:evacuationId')
  async getSentinelleEvacuationDetail(
    @Param('buildingId') buildingId: string,
    @Param('evacuationId') evacuationId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertEvacuationAccess(
      buildingId,
      evacuationId,
      req.clientUser,
    );
    return this.occupancyService.getEvacuationDetail(
      evacuationId,
      req.clientUser.organizationId,
    );
  }

  @Get('buildings/:buildingId/sentinelle/employees')
  async getSentinelleEmployees(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.occupancyEmployeesService.getEmployees(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  @Post('buildings/:buildingId/sentinelle/employees')
  async createSentinelleEmployee(
    @Param('buildingId') buildingId: string,
    @Body() body: any,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    const policy = this.clientPortalService.getPilotPolicy(
      req.clientUser.organizationId,
    );
    return this.occupancyEmployeesService.createEmployee(
      { ...body, buildingId },
      req.clientUser.organizationId,
      policy.externalEmployeeEmail,
    );
  }

  @Post('buildings/:buildingId/sentinelle/employees/:employeeId/resend-pin')
  async resendSentinelleEmployeePin(
    @Param('buildingId') buildingId: string,
    @Param('employeeId') employeeId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertEmployeeAccess(buildingId, employeeId, req.clientUser);
    const policy = this.clientPortalService.getPilotPolicy(req.clientUser.organizationId);
    return this.occupancyEmployeesService.resendPinEmail(
      employeeId, buildingId, req.clientUser.organizationId, req.clientUser.sub || req.clientUser.id,
      policy.externalEmployeeEmail,
    );
  }

  @Put('buildings/:buildingId/sentinelle/employees/:employeeId')
  async updateSentinelleEmployee(
    @Param('buildingId') buildingId: string,
    @Param('employeeId') employeeId: string,
    @Body() body: any,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertEmployeeAccess(
      buildingId,
      employeeId,
      req.clientUser,
    );
    return this.occupancyEmployeesService.updateEmployee(
      employeeId,
      body,
      req.clientUser.organizationId,
    );
  }

  @Delete('buildings/:buildingId/sentinelle/employees/:employeeId')
  async deleteSentinelleEmployee(
    @Param('buildingId') buildingId: string,
    @Param('employeeId') employeeId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertEmployeeAccess(
      buildingId,
      employeeId,
      req.clientUser,
    );
    return this.occupancyEmployeesService.deleteEmployee(
      employeeId,
      req.clientUser.organizationId,
    );
  }

  @Get('buildings/:buildingId/sentinelle/invitations')
  async getSentinelleInvitations(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.occupancyEmployeesService.getInvitations(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  @Post('buildings/:buildingId/sentinelle/invitations')
  async createSentinelleInvitation(
    @Param('buildingId') buildingId: string,
    @Body() body: any,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    // The server-side policy is authoritative; listing remains available.
    this.clientPortalService.assertPilotOperationAllowed(
      req.clientUser.organizationId,
      'EXTERNAL_INVITATION',
    );
    return this.occupancyEmployeesService.createInvitation(
      { ...body, buildingId },
      req.clientUser.organizationId,
      req.clientUser.sub,
    );
  }

  @Post('projects/:id/sign')
  async signDocument(
    @Param('id') id: string,
    @Request() req: any,
    @Body() body: { fullName: string; comment?: string },
  ) {
    return this.clientPortalService.signDocument(id, req.clientUser, {
      fullName: body.fullName,
      comment: body.comment,
      ipAddress: req.ip,
    });
  }

  @Get('projects/:id/sign-status')
  async getSignatureStatus(@Param('id') id: string, @Request() req: any) {
    return this.clientPortalService.getSignatureStatus(id, req.clientUser);
  }

  /** Flipchart du coordonnateur, tiré de la dernière version approuvée du plan. */
  @Get('projects/:id/flipchart/:lang')
  async downloadFlipchart(
    @Param('id') id: string,
    @Param('lang') lang: string,
    @Request() req: any,
    @Res() res: Response,
  ) {
    const normalizedLang = lang.toLowerCase();
    if (normalizedLang !== 'fr' && normalizedLang !== 'en') {
      return res.status(400).json({ message: 'Langue invalide' });
    }
    const project = await this.clientPortalService.getProject(
      id,
      req.clientUser.clientId,
      req.clientUser.organizationId,
      req.clientUser.role,
      req.clientUser.buildingIds,
    );
    if (!project || !this.exportService) {
      return res.status(404).json({ message: 'Projet introuvable' });
    }
    if (!['VALIDATED', 'EXPORTED'].includes(project.status)) {
      return res.status(404).json({ message: 'Le flipchart est disponible une fois le plan approuvé.' });
    }
    const result = await this.exportService.generateFlipchartPdf(
      id,
      req.clientUser.organizationId,
      normalizedLang,
      { approvedOnly: true },
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Length': String(result.pdf.length),
      'Content-Disposition': this.buildContentDisposition(result.filename),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    return res.send(result.pdf);
  }

  @Get('projects/:id/official/:lang')
  async downloadOfficialPdf(
    @Param('id') id: string,
    @Param('lang') lang: string,
    @Request() req: any,
    @Res() res: Response,
  ) {
    const normalizedLang = lang.toLowerCase();

    if (!['fr', 'en'].includes(normalizedLang)) {
      return res.status(400).json({ message: 'Langue invalide' });
    }

    const project = await this.clientPortalService.getProject(
      id,
      req.clientUser.clientId,
      req.clientUser.organizationId,
      req.clientUser.role,
      req.clientUser.buildingIds,
    );

    if (!project) {
      return res.status(404).json({ message: 'Projet introuvable' });
    }

    if (
      !this.clientPortalService.getPilotPolicy(req.clientUser.organizationId)
        .officialPdf
    ) {
      return res.status(403).json({
        message: 'Le PDF officiel n’est pas disponible dans ce pilote.',
      });
    }

    const pdfUrl =
      normalizedLang === 'fr' ? project.officialPdfFr : project.officialPdfEn;

    if (!pdfUrl) {
      return res.status(404).json({
        message: 'Le PDF officiel signé n’est pas encore disponible',
      });
    }

    try {
      const pdfBuffer =
        await this.clientPortalService.downloadOfficialPdf(pdfUrl);

      if (
        pdfBuffer.length < 5 ||
        pdfBuffer.subarray(0, 5).toString('ascii') !== '%PDF-'
      ) {
        throw new Error('Le fichier distant récupéré n’est pas un PDF valide');
      }

      const documentType = this.sanitizeFilenamePart(
        project.documentType || 'DOCUMENT',
      );
      const buildingName = this.sanitizeFilenamePart(
        project.building?.name || project.name || 'Projet',
      );
      const year =
        typeof project.year === 'number' && Number.isFinite(project.year)
          ? project.year
          : null;
      const filename = `${documentType}---${buildingName}${
        year ? `-${year}` : ''
      }-${normalizedLang.toUpperCase()}-OFFICIEL.pdf`;

      res.set({
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdfBuffer.length),
        'Content-Disposition': this.buildContentDisposition(filename),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Expose-Headers': 'Content-Disposition',
      });

      return res.send(pdfBuffer);
    } catch (error) {
      console.error(
        `[ClientPortalController] Échec téléchargement PDF officiel ${id}/${normalizedLang}:`,
        error,
      );

      return res.status(502).json({
        message: 'Impossible de récupérer le PDF officiel',
      });
    }
  }

  @Post('projects/:id/sign/retry')
  async retryOfficialPdfGeneration(
    @Param('id') id: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.retryOfficialPdfGeneration(
      id,
      req.clientUser,
    );
  }

  @Post('projects/:id/comments')
  async addComment(
    @Param('id') id: string,
    @Request() req: any,
    @Body() body: { contenu: string },
  ) {
    return this.clientPortalService.addComment(
      id,
      req.clientUser,
      body.contenu,
    );
  }

  @Post('projects/:id/refuse')
  async refuseDocument(
    @Param('id') id: string,
    @Body() body: { comment: string },
    @Request() req: any,
  ) {
    return this.clientPortalService.refuseDocument(
      id,
      req.clientUser,
      body.comment,
    );
  }

  @Get('projects/:id/comments')
  async getComments(@Param('id') id: string, @Request() req: any) {
    return this.clientPortalService.getComments(id, req.clientUser);
  }

  @Post('projects/:id/engagement')
  async trackEngagement(
    @Param('id') id: string,
    @Request() req: any,
    @Body() body: { event: string; device?: string; duration?: number },
  ) {
    return this.clientPortalService.trackEngagement(
      {
        projectId: id,
        clientUserId: req.clientUser.sub,
        event: body.event,
        device: body.device,
        duration: body.duration,
      },
      req.clientUser,
    );
  }

  @Get('projects/:id/engagement')
  async getEngagement(@Param('id') id: string, @Request() req: any) {
    return this.clientPortalService.getEngagement(id, req.clientUser);
  }

  @Get('projects/:id/versions')
  async getVersionHistory(@Param('id') id: string, @Request() req: any) {
    return this.clientPortalService.getProjectVersionHistory(
      id,
      req.clientUser,
    );
  }

  @Post('projects/:id/bookings')
  async createBooking(
    @Param('id') id: string,
    @Request() req: any,
    @Body() body: CreateBookingDto,
  ) {
    return this.clientPortalService.createBookingFromClient({
      projectId: id,
      clientUserId: req.clientUser.sub,
      activityType: body.activityType,
      requestedDate: body.requestedDate
        ? new Date(body.requestedDate)
        : undefined,
      requestedLocalDateTime: body.requestedLocalDateTime,
      duration: body.duration,
      participants: body.participants,
      comment: body.comment,
      actor: req.clientUser,
    });
  }

  @Post('activities/:activityId/bookings')
  async createActivityBooking(
    @Param('activityId') activityId: string,
    @Request() req: any,
    @Body() body: CreateActivityBookingDto,
  ) {
    return this.clientPortalService.createBookingForActivity({
      activityId,
      actor: req.clientUser,
      requestedDate: body.requestedDate
        ? new Date(body.requestedDate)
        : undefined,
      requestedLocalDateTime: body.requestedLocalDateTime,
      duration: body.duration,
      participants: body.participants,
      comment: body.comment,
    });
  }

  @Put('bookings/:id/cancel')
  async cancelBooking(
    @Param('id') id: string,
    @Body() body: CancelBookingDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.cancelBookingFromClient(
      id,
      req.clientUser,
      body.reason,
    );
  }

  @Get('bookings')
  async getMyBookings(@Request() req: any) {
    return this.clientPortalService.getBookingsForClient(req.clientUser.sub);
  }

  @Get('buildings')
  async getBuildings(@Request() req: any) {
    return this.clientPortalService.getBuildings(
      req.clientUser.clientId,
      req.clientUser.organizationId,
      req.clientUser.role,
      req.clientUser.buildingIds,
    );
  }

  @Get('buildings-readiness')
  async getBuildingsReadiness(@Request() req: any) {
    return this.clientPortalService.getBuildingsReadiness(
      req.clientUser.clientId,
      req.clientUser.organizationId,
      req.clientUser.role,
      req.clientUser.buildingIds,
    );
  }

  // ── Sentinelle Population ────────────────────────────────────────────────

  @Get('buildings/:buildingId/population/status')
  async getPopulationStatus(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationStatus(
      buildingId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/configuration')
  async getPopulationConfiguration(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationConfiguration(
      buildingId,
      req.clientUser,
    );
  }

  @Put('buildings/:buildingId/population/configuration')
  async configurePopulationProgram(
    @Param('buildingId') buildingId: string,
    @Body() dto: ConfigurePopulationProgramDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.configurePopulationProgram(
      buildingId,
      dto,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/ready')
  async markPopulationReady(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.markPopulationReady(
      buildingId,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/activate')
  async activatePopulationProgram(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.activatePopulationProgram(
      buildingId,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/suspend')
  async suspendPopulationProgram(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.suspendPopulationProgram(
      buildingId,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/archive')
  async archivePopulationProgram(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.archivePopulationProgram(
      buildingId,
      req.clientUser,
    );
  }

  /**
   * Scénarios RUE disponibles pour Sentinelle Population.
   *
   * Cette route est accessible pendant la préparation du programme :
   * elle n'exige donc pas que Sentinelle Population soit déjà ACTIVE.
   */
  @Get('buildings/:buildingId/population/scenarios')
  async getPopulationScenarios(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationScenarios(
      buildingId,
      req.clientUser,
    );
  }

  @Put('buildings/:buildingId/population/scenarios/:scenarioId/dispersion-basis')
  updatePopulationDispersionBasis(
    @Param('buildingId') buildingId: string,
    @Param('scenarioId') scenarioId: string,
    @Body() dto: UpdatePopulationDispersionBasisDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.updatePopulationDispersionBasis(
      buildingId,
      scenarioId,
      dto,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/scenarios/:scenarioId/dispersion-review')
  reviewPopulationDispersionBasis(
    @Param('buildingId') buildingId: string,
    @Param('scenarioId') scenarioId: string,
    @Body() dto: ReviewPopulationDispersionBasisDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.reviewPopulationDispersionBasis(
      buildingId,
      scenarioId,
      dto,
      req.clientUser,
    );
  }

  @Put('buildings/:buildingId/population/scenarios/:scenarioId/zones/:zoneId/governance')
  updatePopulationImpactZoneGovernance(
    @Param('buildingId') buildingId: string,
    @Param('scenarioId') scenarioId: string,
    @Param('zoneId') zoneId: string,
    @Body() dto: UpdatePopulationImpactZoneGovernanceDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.updatePopulationImpactZoneGovernance(
      buildingId,
      scenarioId,
      zoneId,
      dto,
      req.clientUser,
    );
  }

  @Put('buildings/:buildingId/population/scenarios/:scenarioId/zones/:zoneId/alerting-approval')
  setPopulationImpactZoneApproval(
    @Param('buildingId') buildingId: string,
    @Param('scenarioId') scenarioId: string,
    @Param('zoneId') zoneId: string,
    @Body() dto: SetPopulationImpactZoneApprovalDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.setPopulationImpactZoneApproval(
      buildingId,
      scenarioId,
      zoneId,
      dto,
      req.clientUser,
    );
  }

  /**
   * Aperçu agrégé de la population ciblée par les zones d'impact
   * d'un scénario RUE.
   *
   * Aucune donnée nominative d'abonné n'est exposée par cette route.
   */
  @Get('buildings/:buildingId/population/scenarios/:scenarioId/preview')
  async getPopulationScenarioPreview(
    @Param('buildingId') buildingId: string,
    @Param('scenarioId') scenarioId: string,
    @Query() query: PopulationDirectionalPreviewQueryDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationScenarioPreview(
      buildingId,
      scenarioId,
      req.clientUser,
      query,
    );
  }

  @Post('buildings/:buildingId/population/alerts/draft')
  async createPopulationAlertDraft(
    @Param('buildingId') buildingId: string,
    @Body() dto: CreatePopulationAlertDraftDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.createPopulationAlertDraft(
      buildingId,
      dto,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/alerts/legacy-active')
  getPopulationLegacyActiveAlerts(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationLegacyActiveAlerts(
      buildingId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/alerts/legacy-history')
  getPopulationLegacyAlertHistory(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationLegacyAlertHistory(
      buildingId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/operational-events')
  getPopulationOperationalEventHistory(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationOperationalEventHistory(
      buildingId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/alerts/:alertId/delivery-status')
  async getPopulationAlertDeliveryStatus(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationAlertDeliveryStatus(
      buildingId,
      alertId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/alerts/:alertId/live-preflight')
  async getPopulationAlertLivePreflight(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationAlertLivePreflight(
      buildingId,
      alertId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/alerts/:alertId')
  async getPopulationAlert(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationAlert(
      buildingId,
      alertId,
      req.clientUser,
    );
  }

  @Put('buildings/:buildingId/population/alerts/:alertId/draft')
  async updatePopulationAlertDraft(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Body() dto: UpdatePopulationAlertDraftDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.updatePopulationAlertDraft(
      buildingId,
      alertId,
      dto,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/alerts/:alertId/refresh-targeting')
  async refreshPopulationAlertDraftTargeting(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.refreshPopulationAlertDraftTargeting(
      buildingId,
      alertId,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/alerts/:alertId/ready')
  async markPopulationAlertReady(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.markPopulationAlertReady(
      buildingId,
      alertId,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/alerts/:alertId/approve')
  async approvePopulationAlert(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.approvePopulationAlert(
      buildingId,
      alertId,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/alerts/:alertId/freeze-recipients')
  async freezePopulationAlertRecipients(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.freezePopulationAlertRecipients(
      buildingId,
      alertId,
      req.clientUser,
    );
  }

  /**
   * DÃ©clenche la diffusion d'une alerte Population approuvÃ©e
   * dont les destinataires ont dÃ©jÃ  Ã©tÃ© figÃ©s.
   *
   * Le contrÃ´leur n'accÃ¨de jamais directement aux primitives
   * internes claimAlertDelivery() / dispatchAlertDelivery().
   * Toute l'orchestration reste dans PopulationService.
   */
  @Post('buildings/:buildingId/population/alerts/:alertId/send')
  async sendPopulationAlert(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.sendPopulationAlert(
      buildingId,
      alertId,
      req.clientUser,
    );
  }

  /**
   * Crée une nouvelle communication UPDATE pour un incident.
   *
   * Le type UPDATE est imposé côté serveur par le service :
   * le client ne peut pas choisir arbitrairement le type.
   */
  @Post(
    'buildings/:buildingId/population/incidents/:incidentEventId/updates/draft',
  )
  async createPopulationIncidentUpdateDraft(
    @Param('buildingId') buildingId: string,
    @Param('incidentEventId') incidentEventId: string,
    @Body() dto: CreatePopulationFollowUpDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.createPopulationIncidentUpdateDraft(
      buildingId,
      incidentEventId,
      dto,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/operational-events/active')
  getActivePopulationOperationalEvent(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getActivePopulationOperationalEvent(
      buildingId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/operational-events/:eventId')
  getPopulationOperationalEvent(
    @Param('buildingId') buildingId: string,
    @Param('eventId') eventId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationOperationalEvent(
      buildingId,
      eventId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/operational-events/:eventId/alerts')
  getPopulationOperationalEventAlerts(
    @Param('buildingId') buildingId: string,
    @Param('eventId') eventId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationOperationalEventAlerts(
      buildingId,
      eventId,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/operational-events/:eventId/evidence')
  generatePopulationEvidence(
    @Param('buildingId') buildingId: string,
    @Param('eventId') eventId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.generatePopulationEvidence(
      buildingId,
      eventId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/operational-events/:eventId/evidence')
  getPopulationEvidenceForEvent(
    @Param('buildingId') buildingId: string,
    @Param('eventId') eventId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationEvidenceForEvent(
      buildingId,
      eventId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/evidence/:evidenceId')
  getPopulationEvidenceById(
    @Param('buildingId') buildingId: string,
    @Param('evidenceId') evidenceId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationEvidenceById(
      buildingId,
      evidenceId,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/evidence/:evidenceId/manifest')
  generatePopulationEvidenceManifest(
    @Param('buildingId') buildingId: string,
    @Param('evidenceId') evidenceId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.generatePopulationEvidenceManifest(
      buildingId,
      evidenceId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/evidence/:evidenceId/manifest')
  getPopulationEvidenceManifest(
    @Param('buildingId') buildingId: string,
    @Param('evidenceId') evidenceId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationEvidenceManifest(
      buildingId,
      evidenceId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/evidence/:evidenceId/verify')
  verifyPopulationEvidence(
    @Param('buildingId') buildingId: string,
    @Param('evidenceId') evidenceId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.verifyPopulationEvidence(
      buildingId,
      evidenceId,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/evidence/:evidenceId/report')
  generatePopulationEvidenceReport(
    @Param('buildingId') buildingId: string,
    @Param('evidenceId') evidenceId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.generatePopulationEvidenceReport(
      buildingId,
      evidenceId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/evidence/:evidenceId/report')
  getPopulationEvidenceReport(
    @Param('buildingId') buildingId: string,
    @Param('evidenceId') evidenceId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationEvidenceReport(
      buildingId,
      evidenceId,
      req.clientUser,
    );
  }

  @Get('buildings/:buildingId/population/evidence/:evidenceId/report/download')
  async downloadPopulationEvidenceReport(
    @Param('buildingId') buildingId: string,
    @Param('evidenceId') evidenceId: string,
    @Request() req: any,
    @Res() res: Response,
  ) {
    const report =
      await this.clientPortalService.downloadPopulationEvidenceReport(
        buildingId,
        evidenceId,
        req.clientUser,
      );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Length': String(report.bytes.length),
      'Content-Disposition': this.buildContentDisposition(report.filename),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    return res.send(report.bytes);
  }

  @Post(
    'buildings/:buildingId/population/operational-events/:eventId/updates/draft',
  )
  createPopulationOperationalEventUpdateDraft(
    @Param('buildingId') buildingId: string,
    @Param('eventId') eventId: string,
    @Body() dto: CreatePopulationFollowUpDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.createPopulationOperationalEventFollowUpDraft(
      buildingId,
      eventId,
      PopulationAlertType.UPDATE,
      dto,
      req.clientUser,
    );
  }

  @Post(
    'buildings/:buildingId/population/operational-events/:eventId/all-clear/draft',
  )
  createPopulationOperationalEventAllClearDraft(
    @Param('buildingId') buildingId: string,
    @Param('eventId') eventId: string,
    @Body() dto: CreatePopulationFollowUpDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.createPopulationOperationalEventFollowUpDraft(
      buildingId,
      eventId,
      PopulationAlertType.ALL_CLEAR,
      dto,
      req.clientUser,
    );
  }

  @Post('buildings/:buildingId/population/operational-events/:eventId/close')
  closePopulationOperationalEvent(
    @Param('buildingId') buildingId: string,
    @Param('eventId') eventId: string,
    @Body() dto: ClosePopulationOperationalEventDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.closePopulationOperationalEvent(
      buildingId,
      eventId,
      dto,
      req.clientUser,
    );
  }

  /**
   * Crée la communication ALL_CLEAR d'un incident.
   *
   * Il s'agit d'une nouvelle communication historique :
   * l'alerte précédente n'est jamais réécrite.
   */
  @Post(
    'buildings/:buildingId/population/incidents/:incidentEventId/all-clear/draft',
  )
  async createPopulationIncidentAllClearDraft(
    @Param('buildingId') buildingId: string,
    @Param('incidentEventId') incidentEventId: string,
    @Body() dto: CreatePopulationFollowUpDto,
    @Request() req: any,
  ) {
    return this.clientPortalService.createPopulationIncidentAllClearDraft(
      buildingId,
      incidentEventId,
      dto,
      req.clientUser,
    );
  }

  /**
   * Retourne la chronologie des communications Population
   * rattachées à un incident.
   */
  @Get('buildings/:buildingId/population/incidents/:incidentEventId/alerts')
  async getPopulationIncidentAlertHistory(
    @Param('buildingId') buildingId: string,
    @Param('incidentEventId') incidentEventId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.getPopulationIncidentAlertHistory(
      buildingId,
      incidentEventId,
      req.clientUser,
    );
  }

  /**
   * Clôture administrativement une communication ACTIVE.
   *
   * Cette opération ne supprime ni les snapshots,
   * ni les destinataires figés, ni les preuves de livraison.
   */
  @Post('buildings/:buildingId/population/alerts/:alertId/end')
  async endPopulationAlert(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.endPopulationAlert(
      buildingId,
      alertId,
      req.clientUser,
    );
  }

  /**
   * Annule une communication Population qui n'a pas encore
   * commencé sa diffusion.
   *
   * La communication reste conservée dans l'historique.
   */
  @Post('buildings/:buildingId/population/alerts/:alertId/cancel')
  async cancelPopulationAlert(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    return this.clientPortalService.cancelPopulationAlert(
      buildingId,
      alertId,
      req.clientUser,
    );
  }

  // ── Module Incident ──────────────────────────────────────────────────────

  @Post('buildings/:buildingId/panic')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  // Décision du 21 nov. 2026 : comme un déclencheur manuel d'alarme, le bouton
  // panique est ouvert à tout utilisateur du portail qui a accès au bâtiment.
  // Le déclenchement d'un incident complet reste réservé au commandement.
  // Limite anti-abus : 5 alertes par minute et par adresse.
  @Throttle({ short: { ttl: 60_000, limit: 5 } })
  async triggerPanic(
    @Param('buildingId') buildingId: string,
    @Body() body: TriggerIncidentPanicDto,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.incidentService.triggerPanic(
      buildingId,
      body,
      req.clientUser.organizationId,
      { clientUserId: req.clientUser.sub || req.clientUser.id },
    );
  }

  @Get('buildings/:buildingId/panic/:panicAlertId')
  async getPanicStatus(
    @Param('buildingId') buildingId: string,
    @Param('panicAlertId') panicAlertId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    return this.incidentService.getPanicStatus(panicAlertId, buildingId, req.clientUser.organizationId);
  }

  @Post('incidents/trigger')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  async triggerIncident(@Body() body: TriggerIncidentDto, @Request() req: any) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_COMMAND,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId,
      organizationId: req.clientUser.organizationId,
      buildingId: body.buildingId,
      permission: IncidentPermission.INCIDENT_COMMAND,
    });
    await this.clientPortalService.assertBuildingAccess(
      body.buildingId,
      req.clientUser,
    );
    const triggeredBy =
      [req.clientUser.firstName, req.clientUser.lastName]
        .filter(Boolean)
        .join(' ') ||
      req.clientUser.email ||
      actorId;
    return this.incidentService.triggerIncident(
      { ...body, triggeredBy },
      req.clientUser.organizationId,
      undefined,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_COMMAND,
        reason: body.reason || 'Incident creation',
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  @Get('incidents/buildings/:buildingId/active')
  async getActiveIncident(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_READ,
    );
    await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId: req.clientUser.sub || req.clientUser.id,
      organizationId: req.clientUser.organizationId,
      buildingId,
      permission: IncidentPermission.INCIDENT_READ,
    });
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.incidentService.getActiveIncident(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  @Get('incidents/buildings/:buildingId/active-all')
  async getActiveIncidents(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_READ,
    );
    await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId: req.clientUser.sub || req.clientUser.id,
      organizationId: req.clientUser.organizationId,
      buildingId,
      permission: IncidentPermission.INCIDENT_READ,
    });
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.incidentService.getActiveIncidents(
      buildingId,
      req.clientUser.organizationId,
    );
  }

  @Get('buildings/:buildingId/resilience-history')
  async getResilienceHistory(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
    @Query('days') days?: string,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.occupancyService.getResilienceHistory(
      buildingId,
      req.clientUser.organizationId,
      days ? parseInt(days) : 90,
    );
  }

  @Post('buildings/:buildingId/resilience-snapshot')
  async forceResilienceSnapshot(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    const kiosk = await this.occupancyService.getOrCreateKioskTokenForOrg(
      buildingId,
      req.clientUser.organizationId,
    );
    await this.occupancyService.saveResilienceSnapshot(buildingId, kiosk.token);
    return { success: true };
  }

  @Get('intelligence/overview')
  async getIntelligenceOverview(@Request() req: any) {
    return this.occupancyService.getIntelligenceOverview(req.clientUser);
  }

  @Get('corrective-actions')
  async getCorrectiveActions(
    @Request() req: CorrectiveActionRequest,
    @Query('buildingId') buildingId?: string,
  ) {
    return this.correctiveActionsService.getAll(req.clientUser, buildingId);
  }

  @Get('corrective-actions/:id')
  getCorrectiveAction(
    @Param('id') id: string,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.getSafe(id, req.clientUser);
  }

  @Get(
    'buildings/:buildingId/population/operational-events/:eventId/corrective-actions',
  )
  getPopulationOperationalEventCorrectiveActions(
    @Param('buildingId') buildingId: string,
    @Param('eventId') eventId: string,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.getForPopulationEvent(
      buildingId,
      eventId,
      req.clientUser,
    );
  }

  @Post('corrective-actions')
  async createCorrectiveAction(
    @Body() body: CreateCorrectiveActionDto,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.create(body, req.clientUser);
  }

  @Post('exercise-action-items/:id/corrective-action')
  materializeExerciseAction(
    @Param('id') id: string,
    @Body() body: MaterializeExerciseActionDto,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.materializeExerciseAction(
      id,
      body,
      req.clientUser,
    );
  }

  @Get('exercise-action-items/:id')
  getExerciseActionMaterialization(
    @Param('id') id: string,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.getExerciseActionMaterialization(
      id,
      req.clientUser,
    );
  }

  @Get('exercise-action-items/:id/corrective-action')
  getExerciseCorrectiveAction(
    @Param('id') id: string,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.getForExerciseAction(
      id,
      req.clientUser,
    );
  }

  @Put('corrective-actions/:id')
  async updateCorrectiveAction(
    @Param('id') id: string,
    @Body() body: UpdateCorrectiveActionDto,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.update(id, body, req.clientUser);
  }

  @Put('corrective-actions/:id/delete')
  async deleteCorrectiveAction(
    @Param('id') id: string,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.delete(id, req.clientUser);
  }

  @Post('corrective-actions/:id/complete')
  completeCorrectiveAction(
    @Param('id') id: string,
    @Body() body: CompleteCorrectiveActionDto,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.complete(id, body, req.clientUser);
  }

  @Post('corrective-actions/:id/verify')
  verifyCorrectiveAction(
    @Param('id') id: string,
    @Body() body: VerifyCorrectiveActionDto,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.verify(id, body, req.clientUser);
  }

  @Post('corrective-actions/:id/close')
  closeCorrectiveAction(
    @Param('id') id: string,
    @Body() body: CloseCorrectiveActionDto,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.close(id, body, req.clientUser);
  }

  @Get('corrective-actions/:id/verifications')
  getCorrectiveActionVerifications(
    @Param('id') id: string,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionsService.getVerifications(id, req.clientUser);
  }

  @Get('corrective-actions/:id/evidence')
  getCorrectiveActionEvidence(
    @Param('id') id: string,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionEvidenceService.list(id, req.clientUser);
  }

  @Post('corrective-actions/:id/evidence/note')
  addCorrectiveActionNote(
    @Param('id') id: string,
    @Body() body: CreateNoteEvidenceDto,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionEvidenceService.addNote(
      id,
      body,
      req.clientUser,
    );
  }

  @Post('corrective-actions/:id/evidence/link')
  addCorrectiveActionLink(
    @Param('id') id: string,
    @Body() body: CreateLinkEvidenceDto,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionEvidenceService.addLink(
      id,
      body,
      req.clientUser,
    );
  }

  @Post('corrective-actions/:id/evidence/system-reference')
  addCorrectiveActionSystemReference(
    @Param('id') id: string,
    @Body() body: CreateSystemReferenceEvidenceDto,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionEvidenceService.addSystemReference(
      id,
      body,
      req.clientUser,
    );
  }

  @Post('corrective-actions/:id/evidence/file')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }),
  )
  addCorrectiveActionFile(
    @Param('id') id: string,
    @Body() body: CreateFileEvidenceDto,
    @UploadedFile() file: Express.Multer.File,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionEvidenceService.addFile(
      id,
      body,
      file,
      req.clientUser,
    );
  }

  @Post('corrective-actions/:id/evidence/:evidenceId/withdraw')
  withdrawCorrectiveActionEvidence(
    @Param('id') id: string,
    @Param('evidenceId') evidenceId: string,
    @Body() body: WithdrawEvidenceDto,
    @Request() req: CorrectiveActionRequest,
  ) {
    return this.correctiveActionEvidenceService.withdraw(
      id,
      evidenceId,
      body,
      req.clientUser,
    );
  }

  @Get('corrective-actions/:id/evidence/:evidenceId/download')
  async downloadCorrectiveActionEvidence(
    @Param('id') id: string,
    @Param('evidenceId') evidenceId: string,
    @Request() req: CorrectiveActionRequest,
    @Res() res: Response,
  ) {
    const file = await this.correctiveActionEvidenceService.download(
      id,
      evidenceId,
      req.clientUser,
    );
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName.replace(/["\\\r\n]/g, '_')}"`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.bytes);
  }

  @Put('incidents/tasks/:taskId/uncomplete')
  async uncompleteStep(@Param('taskId') taskId: string, @Body('reason') reopenReason: unknown, @Request() req: any) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireTaskAuthority(
      taskId,
      'CLIENT_USER',
      actorId,
      req.clientUser.organizationId,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    await this.clientPortalService.assertIncidentTaskAccess(
      taskId,
      req.clientUser,
    );
    return this.incidentService.uncompleteStep(
      taskId,
      req.clientUser.organizationId,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_SUPERVISE,
        reason: 'Task reopened',
        requestId: req.id || req.headers?.['x-request-id'],
      },
      typeof reopenReason === 'string' ? reopenReason : null,
    );
  }

  @Put('incidents/tasks/:taskId/acknowledge')
  async acknowledgeTask(@Param('taskId') taskId: string, @Request() req: any) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_TASK_PARTICIPATE,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireTaskAuthority(
      taskId,
      'CLIENT_USER',
      actorId,
      req.clientUser.organizationId,
      IncidentPermission.INCIDENT_TASK_PARTICIPATE,
    );
    await this.clientPortalService.assertIncidentTaskAccess(
      taskId,
      req.clientUser,
    );
    return this.incidentService.acknowledgeTask(
      taskId,
      req.clientUser.organizationId,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_TASK_PARTICIPATE,
        reason: 'Task acknowledgment',
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  // Confirmation en un geste (radio, vive voix) par la console du poste.
  @Put('incidents/tasks/:taskId/confirm')
  async confirmTaskOnBehalf(@Param('taskId') taskId: string, @Request() req: any) {
    await this.clientPortalService.assertIncidentPermission(req.clientUser, IncidentPermission.INCIDENT_TASK_PARTICIPATE);
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireTaskAuthority(taskId, 'CLIENT_USER', actorId, req.clientUser.organizationId, IncidentPermission.INCIDENT_TASK_PARTICIPATE);
    await this.clientPortalService.assertIncidentTaskAccess(taskId, req.clientUser);
    return this.incidentService.confirmTaskOnBehalf(taskId, req.clientUser.organizationId, {
      actorType: 'CLIENT_USER',
      actorId,
      assignmentId: assignment.id,
      permission: IncidentPermission.INCIDENT_TASK_PARTICIPATE,
      reason: 'Task confirmed on behalf',
      requestId: req.id || req.headers?.['x-request-id'],
    });
  }

  @Put('incidents/tasks/:taskId/complete')
  async completeTask(@Param('taskId') taskId: string, @Request() req: any) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_TASK_PARTICIPATE,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireTaskAuthority(
      taskId,
      'CLIENT_USER',
      actorId,
      req.clientUser.organizationId,
      IncidentPermission.INCIDENT_TASK_PARTICIPATE,
    );
    await this.clientPortalService.assertIncidentTaskAccess(
      taskId,
      req.clientUser,
    );
    return this.incidentService.completeTask(
      taskId,
      req.clientUser.organizationId,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_TASK_PARTICIPATE,
        reason: 'Task execution',
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  @Put('incidents/tasks/:taskId/reassign')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  async reassignIncidentTask(
    @Param('taskId') taskId: string,
    @Body() body: ReassignIncidentTaskDto,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireTaskAuthority(
      taskId,
      'CLIENT_USER',
      actorId,
      req.clientUser.organizationId,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    await this.clientPortalService.assertIncidentTaskAccess(
      taskId,
      req.clientUser,
    );
    return this.incidentService.reassignTask(
      taskId,
      body.employeeId,
      body.lockVersion,
      req.clientUser.organizationId,
      actorId,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_SUPERVISE,
        reason: 'Task reassignment',
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  @Put('incidents/tasks/:taskId/escalation-policy')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  async configureIncidentTaskEscalation(
    @Param('taskId') taskId: string,
    @Body()
    body: ConfigureIncidentEscalationDto,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireTaskAuthority(
      taskId,
      'CLIENT_USER',
      actorId,
      req.clientUser.organizationId,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    await this.clientPortalService.assertIncidentTaskAccess(
      taskId,
      req.clientUser,
    );
    return this.incidentService.configureTaskEscalation(
      taskId,
      body,
      req.clientUser.organizationId,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_SUPERVISE,
        reason: body.reason,
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  @Get('incidents/buildings/:buildingId/escalations/operator-queue')
  async incidentOperatorQueue(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId,
      organizationId: req.clientUser.organizationId,
      buildingId,
      permission: IncidentPermission.INCIDENT_SUPERVISE,
    });
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return (
      await this.incidentService.getOperatorEscalationQueue(
        req.clientUser.organizationId,
      )
    ).filter((task: any) => task.incidentEvent.buildingId === buildingId);
  }

  @Post('incidents/pca/activate')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  async activateIncidentPca(
    @Body() body: ActivateIncidentPcaDto,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.PCA_ACTIVATE,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId,
      organizationId: req.clientUser.organizationId,
      buildingId: body.buildingId,
      incidentEventId: body.incidentEventId,
      permission: IncidentPermission.PCA_ACTIVATE,
    });
    await this.clientPortalService.assertBuildingAccess(
      body.buildingId,
      req.clientUser,
    );
    return this.incidentService.activatePca(
      body,
      req.clientUser.organizationId,
      actorId,
      'CLIENT_USER',
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.PCA_ACTIVATE,
        reason: body.reason,
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  @Post('incidents/authority/assign')
  async assignIncidentAuthority(
    @Body()
    body: {
      buildingId: string;
      incidentEventId?: string;
      subjectId: string;
      operationalRole: string;
      permissions: IncidentPermission[];
      reason: string;
    },
    @Request() req: any,
  ) {
    void body;
    void req;
    throw new ForbiddenException(
      'L administration des autorisations Incident est reservee aux administrateurs habilites.',
    );
  }

  @Put('incidents/authority/:assignmentId/revoke')
  async revokeIncidentAuthority(
    @Param('assignmentId') assignmentId: string,
    @Body()
    body: {
      reason: string;
      lockVersion: number;
      buildingId: string;
      incidentEventId?: string;
    },
    @Request() req: any,
  ) {
    void assignmentId;
    void body;
    void req;
    throw new ForbiddenException(
      'L administration des autorisations Incident est reservee aux administrateurs habilites.',
    );
  }

  @Post('incidents/:incidentId/logs')
  async addIncidentLog(
    @Param('incidentId') incidentId: string,
    @Body() body: AddIncidentLogDto,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId: req.clientUser.sub || req.clientUser.id,
      organizationId: req.clientUser.organizationId,
      incidentEventId: incidentId,
      permission: IncidentPermission.INCIDENT_SUPERVISE,
    });
    await this.clientPortalService.assertIncidentAccess(
      incidentId,
      req.clientUser,
    );
    return this.incidentService.addLog(
      incidentId,
      body,
      req.clientUser.organizationId,
      { type: 'CLIENT_USER', id: req.clientUser.sub || req.clientUser.id },
    );
  }

  @Put('incidents/:incidentId/confirm-pre-alert')
  async confirmIncidentPreAlert(
    @Param('incidentId') incidentId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_COMMAND,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId,
      organizationId: req.clientUser.organizationId,
      incidentEventId: incidentId,
      permission: IncidentPermission.INCIDENT_COMMAND,
    });
    await this.clientPortalService.assertIncidentAccess(
      incidentId,
      req.clientUser,
    );
    return this.incidentService.confirmPreAlert(
      incidentId,
      req.clientUser.organizationId,
      req.clientUser.email,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_COMMAND,
        reason: 'Pre-alert confirmed',
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  @Put('incidents/:incidentId/cancel-pre-alert')
  async cancelIncidentPreAlert(
    @Param('incidentId') incidentId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_COMMAND,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId,
      organizationId: req.clientUser.organizationId,
      incidentEventId: incidentId,
      permission: IncidentPermission.INCIDENT_COMMAND,
    });
    await this.clientPortalService.assertIncidentAccess(
      incidentId,
      req.clientUser,
    );
    return this.incidentService.cancelPreAlert(
      incidentId,
      req.clientUser.organizationId,
      req.clientUser.email,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_COMMAND,
        reason: 'Pre-alert cancelled',
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  @Put('incidents/:incidentId/contain')
  async containIncident(
    @Param('incidentId') incidentId: string,
    @Body() body: ContainIncidentDto,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_COMMAND,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId,
      organizationId: req.clientUser.organizationId,
      incidentEventId: incidentId,
      permission: IncidentPermission.INCIDENT_COMMAND,
    });
    await this.clientPortalService.assertIncidentAccess(
      incidentId,
      req.clientUser,
    );
    return this.incidentService.containIncident(
      incidentId,
      req.clientUser.organizationId,
      body,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_COMMAND,
        reason: 'Incident command transition to contained',
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  @Put('incidents/:incidentId/resolve')
  async resolveIncident(
    @Param('incidentId') incidentId: string,
    @Body() body: ResolveIncidentDto,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_COMMAND,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId,
      organizationId: req.clientUser.organizationId,
      incidentEventId: incidentId,
      permission: IncidentPermission.INCIDENT_COMMAND,
      allowResolvedReplay: true,
    });
    await this.clientPortalService.assertIncidentAccess(
      incidentId,
      req.clientUser,
    );
    return this.incidentService.resolveIncident(
      incidentId,
      body,
      req.clientUser.organizationId,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_COMMAND,
        reason: body.closingNotes || 'Incident resolution',
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  // Alarme à double étape : passage de l'alerte à l'alarme générale.
  @Put('incidents/:incidentId/general-alarm')
  async escalateToGeneralAlarm(
    @Param('incidentId') incidentId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_COMMAND,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const assignment = await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId,
      organizationId: req.clientUser.organizationId,
      incidentEventId: incidentId,
      permission: IncidentPermission.INCIDENT_COMMAND,
    });
    await this.clientPortalService.assertIncidentAccess(incidentId, req.clientUser);
    const name = [req.clientUser.firstName, req.clientUser.lastName].filter(Boolean).join(' ') || req.clientUser.email || actorId;
    return this.incidentService.escalateToGeneralAlarm(
      incidentId,
      req.clientUser.organizationId,
      name,
      {
        actorType: 'CLIENT_USER',
        actorId,
        assignmentId: assignment.id,
        permission: IncidentPermission.INCIDENT_COMMAND,
        reason: 'Passage en alarme générale',
        requestId: req.id || req.headers?.['x-request-id'],
      },
    );
  }

  // Configuration alarme du bâtiment, en lecture (étages, double étape,
  // dénombrement par étage) : la modification reste au conseiller.
  @Get('buildings/:buildingId/fire-alarm')
  async getBuildingFireAlarm(
    @Param('buildingId') buildingId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertBuildingAccess(buildingId, req.clientUser);
    const config = await this.incidentService.getFireAlarmConfig(buildingId, req.clientUser.organizationId);
    return config
      ? {
          stages: config.stages,
          alertZoneRule: config.alertZoneRule,
          floors: config.floors,
          customZones: config.customZones ?? {},
          floorReporting: config.floorReporting ?? {},
          generalAlarmDelayMinutes: config.generalAlarmDelayMinutes,
        }
      : { stages: 'SINGLE', alertZoneRule: 'WHOLE_BUILDING', floors: [], customZones: {}, floorReporting: {}, generalAlarmDelayMinutes: null };
  }

  @Post('incidents/:incidentId/intervention-access/:action')
  async manageInterventionAccess(
    @Param('incidentId') incidentId: string,
    @Param('action') action: string,
    @Request() req: any,
  ) {
    if (action !== 'revoke' && action !== 'regenerate') {
      throw new NotFoundException('Action inconnue.');
    }
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId: req.clientUser.sub || req.clientUser.id,
      organizationId: req.clientUser.organizationId,
      incidentEventId: incidentId,
      permission: IncidentPermission.INCIDENT_SUPERVISE,
    });
    await this.clientPortalService.assertIncidentAccess(incidentId, req.clientUser);
    const actor = `CLIENT_USER:${req.clientUser.sub || req.clientUser.id}`;
    return action === 'revoke'
      ? this.incidentService.revokeInterventionAccess(incidentId, req.clientUser.organizationId, actor)
      : this.incidentService.regenerateInterventionAccess(incidentId, req.clientUser.organizationId, actor);
  }

  @Post('incidents/:incidentId/send-access')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  async sendInterventionAccess(
    @Param('incidentId') incidentId: string,
    @Body() body: SendIncidentAccessDto,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId: req.clientUser.sub || req.clientUser.id,
      organizationId: req.clientUser.organizationId,
      incidentEventId: incidentId,
      permission: IncidentPermission.INCIDENT_SUPERVISE,
    });
    await this.clientPortalService.assertIncidentAccess(
      incidentId,
      req.clientUser,
    );
    return this.incidentService.sendInterventionAccessByEmail(
      incidentId,
      body.emails,
      req.clientUser.organizationId,
    );
  }

  @Get('incidents/buildings/:buildingId/history')
  async getIncidentHistory(
    @Param('buildingId') buildingId: string,
    @Query() query: IncidentHistoryQueryDto,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_READ,
    );
    await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId: req.clientUser.sub || req.clientUser.id,
      organizationId: req.clientUser.organizationId,
      buildingId,
      permission: IncidentPermission.INCIDENT_READ,
    });
    await this.clientPortalService.assertBuildingAccess(
      buildingId,
      req.clientUser,
    );
    return this.incidentService.getIncidentHistory(
      buildingId,
      req.clientUser.organizationId,
      query,
    );
  }

  @Post('employees/import-csv')
  async importEmployeesCsv(@Body() body: any, @Request() req: any) {
    await this.clientPortalService.assertBuildingAccess(
      body.buildingId,
      req.clientUser,
    );
    const policy = this.clientPortalService.getPilotPolicy(
      req.clientUser.organizationId,
    );
    return this.occupancyEmployeesService.importEmployeesCsv(
      body.buildingId,
      body.csvContent,
      req.clientUser.organizationId,
      policy.externalEmployeeEmail && body.sendEmails !== false,
      body.contractConsent === true,
    );
  }

  @Get('incidents/:incidentId/detail')
  async getIncidentDetail(
    @Param('incidentId') incidentId: string,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_READ,
    );
    await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId: req.clientUser.sub || req.clientUser.id,
      organizationId: req.clientUser.organizationId,
      incidentEventId: incidentId,
      permission: IncidentPermission.INCIDENT_READ,
    });
    await this.clientPortalService.assertIncidentAccess(
      incidentId,
      req.clientUser,
    );
    const actorId = req.clientUser.sub || req.clientUser.id;
    const [detail, capabilities] = await Promise.all([
      this.incidentService.getIncidentDetail(
        incidentId,
        req.clientUser.organizationId,
      ),
      this.incidentService.getIncidentCapabilities({
        actorId,
        organizationId: req.clientUser.organizationId,
        incidentEventId: incidentId,
      }),
    ]);
    return { ...detail, capabilities };
  }

  @Put('incidents/:incidentId/rex')
  async updateRex(
    @Param('incidentId') incidentId: string,
    @Body() body: UpdateIncidentRexDto,
    @Request() req: any,
  ) {
    await this.clientPortalService.assertIncidentPermission(
      req.clientUser,
      IncidentPermission.INCIDENT_SUPERVISE,
    );
    await this.incidentService.requireIncidentAuthority({
      actorType: 'CLIENT_USER',
      actorId: req.clientUser.sub || req.clientUser.id,
      organizationId: req.clientUser.organizationId,
      incidentEventId: incidentId,
      permission: IncidentPermission.INCIDENT_SUPERVISE,
      // Le retour d'expérience se fait une fois l'incident résolu.
      allowResolvedReplay: true,
    });
    await this.clientPortalService.assertIncidentAccess(
      incidentId,
      req.clientUser,
    );
    return this.incidentService.updateRex(
      incidentId,
      body,
      req.clientUser.organizationId,
    );
  }

  @Get('whats-new')
  getWhatsNew() {
    return this.clientPortalService.getPlatformNews();
  }

  @Get('notifications')
  async getNotifications(@Request() req: any) {
    return this.clientPortalService.getClientNotifications(
      req.clientUser.clientId,
      req.clientUser.organizationId,
      req.clientUser.role,
      req.clientUser.buildingIds,
    );
  }
  private sanitizeFilenamePart(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9-_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  private buildContentDisposition(filename: string): string {
    const fallback = filename.replace(/[^\x20-\x7E]/g, '-');

    return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(
      filename,
    )}`;
  }
}
