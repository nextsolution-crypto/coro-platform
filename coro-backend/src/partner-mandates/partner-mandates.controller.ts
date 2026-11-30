import { Body, Controller, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { ClientJwtGuard } from '../client-portal/client-jwt.guard';
import { MandateActor, PartnerMandatesService } from './partner-mandates.service';

const internal = (req: any): MandateActor => ({
  type: 'USER',
  id: req.user.userId,
  organizationId: req.user.organizationId,
  role: req.user.role,
});
const client = (req: any): MandateActor => ({
  type: 'CLIENT_USER',
  id: req.clientUser.sub,
  organizationId: req.clientUser.organizationId,
  role: req.clientUser.role,
  clientId: req.clientUser.clientId,
});

/** App conseiller : mandats accordés (côté client) et reçus (côté partenaire). */
@Controller('partner-mandates')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class PartnerMandatesController {
  constructor(private readonly service: PartnerMandatesService) {}

  @Get('granted') granted(@Req() req: any, @Query('clientId') clientId?: string) {
    return this.service.listGranted(internal(req), clientId);
  }
  @Get('received') received(@Req() req: any) {
    return this.service.listReceived(internal(req));
  }
  @Post() create(@Req() req: any, @Body() body: any) {
    return this.service.create(internal(req), body ?? {});
  }
  @Post('preview') preview(@Req() req: any, @Body() body: { code?: string }) {
    return this.service.preview(internal(req), body?.code ?? '');
  }
  @Post('accept') accept(@Req() req: any, @Body() body: { code?: string }) {
    return this.service.accept(internal(req), body?.code ?? '');
  }
  @Post(':id/invitation-code') code(@Req() req: any, @Param('id') id: string) {
    return this.service.regenerateCode(internal(req), id);
  }
  @Put(':id/revoke') revoke(@Req() req: any, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.service.revoke(internal(req), id, body?.reason);
  }
  @Put(':id/end') end(@Req() req: any, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.service.end(internal(req), id, body?.reason);
  }
  @Put(':id/buildings/:linkId') link(
    @Req() req: any,
    @Param('id') id: string,
    @Param('linkId') linkId: string,
    @Body() body: { producerBuildingId?: string; create?: boolean },
  ) {
    return this.service.linkBuilding(internal(req), id, linkId, body ?? {});
  }
}

/** Portail client : le client choisit qui produit ses documents. */
@Controller('client-portal/partner-mandates')
@UseGuards(ClientJwtGuard, OrganizationStatusGuard)
export class PartnerMandatesClientController {
  constructor(private readonly service: PartnerMandatesService) {}

  @Get() list(@Req() req: any) {
    return this.service.listGranted(client(req));
  }
  @Get('plans') plans(@Req() req: any) {
    return this.service.listPublishedPlans(client(req));
  }
  @Post() create(@Req() req: any, @Body() body: any) {
    return this.service.create(client(req), body ?? {});
  }
  @Post(':id/invitation-code') code(@Req() req: any, @Param('id') id: string) {
    return this.service.regenerateCode(client(req), id);
  }
  @Put(':id/revoke') revoke(@Req() req: any, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.service.revoke(client(req), id, body?.reason);
  }
}
