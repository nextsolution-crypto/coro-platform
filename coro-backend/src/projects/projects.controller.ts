import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  Query,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ProjectsService } from './projects.service';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { AuditService } from '../audit/audit.service';
import { ClientPortalService } from '../client-portal/client-portal.service';
import { ApprovalService } from '../approval/approval.service';
import { UpdateProjectDto } from './dto/update-project.dto';
import { ProjectOwnershipService } from './project-ownership.service';
import type { OwnershipTransferInput } from './project-ownership.service';

@Controller('projects')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class ProjectsController {
  constructor(
    private projectsService: ProjectsService,
    private auditService: AuditService,
    private clientPortalService: ClientPortalService,
    private approvalService: ApprovalService,
    private ownershipService: ProjectOwnershipService,
  ) {}

  @Get()
  findAll(@Request() req: any) {
    return this.projectsService.findAll(req.user);
  }

  @Get('list-summary')
  getListSummary(@Request() req: any) {
    return this.projectsService.getListSummary(req.user);
  }

  @Get('filter-users')
  getFilterUsers(@Request() req: any) {
    return this.projectsService.getFilterUsers(req.user);
  }

  // Répartir les projets d'un conseiller (départ, réorganisation) — administrateurs seulement.
  @Get('ownership/:fromUserId')
  listOwnedProjects(@Param('fromUserId') fromUserId: string, @Request() req: any) {
    return this.ownershipService.listOwned(fromUserId, req.user);
  }

  @Post('ownership/transfer')
  async transferOwnership(@Body() body: OwnershipTransferInput, @Request() req: any) {
    const result = await this.ownershipService.transfer(body ?? {}, req.user);
    await Promise.allSettled(
      result.projects.map((p) =>
        this.auditService.log({
          action: 'OWNER_CHANGE',
          entityType: 'PROJECT',
          entityId: p.projectId,
          projectId: p.projectId,
          description: `Propriétaire changé : ${p.toName} (transfert en lot)`,
          metadata: {
            previousUserId: p.fromUserId,
            newUserId: p.toUserId,
            batch: true,
            mandateMoved: p.mandateMoved,
            tasksMoved: p.tasksMoved,
          },
          userId: req.user.userId,
          organizationId: req.user.organizationId,
        }),
      ),
    );
    return result;
  }

  @Post('bulk-deactivate')
  bulkDeactivate(@Body() body: { projectIds?: string[] }, @Request() req: any) {
    return this.projectsService.bulkDeactivate(body.projectIds || [], req.user);
  }

  @Get('search')
  globalSearch(@Query('q') q: string, @Request() req: any) {
    return this.projectsService.globalSearch(q || '', req.user);
  }

  @Get('upcoming-updates')
  findUpcomingUpdates(@Request() req: any) {
    return this.projectsService.findUpcomingUpdates(req.user);
  }

  @Get('buildings-compliance')
  getBuildingsCompliance(@Request() req: any) {
    return this.projectsService.getBuildingsCompliance(req.user);
  }

  @Get('pending-approval')
  findPendingApproval(@Request() req: any) {
    return this.projectsService.findPendingApproval(req.user);
  }

  @Get('dashboard/late-tasks')
  findLateTasks(@Request() req: any) {
    return this.projectsService.findLateTasks(req.user);
  }

  @Get(':id/quality-score')
  getQualityScore(@Param('id') id: string, @Request() req: any) {
    return this.projectsService.calculateQualityScore(id, req.user);
  }

  @Patch(':id/owner')
  async changeOwner(
    @Param('id') id: string,
    @Body() body: { userId?: string },
    @Request() req: any,
  ) {
    const result = await this.projectsService.changeOwner(id, body?.userId as string, req.user);
    if (result.changed) {
      await this.auditService.log({
        action: 'OWNER_CHANGE',
        entityType: 'PROJECT',
        entityId: id,
        projectId: id,
        description: `Propriétaire changé : ${result.ownerName}`,
        metadata: { previousUserId: result.previousUserId, newUserId: result.userId },
        userId: req.user.userId,
        organizationId: req.user.organizationId,
      });
    }
    return result;
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Request() req: any) {
    return this.projectsService.findOne(id, req.user);
  }

  @Post()
  create(@Body() body: any, @Request() req: any) {
    return this.projectsService.create(
      {
        ...body,
        userId: req.user.userId,
        organizationId: req.user.organizationId,
      },
      req.user,
    );
  }

  @Put(':id')
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  )
  async update(
    @Param('id') id: string,
    @Body() body: UpdateProjectDto,
    @Request() req: any,
  ) {
    const result = await this.projectsService.update(id, body, req.user);
    if (body.status) {
      await this.auditService.log({
        action: 'STATUS_CHANGE',
        entityType: 'PROJECT',
        entityId: id,
        projectId: id,
        description: `Statut changé vers ${body.status}`,
        metadata: { newStatus: body.status },
        userId: req.user.userId,
        organizationId: req.user.organizationId,
      });
    }
    return result;
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Request() req: any) {
    return this.projectsService.remove(id, req.user);
  }

  @Post(':id/duplicate')
  async duplicate(@Param('id') id: string, @Request() req: any) {
    const created = await this.projectsService.duplicateForNextYear(id, req.user);
    await this.auditService.log({
      action: 'PROJECT_DUPLICATED',
      entityType: 'PROJECT',
      entityId: created.id,
      projectId: created.id,
      description: `Projet créé pour ${created.year} à partir du projet de l'année précédente`,
      metadata: { sourceProjectId: id },
      userId: req.user.userId,
      organizationId: req.user.organizationId,
    });
    return created;
  }

  @Post(':id/submit')
  async submit(@Param('id') id: string, @Request() req: any) {
    return this.approvalService.submit(id, req.user);
  }

  @Post(':id/approve')
  async approve(
    @Param('id') id: string,
    @Body() body: { comment?: string },
    @Request() req: any,
  ) {
    return this.approvalService.approve(id, req.user);
  }

  @Post(':id/reject')
  async reject(
    @Param('id') id: string,
    @Body() body: { comment: string },
    @Request() req: any,
  ) {
    return this.approvalService.requestRevision(
      id,
      req.user,
      body.comment,
    );
  }

  @Post(':id/request-revision')
  async requestRevision(
    @Param('id') id: string,
    @Body() body: { comment?: string },
    @Request() req: any,
  ) {
    return this.approvalService.requestRevision(
      id,
      req.user,
      body.comment,
    );
  }

  @Get(':id/comments')
  @UseGuards(AuthGuard('jwt'))
  async getComments(@Param('id') id: string, @Request() req: any) {
    return this.projectsService.getComments(id, req.user);
  }

  @Get(':id/engagement')
  @UseGuards(AuthGuard('jwt'))
  async getEngagement(@Param('id') id: string, @Request() req: any) {
    await this.projectsService.findOne(id, req.user);
    return this.clientPortalService.getEngagementForAuthorizedProject(id);
  }
}
