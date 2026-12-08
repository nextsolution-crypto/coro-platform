import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { SuperAdminOnly } from '../auth/platform-roles.decorator';
import { PlatformRolesGuard } from '../auth/platform-roles.guard';
import { renderClientPurgeAttestationPdf } from './client-purge-attestation.pdf';
import { ClientPurgeService, PurgeRequest } from './client-purge.service';

type Req = { user: { userId: string } };

export class ClientPurgeDto {
  @IsOptional() @IsString() @MaxLength(300) confirmName?: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

/**
 * Fin de pilote : purge d'une fiche client et attestation de suppression.
 * Réservé au super-administrateur de la plateforme.
 */
@Controller('admin/v1')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class ClientPurgeController {
  constructor(private readonly service: ClientPurgeService) {}

  @Get('organizations/:organizationId/clients/:clientId/purge/preview')
  previewClient(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
  ) {
    return this.preview({ scope: 'CLIENT', organizationId, id: clientId });
  }

  @Post('organizations/:organizationId/clients/:clientId/purge')
  purgeClient(
    @Param('organizationId') organizationId: string,
    @Param('clientId') clientId: string,
    @Body() body: ClientPurgeDto,
    @Request() req: Req,
  ) {
    return this.service.purge(
      { scope: 'CLIENT', organizationId, id: clientId },
      { userId: req.user.userId },
      body,
    );
  }

  @Get('organizations/:organizationId/projects/:projectId/purge/preview')
  previewProject(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.preview({ scope: 'PROJECT', organizationId, id: projectId });
  }

  @Post('organizations/:organizationId/projects/:projectId/purge')
  purgeProject(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Body() body: ClientPurgeDto,
    @Request() req: Req,
  ) {
    return this.service.purge(
      { scope: 'PROJECT', organizationId, id: projectId },
      { userId: req.user.userId },
      body,
    );
  }

  @Get('client-purges')
  listAll() {
    return this.service.list();
  }

  @Get('organizations/:organizationId/client-purges')
  list(@Param('organizationId') organizationId: string) {
    return this.service.list(organizationId);
  }

  @Post('client-purges/:id/resume-storage')
  resume(@Param('id') id: string) {
    return this.service.resumeStorage(id);
  }

  @Get('client-purges/:id/attestation.pdf')
  async attestation(@Param('id') id: string, @Res() res: Response) {
    const attestation = await this.service.get(id);
    const pdf = await renderClientPurgeAttestationPdf({
      ...attestation,
      organizationName: attestation.organization.name,
      tableCounts: attestation.tableCounts as Record<string, number>,
      protectedTables: (attestation.protectedTables as string[] | null) ?? [],
    });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="attestation-suppression-${attestation.id}.pdf"`,
      'Cache-Control': 'no-store',
    });
    res.send(pdf);
  }

  private async preview(request: PurgeRequest) {
    const plan = await this.service.preview(request);
    const { storageKeys, ...rest } = plan;
    return {
      ...rest,
      storageReferences: storageKeys.length,
      ready: plan.blockers.length === 0,
    };
  }
}
