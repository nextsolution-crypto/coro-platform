import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { requireInternal } from '../auth/work-management-access';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { PrismaService } from '../prisma/prisma.service';
import { renderTimeComparisonPdf } from './time-comparison.pdf';
import { Actor, TimeComparisonService } from './time-comparison.service';

type Req = { user: Actor };

export class CreateTimeComparisonDto {
  @IsString() @MaxLength(120) label!: string;
  @IsString() @MaxLength(100) coroProjectId!: string;
  @IsOptional() @IsString() @MaxLength(120) baselineLabel?: string;
}

export class BaselineCsvDto {
  @IsString() csv!: string;
  @IsOptional() @IsObject() mapping?: Record<string, string>;
}

export class FreezeDto {
  @IsOptional() @IsString() @MaxLength(120) confirmLabel?: string;
}

export class ActivePulseDto {
  @IsOptional() @IsString() @MaxLength(30) surface?: string;
}

/** Mesure du pilote : réservé aux administrateurs de l'organisation (et au super-admin). */
@Controller('time-comparisons')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class TimeComparisonController {
  constructor(
    private readonly service: TimeComparisonService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  list(@Request() req: Req, @Query('organizationId') organizationId?: string) {
    return this.service.list(
      this.service.scopeOrganization(req.user, organizationId),
    );
  }

  @Get('projects')
  projects(
    @Request() req: Req,
    @Query('organizationId') organizationId?: string,
  ) {
    return this.service.projects(
      this.service.scopeOrganization(req.user, organizationId),
    );
  }

  @Post()
  create(
    @Body() body: CreateTimeComparisonDto,
    @Request() req: Req,
    @Query('organizationId') organizationId?: string,
  ) {
    return this.service.create(
      this.service.scopeOrganization(req.user, organizationId),
      req.user,
      body,
    );
  }

  @Get(':id')
  get(
    @Param('id') id: string,
    @Request() req: Req,
    @Query('organizationId') organizationId?: string,
  ) {
    return this.service.get(
      this.service.scopeOrganization(req.user, organizationId),
      id,
    );
  }

  @Delete(':id')
  remove(
    @Param('id') id: string,
    @Request() req: Req,
    @Query('organizationId') organizationId?: string,
  ) {
    return this.service.deleteOpen(
      this.service.scopeOrganization(req.user, organizationId),
      id,
    );
  }

  @Post(':id/baseline/preview')
  preview(
    @Param('id') id: string,
    @Body() body: BaselineCsvDto,
    @Request() req: Req,
    @Query('organizationId') organizationId?: string,
  ) {
    return this.service.previewBaseline(
      this.service.scopeOrganization(req.user, organizationId),
      id,
      body.csv,
    );
  }

  @Post(':id/baseline/import')
  importBaseline(
    @Param('id') id: string,
    @Body() body: BaselineCsvDto,
    @Request() req: Req,
    @Query('organizationId') organizationId?: string,
  ) {
    return this.service.importBaseline(
      this.service.scopeOrganization(req.user, organizationId),
      id,
      body,
    );
  }

  @Post(':id/freeze')
  freeze(
    @Param('id') id: string,
    @Body() body: FreezeDto,
    @Request() req: Req,
    @Query('organizationId') organizationId?: string,
  ) {
    return this.service.freeze(
      this.service.scopeOrganization(req.user, organizationId),
      id,
      req.user,
      body.confirmLabel,
    );
  }

  @Get(':id/report.pdf')
  async pdf(
    @Param('id') id: string,
    @Request() req: Req,
    @Res() res: Response,
    @Query('organizationId') organizationId?: string,
  ) {
    const scope = this.service.scopeOrganization(req.user, organizationId);
    const comparison = await this.service.get(scope, id);
    const organization = await this.prisma.organization.findUnique({
      where: { id: scope },
      select: { name: true },
    });
    const pdf = await renderTimeComparisonPdf({
      report: comparison.report,
      organizationName: organization?.name ?? '',
      frozenAt: comparison.frozenAt,
      sha256: comparison.sha256,
    });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="mesure-gain-de-temps-${comparison.id}.pdf"`,
      'Cache-Control': 'no-store',
    });
    res.send(pdf);
  }
}

/** Minutes actives : la page du projet envoie un signal par minute de travail réel. */
@Controller('projects')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class ProjectActivePulseController {
  constructor(private readonly service: TimeComparisonService) {}

  @Post(':projectId/active-pulse')
  pulse(
    @Param('projectId') projectId: string,
    @Body() body: ActivePulseDto,
    @Request() req: Req,
  ) {
    requireInternal(req.user);
    return this.service.recordActiveMinute(req.user, projectId, body.surface);
  }
}
