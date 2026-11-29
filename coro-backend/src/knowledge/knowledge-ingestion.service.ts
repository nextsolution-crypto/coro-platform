import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  Logger,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { ProjectFilesService } from '../project-files/project-files.service';
import { PrismaService } from '../prisma/prisma.service';
import { DeterministicEmbeddingService } from './deterministic-embedding.service';
import { KnowledgeAuthorizationService } from './knowledge-authorization.service';
import { KnowledgeChunkerService } from './knowledge-chunker.service';
import { redactTrainingRegister } from './knowledge-personal-data';
import { APPROVED_PLAN_CATEGORY } from './approved-plan-knowledge.service';
import { KnowledgeConfig } from './knowledge.config';
import { KnowledgeExtractorService } from './knowledge-extractor.service';
import { KnowledgeActor } from './knowledge.types';
import {
  LOCAL_EMBEDDING_MODEL,
  SemanticEmbeddingService,
} from './semantic-embedding.service';

/**
 * Code d'erreur stockable sans contenu : code métier en majuscules, sinon code
 * Prisma (DB_P2002…) ou nom de l'erreur, pour diagnostiquer sans les journaux.
 */
export function ingestionErrorCode(error: unknown): string {
  if (error instanceof Error && /^[A-Z][A-Z_]{2,100}$/.test(error.message)) return error.message;
  const prismaCode = (error as { code?: unknown } | null)?.code;
  if (typeof prismaCode === 'string' && /^P\d{4}$/.test(prismaCode)) return `DB_${prismaCode}`;
  const name = error instanceof Error ? error.name.replace(/[^A-Za-z]/g, '') : '';
  return name && name !== 'Error'
    ? `EXTRACTION_FAILED_${name.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase()}`.slice(0, 100)
    : 'EXTRACTION_FAILED';
}

@Injectable()
export class KnowledgeIngestionService {
  private readonly logger = new Logger(KnowledgeIngestionService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: ProjectFilesService,
    private readonly authorization: KnowledgeAuthorizationService,
    private readonly extractor: KnowledgeExtractorService,
    private readonly chunker: KnowledgeChunkerService,
    private readonly embeddings: DeterministicEmbeddingService,
    private readonly config: KnowledgeConfig,
    @Optional() private readonly semantic?: SemanticEmbeddingService,
  ) {}

  /** Vecteurs calculés hors transaction (appels Titan possibles). */
  private async embedChunks(texts: string[]) {
    const results: Array<{ model: string; vector: number[] }> = [];
    for (let start = 0; start < texts.length; start += 4) {
      results.push(
        ...(await Promise.all(
          texts.slice(start, start + 4).map(async (text) =>
            this.semantic
              ? this.semantic.embedDocument(text)
              : {
                  model: LOCAL_EMBEDDING_MODEL,
                  vector: this.embeddings.validate(this.embeddings.embed(text)),
                },
          ),
        )),
      );
    }
    return results;
  }

  async index(actor: KnowledgeActor, projectFileId: string) {
    return this.indexCanonical(projectFileId, actor);
  }

  async indexCanonical(projectFileId: string, actor?: KnowledgeActor) {
    const now = new Date();
    const file = await this.prisma.projectFile.findFirst({
      where: {
        id: projectFileId,
        ...(actor ? { organizationId: actor.organizationId } : {}),
        lifecycleState: 'APPROVED',
        sha256: { not: null },
        OR: [{ effectiveAt: null }, { effectiveAt: { lte: now } }],
        AND: [
          // Jamais un fichier encore en quarantaine antivirus.
          { OR: [{ malwareScanStatus: null }, { malwareScanStatus: 'CLEAN' }] },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          {
            OR: [
              { supersededEffectiveAt: null },
              { supersededEffectiveAt: { gt: now } },
            ],
          },
        ],
      },
      include: { project: { select: { buildingId: true } } },
    });
    if (!file) throw new NotFoundException('Version ProjectFile non admissible.');
    if (actor) {
      if (file.projectId) await this.authorization.assertInternalProject(actor, file.projectId);
      else { const scope = await this.authorization.scope(actor);
        if (actor.type !== 'INTERNAL_USER' || (scope.buildingIds && !scope.buildingIds.includes(file.buildingId!)))
          throw new NotFoundException('Document non autorisé');
      }
    }
    const idempotencyKey = createHash('sha256')
      .update(`${file.id}:${file.sha256}:${this.config.pipelineVersion}`)
      .digest('hex');
    const existing = await this.prisma.projectFileKnowledgeIngestion.findUnique({
      where: { idempotencyKey },
      include: { chunks: true },
    });
    if (existing?.status === 'READY') return existing;
    if (existing?.status === 'PROCESSING')
      throw new ConflictException('Indexation deja en cours.');

    let ingestion: { id: string };
    if (existing) {
      const claim = await this.prisma.projectFileKnowledgeIngestion.updateMany({
        where: { id: existing.id, status: existing.status, updatedAt: existing.updatedAt },
        data: { status: 'PROCESSING', attemptCount: { increment: 1 }, lastErrorCode: null },
      });
      if (claim.count !== 1) throw new ConflictException('Indexation deja en cours.');
      ingestion = existing;
    } else {
      try {
        ingestion = await this.prisma.projectFileKnowledgeIngestion.create({
          data: {
            organizationId: file.organizationId,
            projectFileId: file.id,
            projectId: file.projectId,
            buildingId: file.buildingId ?? file.project!.buildingId,
            sourceVersion: file.version,
            sourceSha256: file.sha256!,
            sourceLifecycle: file.lifecycleState!,
            sourceEffectiveAt: file.effectiveAt,
            sourceExpiresAt: file.expiresAt,
            sourceVisibility: file.visibility,
            status: 'PROCESSING',
            extractorName: file.mimeType === 'application/pdf' ? 'pdfjs-dist' : file.mimeType.includes('openxmlformats') ? 'office-local' : file.mimeType.startsWith('image/') ? 'tesseract-local' : 'utf8',
            extractorVersion: file.mimeType === 'application/pdf' ? '6.3.289' : 'local-v1',
            pipelineVersion: this.config.pipelineVersion,
            idempotencyKey,
            attemptCount: 1,
          },
        });
      } catch (error) {
        if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Indexation deja en cours.');
        throw error;
      }
    }
    try {
      const downloaded = await this.files.downloadPrivateFile(
        file.id,
        file.organizationId,
      );
      const digest = createHash('sha256').update(downloaded.buffer).digest('hex');
      if (digest !== file.sha256) throw new Error('SOURCE_INTEGRITY_MISMATCH');
      // Le registre de formation (noms, résultats) n'entre jamais dans l'index.
      const generatedByCoro =
        file.category === APPROVED_PLAN_CATEGORY && !file.uploadedById && !file.uploadedByClientId;
      const pages = redactTrainingRegister(
        await this.extractor.extract(downloaded.buffer, file.mimeType, { nativeOnly: generatedByCoro }),
      );
      const chunks = this.chunker.chunks(pages);
      if (!chunks.length) throw new Error('NO_EXTRACTABLE_CONTENT');
      const vectors = await this.embedChunks(chunks.map((chunk) => chunk.text));
      const rootId = file.parentId ?? file.id;
      const chain = await this.prisma.projectFile.findMany({
        where: {
          organizationId: file.organizationId,
          OR: [{ id: rootId }, { parentId: rootId }],
        },
        select: { id: true },
      });
      await this.prisma.$transaction(async (tx) => {
        const current = await tx.projectFile.findFirst({
          where: { id: file.id, organizationId: file.organizationId, sha256: digest,
            lifecycleState: 'APPROVED',
            OR: [{ effectiveAt: null }, { effectiveAt: { lte: new Date() } }],
            AND: [ { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
              { OR: [{ supersededEffectiveAt: null }, { supersededEffectiveAt: { gt: new Date() } }] } ] },
          select: { id: true },
        });
        if (!current) throw new Error('SOURCE_NO_LONGER_ADMISSIBLE');
        await tx.projectFileKnowledgeIngestion.updateMany({
          where: {
            projectFileId: { in: chain.map((item) => item.id) },
            id: { not: ingestion.id },
            status: { in: ['READY', 'QUEUED', 'FAILED'] },
          },
          data: { status: 'STALE', staleAt: now },
        });
        await tx.projectFileKnowledgeChunk.deleteMany({
          where: { ingestionId: ingestion.id },
        });
        for (const [index, chunk] of chunks.entries()) {
          const citationId = randomUUID();
          const { vector: embedding, model: embeddingModel } = vectors[index];
          await tx.projectFileKnowledgeChunk.create({
            data: {
              ...chunk,
              embedding,
              embeddingModel,
              organizationId: file.organizationId,
              ingestionId: ingestion.id,
              citations: {
                create: {
                  id: citationId,
                  organizationId: file.organizationId,
                  projectFileId: file.id,
                  ingestionId: ingestion.id,
                  sourceSha256: file.sha256!,
                  pageStart: chunk.pageStart,
                  pageEnd: chunk.pageEnd,
                  sectionPath: chunk.sectionPath,
                  contentHash: chunk.contentHash,
                },
              },
            },
          });
        }
        await tx.projectFileKnowledgeIngestion.update({
          where: { id: ingestion.id },
          data: { status: 'READY', indexedAt: new Date(), lastErrorCode: null,
            extractionMethod: pages.some(p => p.extractionMethod === 'LOCAL_OCR') ? 'LOCAL_OCR' : 'NATIVE_TEXT',
            extractorName: pages.some(p => p.extractionMethod === 'LOCAL_OCR') ? 'pdfjs-dist+tesseract-local' : file.mimeType === 'application/pdf' ? 'pdfjs-dist' : file.mimeType.includes('openxmlformats') ? 'office-local' : 'utf8',
            extractorVersion: pages.some(p => p.extractionMethod === 'LOCAL_OCR') ? '6.3.289;local-ocr-v1' : file.mimeType === 'application/pdf' ? '6.3.289' : '1' },
        });
        // Un plan complet compte des centaines d'extraits : le délai par défaut
        // de 5 s d'une transaction interactive faisait échouer l'indexation.
      }, { maxWait: 10_000, timeout: 180_000 });
      return this.prisma.projectFileKnowledgeIngestion.findUnique({
        where: { id: ingestion.id },
        include: { chunks: { orderBy: { ordinal: 'asc' } } },
      });
    } catch (error) {
      const code = ingestionErrorCode(error);
      this.logger.warn(`Indexation ${file.id} échouée : ${code}`);
      await this.prisma.projectFileKnowledgeIngestion.update({
        where: { id: ingestion.id },
        data: { status: 'FAILED', lastErrorCode: code },
      });
      throw error;
    }
  }

  async reconcile(projectFileId: string) {
    const file = await this.prisma.projectFile.findUnique({
      where: { id: projectFileId },
      select: {
        lifecycleState: true,
        effectiveAt: true,
        expiresAt: true,
        supersededEffectiveAt: true,
      },
    });
    if (!file) return;
    const now = new Date();
    const eligible =
      file.lifecycleState === 'APPROVED' &&
      (!file.effectiveAt || file.effectiveAt <= now) &&
      (!file.expiresAt || file.expiresAt > now) &&
      (!file.supersededEffectiveAt || file.supersededEffectiveAt > now);
    if (eligible) return;
    await this.prisma.projectFileKnowledgeIngestion.updateMany({
      where: { projectFileId, status: 'READY' },
      data: {
        status: file.lifecycleState === 'REVOKED' ? 'REVOKED' : 'STALE',
        staleAt: now,
      },
    });
  }
}
