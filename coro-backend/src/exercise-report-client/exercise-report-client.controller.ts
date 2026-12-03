import { Body, Controller, Get, Param, Post, Query, Request, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { ClientJwtGuard } from '../client-portal/client-jwt.guard';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { EvidenceReadAccess } from '../auth/organization-access.decorator';
import { ExerciseReportClientService } from './exercise-report-client.service';

function sendPdf(res: Response, file: { bytes: Buffer; fileName: string }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.send(file.bytes);
}

/** Portail client : rapports d'exercice publiés, signature ou demande de correction. */
@Controller('client-portal/exercise-reports')
@UseGuards(ClientJwtGuard)
export class ExerciseReportClientPortalController {
  constructor(private readonly service: ExerciseReportClientService) {}

  @Get()
  list(@Request() req: any, @Query('projectId') projectId?: string) {
    return this.service.listForClient(req.clientUser, projectId || undefined);
  }

  @Get(':id/pdf')
  async pdf(@Param('id') id: string, @Request() req: any, @Res() res: Response) {
    sendPdf(res, await this.service.clientPdf(req.clientUser, id));
  }

  @Post(':id/decision')
  decide(
    @Param('id') id: string,
    @Request() req: any,
    @Body() body: { decision?: string; fullName?: string; comment?: string },
  ) {
    return this.service.decide(req.clientUser, id, { ...body, ipAddress: req.ip });
  }
}

/** Application : suivi de l'approbation client et PDF signé. */
@Controller('exercise-reports')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class ExerciseReportClientStatusController {
  constructor(private readonly service: ExerciseReportClientService) {}

  @Get(':id/client-approval')
  @EvidenceReadAccess()
  status(@Param('id') id: string, @Request() req: any) {
    return this.service.advisorStatus(req.user, id);
  }

  @Get(':id/signed-pdf')
  @EvidenceReadAccess()
  async signedPdf(@Param('id') id: string, @Request() req: any, @Res() res: Response) {
    sendPdf(res, await this.service.advisorSignedPdf(req.user, id));
  }
}
