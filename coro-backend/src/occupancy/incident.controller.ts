import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
  UsePipes,
  ValidationPipe,
  NotFoundException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { IncidentService } from './incident.service';
import { OperationalContinuityAccess } from '../auth/organization-access.decorator';
import { IncidentPermission, PlatformPermission } from '@prisma/client';
import { PlatformRolesGuard } from '../auth/platform-roles.guard';
import { RequirePlatformPermission } from '../auth/platform-permission.decorator';
import { IncidentHistoryQueryDto } from './incident-history.dto';
import { AddIncidentLogDto, ContainIncidentDto, ResolveIncidentDto, UpdateIncidentRexDto } from './incident-detail.dto';
import { TriggerIncidentDto } from './incident-trigger.dto';
import {
  ActivateIncidentPcaDto,
  AssignIncidentAuthorityDto,
  ConfigureIncidentEscalationDto,
  ReassignIncidentTaskDto,
  RevokeIncidentAuthorityDto,
  SendIncidentAccessDto,
} from './incident-command.dto';

@Controller('incidents')
@OperationalContinuityAccess()
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class IncidentController {
  constructor(private readonly service: IncidentService) {}

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_COMMAND)
  @Post('trigger')
  async trigger(@Body() body: TriggerIncidentDto, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, buildingId: body.buildingId, permission: IncidentPermission.INCIDENT_COMMAND });
    const triggeredBy = [req.user.firstName, req.user.lastName].filter(Boolean).join(' ') || req.user.email || actorId;
    return this.service.triggerIncident({ ...body, triggeredBy }, req.user.organizationId, undefined, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_COMMAND, reason: body.reason || 'Incident creation', requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_READ)
  @Get('buildings/:buildingId/active')
  getActive(@Param('buildingId') buildingId: string, @Request() req: any) {
    return this.service.getActiveIncident(buildingId, req.user.organizationId);
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_READ)
  @Get('buildings/:buildingId/active-all')
  getActiveAll(@Param('buildingId') buildingId: string, @Request() req: any) {
    return this.service.getActiveIncidents(buildingId, req.user.organizationId);
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_SUPERVISE)
  @Put('tasks/:taskId/uncomplete')
  async uncomplete(@Param('taskId') taskId: string, @Body('reason') reopenReason: unknown, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireTaskAuthority(taskId, 'USER', actorId, req.user.organizationId, IncidentPermission.INCIDENT_SUPERVISE);
    return this.service.uncompleteStep(taskId, req.user.organizationId, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_SUPERVISE, reason: 'Task reopened', requestId: req.id || req.headers?.['x-request-id'] }, typeof reopenReason === 'string' ? reopenReason : null);
  }

  // Routes publiques CORO Ops — page « Mon étape » du portail (lien reçu par courriel/SMS)
  @Get('tasks/step/:token')
  opsStep(@Param('token') token: string) {
    return this.service.getOpsStepByToken(token);
  }

  @Post('tasks/step/:token/acknowledge')
  opsStepAcknowledge(@Param('token') token: string) {
    return this.service.acknowledgeOpsStepByToken(token);
  }

  @Post('tasks/step/:token/complete')
  opsStepComplete(@Param('token') token: string) {
    return this.service.completeOpsStepByToken(token);
  }

  @Post('tasks/step/:token/decline')
  opsStepDecline(@Param('token') token: string, @Body('note') note?: string) {
    return this.service.declineOpsStepByToken(token, typeof note === 'string' ? note : null);
  }

  // Route publique — pas de guard JWT (lien cliqué depuis un SMS/courriel)
  @Get('tasks/ack/:ackToken')
  acknowledgeByToken(@Param('ackToken') ackToken: string) {
    return this.service.acknowledgeByToken(ackToken);
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_TASK_PARTICIPATE)
  @Put('tasks/:taskId/acknowledge')
  async acknowledge(@Param('taskId') taskId: string, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireTaskAuthority(taskId, 'USER', actorId, req.user.organizationId, IncidentPermission.INCIDENT_TASK_PARTICIPATE);
    return this.service.acknowledgeTask(taskId, req.user.organizationId, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_TASK_PARTICIPATE, reason: 'Task acknowledgment', requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_TASK_PARTICIPATE)
  @Put('tasks/:taskId/complete')
  async complete(@Param('taskId') taskId: string, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireTaskAuthority(taskId, 'USER', actorId, req.user.organizationId, IncidentPermission.INCIDENT_TASK_PARTICIPATE);
    return this.service.completeTask(taskId, req.user.organizationId, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_TASK_PARTICIPATE, reason: 'Task execution', requestId: req.id || req.headers?.['x-request-id'] });
  }

  // Confirmation en un geste (radio, vive voix) par la console du poste.
  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_TASK_PARTICIPATE)
  @Put('tasks/:taskId/confirm')
  async confirmOnBehalf(@Param('taskId') taskId: string, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireTaskAuthority(taskId, 'USER', actorId, req.user.organizationId, IncidentPermission.INCIDENT_TASK_PARTICIPATE);
    return this.service.confirmTaskOnBehalf(taskId, req.user.organizationId, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_TASK_PARTICIPATE, reason: 'Task confirmed on behalf', requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_SUPERVISE)
  @Put('tasks/:taskId/reassign')
  async reassign(
    @Param('taskId') taskId: string,
    @Body() body: ReassignIncidentTaskDto,
    @Request() req: any,
  ) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireTaskAuthority(taskId, 'USER', actorId, req.user.organizationId, IncidentPermission.INCIDENT_SUPERVISE);
    return this.service.reassignTask(taskId, body.employeeId, body.lockVersion, req.user.organizationId, actorId, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_SUPERVISE, reason: 'Task reassignment', requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_SUPERVISE)
  @Put('tasks/:taskId/escalation-policy')
  async configureEscalation(
    @Param('taskId') taskId: string,
    @Body() body: ConfigureIncidentEscalationDto,
    @Request() req: any,
  ) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireTaskAuthority(taskId, 'USER', actorId, req.user.organizationId, IncidentPermission.INCIDENT_SUPERVISE);
    return this.service.configureTaskEscalation(taskId, body, req.user.organizationId, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_SUPERVISE, reason: body.reason, requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_SUPERVISE)
  @Get('buildings/:buildingId/escalations/operator-queue')
  async operatorQueue(@Param('buildingId') buildingId: string, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, buildingId, permission: IncidentPermission.INCIDENT_SUPERVISE });
    const queue = await this.service.getOperatorEscalationQueue(req.user.organizationId);
    return queue.filter((task: any) => task.incidentEvent.buildingId === buildingId);
  }

  @UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.PCA_ACTIVATE)
  @Post('pca/activate')
  async activatePca(@Body() body: ActivateIncidentPcaDto, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, buildingId: body.buildingId, incidentEventId: body.incidentEventId, permission: IncidentPermission.PCA_ACTIVATE });
    return this.service.activatePca(body, req.user.organizationId, actorId, 'USER', { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.PCA_ACTIVATE, reason: body.reason, requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_SUPERVISE)
  @Post('authority/assign')
  async assignAuthority(@Body() body: AssignIncidentAuthorityDto, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, buildingId: body.buildingId, permission: IncidentPermission.INCIDENT_SUPERVISE });
    return this.service.grantIncidentAuthority({ ...body, organizationId: req.user.organizationId, grantedByType: 'USER', grantedById: actorId, authorizationAssignmentId: assignment.id, requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_SUPERVISE)
  @Put('authority/:assignmentId/revoke')
  async revokeAuthority(
    @Param('assignmentId') assignmentId: string,
    @Body() body: RevokeIncidentAuthorityDto,
    @Request() req: any,
  ) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, buildingId: body.buildingId, incidentEventId: body.incidentEventId, permission: IncidentPermission.INCIDENT_SUPERVISE });
    return this.service.revokeIncidentAuthority(assignmentId, req.user.organizationId, 'USER', actorId, body.reason, body.lockVersion, assignment.id, req.id || req.headers?.['x-request-id']);
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_SUPERVISE)
  @Post(':incidentId/logs')
  async addLog(@Param('incidentId') incidentId: string, @Body() body: AddIncidentLogDto, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, incidentEventId: incidentId, permission: IncidentPermission.INCIDENT_SUPERVISE });
    return this.service.addLog(incidentId, body, req.user.organizationId, { type: 'USER', id: actorId });
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_COMMAND)
  @Put(':incidentId/contain')
  async contain(@Param('incidentId') incidentId: string, @Body() body: ContainIncidentDto, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, incidentEventId: incidentId, permission: IncidentPermission.INCIDENT_COMMAND });
    return this.service.containIncident(incidentId, req.user.organizationId, body, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_COMMAND, reason: 'Incident command transition to contained', requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_COMMAND)
  @Put(':incidentId/resolve')
  async resolve(@Param('incidentId') incidentId: string, @Body() body: ResolveIncidentDto, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, incidentEventId: incidentId, permission: IncidentPermission.INCIDENT_COMMAND, allowResolvedReplay: true });
    return this.service.resolveIncident(incidentId, body, req.user.organizationId, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_COMMAND, reason: body.closingNotes || 'Incident resolution', requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_COMMAND)
  @Put(':incidentId/confirm-pre-alert')
  async confirmPreAlert(@Param('incidentId') incidentId: string, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, incidentEventId: incidentId, permission: IncidentPermission.INCIDENT_COMMAND });
    return this.service.confirmPreAlert(incidentId, req.user.organizationId, req.user.email, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_COMMAND, reason: 'Pre-alert confirmed', requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_COMMAND)
  @Put(':incidentId/cancel-pre-alert')
  async cancelPreAlert(@Param('incidentId') incidentId: string, @Request() req: any) {
    const actorId = req.user.userId || req.user.sub;
    const assignment = await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, incidentEventId: incidentId, permission: IncidentPermission.INCIDENT_COMMAND });
    return this.service.cancelPreAlert(incidentId, req.user.organizationId, req.user.email, { actorType: 'USER', actorId, assignmentId: assignment.id, permission: IncidentPermission.INCIDENT_COMMAND, reason: 'Pre-alert cancelled', requestId: req.id || req.headers?.['x-request-id'] });
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_SUPERVISE)
  @Post(':incidentId/intervention-access/:action')
  async manageInterventionAccess(
    @Param('incidentId') incidentId: string,
    @Param('action') action: string,
    @Request() req: any,
  ) {
    if (action !== 'revoke' && action !== 'regenerate') throw new NotFoundException('Action inconnue.');
    const actorId = req.user.userId || req.user.sub;
    await this.service.requireIncidentAuthority({ actorType: 'USER', actorId, organizationId: req.user.organizationId, incidentEventId: incidentId, permission: PlatformPermission.INCIDENT_SUPERVISE as any });
    return action === 'revoke'
      ? this.service.revokeInterventionAccess(incidentId, req.user.organizationId, `USER:${actorId}`)
      : this.service.regenerateInterventionAccess(incidentId, req.user.organizationId, `USER:${actorId}`);
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_SUPERVISE)
  @Post(':incidentId/send-access')
  async sendAccess(
    @Param('incidentId') incidentId: string,
    @Body() body: SendIncidentAccessDto,
    @Request() req: any,
  ) {
    await this.service.requireIncidentAuthority({ actorType: 'USER', actorId: req.user.userId || req.user.sub, organizationId: req.user.organizationId, incidentEventId: incidentId, permission: PlatformPermission.INCIDENT_SUPERVISE as any });
    return this.service.sendInterventionAccessByEmail(incidentId, body.emails, req.user.organizationId);
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_READ)
  @Get('buildings/:buildingId/history')
  history(
    @Param('buildingId') buildingId: string,
    @Query() query: IncidentHistoryQueryDto,
    @Request() req: any,
  ) {
    return this.service.getIncidentHistory(
      buildingId,
      req.user.organizationId,
      query,
    );
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_READ)
  @Get(':incidentId/detail')
  async detail(@Param('incidentId') incidentId: string, @Request() req: any) {
    await this.service.requireIncidentAuthority({ actorType: 'USER', actorId: req.user.userId || req.user.sub, organizationId: req.user.organizationId, incidentEventId: incidentId, permission: IncidentPermission.INCIDENT_READ });
    return this.service.getIncidentDetail(incidentId, req.user.organizationId);
  }

  @UseGuards(AuthGuard('jwt'))
  @UseGuards(PlatformRolesGuard)
  @RequirePlatformPermission(PlatformPermission.INCIDENT_SUPERVISE)
  @Put(':incidentId/rex')
  async updateRex(@Param('incidentId') incidentId: string, @Body() body: UpdateIncidentRexDto, @Request() req: any) {
    await this.service.requireIncidentAuthority({ actorType: 'USER', actorId: req.user.userId || req.user.sub, organizationId: req.user.organizationId, incidentEventId: incidentId, permission: PlatformPermission.INCIDENT_SUPERVISE as any, allowResolvedReplay: true });
    return this.service.updateRex(incidentId, body, req.user.organizationId);
  }
}
