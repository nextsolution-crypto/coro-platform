import { Body, Controller, Get, Param, Post, Put, Request, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import type { AdviserActor } from '../auth/project-access';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { FieldVisitNotesService } from './field-visit-notes.service';
import type { FieldNoteAudioInput, FieldNoteTextInput, FieldPrefillApplyInput } from './field-visit-notes.service';

type Req = { user: AdviserActor };

/** Visite terrain : notes vocales du relevé et pré-remplissage du configurateur. */
@Controller('projects/:projectId/field-visit')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class FieldVisitNotesController {
  constructor(private readonly service: FieldVisitNotesService) {}

  @Get('notes')
  list(@Param('projectId') projectId: string, @Request() req: Req) {
    return this.service.list(projectId, req.user);
  }

  @Post('notes/audio')
  audio(@Param('projectId') projectId: string, @Body() body: FieldNoteAudioInput, @Request() req: Req) {
    return this.service.addAudio(projectId, body, req.user);
  }

  @Post('notes/text')
  text(@Param('projectId') projectId: string, @Body() body: FieldNoteTextInput, @Request() req: Req) {
    return this.service.addText(projectId, body, req.user);
  }

  @Put('notes/:noteId')
  update(@Param('projectId') projectId: string, @Param('noteId') noteId: string, @Body() body: { transcript?: string }, @Request() req: Req) {
    return this.service.updateTranscript(projectId, noteId, body?.transcript, req.user);
  }

  @Post('notes/:noteId/discard')
  discard(@Param('projectId') projectId: string, @Param('noteId') noteId: string, @Request() req: Req) {
    return this.service.discard(projectId, noteId, req.user);
  }

  @Post('notes/:noteId/retry')
  retry(@Param('projectId') projectId: string, @Param('noteId') noteId: string, @Request() req: Req) {
    return this.service.retry(projectId, noteId, req.user);
  }

  @Get('notes/:noteId/audio')
  async file(@Param('projectId') projectId: string, @Param('noteId') noteId: string, @Request() req: Req, @Res() res: Response) {
    const file = await this.service.audio(projectId, noteId, req.user);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.bytes);
  }

  @Post('prefill')
  prefill(@Param('projectId') projectId: string, @Request() req: Req) {
    return this.service.startPrefill(projectId, req.user);
  }

  @Get('prefill/:runId')
  run(@Param('projectId') projectId: string, @Param('runId') runId: string, @Request() req: Req) {
    return this.service.run(projectId, runId, req.user);
  }

  @Post('prefill/:runId/apply')
  apply(@Param('projectId') projectId: string, @Param('runId') runId: string, @Body() body: FieldPrefillApplyInput, @Request() req: Req) {
    return this.service.applyPrefill(projectId, runId, body, req.user);
  }
}
