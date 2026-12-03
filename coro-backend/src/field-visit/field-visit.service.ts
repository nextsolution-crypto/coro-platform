import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AdviserActor,
  lockEditableProject,
  projectAccessWhere,
  projectReadWhere,
} from '../auth/project-access';
import { DemoCommunicationChannel } from '@prisma/client';
import { DemoCommunicationPolicyService } from '../demo-environment/demo-communication-policy.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import {
  FIELD_VISIT_CATEGORIES,
  PMU_PHOTO_SLOTS,
  buildAnalysisPrompt,
} from './field-visit.catalog';

const MAX_BYTES = 4 * 1024 * 1024;
const MODEL = 'claude-sonnet-4-6';
const CATEGORY_KEYS = new Set<string>(FIELD_VISIT_CATEGORIES.map((c) => c.key));
const SLOT_KEYS = new Set<string>(PMU_PHOTO_SLOTS.map((s) => s.key));

export interface FieldVisitUploadInput {
  fileBase64?: string;
  fileName?: string;
  capturedAt?: string;
  width?: number;
  height?: number;
}

export interface FieldVisitValidateInput {
  title?: string;
  category?: string;
  slotKey?: string | null;
  newSlot?: boolean;
  replaceExisting?: boolean;
  note?: string | null;
}

/** Réponse de l'IA, contrôlée avant d'être enregistrée. */
export function parseAnalysis(text: string) {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Réponse IA sans JSON.');
  const raw = JSON.parse(match[0]) as Record<string, unknown>;
  const title =
    typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : '';
  const category =
    typeof raw.category === 'string' && CATEGORY_KEYS.has(raw.category)
      ? raw.category
      : 'AUTRE';
  const slotKey =
    typeof raw.slotKey === 'string' && SLOT_KEYS.has(raw.slotKey)
      ? raw.slotKey
      : null;
  const confidence = Math.min(1, Math.max(0, Number(raw.confidence) || 0));
  return {
    title: title || 'Photo de visite',
    category,
    slotKey,
    confidence,
    containsPeople: raw.containsPeople === true,
    containsDocument: raw.containsDocument === true,
    note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 300) : '',
  };
}

@Injectable()
export class FieldVisitService {
  private readonly logger = new Logger(FieldVisitService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    @Optional() private readonly demoPolicy?: DemoCommunicationPolicyService,
  ) {}

  private async readableProject(projectId: string, actor: AdviserActor) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectReadWhere(actor) },
      select: {
        id: true,
        organizationId: true,
        name: true,
        documentType: true,
      },
    });
    if (!project) throw new NotFoundException('Projet introuvable');
    return project;
  }

  private async writableProject(projectId: string, actor: AdviserActor) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectAccessWhere(actor) },
      select: { id: true, organizationId: true },
    });
    if (!project)
      throw new NotFoundException('Projet introuvable ou non modifiable.');
    return project;
  }

  private view<T extends { storageKey: string }>(row: T) {
    const { storageKey: _key, ...rest } = row;
    return rest;
  }

  async list(projectId: string, actor: AdviserActor) {
    const project = await this.readableProject(projectId, actor);
    const [photos, module7] = await Promise.all([
      this.prisma.fieldVisitPhoto.findMany({
        where: {
          projectId,
          organizationId: project.organizationId,
          status: { not: 'DISCARDED' },
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.module7Data.findUnique({
        where: { projectId },
        select: { photosData: true },
      }),
    ]);
    const pmu = (module7?.photosData ?? {}) as Record<
      string,
      { base64?: string; label?: string }
    >;
    return {
      projectName: project.name,
      documentType: project.documentType,
      categories: FIELD_VISIT_CATEGORIES,
      slots: PMU_PHOTO_SLOTS.map((s) => ({
        ...s,
        filled: Boolean(pmu[s.key]?.base64),
      })),
      photos: photos.map((p) => this.view(p)),
    };
  }

  async upload(
    projectId: string,
    actor: AdviserActor,
    input: FieldVisitUploadInput,
  ) {
    const project = await this.writableProject(projectId, actor);
    if (!input.fileBase64) throw new BadRequestException('Photo requise.');
    const raw = input.fileBase64.includes(',')
      ? input.fileBase64.split(',').pop()!
      : input.fileBase64;
    const bytes = Buffer.from(raw, 'base64');
    if (!bytes.length || bytes.length > MAX_BYTES)
      throw new BadRequestException('Photo vide ou trop lourde.');
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff))
      throw new BadRequestException(
        'La photo doit être compressée en JPEG par l’application.',
      );
    const digest = createHash('sha256').update(bytes).digest('hex');
    const storageKey = `tenant-${project.organizationId}/field-visits/${projectId}/${randomUUID()}-${digest.slice(0, 16)}.jpg`;
    await this.storage.uploadPrivateImmutable(bytes, storageKey, 'image/jpeg');
    const capturedAt = input.capturedAt ? new Date(input.capturedAt) : null;
    const row = await this.prisma.fieldVisitPhoto.create({
      data: {
        organizationId: project.organizationId,
        projectId,
        storageKey,
        sha256: digest,
        mimeType: 'image/jpeg',
        sizeBytes: bytes.length,
        width: Number.isInteger(input.width) ? input.width : null,
        height: Number.isInteger(input.height) ? input.height : null,
        fileName: (input.fileName ?? '').slice(0, 160) || null,
        capturedAt:
          capturedAt && !isNaN(capturedAt.getTime()) ? capturedAt : null,
        uploadedById: actor.userId,
      },
    });
    // Analyse en arrière-plan : la prise de vue n'attend jamais l'IA.
    void this.analyze(row.id, bytes).catch(() => undefined);
    return this.view(row);
  }

  async retryAnalysis(projectId: string, photoId: string, actor: AdviserActor) {
    const project = await this.writableProject(projectId, actor);
    const row = await this.prisma.fieldVisitPhoto.findFirst({
      where: { id: photoId, projectId, organizationId: project.organizationId },
    });
    if (!row) throw new NotFoundException('Photo introuvable.');
    if (row.status === 'VALIDATED')
      throw new ConflictException('Photo déjà validée.');
    const bytes = await this.storage.downloadPrivate(row.storageKey);
    await this.prisma.fieldVisitPhoto.update({
      where: { id: row.id },
      data: { status: 'PENDING', aiError: null },
    });
    await this.analyze(row.id, bytes);
    return this.view(
      await this.prisma.fieldVisitPhoto.findUniqueOrThrow({
        where: { id: row.id },
      }),
    );
  }

  /** Demande à l'IA titre, catégorie et emplacement ; l'humain valide toujours ensuite. */
  private async analyze(photoId: string, bytes: Buffer) {
    const row = await this.prisma.fieldVisitPhoto.findUnique({
      where: { id: photoId },
    });
    if (!row) return;
    try {
      if (!process.env.ANTHROPIC_API_KEY) throw new Error('AI_NOT_CONFIGURED');
      if (this.demoPolicy) {
        const decision = await this.demoPolicy.evaluate({
          organizationId: row.organizationId,
          channel: DemoCommunicationChannel.AI_PROVIDER,
          operation: 'FIELD_VISIT_PHOTO_ANALYSIS',
          payload: { photoId, sha256: row.sha256 },
          idempotencyKey: `field-visit-analysis:${photoId}:${Date.now()}`,
        } as never);
        if (decision.disposition !== 'LIVE')
          throw new Error('EXTERNAL_AI_DISABLED_FOR_DEMO');
      } else if (process.env.NODE_ENV === 'production') {
        throw new Error('DEMO_COMMUNICATION_POLICY_REQUIRED');
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Anthropic = require('@anthropic-ai/sdk').default;
      const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 600,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: 'image/jpeg',
                  data: bytes.toString('base64'),
                },
              },
              { type: 'text', text: buildAnalysisPrompt() },
            ],
          },
        ],
      });
      const block = response.content.find(
        (b: { type: string }) => b.type === 'text',
      ) as { text?: string } | undefined;
      const result = parseAnalysis(block?.text ?? '');
      await this.prisma.fieldVisitPhoto.updateMany({
        where: { id: photoId, status: { in: ['PENDING', 'ANALYZED'] } },
        data: {
          status: 'ANALYZED',
          aiTitle: result.title,
          aiCategory: result.category,
          aiSlotKey: result.slotKey,
          aiConfidence: result.confidence,
          aiContainsPeople: result.containsPeople,
          aiContainsDocument: result.containsDocument,
          aiNote: result.note || null,
          aiModel: MODEL,
          aiAnalyzedAt: new Date(),
          aiError: null,
        },
      });
    } catch (error) {
      const code = error instanceof Error ? error.message : 'AI_ERROR';
      const message =
        code === 'EXTERNAL_AI_DISABLED_FOR_DEMO'
          ? 'Analyse IA désactivée pour l’environnement de démonstration : classez la photo vous-même.'
          : code === 'AI_NOT_CONFIGURED'
            ? 'Analyse IA non configurée : classez la photo vous-même.'
            : 'Analyse IA indisponible pour le moment : réessayez ou classez la photo vous-même.';
      if (
        !['EXTERNAL_AI_DISABLED_FOR_DEMO', 'AI_NOT_CONFIGURED'].includes(code)
      )
        this.logger.warn(
          `Analyse de photo ${photoId} en échec : ${code.slice(0, 200)}`,
        );
      await this.prisma.fieldVisitPhoto.updateMany({
        where: { id: photoId, status: 'PENDING' },
        data: {
          status: 'ANALYZED',
          aiError: message,
          aiAnalyzedAt: new Date(),
        },
      });
    }
  }

  async file(projectId: string, photoId: string, actor: AdviserActor) {
    const project = await this.readableProject(projectId, actor);
    const row = await this.prisma.fieldVisitPhoto.findFirst({
      where: { id: photoId, projectId, organizationId: project.organizationId },
    });
    if (!row) throw new NotFoundException('Photo introuvable.');
    const bytes = await this.storage.downloadPrivate(row.storageKey);
    return { bytes, mimeType: row.mimeType };
  }

  /** Le conseiller confirme ou corrige ; la photo peut aller directement dans un emplacement du PMU. */
  async validate(
    projectId: string,
    photoId: string,
    actor: AdviserActor,
    input: FieldVisitValidateInput,
  ) {
    const project = await this.writableProject(projectId, actor);
    const row = await this.prisma.fieldVisitPhoto.findFirst({
      where: { id: photoId, projectId, organizationId: project.organizationId },
    });
    if (!row) throw new NotFoundException('Photo introuvable.');
    if (row.status === 'DISCARDED')
      throw new ConflictException('Photo écartée.');
    const title = (input.title ?? '').trim().slice(0, 120);
    if (title.length < 2) throw new BadRequestException('Titre requis.');
    const category = input.category ?? '';
    if (!CATEGORY_KEYS.has(category))
      throw new BadRequestException('Catégorie invalide.');
    const slotKey = input.slotKey ? String(input.slotKey) : null;
    if (slotKey && !SLOT_KEYS.has(slotKey))
      throw new BadRequestException('Emplacement du PMU invalide.');
    const note = (input.note ?? '').trim().slice(0, 500) || null;
    const toPmu = Boolean(slotKey || input.newSlot);
    if (toPmu) {
      const type = await this.prisma.project.findUnique({
        where: { id: projectId },
        select: { documentType: true },
      });
      if (type?.documentType !== 'PMU')
        throw new BadRequestException(
          'Les emplacements photo existent seulement dans un PMU.',
        );
    }

    if (!toPmu) {
      const updated = await this.prisma.fieldVisitPhoto.update({
        where: { id: row.id },
        data: {
          status: 'VALIDATED',
          title,
          category,
          slotKey: null,
          note,
          validatedById: actor.userId,
          validatedAt: new Date(),
        },
      });
      return this.view(updated);
    }

    const bytes = await this.storage.downloadPrivate(row.storageKey);
    const pmuKey = slotKey ?? `visite_${row.id.slice(0, 8)}`;
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockEditableProject(tx, projectId, actor);
      const existing = await tx.module7Data.findUnique({
        where: { projectId },
      });
      const photosData = {
        ...((existing?.photosData ?? {}) as Record<
          string,
          { base64?: string; fileName?: string; label?: string }
        >),
      };
      if (photosData[pmuKey]?.base64 && !input.replaceExisting)
        throw new ConflictException(
          'Cet emplacement du PMU a déjà une photo : confirmez le remplacement.',
        );
      photosData[pmuKey] = {
        base64: bytes.toString('base64'),
        fileName: row.fileName ?? `${pmuKey}.jpg`,
        label: slotKey
          ? PMU_PHOTO_SLOTS.find((s) => s.key === slotKey)!.label
          : title,
      };
      if (existing) {
        await tx.module7Data.update({
          where: { projectId },
          data: { photosData: photosData as never },
        });
      } else {
        await tx.module7Data.create({
          data: {
            projectId,
            quartsData: {},
            photosData: photosData as never,
            extraData: {},
          },
        });
      }
      return tx.fieldVisitPhoto.update({
        where: { id: row.id },
        data: {
          status: 'VALIDATED',
          title,
          category,
          slotKey: pmuKey,
          note,
          validatedById: actor.userId,
          validatedAt: new Date(),
          sentToPmuAt: new Date(),
        },
      });
    });
    return this.view(updated);
  }

  async discard(projectId: string, photoId: string, actor: AdviserActor) {
    const project = await this.writableProject(projectId, actor);
    const changed = await this.prisma.fieldVisitPhoto.updateMany({
      where: {
        id: photoId,
        projectId,
        organizationId: project.organizationId,
        status: { not: 'DISCARDED' },
      },
      data: { status: 'DISCARDED' },
    });
    if (!changed.count) throw new NotFoundException('Photo introuvable.');
    return { ok: true };
  }
}
