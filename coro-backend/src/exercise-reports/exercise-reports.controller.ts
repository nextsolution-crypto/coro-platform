import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
  Put,
  Request,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { CreateExerciseReportDto } from './dto/create-exercise-report.dto';
import {
  ExerciseFindingClassificationDto,
  ExerciseReportIndicatorsDto,
  UpdateExerciseReportDto,
} from './dto/update-exercise-report.dto';
import { ExerciseReportsService } from './exercise-reports.service';
import { AdviserActor } from '../auth/project-access';
import { CompatibleExerciseSourcesDto } from './dto/compatible-exercise-sources.dto';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { EvidenceReadAccess } from '../auth/organization-access.decorator';
import { ExerciseReportGovernanceService } from './exercise-report-governance.service';
import { ExerciseVoiceNotesService } from './exercise-voice-notes.service';
import type {
  PrefillApplyInput,
  VoiceNoteAudioInput,
  VoiceNotePdfInput,
  VoiceNoteTextInput,
  VoiceNoteUpdateInput,
} from './exercise-voice-notes.service';
import {
  ExerciseReportPortfolioQueryDto,
  ExerciseReportTransitionDto,
  PublishExerciseReportTemplateDto,
} from './dto/exercise-report-transition.dto';

interface AuthenticatedRequest {
  user: AdviserActor;
}

@Controller()
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class ExerciseReportsController {
  constructor(
    private readonly service: ExerciseReportsService,
    private readonly governance: ExerciseReportGovernanceService,
    private readonly voiceNotes: ExerciseVoiceNotesService,
  ) {}

  // ── Notes vocales, transcriptions importées et pré-remplissage CORO AI ──
  @Get('exercise-reports/:id/voice-notes')
  @EvidenceReadAccess()
  listVoiceNotes(@Param('id') id: string, @Request() req: AuthenticatedRequest) {
    return this.voiceNotes.list(id, req.user);
  }

  @Post('exercise-reports/:id/voice-notes/audio')
  addAudioNote(
    @Param('id') id: string,
    @Body() body: VoiceNoteAudioInput,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.voiceNotes.addAudio(id, body, req.user);
  }

  @Post('exercise-reports/:id/voice-notes/pdf')
  addPdfNote(
    @Param('id') id: string,
    @Body() body: VoiceNotePdfInput,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.voiceNotes.addPdf(id, body, req.user);
  }

  @Post('exercise-reports/:id/voice-notes/text')
  addTextNote(
    @Param('id') id: string,
    @Body() body: VoiceNoteTextInput,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.voiceNotes.addText(id, body, req.user);
  }

  @Put('exercise-reports/:id/voice-notes/:noteId')
  updateVoiceNote(
    @Param('id') id: string,
    @Param('noteId') noteId: string,
    @Body() body: VoiceNoteUpdateInput,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.voiceNotes.update(id, noteId, body, req.user);
  }

  @Post('exercise-reports/:id/voice-notes/:noteId/retry')
  retryVoiceNote(
    @Param('id') id: string,
    @Param('noteId') noteId: string,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.voiceNotes.retry(id, noteId, req.user);
  }

  @Delete('exercise-reports/:id/voice-notes/:noteId')
  discardVoiceNote(
    @Param('id') id: string,
    @Param('noteId') noteId: string,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.voiceNotes.discard(id, noteId, req.user);
  }

  @Get('exercise-reports/:id/voice-notes/:noteId/file')
  @EvidenceReadAccess()
  async voiceNoteFile(
    @Param('id') id: string,
    @Param('noteId') noteId: string,
    @Request() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const file = await this.voiceNotes.file(id, noteId, req.user);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.bytes);
  }

  @Post('exercise-reports/:id/ai-prefill')
  startPrefill(@Param('id') id: string, @Request() req: AuthenticatedRequest) {
    return this.voiceNotes.startPrefill(id, req.user);
  }

  @Get('exercise-reports/:id/ai-prefill/:runId')
  @EvidenceReadAccess()
  prefillRun(
    @Param('id') id: string,
    @Param('runId') runId: string,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.voiceNotes.run(id, runId, req.user);
  }

  @Post('exercise-reports/:id/ai-prefill/:runId/apply')
  applyPrefill(
    @Param('id') id: string,
    @Param('runId') runId: string,
    @Body() body: PrefillApplyInput,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.voiceNotes.applyPrefill(id, runId, body, req.user);
  }

  @Get('exercise-reports/portfolio')
  portfolio(
    @Query() query: ExerciseReportPortfolioQueryDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.governance.portfolio(query, req.user);
  }

  @Get('exercise-report-templates')
  templates(@Request() req: AuthenticatedRequest) {
    return this.governance.templates(req.user);
  }

  @Post('exercise-report-templates/publish')
  publishTemplate(
    @Body() dto: PublishExerciseReportTemplateDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.governance.publishTemplate(dto, req.user);
  }

  @Post('activities/:activityId/exercise-report')
  create(
    @Param('activityId') activityId: string,
    @Body() dto: CreateExerciseReportDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.service.createFromActivity(activityId, dto, req.user);
  }

  @Get('exercise-reports/:id')
  @EvidenceReadAccess()
  get(@Param('id') id: string, @Request() req: AuthenticatedRequest) {
    return this.service.getDraft(id, req.user);
  }

  @Get('activities/:activityId/exercise-report-sources')
  getCompatibleSources(
    @Param('activityId') activityId: string,
    @Request() req: AuthenticatedRequest,
  ): Promise<CompatibleExerciseSourcesDto> {
    return this.service.getCompatibleSources(activityId, req.user);
  }

  @Put('exercise-reports/:id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateExerciseReportDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.service.updateDraft(id, dto, req.user);
  }

  @Post('exercise-reports/:id/submit-review')
  submitReview(
    @Param('id') id: string,
    @Body() dto: ExerciseReportTransitionDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.governance.submitReview(id, dto, req.user);
  }

  @Post('exercise-reports/:id/review')
  review(
    @Param('id') id: string,
    @Body() dto: ExerciseReportTransitionDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.governance.recordReview(id, dto, req.user);
  }

  @Post('exercise-reports/:id/reject')
  reject(
    @Param('id') id: string,
    @Body() dto: ExerciseReportTransitionDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.governance.reject(id, dto, req.user);
  }

  @Post('exercise-reports/:id/approve')
  approve(
    @Param('id') id: string,
    @Body() dto: ExerciseReportTransitionDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.governance.approve(id, dto, req.user);
  }

  @Post('exercise-reports/:id/publish')
  publish(
    @Param('id') id: string,
    @Body() dto: ExerciseReportTransitionDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.governance.publish(id, dto, req.user);
  }

  @Post('exercise-reports/:id/revisions')
  revision(
    @Param('id') id: string,
    @Body() dto: ExerciseReportTransitionDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.governance.newRevision(id, dto, req.user);
  }

  @Put('exercise-reports/:id/findings/:findingId/classification')
  classifyFinding(
    @Param('id') id: string,
    @Param('findingId') findingId: string,
    @Body() dto: ExerciseFindingClassificationDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.governance.classifyFinding(id, findingId, dto, req.user);
  }

  @Put('exercise-reports/:id/indicators')
  completeIndicators(
    @Param('id') id: string,
    @Body() dto: ExerciseReportIndicatorsDto,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.governance.completeIndicators(id, dto, req.user);
  }

  @Get('exercise-reports/:id/preview')
  @EvidenceReadAccess()
  async preview(
    @Param('id') id: string,
    @Request() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const pdf = await this.governance.preview(id, req.user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', 'inline; filename="apercu-rapport-exercice.pdf"');
    res.send(pdf);
  }

  @Get('exercise-reports/:id/versions')
  versions(@Param('id') id: string, @Request() req: AuthenticatedRequest) {
    return this.governance.versions(id, req.user);
  }

  @Get('exercise-reports/:id/versions/:version/download')
  async download(
    @Param('id') id: string,
    @Param('version', ParseIntPipe) version: number,
    @Request() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const file = await this.governance.download(id, version, req.user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"`,
    );
    res.setHeader('X-Content-SHA256', file.sha256);
    res.send(file.bytes);
  }

  @Get('exercise-reports/:id/closure-export')
  async closure(
    @Param('id') id: string,
    @Request() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const archive = await this.governance.closure(id, req.user);
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${archive.fileName}"`,
    );
    res.setHeader('X-Content-SHA256', archive.sha256);
    res.send(archive.bytes);
  }
}
