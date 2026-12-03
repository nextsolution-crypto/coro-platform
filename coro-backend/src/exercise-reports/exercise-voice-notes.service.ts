import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  DemoCommunicationChannel,
  PlatformPermission,
  Prisma,
} from '@prisma/client';
import { AdviserActor } from '../auth/project-access';
import { DemoCommunicationPolicyService } from '../demo-environment/demo-communication-policy.service';
import { KnowledgeExtractorService } from '../knowledge/knowledge-extractor.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { ExerciseReportAccessService } from './exercise-report-access.service';
import { ExerciseReportsService } from './exercise-reports.service';
import {
  NOTE_TAGS,
  PREFILL_MODEL,
  PREFILL_TOOL,
  PrefillProposal,
  buildPrefillPrompt,
  cleanText,
  sanitizeProposal,
} from './exercise-prefill';
import {
  ExerciseActionItemDto,
  ExerciseFindingDto,
  ExerciseParticipantDto,
  ExerciseRecommendationDto,
  ExerciseTimelineEntryDto,
  UpdateExerciseReportDto,
} from './dto/update-exercise-report.dto';

const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_TEXT = 100_000;
const MAX_PREFILL_CHARS = 300_000;
const TRANSCRIBE_MODEL = process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-transcribe';
const AUDIO_TYPES: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
};
const SCALAR_FIELDS = [
  'summaryTitle',
  'scenario',
  'positiveIntro',
  'globalRating',
  'conclusion',
  'durationMinutes',
  'occupantCount',
  'occupantCountNote',
  'evacuationSeconds',
] as const;
type ScalarField = (typeof SCALAR_FIELDS)[number];

export interface VoiceNoteAudioInput {
  fileBase64?: string;
  mimeType?: string;
  durationSeconds?: number;
  recordedAt?: string;
  tag?: string;
}
export interface VoiceNotePdfInput {
  fileBase64?: string;
  fileName?: string;
}
export interface VoiceNoteTextInput {
  text?: string;
  tag?: string;
  recordedAt?: string;
}
export interface VoiceNoteUpdateInput {
  tag?: string;
  transcript?: string;
}
export interface PrefillApplyInput {
  proposal?: unknown;
  fields?: string[];
}

function tagOf(value: unknown) {
  return typeof value === 'string' && (NOTE_TAGS as readonly string[]).includes(value)
    ? value
    : 'NOTE';
}

function dateOf(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function decode(raw: unknown, max: number) {
  if (typeof raw !== 'string' || !raw.length)
    throw new BadRequestException('Fichier manquant.');
  const base64 = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
  if (base64.length > Math.ceil((max * 4) / 3) + 8)
    throw new BadRequestException(`Fichier trop volumineux (maximum ${Math.round(max / 1048576)} Mo).`);
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length || bytes.length > max)
    throw new BadRequestException(`Fichier vide ou trop volumineux (maximum ${Math.round(max / 1048576)} Mo).`);
  return bytes;
}

/** Heure HH:MM dite dans les notes (heure de Montréal) → instant UTC, le jour de l'exercice. */
export function torontoTimeToUtc(day: Date, hhmm: string): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(day);
  const [y, m, d] = ymd.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, min);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(guess));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const shown = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return new Date(guess + (guess - shown));
}

@Injectable()
export class ExerciseVoiceNotesService {
  private readonly logger = new Logger(ExerciseVoiceNotesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ExerciseReportAccessService,
    private readonly storage: StorageService,
    private readonly extractor: KnowledgeExtractorService,
    private readonly reports: ExerciseReportsService,
    @Optional() private readonly demoPolicy?: DemoCommunicationPolicyService,
  ) {}

  private async scope(reportId: string, actor: AdviserActor, requireDraft = false) {
    // Lecture ouverte aux collègues (révision) ; toute modification exige l'accès au projet.
    const scope = requireDraft
      ? await this.access.report(reportId, actor, PlatformPermission.EXERCISE_REPORT_REVIEW)
      : await this.access.readReport(reportId, actor, PlatformPermission.EXERCISE_REPORT_REVIEW);
    const report = await this.prisma.exerciseReport.findFirst({
      where: { id: reportId, organizationId: scope.organizationId },
      select: { id: true, organizationId: true, status: true },
    });
    if (!report) throw new NotFoundException('Rapport exercice introuvable');
    if (requireDraft && (report.status as string) !== 'DRAFT')
      throw new ConflictException(
        'Les notes et le pré-remplissage ne sont possibles que sur un rapport en brouillon.',
      );
    return report;
  }

  private view<T extends { storageKey: string | null }>(row: T) {
    const { storageKey, ...rest } = row;
    return { ...rest, hasAudio: !!storageKey && (row as { kind?: string }).kind === 'AUDIO' };
  }

  async list(reportId: string, actor: AdviserActor) {
    const report = await this.scope(reportId, actor);
    const [notes, latestRun] = await Promise.all([
      this.prisma.exerciseVoiceNote.findMany({
        where: { reportId, organizationId: report.organizationId, status: { not: 'DISCARDED' } },
        orderBy: [{ recordedAt: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.exercisePrefillRun.findFirst({
        where: { reportId, organizationId: report.organizationId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      notes: notes.map((n) => this.view(n)),
      latestRun,
      transcriptionAvailable: !!process.env.OPENAI_API_KEY,
      aiAvailable: !!process.env.ANTHROPIC_API_KEY,
    };
  }

  async addAudio(reportId: string, input: VoiceNoteAudioInput, actor: AdviserActor) {
    const report = await this.scope(reportId, actor, true);
    const mimeType = String(input.mimeType || '').split(';')[0].trim().toLowerCase();
    const extension = AUDIO_TYPES[mimeType];
    if (!extension) throw new BadRequestException('Format audio non pris en charge.');
    const bytes = decode(input.fileBase64, MAX_AUDIO_BYTES);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const storageKey = `tenant-${report.organizationId}/exercise-voice-notes/${reportId}/${randomUUID()}-${sha256.slice(0, 16)}.${extension}`;
    await this.storage.uploadPrivateImmutable(bytes, storageKey, mimeType);
    const duration = Number(input.durationSeconds);
    const row = await this.prisma.exerciseVoiceNote.create({
      data: {
        organizationId: report.organizationId,
        reportId,
        kind: 'AUDIO',
        status: 'PROCESSING',
        tag: tagOf(input.tag),
        storageKey,
        sha256,
        mimeType,
        sizeBytes: bytes.length,
        durationSeconds: Number.isFinite(duration) && duration >= 0 ? Math.round(Math.min(duration, 86400)) : null,
        recordedAt: dateOf(input.recordedAt) ?? new Date(),
        createdById: actor.userId,
      },
    });
    void this.transcribe(row.id, bytes).catch(() => undefined);
    return this.view(row);
  }

  async addPdf(reportId: string, input: VoiceNotePdfInput, actor: AdviserActor) {
    const report = await this.scope(reportId, actor, true);
    const bytes = decode(input.fileBase64, MAX_PDF_BYTES);
    if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-')
      throw new BadRequestException('Le fichier n’est pas un PDF.');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const storageKey = `tenant-${report.organizationId}/exercise-voice-notes/${reportId}/${randomUUID()}-${sha256.slice(0, 16)}.pdf`;
    await this.storage.uploadPrivateImmutable(bytes, storageKey, 'application/pdf');
    const row = await this.prisma.exerciseVoiceNote.create({
      data: {
        organizationId: report.organizationId,
        reportId,
        kind: 'PDF',
        status: 'PROCESSING',
        tag: 'NOTE',
        storageKey,
        sha256,
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        fileName: cleanText(input.fileName, 200),
        createdById: actor.userId,
      },
    });
    void this.extractPdf(row.id, bytes).catch(() => undefined);
    return this.view(row);
  }

  async addText(reportId: string, input: VoiceNoteTextInput, actor: AdviserActor) {
    const report = await this.scope(reportId, actor, true);
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text) throw new BadRequestException('Le texte est vide.');
    if (text.length > MAX_TEXT)
      throw new BadRequestException('Texte trop long (maximum 100 000 caractères).');
    const row = await this.prisma.exerciseVoiceNote.create({
      data: {
        organizationId: report.organizationId,
        reportId,
        kind: 'TEXT',
        status: 'READY',
        tag: tagOf(input.tag),
        transcript: text,
        recordedAt: dateOf(input.recordedAt) ?? new Date(),
        createdById: actor.userId,
      },
    });
    return this.view(row);
  }

  async update(reportId: string, noteId: string, input: VoiceNoteUpdateInput, actor: AdviserActor) {
    const report = await this.scope(reportId, actor, true);
    const note = await this.note(report.organizationId, reportId, noteId);
    const data: Prisma.ExerciseVoiceNoteUpdateInput = {};
    if (input.tag !== undefined) data.tag = tagOf(input.tag);
    if (input.transcript !== undefined) {
      if (note.status === 'PROCESSING')
        throw new ConflictException('La transcription est encore en cours.');
      const text = typeof input.transcript === 'string' ? input.transcript.trim() : '';
      if (!text || text.length > MAX_TEXT)
        throw new BadRequestException('Transcription vide ou trop longue.');
      data.transcript = text;
      data.status = 'READY';
      data.error = null;
    }
    const row = await this.prisma.exerciseVoiceNote.update({ where: { id: note.id }, data });
    return this.view(row);
  }

  /** Retire la note du rapport ; le fichier reste conservé comme preuve. */
  async discard(reportId: string, noteId: string, actor: AdviserActor) {
    const report = await this.scope(reportId, actor, true);
    const note = await this.note(report.organizationId, reportId, noteId);
    await this.prisma.exerciseVoiceNote.update({
      where: { id: note.id },
      data: { status: 'DISCARDED' },
    });
    return { ok: true };
  }

  async retry(reportId: string, noteId: string, actor: AdviserActor) {
    const report = await this.scope(reportId, actor, true);
    const note = await this.note(report.organizationId, reportId, noteId);
    if (note.status !== 'FAILED' || !note.storageKey)
      throw new ConflictException('Seule une note en échec peut être relancée.');
    await this.prisma.exerciseVoiceNote.update({
      where: { id: note.id },
      data: { status: 'PROCESSING', error: null },
    });
    const bytes = await this.storage.downloadPrivate(note.storageKey);
    if (note.kind === 'AUDIO') void this.transcribe(note.id, bytes).catch(() => undefined);
    else void this.extractPdf(note.id, bytes).catch(() => undefined);
    return { ok: true };
  }

  async file(reportId: string, noteId: string, actor: AdviserActor) {
    const report = await this.scope(reportId, actor);
    const note = await this.note(report.organizationId, reportId, noteId);
    if (!note.storageKey) throw new NotFoundException('Aucun fichier pour cette note.');
    const bytes = await this.storage.downloadPrivate(note.storageKey);
    return { bytes, mimeType: note.mimeType || 'application/octet-stream' };
  }

  private async note(organizationId: string, reportId: string, noteId: string) {
    const note = await this.prisma.exerciseVoiceNote.findFirst({
      where: { id: noteId, reportId, organizationId, status: { not: 'DISCARDED' } },
    });
    if (!note) throw new NotFoundException('Note introuvable');
    return note;
  }

  private async allowExternal(organizationId: string, operation: string, payload: unknown, key: string) {
    if (this.demoPolicy) {
      const decision = await this.demoPolicy.evaluate({
        organizationId,
        channel: DemoCommunicationChannel.AI_PROVIDER,
        operation,
        payload,
        idempotencyKey: `${key}:${Date.now()}`,
      } as never);
      if (decision.disposition !== 'LIVE') throw new Error('EXTERNAL_AI_DISABLED_FOR_DEMO');
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error('DEMO_COMMUNICATION_POLICY_REQUIRED');
    }
  }

  private async fail(noteId: string, code: string, fallback: string) {
    const message =
      code === 'EXTERNAL_AI_DISABLED_FOR_DEMO'
        ? 'Transcription automatique bloquée dans cet environnement de démonstration : importez un PDF ou saisissez le texte.'
        : code === 'TRANSCRIPTION_NOT_CONFIGURED'
          ? 'Transcription automatique pas encore configurée : l’audio est conservé, vous pourrez relancer la transcription plus tard.'
          : fallback;
    if (!['EXTERNAL_AI_DISABLED_FOR_DEMO', 'TRANSCRIPTION_NOT_CONFIGURED'].includes(code))
      this.logger.warn(`Note d'exercice ${noteId} en échec : ${code.slice(0, 200)}`);
    await this.prisma.exerciseVoiceNote.updateMany({
      where: { id: noteId, status: 'PROCESSING' },
      data: { status: 'FAILED', error: message },
    });
  }

  /** Transcription de la note vocale par le service de transcription d'OpenAI. */
  private async transcribe(noteId: string, bytes: Buffer) {
    const note = await this.prisma.exerciseVoiceNote.findUnique({ where: { id: noteId } });
    if (!note) return;
    try {
      if (!process.env.OPENAI_API_KEY) throw new Error('TRANSCRIPTION_NOT_CONFIGURED');
      await this.allowExternal(note.organizationId, 'EXERCISE_VOICE_TRANSCRIPTION', { noteId, sha256: note.sha256 }, `exercise-voice:${noteId}`);
      const form = new FormData();
      const extension = AUDIO_TYPES[note.mimeType || ''] || 'webm';
      form.append('file', new Blob([new Uint8Array(bytes)], { type: note.mimeType || 'audio/webm' }), `note.${extension}`);
      form.append('model', TRANSCRIBE_MODEL);
      form.append(
        'prompt',
        "Notes d'un conseiller en mesures d'urgence au Québec pendant un exercice : évacuation, alarme incendie, responsable d'étage, point de rassemblement, PMU, PSI, CNESST, intrant, lacune.",
      );
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000);
      let response: Response;
      try {
        response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
          body: form,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok) throw new Error(`OPENAI_HTTP_${response.status}`);
      const body = (await response.json()) as { text?: string };
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text) throw new Error('EMPTY_TRANSCRIPT');
      await this.prisma.exerciseVoiceNote.updateMany({
        where: { id: noteId, status: 'PROCESSING' },
        data: { status: 'READY', transcript: text.slice(0, MAX_TEXT), transcriptModel: TRANSCRIBE_MODEL, error: null },
      });
    } catch (error) {
      const code = error instanceof Error ? error.message : 'TRANSCRIPTION_ERROR';
      await this.fail(
        noteId,
        code,
        code === 'EMPTY_TRANSCRIPT'
          ? 'Aucune parole détectée dans l’enregistrement.'
          : 'Transcription indisponible pour le moment : réessayez, ou saisissez le texte vous-même.',
      );
    }
  }

  private async extractPdf(noteId: string, bytes: Buffer) {
    try {
      const pages = await this.extractor.extract(bytes, 'application/pdf', { nativeOnly: true });
      const text = pages
        .map((p) => (p.text || '').trim())
        .filter(Boolean)
        .join('\n\n')
        .trim();
      if (!text) throw new Error('PDF_WITHOUT_TEXT');
      await this.prisma.exerciseVoiceNote.updateMany({
        where: { id: noteId, status: 'PROCESSING' },
        data: { status: 'READY', transcript: text.slice(0, MAX_TEXT), transcriptModel: 'pdf-text', error: null },
      });
    } catch (error) {
      const code = error instanceof Error ? error.message : 'PDF_ERROR';
      await this.fail(
        noteId,
        code,
        code === 'PDF_WITHOUT_TEXT'
          ? 'Ce PDF ne contient pas de texte lisible (document numérisé) : copiez-collez la transcription à la place.'
          : 'Lecture du PDF impossible pour le moment : réessayez ou copiez-collez la transcription.',
      );
    }
  }

  async startPrefill(reportId: string, actor: AdviserActor) {
    const report = await this.scope(reportId, actor, true);
    if (!process.env.ANTHROPIC_API_KEY)
      throw new ServiceUnavailableException('CORO AI n’est pas configuré sur ce serveur.');
    const running = await this.prisma.exercisePrefillRun.findFirst({
      where: { reportId, status: 'PROCESSING', createdAt: { gt: new Date(Date.now() - 10 * 60 * 1000) } },
    });
    if (running) throw new ConflictException('Un pré-remplissage est déjà en cours.');
    const notes = await this.prisma.exerciseVoiceNote.findMany({
      where: { reportId, organizationId: report.organizationId, status: 'READY' },
      orderBy: [{ recordedAt: 'asc' }, { createdAt: 'asc' }],
    });
    if (!notes.length)
      throw new BadRequestException('Ajoutez au moins une note transcrite avant le pré-remplissage.');
    const total = notes.reduce((sum, n) => sum + (n.transcript?.length || 0), 0);
    if (total > MAX_PREFILL_CHARS)
      throw new BadRequestException('Les notes sont trop longues pour une seule analyse : retirez-en quelques-unes.');
    const run = await this.prisma.exercisePrefillRun.create({
      data: {
        organizationId: report.organizationId,
        reportId,
        status: 'PROCESSING',
        noteIds: notes.map((n) => n.id),
        model: PREFILL_MODEL,
        createdById: actor.userId,
      },
    });
    void this.runPrefill(run.id).catch(() => undefined);
    return run;
  }

  private async runPrefill(runId: string) {
    const run = await this.prisma.exercisePrefillRun.findUnique({ where: { id: runId } });
    if (!run) return;
    try {
      await this.allowExternal(run.organizationId, 'EXERCISE_REPORT_PREFILL', { runId }, `exercise-prefill:${runId}`);
      const report = await this.prisma.exerciseReport.findUniqueOrThrow({
        where: { id: run.reportId },
        include: { participants: true, findings: true, client: { select: { name: true } } },
      });
      const notes = await this.prisma.exerciseVoiceNote.findMany({ where: { id: { in: run.noteIds } } });
      const ordered = run.noteIds
        .map((id) => notes.find((n) => n.id === id))
        .filter((n): n is (typeof notes)[number] => !!n);
      const prompt = buildPrefillPrompt(
        {
          type: report.type as string,
          activityLabel: report.activityLabel,
          buildingName: report.buildingName,
          clientName: report.client?.name ?? null,
          scheduledAt: report.occurredAt ?? report.scheduledAt,
          existingParticipants: report.participants.map((p) => p.name).slice(0, 80),
          existingFindings: report.findings.length,
        },
        ordered.map((n, i) => ({
          index: i + 1,
          kind: n.kind,
          tag: n.tag,
          recordedAt: n.recordedAt,
          fileName: n.fileName,
          transcript: n.transcript || '',
        })),
      );
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Anthropic = require('@anthropic-ai/sdk').default;
      const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 9 * 60 * 1000 });
      const response = await client.messages.create({
        model: PREFILL_MODEL,
        max_tokens: 16000,
        tools: [PREFILL_TOOL],
        tool_choice: { type: 'tool', name: PREFILL_TOOL.name },
        messages: [{ role: 'user', content: prompt }],
      });
      const block = response.content.find((b: { type: string }) => b.type === 'tool_use') as
        | { input?: unknown }
        | undefined;
      if (!block) throw new Error('NO_TOOL_OUTPUT');
      const proposal = sanitizeProposal(block.input, ordered.length);
      await this.prisma.$transaction([
        this.prisma.exercisePrefillRun.update({
          where: { id: runId },
          data: { status: 'READY', proposal: proposal as unknown as Prisma.InputJsonValue, error: null },
        }),
        this.prisma.exerciseVoiceNote.updateMany({
          where: { id: { in: run.noteIds } },
          data: { usedForPrefillAt: new Date() },
        }),
      ]);
    } catch (error) {
      const code = error instanceof Error ? error.message : 'PREFILL_ERROR';
      if (code !== 'EXTERNAL_AI_DISABLED_FOR_DEMO')
        this.logger.warn(`Pré-remplissage ${runId} en échec : ${code.slice(0, 200)}`);
      await this.prisma.exercisePrefillRun.update({
        where: { id: runId },
        data: {
          status: 'FAILED',
          error:
            code === 'EXTERNAL_AI_DISABLED_FOR_DEMO'
              ? 'CORO AI est bloqué dans cet environnement de démonstration.'
              : 'CORO AI n’a pas pu préparer la proposition : réessayez dans un moment.',
        },
      });
    }
  }

  async run(reportId: string, runId: string, actor: AdviserActor) {
    const report = await this.scope(reportId, actor);
    const run = await this.prisma.exercisePrefillRun.findFirst({
      where: { id: runId, reportId, organizationId: report.organizationId },
    });
    if (!run) throw new NotFoundException('Proposition introuvable');
    return run;
  }

  /**
   * L'humain a relu (et éventuellement corrigé) la proposition : les éléments retenus
   * sont ajoutés au brouillon avec la provenance AI_INFERRED, validés par lui.
   */
  async applyPrefill(reportId: string, runId: string, input: PrefillApplyInput, actor: AdviserActor) {
    const report = await this.scope(reportId, actor, true);
    const run = await this.prisma.exercisePrefillRun.findFirst({
      where: { id: runId, reportId, organizationId: report.organizationId },
    });
    if (!run) throw new NotFoundException('Proposition introuvable');
    if (run.status !== 'READY')
      throw new ConflictException(
        run.status === 'APPLIED' ? 'Cette proposition a déjà été ajoutée au rapport.' : 'La proposition n’est pas prête.',
      );
    const proposal = sanitizeProposal(input.proposal, run.noteIds.length);
    const fields = new Set(
      (Array.isArray(input.fields) ? input.fields : []).filter((f): f is ScalarField =>
        (SCALAR_FIELDS as readonly string[]).includes(f as string),
      ),
    );
    const current = await this.reports.getDraft(reportId, actor);
    const tag = run.id.slice(0, 8);
    const sourceRef = `prefill:${run.id}`;
    const dto: UpdateExerciseReportDto = {};
    for (const field of fields) {
      const value = proposal[field];
      if (value !== null && value !== undefined) (dto as Record<string, unknown>)[field] = value;
    }
    const nextOrder = (items: { order: number }[]) =>
      items.reduce((max, item) => Math.max(max, item.order), -1) + 1;

    if (proposal.participants.length) {
      const start = nextOrder(current.participants);
      dto.participants = [
        ...current.participants.map(
          (p): ExerciseParticipantDto => ({
            key: p.key, order: p.order, name: p.name, status: p.status,
            simulatedRole: p.simulatedRole, teamFunction: p.teamFunction, observations: p.observations,
          }),
        ),
        ...proposal.participants.map(
          (p, i): ExerciseParticipantDto => ({
            key: `ai-${tag}-P${i + 1}`, order: start + i, name: p.name,
            simulatedRole: p.simulatedRole, teamFunction: p.teamFunction, observations: p.observations,
            sourceRef,
          }),
        ),
      ];
    }
    if (proposal.timeline.length) {
      const start = nextOrder(current.timelineEntries);
      const day = current.occurredAt ?? current.scheduledAt ?? new Date();
      dto.timelineEntries = [
        ...current.timelineEntries.map(
          (t): ExerciseTimelineEntryDto => ({
            key: t.key, order: t.order, occurredAt: t.occurredAt ? t.occurredAt.toISOString() : null,
            type: t.type, event: t.event, description: t.description,
          }),
        ),
        ...proposal.timeline.map(
          (t, i): ExerciseTimelineEntryDto => ({
            key: `ai-${tag}-T${i + 1}`, order: start + i,
            occurredAt: t.time ? torontoTimeToUtc(day, t.time).toISOString() : null,
            type: t.type as ExerciseTimelineEntryDto['type'], event: t.event, description: t.description,
            sourceRef,
          }),
        ),
      ];
    }
    const findingKeyById = new Map(current.findings.map((f) => [f.id, f.key]));
    const recommendationKeyById = new Map(current.recommendations.map((r) => [r.id, r.key]));
    const gapKeys = new Map<string, string>();
    const recKeys = new Map<string, string>();
    if (proposal.positives.length || proposal.gaps.length) {
      const start = nextOrder(current.findings);
      const existingGaps = current.findings.filter((f) => (f.type as string) === 'GAP').length;
      const positives = proposal.positives.map(
        (p, i): ExerciseFindingDto => ({
          key: `ai-${tag}-F${i + 1}`, order: start + i, type: 'POSITIVE' as ExerciseFindingDto['type'],
          title: (p.theme ? `${p.theme} : ${p.title}` : p.title).slice(0, 500),
          description: p.description, category: p.category, sourceRef,
        }),
      );
      const gaps = proposal.gaps.map((g, i): ExerciseFindingDto => {
        const key = `ai-${tag}-${g.ref}`;
        gapKeys.set(g.ref, key);
        return {
          key, order: start + positives.length + i, type: 'GAP' as ExerciseFindingDto['type'],
          title: `L${existingGaps + i + 1} · ${g.theme ? `${g.theme} : ` : ''}${g.title}`.slice(0, 500),
          description: g.description, priority: g.priority, impact: g.impact,
          category: g.category, urgent: g.urgent, verifyBy: g.verifyBy, sourceRef,
        };
      });
      dto.findings = [
        ...current.findings.map(
          (f): ExerciseFindingDto => ({
            key: f.key, order: f.order, type: f.type, title: f.title, description: f.description,
            priority: f.priority, impact: f.impact,
          }),
        ),
        ...positives,
        ...gaps,
      ];
    }
    const newRecommendations = proposal.gaps
      .filter((g) => g.recommendation)
      .map((g, i): ExerciseRecommendationDto => {
        const key = `ai-${tag}-R${g.ref.slice(1)}`;
        recKeys.set(g.ref, key);
        return {
          key, order: nextOrder(current.recommendations) + i, findingKey: gapKeys.get(g.ref)!,
          text: g.recommendation as string, priority: g.priority, sourceRef,
        };
      });
    if (newRecommendations.length) {
      dto.recommendations = [
        ...current.recommendations.map(
          (r): ExerciseRecommendationDto => ({
            key: r.key, order: r.order, findingKey: findingKeyById.get(r.findingId) as string,
            text: r.text, priority: r.priority,
          }),
        ),
        ...newRecommendations,
      ];
    }
    if (proposal.actions.length) {
      const start = nextOrder(current.actionItems);
      dto.actionItems = [
        ...current.actionItems.map(
          (a): ExerciseActionItemDto => ({
            key: a.key, order: a.order,
            findingKey: a.findingId ? findingKeyById.get(a.findingId) ?? null : null,
            recommendationKey: a.recommendationId ? recommendationKeyById.get(a.recommendationId) ?? null : null,
            title: a.title, description: a.description, assignedTo: a.assignedTo,
            dueDate: a.dueDate ? a.dueDate.toISOString() : null, priority: a.priority,
          }),
        ),
        ...proposal.actions.map(
          (a, i): ExerciseActionItemDto => ({
            key: `ai-${tag}-A${i + 1}`, order: start + i,
            findingKey: a.gapRef ? gapKeys.get(a.gapRef) ?? null : null,
            recommendationKey: a.gapRef ? recKeys.get(a.gapRef) ?? null : null,
            title: a.title, description: a.description, assignedTo: a.assignedTo, priority: a.priority,
            sourceRef,
          }),
        ),
      ];
    }
    if (!Object.keys(dto).length)
      throw new BadRequestException('Aucun élément sélectionné.');

    const claimed = await this.prisma.exercisePrefillRun.updateMany({
      where: { id: run.id, status: 'READY' },
      data: { status: 'APPLIED', appliedById: actor.userId, appliedAt: new Date() },
    });
    if (claimed.count !== 1) throw new ConflictException('Cette proposition a déjà été ajoutée au rapport.');
    try {
      await this.reports.updateDraft(reportId, dto, actor);
    } catch (error) {
      await this.prisma.exercisePrefillRun.update({
        where: { id: run.id },
        data: { status: 'READY', appliedById: null, appliedAt: null },
      });
      throw error;
    }
    await this.markProvenance(reportId, sourceRef, [...fields].filter((f) => f in dto));
    return this.reports.getDraft(reportId, actor);
  }

  /** Les éléments ajoutés depuis la proposition gardent la trace de leur origine IA. */
  private async markProvenance(reportId: string, sourceRef: string, fields: string[]) {
    const where = { reportId, sourceRef };
    const data = { source: 'AI_INFERRED' as never };
    await this.prisma.$transaction(async (tx) => {
      await tx.exerciseParticipant.updateMany({ where, data });
      await tx.exerciseTimelineEntry.updateMany({ where, data });
      await tx.exerciseFinding.updateMany({ where, data });
      await tx.exerciseRecommendation.updateMany({ where, data });
      await tx.exerciseActionItem.updateMany({ where, data });
      if (fields.length) {
        const report = await tx.exerciseReport.findUniqueOrThrow({
          where: { id: reportId },
          select: { fieldProvenance: true },
        });
        const provenance = {
          ...((report.fieldProvenance as Record<string, unknown> | null) ?? {}),
        } as Record<string, Record<string, unknown>>;
        for (const field of fields) {
          provenance[field] = { ...(provenance[field] ?? {}), origin: 'AI_INFERRED', sourceRef };
        }
        await tx.exerciseReport.update({
          where: { id: reportId },
          data: { fieldProvenance: provenance as Prisma.InputJsonValue },
        });
      }
    });
  }
}
