import { knowledgePhrases, knowledgeTerms, phraseScore } from './knowledge-terms';
import { Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { projectAccessWhere } from '../auth/project-access';
import { DeterministicEmbeddingService } from './deterministic-embedding.service';
import { KnowledgeActor, KnowledgeSearchHit } from './knowledge.types';

@Injectable()
export class LibraryKnowledgeRetrievalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: DeterministicEmbeddingService,
  ) {}

  async search(
    actor: KnowledgeActor,
    question: string,
    projectId?: string,
  ): Promise<KnowledgeSearchHit[]> {
    if (projectId) await this.assertProject(actor, projectId);
    type EffectiveSource = {
      content: unknown;
      updatedAt: Date;
      isActive: boolean;
    };
    type EffectiveOverride = EffectiveSource & {
      procedureId: string;
      projectId: string | null;
    };
    const [defaults, rawOrganizationOverrides, rawProjectOverrides] =
      await Promise.all([
        this.prisma.procedureDefault.findMany({
          where: { isActive: true },
          orderBy: { code: 'asc' },
        }),
        this.prisma.procedureOverride.findMany({
          where: { organizationId: actor.organizationId, projectId: null },
        }),
        projectId
          ? this.prisma.procedureOverride.findMany({
              where: { organizationId: actor.organizationId, projectId },
            })
          : Promise.resolve([]),
      ]);
    const organizationOverrides =
      rawOrganizationOverrides as EffectiveOverride[];
    const projectOverrides = rawProjectOverrides as EffectiveOverride[];
    const organization = new Map<string, EffectiveSource>(
      organizationOverrides.map((row): [string, EffectiveSource] => [
        row.procedureId,
        row,
      ]),
    );
    const project = new Map<string, EffectiveSource>(
      projectOverrides.map((row): [string, EffectiveSource] => [
        row.procedureId,
        row,
      ]),
    );
    const queryPhrases = knowledgePhrases(question);
    const queryTerms = this.terms(question),
      queryVector = this.embeddings.embed(question);
    return defaults
      .flatMap((source) => {
        const selected =
          project.get(source.id) ?? organization.get(source.id) ?? source;
        if (!selected.isActive) return [];
        const scope: 'GLOBAL' | 'ORGANIZATION' | 'PROJECT' = project.has(
          source.id,
        )
          ? 'PROJECT'
          : organization.has(source.id)
            ? 'ORGANIZATION'
            : 'GLOBAL';
        const text = this.text(selected.content);
        // Classement sur le texte français lisible (titre, rôles, étapes) et
        // non sur le contenu brut, dont les clés (« code », « id ») et la
        // version anglaise faisaient remonter toutes les procédures.
        const readable = this.readable(selected.content, text);
        const terms = this.terms(readable),
          vector = this.embeddings.embed(readable);
        const lexical = queryTerms.size
          ? [...queryTerms].filter((term) => terms.has(term)).length /
            queryTerms.size
          : 0;
        const semantic = vector.reduce(
          (sum, value, index) => sum + value * queryVector[index],
          0,
        );
        // Procédure générique de la bibliothèque : après les documents du
        // client à pertinence égale.
        const score =
          (lexical * 0.65 + Math.max(0, semantic) * 0.35 + phraseScore(queryPhrases, readable) * 0.15) * 0.8;
        if (score <= 0) return [];
        const fingerprint = createHash('sha256').update(text).digest('hex');
        const reference = `procedure:${source.id}:${scope}:${scope === 'PROJECT' ? projectId : scope === 'ORGANIZATION' ? actor.organizationId : 'global'}`;
        const version = `${selected.updatedAt.toISOString()}:${fingerprint}`;
        const citationId = `library:${createHash('sha256').update(`${reference}:${version}`).digest('hex')}`;
        return [
          {
            sourceType: 'LIBRARY_PROCEDURE' as const,
            sourceReference: reference,
            sourceVersion: version,
            sourceFingerprint: fingerprint,
            sourceScope: scope,
            href: `/knowledge/library-sources/${source.id}${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`,
            chunkId: citationId,
            citationId,
            documentName: this.title(source.code, selected.content),
            buildingId: '',
            pageStart: 1,
            pageEnd: 1,
            sectionPath: scope,
            text: readable,
            score,
          },
        ];
      })
      .sort(
        (left, right) =>
          right.score - left.score ||
          left.citationId.localeCompare(right.citationId),
      );
  }

  async source(actor: KnowledgeActor, procedureId: string, projectId?: string) {
    if (projectId) await this.assertProject(actor, projectId);
    const source = await this.prisma.procedureDefault.findFirst({
      where: { id: procedureId, isActive: true },
    });
    if (!source) throw new NotFoundException('Source introuvable');
    const overrides = await this.prisma.procedureOverride.findMany({
      where: {
        procedureId,
        organizationId: actor.organizationId,
        OR: [{ projectId: null }, ...(projectId ? [{ projectId }] : [])],
      },
    });
    const project = projectId
      ? overrides.find((item) => item.projectId === projectId)
      : undefined;
    const organization = overrides.find((item) => item.projectId === null);
    const selected = project ?? organization ?? source;
    if (!selected.isActive) throw new NotFoundException('Source introuvable');
    const scope: 'GLOBAL' | 'ORGANIZATION' | 'PROJECT' = project
      ? 'PROJECT'
      : organization
        ? 'ORGANIZATION'
        : 'GLOBAL';
    const text = this.text(selected.content),
      fingerprint = createHash('sha256').update(text).digest('hex');
    return {
      id: source.id,
      code: source.code,
      content: selected.content,
      scope,
      version: `${selected.updatedAt.toISOString()}:${fingerprint}`,
      fingerprint,
    };
  }

  private async assertProject(actor: KnowledgeActor, projectId: string) {
    if (
      actor.type === 'CLIENT_USER' &&
      actor.role === 'CLIENT_MANAGER' &&
      !actor.clientId
    )
      throw new NotFoundException('Projet introuvable');
    const where =
      actor.type === 'INTERNAL_USER'
        ? {
            id: projectId,
            ...projectAccessWhere({
              userId: actor.id,
              organizationId: actor.organizationId,
              role: actor.role,
            }),
          }
        : {
            id: projectId,
            organizationId: actor.organizationId,
            clientId: actor.clientId ?? '__CLIENT_SCOPE_REQUIRED__',
            ...(actor.role === 'CLIENT_MANAGER'
              ? { buildingId: { in: actor.buildingIds } }
              : {}),
          };
    if (!(await this.prisma.project.findFirst({ where, select: { id: true } })))
      throw new NotFoundException('Projet introuvable');
  }
  private title(code: string, content: unknown) {
    const titleFR = (content as { titleFR?: unknown } | null)?.titleFR;
    return typeof titleFR === 'string' && titleFR.trim()
      ? `Procédure ${code} — ${titleFR.trim()}`
      : `Procédure ${code}`;
  }

  /**
   * Texte lisible en français (titre, rôles et étapes) pour l'affichage et la
   * réponse ; la version et l'empreinte restent calculées sur le contenu brut.
   */
  private readable(value: unknown, fallback: string) {
    const parts: string[] = [];
    const walk = (node: unknown) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== 'object') return;
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        if (typeof child === 'string' && /FR$/.test(key) && child.trim())
          parts.push(child.replace(/\*\*/g, '').trim());
        else walk(child);
      }
    };
    walk(value);
    if (!parts.length) return fallback;
    return parts
      .map((part) => (/[.!?:]$/.test(part) ? part : `${part}.`))
      .join(' ');
  }

  private text(value: unknown) {
    return JSON.stringify(value)
      .replace(/[{}",:]/g, ' ')
      .replaceAll('[', ' ')
      .replaceAll(']', ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  private terms(value: string) {
    return knowledgeTerms(value);
  }
}
