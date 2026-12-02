import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Headers,
  UseGuards,
  UsePipes,
  ValidationPipe,
  Request,
  ForbiddenException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ClientsService } from './clients.service';
import { UpdateClientUserOperationalPermissionsDto } from './dto/update-client-user-operational-permissions.dto';
import {
  GrantClientUserIncidentAuthorityDto,
  RevokeClientUserIncidentAuthorityDto,
  SetClientUserIncidentPermissionsDto,
} from './dto/incident-authorization.dto';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { requireTenantAdmin } from '../auth/work-management-access';
import {
  CreateClientDto,
  UpdateClientDto,
  UpdateClientLogoDto,
} from './dto/client.dto';

@Controller('clients')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class ClientsController {
  constructor(private clientsService: ClientsService) {}

  @Get()
  findAll(@Request() req: any) {
    return this.clientsService.findAll(req.user.organizationId);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Request() req: any) {
    return this.clientsService.findOne(id, req.user.organizationId);
  }

  @Get(':id/team')
  getTeam(@Param('id') id: string, @Request() req: any) {
    if (!['ADMIN', 'SUPER_ADMIN', 'OPERATOR'].includes(req.user.role))
      throw new ForbiddenException('Accès réservé aux conseillers.');
    return this.clientsService.getTeam(id, req.user.organizationId);
  }

  @Put(':id/team')
  setTeam(@Param('id') id: string, @Body() body: { userIds?: unknown }, @Request() req: any) {
    return this.clientsService.setTeam(id, body?.userIds, req.user);
  }

  @Get(':id/client-users')
  findClientUsers(@Param('id') id: string, @Request() req: any) {
    return this.clientsService.findClientUsers(id, req.user);
  }

  @Put(':id/client-users/:clientUserId/display-access')
  updateClientUserDisplayAccess(
    @Param('id') id: string,
    @Param('clientUserId') clientUserId: string,
    @Body() body: { enabled?: unknown },
    @Request() req: any,
  ) {
    return this.clientsService.updateClientUserDisplayAccess(id, clientUserId, body?.enabled, req.user);
  }

  @Get(':id/client-users/:clientUserId/operational-permissions')
  getClientUserOperationalPermissions(
    @Param('id') id: string,
    @Param('clientUserId') clientUserId: string,
    @Request() req: any,
  ) {
    return this.clientsService.getClientUserOperationalPermissions(
      id,
      clientUserId,
      req.user,
    );
  }

  @Put(':id/client-users/:clientUserId/operational-permissions')
  updateClientUserOperationalPermissions(
    @Param('id') id: string,
    @Param('clientUserId') clientUserId: string,
    @Body() body: UpdateClientUserOperationalPermissionsDto,
    @Request() req: any,
  ) {
    return this.clientsService.updateClientUserOperationalPermissions(
      id,
      clientUserId,
      body,
      req.user,
    );
  }

  @Get(':id/client-users/:clientUserId/incident-authorizations')
  getClientUserIncidentAuthorizations(
    @Param('id') id: string,
    @Param('clientUserId') clientUserId: string,
    @Request() req: any,
  ) {
    return this.clientsService.getClientUserIncidentAuthorizations(
      id,
      clientUserId,
      req.user,
    );
  }

  @Put(':id/client-users/:clientUserId/incident-permissions')
  setClientUserIncidentPermissions(
    @Param('id') id: string,
    @Param('clientUserId') clientUserId: string,
    @Body() body: SetClientUserIncidentPermissionsDto,
    @Request() req: any,
  ) {
    return this.clientsService.setClientUserIncidentPermissions(
      id,
      clientUserId,
      body,
      req.user,
    );
  }

  @Post(':id/client-users/:clientUserId/incident-authorizations')
  grantClientUserIncidentAuthorization(
    @Param('id') id: string,
    @Param('clientUserId') clientUserId: string,
    @Body() body: GrantClientUserIncidentAuthorityDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Request() req: any,
  ) {
    return this.clientsService.grantClientUserIncidentAuthorization(
      id,
      clientUserId,
      body,
      req.user,
      idempotencyKey,
    );
  }

  @Put(
    ':id/client-users/:clientUserId/incident-authorizations/:assignmentId/revoke',
  )
  revokeClientUserIncidentAuthorization(
    @Param('id') id: string,
    @Param('clientUserId') clientUserId: string,
    @Param('assignmentId') assignmentId: string,
    @Body() body: RevokeClientUserIncidentAuthorityDto,
    @Request() req: any,
  ) {
    return this.clientsService.revokeClientUserIncidentAuthorization(
      id,
      clientUserId,
      assignmentId,
      body,
      req.user,
    );
  }

  @Post()
  create(
    @Body() body: CreateClientDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Request() req: any,
  ) {
    requireTenantAdmin(req.user);
    return this.clientsService.create(
      { ...body, organizationId: req.user.organizationId },
      {
        userId: req.user.userId,
        role: req.user.role,
        organizationId: req.user.organizationId,
      },
      idempotencyKey,
    );
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() body: UpdateClientDto,
    @Request() req: any,
  ) {
    requireTenantAdmin(req.user);
    return this.clientsService.update(id, body, req.user.organizationId);
  }

  @Put(':id/logo')
  uploadLogo(
    @Param('id') id: string,
    @Body() body: UpdateClientLogoDto,
    @Request() req: any,
  ) {
    requireTenantAdmin(req.user);
    return this.clientsService.uploadLogo(
      id,
      body.logoBase64,
      req.user.organizationId,
    );
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Request() req: any) {
    requireTenantAdmin(req.user);
    return this.clientsService.remove(id, req.user.organizationId, {
      userId: req.user.userId,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
  }

  @Put(':id/reactivate')
  reactivate(@Param('id') id: string, @Request() req: any) {
    requireTenantAdmin(req.user);
    return this.clientsService.reactivate(id, req.user.organizationId, {
      userId: req.user.userId,
      role: req.user.role,
      organizationId: req.user.organizationId,
    });
  }
}

@Controller('admin/organizations')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class PlatformClientAdministrationController {
  constructor(private clientsService: ClientsService) {}

  @Get(':organizationId/client-users')
  findOrganizationClientUsers(
    @Param('organizationId') organizationId: string,
    @Request() req: any,
  ) {
    return this.clientsService.findPlatformOrganizationClientUsers(
      organizationId,
      req.user,
    );
  }

  @Get(':organizationId/clients')
  findClients(
    @Param('organizationId') organizationId: string,
    @Request() req: any,
  ) {
    return this.clientsService.findPlatformClients(organizationId, req.user);
  }

  @Get(':organizationId/clients/:clientId')
  findClient(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Request() req: any,
  ) {
    return this.clientsService.findPlatformClient(
      organizationId,
      clientId,
      req.user,
    );
  }

  @Get(':organizationId/clients/:clientId/client-users')
  findClientUsers(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Request() req: any,
  ) {
    return this.clientsService.findPlatformClientUsers(
      organizationId,
      clientId,
      req.user,
    );
  }

  @Put(':organizationId/clients/:clientId/client-users/:clientUserId/display-access')
  updateDisplayAccess(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Param('clientUserId') clientUserId: string,
    @Body() body: { enabled?: unknown },
    @Request() req: any,
  ) {
    return this.clientsService.updatePlatformClientUserDisplayAccess(organizationId, clientId, clientUserId, body?.enabled, req.user);
  }

  @Get(
    ':organizationId/clients/:clientId/client-users/:clientUserId/operational-permissions',
  )
  getPermissions(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Param('clientUserId') clientUserId: string,
    @Request() req: any,
  ) {
    return this.clientsService.getPlatformClientUserOperationalPermissions(
      organizationId,
      clientId,
      clientUserId,
      req.user,
    );
  }

  @Put(
    ':organizationId/clients/:clientId/client-users/:clientUserId/operational-permissions',
  )
  updatePermissions(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Param('clientUserId') clientUserId: string,
    @Body() body: UpdateClientUserOperationalPermissionsDto,
    @Request() req: any,
  ) {
    return this.clientsService.updatePlatformClientUserOperationalPermissions(
      organizationId,
      clientId,
      clientUserId,
      body,
      req.user,
    );
  }

  @Get(
    ':organizationId/clients/:clientId/client-users/:clientUserId/incident-authorizations',
  )
  getIncidentAuthorizations(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Param('clientUserId') clientUserId: string,
    @Request() req: any,
  ) {
    return this.clientsService.getPlatformClientUserIncidentAuthorizations(
      organizationId,
      clientId,
      clientUserId,
      req.user,
    );
  }

  @Put(
    ':organizationId/clients/:clientId/client-users/:clientUserId/incident-permissions',
  )
  setIncidentPermissions(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Param('clientUserId') clientUserId: string,
    @Body() body: SetClientUserIncidentPermissionsDto,
    @Request() req: any,
  ) {
    return this.clientsService.setPlatformClientUserIncidentPermissions(
      organizationId,
      clientId,
      clientUserId,
      body,
      req.user,
    );
  }

  @Post(
    ':organizationId/clients/:clientId/client-users/:clientUserId/incident-authorizations',
  )
  grantIncidentAuthorization(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Param('clientUserId') clientUserId: string,
    @Body() body: GrantClientUserIncidentAuthorityDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Request() req: any,
  ) {
    return this.clientsService.grantPlatformClientUserIncidentAuthorization(
      organizationId,
      clientId,
      clientUserId,
      body,
      req.user,
      idempotencyKey,
    );
  }

  @Put(
    ':organizationId/clients/:clientId/client-users/:clientUserId/incident-authorizations/:assignmentId/revoke',
  )
  revokeIncidentAuthorization(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Param('clientUserId') clientUserId: string,
    @Param('assignmentId') assignmentId: string,
    @Body() body: RevokeClientUserIncidentAuthorityDto,
    @Request() req: any,
  ) {
    return this.clientsService.revokePlatformClientUserIncidentAuthorization(
      organizationId,
      clientId,
      clientUserId,
      assignmentId,
      body,
      req.user,
    );
  }
}
