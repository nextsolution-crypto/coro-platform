import { Body, Controller, ForbiddenException, Get, Param, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { IncidentPermission } from '@prisma/client';
import type { AdviserActor } from '../auth/project-access';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { ClientJwtGuard } from '../client-portal/client-jwt.guard';
import { ClientPortalService } from '../client-portal/client-portal.service';
import { IncidentService } from '../occupancy/incident.service';
import { OpsActor, OpsProtocolsService } from './ops-protocols.service';

type AdviserReq = { user: AdviserActor };
type DraftBody = { definition?: unknown; lockVersion?: number };
type NoteBody = { note?: string };

/**
 * CORO Ops — protocoles d'un bâtiment, côté firme (app CORO).
 * Lecture : tout conseiller qui voit un projet du bâtiment.
 * Écriture et approbation : administrateur, ou conseiller propriétaire d'un plan du bâtiment.
 */
@Controller('ops/buildings/:buildingId/protocols')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class OpsProtocolsController {
  constructor(private readonly service: OpsProtocolsService) {}

  private async writer(req: AdviserReq, buildingId: string): Promise<OpsActor> {
    await this.service.assertAdviserBuilding(req.user, buildingId, true);
    return this.service.adviserActor(req.user);
  }

  @Get()
  async overview(@Param('buildingId') buildingId: string, @Request() req: AdviserReq) {
    const building = await this.service.assertAdviserBuilding(req.user, buildingId, false);
    return { building, ...(await this.service.overview(req.user.organizationId, buildingId)) };
  }

  @Put('engine')
  async engine(@Param('buildingId') buildingId: string, @Body() body: { enabled?: boolean }, @Request() req: AdviserReq) {
    return this.service.setEngine(await this.writer(req, buildingId), buildingId, body?.enabled === true);
  }

  @Post('generate')
  async generate(@Param('buildingId') buildingId: string, @Body() body: { incidentTypes?: string[] }, @Request() req: AdviserReq) {
    return this.service.generateFromPlan(await this.writer(req, buildingId), buildingId, body?.incidentTypes);
  }

  @Post('custom')
  async custom(@Param('buildingId') buildingId: string, @Body() body: { name?: string; triggerKind?: string }, @Request() req: AdviserReq) {
    return this.service.createCustom(await this.writer(req, buildingId), buildingId, body);
  }

  @Post('preview')
  async preview(@Param('buildingId') buildingId: string, @Body() body: { definition?: unknown }, @Request() req: AdviserReq) {
    await this.service.assertAdviserBuilding(req.user, buildingId, false);
    return this.service.preview(body?.definition);
  }

  @Get(':protocolId')
  async detail(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Request() req: AdviserReq) {
    await this.service.assertAdviserBuilding(req.user, buildingId, false);
    return this.service.detail(req.user.organizationId, buildingId, protocolId);
  }

  @Put(':protocolId/name')
  async rename(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Body() body: { name?: string }, @Request() req: AdviserReq) {
    return this.service.rename(await this.writer(req, buildingId), buildingId, protocolId, body?.name ?? '');
  }

  @Post(':protocolId/archive')
  async archive(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Request() req: AdviserReq) {
    return this.service.archive(await this.writer(req, buildingId), buildingId, protocolId);
  }

  @Put(':protocolId/trigger')
  async trigger(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Body() body: { triggerKind?: unknown; triggerConfig?: unknown }, @Request() req: AdviserReq) {
    return this.service.updateTrigger(await this.writer(req, buildingId), buildingId, protocolId, body);
  }

  @Post(':protocolId/launch')
  async launch(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Request() req: AdviserReq) {
    return this.service.launch(await this.writer(req, buildingId), buildingId, protocolId);
  }

  @Post(':protocolId/translate')
  async translate(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Body() body: { texts?: unknown }, @Request() req: AdviserReq) {
    return this.service.translate(await this.writer(req, buildingId), buildingId, protocolId, body?.texts);
  }

  @Post(':protocolId/regenerate')
  async regenerate(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Request() req: AdviserReq) {
    return this.service.regenerateFromPlan(await this.writer(req, buildingId), buildingId, protocolId);
  }

  @Post(':protocolId/drafts')
  async openDraft(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Request() req: AdviserReq) {
    return this.service.openDraft(await this.writer(req, buildingId), buildingId, protocolId);
  }

  @Put(':protocolId/versions/:versionId')
  async save(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Param('versionId') versionId: string, @Body() body: DraftBody, @Request() req: AdviserReq) {
    return this.service.saveDraft(await this.writer(req, buildingId), buildingId, protocolId, versionId, body);
  }

  @Post(':protocolId/versions/:versionId/submit')
  async submit(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Param('versionId') versionId: string, @Request() req: AdviserReq) {
    return this.service.submit(await this.writer(req, buildingId), buildingId, protocolId, versionId);
  }

  @Post(':protocolId/versions/:versionId/approve')
  async approve(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Param('versionId') versionId: string, @Body() body: NoteBody, @Request() req: AdviserReq) {
    return this.service.approve(await this.writer(req, buildingId), buildingId, protocolId, versionId, body?.note);
  }

  @Post(':protocolId/versions/:versionId/reject')
  async reject(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Param('versionId') versionId: string, @Body() body: NoteBody, @Request() req: AdviserReq) {
    return this.service.reject(await this.writer(req, buildingId), buildingId, protocolId, versionId, body?.note);
  }
}

/** CORO Ops — routines et déroulement d'un incident, côté firme. */
@Controller('ops/buildings/:buildingId')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class OpsRunsController {
  constructor(private readonly service: OpsProtocolsService) {}

  @Get('routines')
  async routines(@Param('buildingId') buildingId: string, @Query('protocolId') protocolId: string | undefined, @Query('open') open: string | undefined, @Request() req: AdviserReq) {
    await this.service.assertAdviserBuilding(req.user, buildingId, false);
    return this.service.routines(req.user.organizationId, buildingId, { protocolId, openOnly: open === '1' });
  }

  @Post('routines/:runId/steps/:stepId/complete')
  async complete(@Param('buildingId') buildingId: string, @Param('runId') runId: string, @Param('stepId') stepId: string, @Body() body: { note?: string }, @Request() req: AdviserReq) {
    await this.service.assertAdviserBuilding(req.user, buildingId, false);
    return this.service.completeRoutineStep(await this.service.adviserActor(req.user), buildingId, runId, stepId, body?.note);
  }

  @Post('routines/:runId/cancel')
  async cancel(@Param('buildingId') buildingId: string, @Param('runId') runId: string, @Body() body: { reason?: string }, @Request() req: AdviserReq) {
    await this.service.assertAdviserBuilding(req.user, buildingId, true);
    return this.service.cancelRoutine(await this.service.adviserActor(req.user), buildingId, runId, body?.reason);
  }

  @Get('incidents/:incidentId/run')
  async incidentRun(@Param('buildingId') buildingId: string, @Param('incidentId') incidentId: string, @Request() req: AdviserReq) {
    await this.service.assertAdviserBuilding(req.user, buildingId, false);
    return this.service.incidentRun(req.user.organizationId, buildingId, incidentId);
  }
}

/**
 * CORO Ops — côté client (portail). Comptes de gestion seulement (les comptes
 * sécurité sont refusés par défaut, client-security-access.ts). Modifier exige
 * l'autorité « superviser » sur le bâtiment ; approuver, l'autorité
 * « activer le PCA » (responsable ou compte de gestion). Le client ne retire
 * ni ne réécrit une étape tirée du plan approuvé.
 */
@Controller('client-portal/buildings/:buildingId/ops/protocols')
@UseGuards(ClientJwtGuard)
export class ClientOpsProtocolsController {
  constructor(
    private readonly service: OpsProtocolsService,
    private readonly clientPortal: ClientPortalService,
    private readonly incidents: IncidentService,
  ) {}

  private async actor(req: any, buildingId: string, permission: IncidentPermission): Promise<OpsActor> {
    if (req.clientUser?.securityRole) throw new ForbiddenException('Réservé aux comptes de gestion.');
    await this.clientPortal.assertBuildingAccess(buildingId, req.clientUser);
    const actor = this.service.clientActor(req.clientUser);
    await this.incidents.requireIncidentAuthority({ actorType: 'CLIENT_USER', actorId: actor.id, organizationId: actor.organizationId, buildingId, permission });
    return actor;
  }

  @Get()
  async overview(@Param('buildingId') buildingId: string, @Request() req: any) {
    const actor = await this.actor(req, buildingId, IncidentPermission.INCIDENT_READ);
    return this.service.overview(actor.organizationId, buildingId);
  }

  @Post('preview')
  async preview(@Param('buildingId') buildingId: string, @Body() body: { definition?: unknown }, @Request() req: any) {
    await this.actor(req, buildingId, IncidentPermission.INCIDENT_READ);
    return this.service.preview(body?.definition);
  }

  @Post('custom')
  async custom(@Param('buildingId') buildingId: string, @Body() body: { name?: string; triggerKind?: string }, @Request() req: any) {
    return this.service.createCustom(await this.actor(req, buildingId, IncidentPermission.INCIDENT_SUPERVISE), buildingId, body);
  }

  @Get(':protocolId')
  async detail(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Request() req: any) {
    const actor = await this.actor(req, buildingId, IncidentPermission.INCIDENT_READ);
    return this.service.detail(actor.organizationId, buildingId, protocolId);
  }

  @Post(':protocolId/drafts')
  async openDraft(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Request() req: any) {
    return this.service.openDraft(await this.actor(req, buildingId, IncidentPermission.INCIDENT_SUPERVISE), buildingId, protocolId);
  }

  @Post(':protocolId/translate')
  async translate(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Body() body: { texts?: unknown }, @Request() req: any) {
    return this.service.translate(await this.actor(req, buildingId, IncidentPermission.INCIDENT_SUPERVISE), buildingId, protocolId, body?.texts);
  }

  @Put(':protocolId/trigger')
  async trigger(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Body() body: { triggerKind?: unknown; triggerConfig?: unknown }, @Request() req: any) {
    return this.service.updateTrigger(await this.actor(req, buildingId, IncidentPermission.INCIDENT_SUPERVISE), buildingId, protocolId, body);
  }

  @Post(':protocolId/launch')
  async launch(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Request() req: any) {
    return this.service.launch(await this.actor(req, buildingId, IncidentPermission.INCIDENT_SUPERVISE), buildingId, protocolId);
  }

  @Put(':protocolId/versions/:versionId')
  async save(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Param('versionId') versionId: string, @Body() body: DraftBody, @Request() req: any) {
    return this.service.saveDraft(await this.actor(req, buildingId, IncidentPermission.INCIDENT_SUPERVISE), buildingId, protocolId, versionId, body);
  }

  @Post(':protocolId/versions/:versionId/submit')
  async submit(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Param('versionId') versionId: string, @Request() req: any) {
    return this.service.submit(await this.actor(req, buildingId, IncidentPermission.INCIDENT_SUPERVISE), buildingId, protocolId, versionId);
  }

  @Post(':protocolId/versions/:versionId/approve')
  async approve(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Param('versionId') versionId: string, @Body() body: NoteBody, @Request() req: any) {
    return this.service.approve(await this.actor(req, buildingId, IncidentPermission.PCA_ACTIVATE), buildingId, protocolId, versionId, body?.note);
  }

  @Post(':protocolId/versions/:versionId/reject')
  async reject(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Param('versionId') versionId: string, @Body() body: NoteBody, @Request() req: any) {
    return this.service.reject(await this.actor(req, buildingId, IncidentPermission.INCIDENT_SUPERVISE), buildingId, protocolId, versionId, body?.note);
  }
}

/**
 * CORO Ops — routines et déroulement d'un incident, côté portail. Ouvert aussi
 * aux comptes sécurité (console du poste) : consulter = autorité « consulter »,
 * cocher une étape ou lancer une routine = « participer ».
 */
@Controller('client-portal/buildings/:buildingId/ops')
@UseGuards(ClientJwtGuard)
export class ClientOpsRunsController {
  constructor(
    private readonly service: OpsProtocolsService,
    private readonly clientPortal: ClientPortalService,
    private readonly incidents: IncidentService,
  ) {}

  private async actor(req: any, buildingId: string, permission: IncidentPermission): Promise<OpsActor> {
    await this.clientPortal.assertBuildingAccess(buildingId, req.clientUser);
    const actor = this.service.clientActor(req.clientUser);
    await this.incidents.requireIncidentAuthority({ actorType: 'CLIENT_USER', actorId: actor.id, organizationId: actor.organizationId, buildingId, permission });
    return actor;
  }

  @Get('routines')
  async routines(@Param('buildingId') buildingId: string, @Query('protocolId') protocolId: string | undefined, @Query('open') open: string | undefined, @Request() req: any) {
    const actor = await this.actor(req, buildingId, IncidentPermission.INCIDENT_READ);
    return this.service.routines(actor.organizationId, buildingId, { protocolId, openOnly: open === '1' });
  }

  @Get('routines/available')
  async available(@Param('buildingId') buildingId: string, @Request() req: any) {
    const actor = await this.actor(req, buildingId, IncidentPermission.INCIDENT_READ);
    const overview = await this.service.overview(actor.organizationId, buildingId);
    return overview.protocols.filter((p) => p.triggerKind !== 'INCIDENT_TYPE' && p.active).map((p) => ({ id: p.id, name: p.name, triggerLabel: p.triggerLabel }));
  }

  @Post('routines/launch/:protocolId')
  async launch(@Param('buildingId') buildingId: string, @Param('protocolId') protocolId: string, @Request() req: any) {
    return this.service.launch(await this.actor(req, buildingId, IncidentPermission.INCIDENT_TASK_PARTICIPATE), buildingId, protocolId);
  }

  @Post('routines/:runId/steps/:stepId/complete')
  async complete(@Param('buildingId') buildingId: string, @Param('runId') runId: string, @Param('stepId') stepId: string, @Body() body: { note?: string }, @Request() req: any) {
    return this.service.completeRoutineStep(await this.actor(req, buildingId, IncidentPermission.INCIDENT_TASK_PARTICIPATE), buildingId, runId, stepId, body?.note);
  }

  @Post('routines/:runId/cancel')
  async cancel(@Param('buildingId') buildingId: string, @Param('runId') runId: string, @Body() body: { reason?: string }, @Request() req: any) {
    return this.service.cancelRoutine(await this.actor(req, buildingId, IncidentPermission.INCIDENT_SUPERVISE), buildingId, runId, body?.reason);
  }

  @Get('incidents/:incidentId/run')
  async incidentRun(@Param('buildingId') buildingId: string, @Param('incidentId') incidentId: string, @Request() req: any) {
    const actor = await this.actor(req, buildingId, IncidentPermission.INCIDENT_READ);
    return this.service.incidentRun(actor.organizationId, buildingId, incidentId);
  }
}
