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
import type { AdviserActor } from '../auth/project-access';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { FieldVisitService } from './field-visit.service';
import type {
  FieldVisitReuseInput,
  FieldVisitUploadInput,
  FieldVisitValidateInput,
} from './field-visit.service';

/** Visite terrain : photos de relevé d'un projet. */
@Controller('projects/:projectId/field-visit')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class FieldVisitController {
  constructor(private readonly service: FieldVisitService) {}

  @Get()
  list(
    @Param('projectId') projectId: string,
    @Request() req: { user: AdviserActor },
  ) {
    return this.service.list(projectId, req.user);
  }

  @Post('photos')
  upload(
    @Param('projectId') projectId: string,
    @Body() body: FieldVisitUploadInput,
    @Request() req: { user: AdviserActor },
  ) {
    return this.service.upload(projectId, req.user, body);
  }

  @Get('photos/:photoId/file')
  async file(
    @Param('projectId') projectId: string,
    @Param('photoId') photoId: string,
    @Request() req: { user: AdviserActor },
    @Res() res: Response,
  ) {
    const file = await this.service.file(projectId, photoId, req.user);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.bytes);
  }

  @Post('photos/:photoId/analyze')
  analyze(
    @Param('projectId') projectId: string,
    @Param('photoId') photoId: string,
    @Request() req: { user: AdviserActor },
  ) {
    return this.service.retryAnalysis(projectId, photoId, req.user);
  }

  @Post('photos/:photoId/validate')
  validate(
    @Param('projectId') projectId: string,
    @Param('photoId') photoId: string,
    @Body() body: FieldVisitValidateInput,
    @Request() req: { user: AdviserActor },
  ) {
    return this.service.validate(projectId, photoId, req.user, body);
  }

  /** Photo d'une visite précédente du bâtiment, reprise dans la section photos de ce plan. */
  @Post('photos/:photoId/reuse')
  reuse(
    @Param('projectId') projectId: string,
    @Param('photoId') photoId: string,
    @Body() body: FieldVisitReuseInput,
    @Request() req: { user: AdviserActor },
  ) {
    return this.service.reuse(projectId, photoId, req.user, body);
  }

  @Post('photos/:photoId/discard')
  discard(
    @Param('projectId') projectId: string,
    @Param('photoId') photoId: string,
    @Request() req: { user: AdviserActor },
  ) {
    return this.service.discard(projectId, photoId, req.user);
  }
}
