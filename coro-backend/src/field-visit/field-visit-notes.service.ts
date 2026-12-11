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
import { DemoCommunicationChannel, Prisma } from '@prisma/client';
import { AdviserActor, lockEditableProject, projectAccessWhere, projectReadWhere } from '../auth/project-access';
import { questionnaireFields, validateBuildingConfig } from '../configurator/config-validation';
import { ConfiguratorService } from '../configurator/configurator.service';
import { DemoCommunicationPolicyService } from '../demo-environment/demo-communication-policy.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import {
  applyItems,
  buildPrefillPrompt,
  MAX_PREFILL_CHARS,
  PREFILL_MODEL,
  PREFILL_TOOL,
  Proposal,
  ProposalItem,
  QuestionSection,
  sanitizeProposal,
} from './field-visit-prefill';

const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const MAX_TEXT = 50_000;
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

export interface FieldNoteAudioInput {
  fileBase64?: string;
  mimeType?: string;
  durationSeconds?: number;
  recordedAt?: string;
}
export interface FieldNoteTextInput {
  text?: string;
  recordedAt?: string;
}
export interface FieldPrefillApplyInput {
  itemIds?: string[];
  /** Valeurs corrigées par le conseiller avant d'appliquer (clé = id de l'élément). */
  edits?: Record<string, unknown>;
}

function dateOf(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Notes vocales du relevé technique et pré-remplissage du configurateur
 * PMU/PSI par CORO AI. Le conseiller dicte en marchant ; l'audio est
 * conservé et transcrit ; CORO AI propose des valeurs citées ; le conseiller
 * coche ce qu'il garde. Rien n'est écrit dans le plan sans lui.
 */
@Injectable()
export class FieldVisitNotesService {
  private readonly logger = new Logger(FieldVisitNotesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly configurator: ConfiguratorService,
    @Optional() private readonly demoPolicy?: DemoCommunicationPolicyService,
  ) {}

  private async readable(projectId: string, actor: AdviserActor) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectReadWhere(actor) },
      select: { id: true, organizationId: true, name: true, documentType: true },
    });
    if (!project) throw new NotFoundException('Projet introuvable');
    return project;
  }

  private async writable(projectId: string, actor: AdviserActor) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectAccessWhere(actor) },
      select: { id: true, organizationId: true, name: true, documentType: true },
    });
    if (!project) throw new NotFoundException('Projet introuvable ou non modifiable.');
    return project;
  }

  private view<T extends { storageKey?: string | null }>(row: T) {
    const { storageKey: _key, ...rest } = row;
    return { ...rest, hasAudio: !!_key };
  }

  async list(projectId: string, actor: AdviserActor) {
    const project = await this.readable(projectId, actor);
    const [notes, run] = await Promise.all([
      this.prisma.fieldVisitNote.findMany({
        where: { projectId, organizationId: project.organizationId, status: { not: 'DISCARDED' } },
        orderBy: [{ recordedAt: 'asc' }, { createdAt: 'asc' }],
        take: 300,
      }),
      this.prisma.fieldVisitPrefillRun.findFirst({
        where: { projectId, organizationId: project.organizationId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      prefillAvailable: ['PMU', 'PSI'].includes(project.documentType),
      transcriptionAvailable: !!process.env.OPENAI_API_KEY,
      notes: notes.map((n) => this.view(n)),
      lastRun: run,
    };
  }

  async addAudio(projectId: string, input: FieldNoteAudioInput, actor: AdviserActor) {
    const project = await this.writable(projectId, actor);
    const raw = typeof input.fileBase64 === 'string' ? input.fileBase64 : '';
    const base64 = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
    if (!base64 || base64.length > Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 8)
      throw new BadRequestException('Enregistrement vide ou trop long (15 Mo au plus, environ 30 minutes).');
    const bytes = Buffer.from(base64, 'base64');
    if (!bytes.length || bytes.length > MAX_AUDIO_BYTES) throw new BadRequestException('Enregistrement vide ou trop long.');
    const mimeType = (input.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
    if (!AUDIO_TYPES[mimeType]) throw new BadRequestException('Format audio non pris en charge.');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const storageKey = `tenant-${project.organizationId}/field-visits/${projectId}/notes/${randomUUID()}-${sha256.slice(0, 16)}.${AUDIO_TYPES[mimeType]}`;
    await this.storage.uploadPrivateImmutable(bytes, storageKey, mimeType);
    const duration = Number(input.durationSeconds);
    const row = await this.prisma.fieldVisitNote.create({
      data: {
        organizationId: project.organizationId,
        projectId,
        kind: 'AUDIO',
        status: 'PROCESSING',
        storageKey,
        sha256,
        mimeType,
        durationSeconds: Number.isFinite(duration) && duration > 0 ? Math.min(Math.round(duration), 7200) : null,
        recordedAt: dateOf(input.recordedAt) ?? new Date(),
        createdById: actor.userId,
      },
    });
    void this.transcribe(row.id, bytes).catch(() => undefined);
    return this.view(row);
  }

  async addText(projectId: string, input: FieldNoteTextInput, actor: AdviserActor) {
    const project = await this.writable(projectId, actor);
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (text.length < 2) throw new BadRequestException('Note vide.');
    const row = await this.prisma.fieldVisitNote.create({
      data: {
        organizationId: project.organizationId,
        projectId,
        kind: 'TEXT',
        status: 'READY',
        transcript: text.slice(0, MAX_TEXT),
        transcriptModel: 'saisie',
        recordedAt: dateOf(input.recordedAt) ?? new Date(),
        createdById: actor.userId,
      },
    });
    return this.view(row);
  }

  async updateTranscript(projectId: string, noteId: string, transcript: unknown, actor: AdviserActor) {
    const project = await this.writable(projectId, actor);
    const note = await this.note(project.organizationId, projectId, noteId);
    if (note.status === 'PROCESSING') throw new ConflictException('La transcription est encore en cours.');
    const text = typeof transcript === 'string' ? transcript.trim() : '';
    if (text.length < 2) throw new BadRequestException('Texte vide.');
    return this.view(
      await this.prisma.fieldVisitNote.update({
        where: { id: note.id },
        data: { transcript: text.slice(0, MAX_TEXT), status: 'READY', error: null },
      }),
    );
  }

  async discard(projectId: string, noteId: string, actor: AdviserActor) {
    const project = await this.writable(projectId, actor);
    const note = await this.note(project.organizationId, projectId, noteId);
    await this.prisma.fieldVisitNote.update({ where: { id: note.id }, data: { status: 'DISCARDED' } });
    return { ok: true };
  }

  async retry(projectId: string, noteId: string, actor: AdviserActor) {
    const project = await this.writable(projectId, actor);
    const note = await this.note(project.organizationId, projectId, noteId);
    if (note.kind !== 'AUDIO' || !note.storageKey) throw new BadRequestException('Seule une note vocale peut être retranscrite.');
    const bytes = await this.storage.downloadPrivate(note.storageKey);
    await this.prisma.fieldVisitNote.update({ where: { id: note.id }, data: { status: 'PROCESSING', error: null } });
    void this.transcribe(note.id, bytes).catch(() => undefined);
    return { ok: true };
  }

  async audio(projectId: string, noteId: string, actor: AdviserActor) {
    const project = await this.readable(projectId, actor);
    const note = await this.note(project.organizationId, projectId, noteId);
    if (!note.storageKey) throw new NotFoundException('Aucun enregistrement.');
    return { bytes: await this.storage.downloadPrivate(note.storageKey), mimeType: note.mimeType || 'audio/webm' };
  }

  private async note(organizationId: string, projectId: string, noteId: string) {
    const note = await this.prisma.fieldVisitNote.findFirst({
      where: { id: noteId, projectId, organizationId, status: { not: 'DISCARDED' } },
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

  /** Transcription par le service de transcription d'OpenAI (même réglage que les exercices). */
  private async transcribe(noteId: string, bytes: Buffer) {
    const note = await this.prisma.fieldVisitNote.findUnique({ where: { id: noteId } });
    if (!note) return;
    try {
      if (!process.env.OPENAI_API_KEY) throw new Error('TRANSCRIPTION_NOT_CONFIGURED');
      await this.allowExternal(note.organizationId, 'FIELD_VISIT_VOICE_TRANSCRIPTION', { noteId, sha256: note.sha256 }, `field-voice:${noteId}`);
      const form = new FormData();
      const extension = AUDIO_TYPES[note.mimeType || ''] || 'webm';
      form.append('file', new Blob([new Uint8Array(bytes)], { type: note.mimeType || 'audio/webm' }), `note.${extension}`);
      form.append('model', TRANSCRIBE_MODEL);
      form.append(
        'prompt',
        "Relevé technique d'un bâtiment au Québec par un conseiller en mesures d'urgence : panneau d'alarme incendie, gicleurs, raccord pompier, extincteurs, génératrice, salle électrique, point de rassemblement, poste de commandement, issues, étages, occupants, PMU, PSI.",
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
      await this.prisma.fieldVisitNote.updateMany({
        where: { id: noteId, status: 'PROCESSING' },
        data: { status: 'READY', transcript: text.slice(0, MAX_TEXT), transcriptModel: TRANSCRIBE_MODEL, error: null },
      });
    } catch (error) {
      const code = error instanceof Error ? error.message : 'TRANSCRIPTION_ERROR';
      const message =
        code === 'EXTERNAL_AI_DISABLED_FOR_DEMO'
          ? 'Transcription bloquée dans cet environnement de démonstration : écrivez ou dictez la note au clavier.'
          : code === 'TRANSCRIPTION_NOT_CONFIGURED'
            ? 'Transcription automatique pas encore configurée : l’audio est conservé ; écrivez le texte ou relancez plus tard.'
            : code === 'EMPTY_TRANSCRIPT'
              ? 'Aucune parole détectée dans l’enregistrement.'
              : 'Transcription indisponible pour le moment : réessayez, ou écrivez le texte vous-même.';
      if (!['EXTERNAL_AI_DISABLED_FOR_DEMO', 'TRANSCRIPTION_NOT_CONFIGURED'].includes(code))
        this.logger.warn(`Note de relevé ${noteId} en échec : ${code.slice(0, 200)}`);
      await this.prisma.fieldVisitNote.updateMany({ where: { id: noteId, status: 'PROCESSING' }, data: { status: 'FAILED', error: message } });
    }
  }

  // ── Pré-remplissage du configurateur ───────────────────────────────────
  async startPrefill(projectId: string, actor: AdviserActor) {
    const project = await this.writable(projectId, actor);
    if (!['PMU', 'PSI'].includes(project.documentType))
      throw new BadRequestException('Le pré-remplissage du configurateur vise les PMU et les PSI.');
    if (!process.env.ANTHROPIC_API_KEY) throw new ServiceUnavailableException('CORO AI n’est pas configuré sur ce serveur.');
    const running = await this.prisma.fieldVisitPrefillRun.findFirst({
      where: { projectId, status: 'PROCESSING', createdAt: { gt: new Date(Date.now() - 10 * 60_000) } },
    });
    if (running) throw new ConflictException('Une analyse est déjà en cours.');
    const [notes, photos] = await Promise.all([
      this.prisma.fieldVisitNote.findMany({
        where: { projectId, organizationId: project.organizationId, status: 'READY' },
        orderBy: [{ recordedAt: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, transcript: true },
      }),
      this.prisma.fieldVisitPhoto.findMany({
        where: { projectId, organizationId: project.organizationId, status: 'VALIDATED' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
        take: 200,
      }),
    ]);
    if (!notes.length) throw new BadRequestException('Ajoutez au moins une note transcrite avant l’analyse.');
    const total = notes.reduce((sum, n) => sum + (n.transcript?.length ?? 0), 0);
    if (total > MAX_PREFILL_CHARS) throw new BadRequestException('Les notes sont trop longues pour une seule analyse : écartez-en quelques-unes.');
    const run = await this.prisma.fieldVisitPrefillRun.create({
      data: {
        organizationId: project.organizationId,
        projectId,
        status: 'PROCESSING',
        noteIds: notes.map((n) => n.id),
        photoIds: photos.map((p) => p.id),
        model: PREFILL_MODEL,
        createdById: actor.userId,
      },
    });
    void this.runPrefill(run.id).catch(() => undefined);
    return run;
  }

  private async questions() {
    return (await this.configurator.getQuestions()) as unknown as { sections: QuestionSection[] };
  }

  private async runPrefill(runId: string) {
    const run = await this.prisma.fieldVisitPrefillRun.findUnique({ where: { id: runId } });
    if (!run) return;
    try {
      await this.allowExternal(run.organizationId, 'FIELD_VISIT_CONFIGURATOR_PREFILL', { runId }, `field-prefill:${runId}`);
      const [project, notes, photos, questions] = await Promise.all([
        this.prisma.project.findUniqueOrThrow({
          where: { id: run.projectId },
          select: { name: true, documentType: true, configData: true, building: { select: { name: true } } },
        }),
        this.prisma.fieldVisitNote.findMany({ where: { id: { in: run.noteIds } } }),
        this.prisma.fieldVisitPhoto.findMany({ where: { id: { in: run.photoIds } }, select: { id: true, title: true, note: true } }),
        this.questions(),
      ]);
      const orderedNotes = run.noteIds.map((id) => notes.find((n) => n.id === id)).filter((n): n is (typeof notes)[number] => !!n);
      const orderedPhotos = run.photoIds.map((id) => photos.find((p) => p.id === id)).filter((p): p is (typeof photos)[number] => !!p);
      const config = (project.configData && typeof project.configData === 'object' ? project.configData : {}) as Record<string, unknown>;
      const prompt = buildPrefillPrompt({
        documentType: project.documentType,
        projectName: project.name,
        buildingName: project.building?.name ?? null,
        sections: questions.sections,
        config,
        notes: orderedNotes.map((n, i) => ({ index: i + 1, recordedAt: n.recordedAt, transcript: n.transcript ?? '' })),
        photos: orderedPhotos.map((p, i) => ({ index: i + 1, title: p.title ?? 'Photo', note: p.note })),
      });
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
      const block = response.content.find((b: { type: string }) => b.type === 'tool_use') as { input?: unknown } | undefined;
      if (!block) throw new Error('NO_TOOL_OUTPUT');
      const proposal = sanitizeProposal(
        block.input,
        questions.sections,
        config,
        { notes: orderedNotes.length, photos: orderedPhotos.length },
        { notes: orderedNotes.map((n) => n.transcript ?? ''), photos: orderedPhotos.map((p) => `${p.title ?? ''} ${p.note ?? ''}`) },
      );
      await this.prisma.$transaction([
        this.prisma.fieldVisitPrefillRun.update({
          where: { id: runId },
          data: { status: 'READY', proposal: proposal as unknown as Prisma.InputJsonValue, error: null },
        }),
        this.prisma.fieldVisitNote.updateMany({ where: { id: { in: run.noteIds } }, data: { usedForPrefillAt: new Date() } }),
      ]);
    } catch (error) {
      const code = error instanceof Error ? error.message : 'PREFILL_ERROR';
      if (code !== 'EXTERNAL_AI_DISABLED_FOR_DEMO') this.logger.warn(`Pré-remplissage du relevé ${runId} en échec : ${code.slice(0, 200)}`);
      await this.prisma.fieldVisitPrefillRun.update({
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

  async run(projectId: string, runId: string, actor: AdviserActor) {
    const project = await this.readable(projectId, actor);
    const run = await this.prisma.fieldVisitPrefillRun.findFirst({ where: { id: runId, projectId, organizationId: project.organizationId } });
    if (!run) throw new NotFoundException('Proposition introuvable');
    return run;
  }

  /**
   * Le conseiller a coché (et au besoin corrigé) des propositions : elles
   * sont écrites dans la configuration du plan, revérifiées contre le
   * questionnaire. Le plan doit être modifiable (brouillon).
   */
  async applyPrefill(projectId: string, runId: string, input: FieldPrefillApplyInput, actor: AdviserActor) {
    const project = await this.writable(projectId, actor);
    const run = await this.prisma.fieldVisitPrefillRun.findFirst({ where: { id: runId, projectId, organizationId: project.organizationId } });
    if (!run || run.status !== 'READY' || !run.proposal) throw new BadRequestException('Proposition non disponible.');
    const proposal = run.proposal as unknown as Proposal;
    const wanted = new Set(Array.isArray(input.itemIds) ? input.itemIds : []);
    const chosen = proposal.items.filter((i) => wanted.has(i.id));
    if (!chosen.length) throw new BadRequestException('Cochez au moins une proposition.');
    const questions = await this.questions();
    // Les valeurs corrigées passent par le même contrôle que celles de l'IA.
    const edited: ProposalItem[] = [];
    for (const item of chosen) {
      const edit = input.edits?.[item.id];
      if (edit === undefined) {
        edited.push(item);
        continue;
      }
      const recheck = sanitizeProposal(
        { items: [{ fieldKey: item.fieldKey, value: edit, sourceKind: item.source.kind, sourceIndex: item.source.index, quote: item.quote, confidence: item.confidence }] },
        questions.sections,
        {},
        { notes: 10_000, photos: 10_000 },
      ).items[0];
      if (!recheck) throw new BadRequestException(`Valeur corrigée invalide : « ${item.label} ».`);
      edited.push({ ...item, value: recheck.value });
    }
    const applied = await this.prisma.$transaction(async (tx) => {
      await lockEditableProject(tx, projectId, actor);
      const current = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { configData: true } });
      const config = (current.configData && typeof current.configData === 'object' ? current.configData : {}) as Record<string, unknown>;
      const next = applyItems(config, edited);
      validateBuildingConfig(next, questionnaireFields(questions));
      await tx.project.update({ where: { id: projectId }, data: { configData: next as Prisma.InputJsonValue } });
      await tx.fieldVisitPrefillRun.update({
        where: { id: runId },
        data: {
          appliedAt: new Date(),
          appliedById: actor.userId,
          appliedItems: edited.map((i) => ({ id: i.id, fieldKey: i.fieldKey, value: i.value, source: i.source, quote: i.quote })) as unknown as Prisma.InputJsonValue,
        },
      });
      return edited.length;
    });
    return { applied };
  }
}
