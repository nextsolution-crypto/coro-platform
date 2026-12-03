import { Body, Controller, Get, Param, Post, Put, Query, Request, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { ClientJwtGuard } from '../client-portal/client-jwt.guard';
import { AdviserActor } from '../auth/project-access';
import { AnnualReviewsService } from './annual-reviews.service';

function sendPdf(res: Response, file: { bytes: Buffer; fileName: string }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]/g, '_')}"`);
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.send(file.bytes);
}

type Req = { user: AdviserActor };

/** Application : préparation, rédaction, révision par un collègue et publication du bilan annuel. */
@Controller('annual-reviews')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class AnnualReviewsController {
  constructor(private readonly service: AnnualReviewsService) {}

  @Get('clients/:clientId/:year')
  get(@Param('clientId') clientId: string, @Param('year') year: string, @Request() req: Req) {
    return this.service.get(req.user, clientId, Number(year));
  }

  @Post('clients/:clientId/:year/prepare')
  prepare(@Param('clientId') clientId: string, @Param('year') year: string, @Body() body: { redraft?: boolean }, @Request() req: Req) {
    return this.service.prepare(req.user, clientId, Number(year), body?.redraft === true);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: { lockVersion?: number; content?: unknown }, @Request() req: Req) {
    return this.service.update(req.user, id, body);
  }

  @Post(':id/submit')
  submit(@Param('id') id: string, @Body() body: { lockVersion?: number }, @Request() req: Req) {
    return this.service.submit(req.user, id, body);
  }

  @Post(':id/reject')
  reject(@Param('id') id: string, @Body() body: { lockVersion?: number; reason?: string }, @Request() req: Req) {
    return this.service.reject(req.user, id, body);
  }

  @Post(':id/approve')
  approve(@Param('id') id: string, @Body() body: { lockVersion?: number }, @Request() req: Req) {
    return this.service.approve(req.user, id, body);
  }

  @Post(':id/reopen')
  reopen(@Param('id') id: string, @Body() body: { lockVersion?: number }, @Request() req: Req) {
    return this.service.reopen(req.user, id, body);
  }

  @Get(':id/preview')
  async preview(@Param('id') id: string, @Query('buildingId') buildingId: string | undefined, @Request() req: Req, @Res() res: Response) {
    sendPdf(res, await this.service.preview(req.user, id, buildingId || undefined));
  }

  @Get(':id/versions/:version/pdf')
  async pdf(@Param('id') id: string, @Param('version') version: string, @Request() req: Req, @Res() res: Response) {
    sendPdf(res, await this.service.advisorPdf(req.user, id, Number(version)));
  }
}

/** Portail client : bilans publiés ; global et signature réservés au corporatif. */
@Controller('client-portal/annual-reviews')
@UseGuards(ClientJwtGuard)
export class AnnualReviewsPortalController {
  constructor(private readonly service: AnnualReviewsService) {}

  @Get()
  list(@Request() req: any) {
    return this.service.listForClient(req.clientUser);
  }

  @Get('years/:year')
  global(@Param('year') year: string, @Request() req: any) {
    return this.service.clientGlobal(req.clientUser, Number(year));
  }

  @Get(':id/pdf')
  async pdf(@Param('id') id: string, @Request() req: any, @Res() res: Response) {
    sendPdf(res, await this.service.clientGlobalPdf(req.clientUser, id));
  }

  @Get(':id/buildings/:buildingId/pdf')
  async buildingPdf(@Param('id') id: string, @Param('buildingId') buildingId: string, @Request() req: any, @Res() res: Response) {
    sendPdf(res, await this.service.clientBuildingPdf(req.clientUser, id, buildingId));
  }

  @Post(':id/decision')
  decide(@Param('id') id: string, @Body() body: { decision?: string; fullName?: string; comment?: string }, @Request() req: any) {
    return this.service.decide(req.clientUser, id, { ...body, ipAddress: req.ip });
  }
}
