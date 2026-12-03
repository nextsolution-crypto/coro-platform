import {
  Body,
  Patch,
  Query,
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
import { SuperAdminOnly } from '../auth/platform-roles.decorator';
import { PlatformRolesGuard } from '../auth/platform-roles.guard';
import { DisplayTechnicianService } from './display-technician.service';
import { DisplayServiceRequestsService } from './display-service-requests.service';
import type { RequestUpdateInput } from './display-service-requests.service';
import type {
  TechnicianFinalizeInput,
  TechnicianStartInput,
} from './display-technician.service';

/** Technicien CORO : mise en place des plans sur les écrans, chez tous les clients. */
@Controller('admin/v1/display-technician')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class DisplayTechnicianController {
  constructor(
    private readonly service: DisplayTechnicianService,
    private readonly requests: DisplayServiceRequestsService,
  ) {}

  @Get('overview')
  overview() {
    return this.service.overview();
  }

  @Get('buildings/:buildingId/pdf-sources')
  pdfSources(@Param('buildingId') buildingId: string) {
    return this.service.pdfSources(buildingId);
  }

  @Post('buildings/:buildingId/pdf-upload')
  upload(
    @Param('buildingId') buildingId: string,
    @Body() body: { name?: string; fileBase64?: string },
    @Request() req: { user: { userId: string } },
  ) {
    return this.service.uploadPdf(req.user.userId, buildingId, body);
  }

  @Post('start')
  start(
    @Body() body: TechnicianStartInput,
    @Request() req: { user: { userId: string } },
  ) {
    return this.service.start(req.user.userId, body);
  }

  @Get('buildings/:buildingId/publications/:publicationId/jobs/:jobId')
  job(
    @Param('buildingId') buildingId: string,
    @Param('publicationId') publicationId: string,
    @Param('jobId') jobId: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.service.job(req.user.userId, buildingId, publicationId, jobId);
  }

  @Get('publications/:publicationId/raster')
  async raster(
    @Param('publicationId') publicationId: string,
    @Res() res: Response,
  ) {
    const file = await this.service.raster(publicationId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.bytes);
  }

  @Post('publications/:publicationId/finalize')
  finalize(
    @Param('publicationId') publicationId: string,
    @Body() body: TechnicianFinalizeInput,
    @Request() req: { user: { userId: string } },
  ) {
    return this.service.finalize(req.user.userId, publicationId, body);
  }

  @Post('locations/:locationId/activation')
  activation(
    @Param('locationId') locationId: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.service.activation(req.user.userId, locationId);
  }

  @Get('requests')
  requestsList(@Query('scope') scope?: string) {
    return this.requests.adminList(scope);
  }

  @Patch('requests/:id')
  requestUpdate(
    @Param('id') id: string,
    @Body() body: RequestUpdateInput,
    @Request() req: { user: { userId: string } },
  ) {
    return this.requests.adminUpdate(req.user.userId, id, body);
  }

  @Post('requests/:id/messages')
  requestMessage(
    @Param('id') id: string,
    @Body() body: { body?: string },
    @Request() req: { user: { userId: string } },
  ) {
    return this.requests.adminMessage(req.user.userId, id, body.body);
  }

  @Post('requests/:id/billing')
  requestBilling(
    @Param('id') id: string,
    @Body()
    body: {
      billable?: boolean;
      amountCents?: number | null;
      note?: string | null;
      billed?: boolean;
    },
    @Request() req: { user: { userId: string } },
  ) {
    return this.requests.adminBilling(req.user.userId, id, body);
  }

  @Get('requests/:id/photo')
  async requestPhoto(@Param('id') id: string, @Res() res: Response) {
    const file = await this.requests.adminPhoto(id);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.bytes);
  }
}
