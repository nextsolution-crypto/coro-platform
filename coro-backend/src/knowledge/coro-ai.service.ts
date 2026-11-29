import { emergencyReply, isLiveEmergency } from '../common/emergency-guard';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { UserManualService } from '../user-manual/user-manual.service';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { KnowledgeGroundingService } from './knowledge-grounding.service';
import { KnowledgeAuthorizationService } from './knowledge-authorization.service';
import { KnowledgeRetrievalService } from './knowledge-retrieval.service';
import { KnowledgeActor } from './knowledge.types';
import { CorrectiveActionsService } from '../occupancy/corrective-actions.service';
import { projectAccessWhere } from '../auth/project-access';
import { CoroAiProviderGateway } from './coro-ai-provider.gateway';

type OperationalContext =
  | 'INCIDENT'
  | 'SENTINELLE'
  | 'NETWORK'
  | 'EXERCISE_REPORT'
  | 'CORRECTIVE_ACTION';

@Injectable()
export class CoroAiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly retrieval: KnowledgeRetrievalService,
    private readonly grounding: KnowledgeGroundingService,
    private readonly providerGateway: CoroAiProviderGateway,
    private readonly authorization: KnowledgeAuthorizationService,
    @Optional() private readonly manual?: UserManualService,
  ) {}

  /** Articles du manuel utiles quand la question porte sur le logiciel. */
  private manualSuggestions(actor: KnowledgeActor, question: string) {
    if (!this.manual) return [];
    try {
      return this.manual
        .retrieve(actor.type === 'CLIENT_USER' ? 'CLIENT' : 'INTERNAL', question, 3)
        .filter((r) => r.score >= 0.34)
        .map(({ article }) => ({ id: article.id, title: article.title, href: article.href }));
    } catch {
      return [];
    }
  }

  async ask(
    actor: KnowledgeActor,
    input: {
      question: string;
      buildingId?: string;
      projectId?: string;
      operationalContext?: OperationalContext;
      operationalResourceId?: string;
      correlationId?: string;
    },
  ) {
    const correlationId = input.correlationId?.trim() || randomUUID();
    if (isLiveEmergency(input.question)) {
      return {
        interactionId: null,
        correlationId,
        status: 'ANSWERED',
        provider: 'EMERGENCY_GUARD',
        answer: emergencyReply(),
        uncertainty: null,
        missingInformation: [],
        conflicts: [],
        citations: [],
      };
    }
    if (input.operationalContext && !input.operationalResourceId)
      throw new BadRequestException('Ressource opérationnelle requise.');
    const contextBuildingId = input.operationalContext
      ? await this.assertOperationalContext(
          actor,
          input.operationalContext,
          input.operationalResourceId!,
        )
      : undefined;
    if (
      input.buildingId &&
      contextBuildingId &&
      input.buildingId !== contextBuildingId
    )
      throw new NotFoundException('Contexte non disponible.');
    const buildingId = contextBuildingId ?? input.buildingId;
    const hits = await this.retrieval.search(
      actor,
      input.question,
      buildingId,
      8,
      input.projectId,
    );
    let grounded;
    let provider: string = this.providerGateway.providerName();
    try {
      const result = await this.providerGateway.answer(input.question, hits);
      grounded = result.grounded;
      provider = result.provider;
    } catch {
      const failed = await this.prisma.coroKnowledgeInteraction.create({
        data: {
          organizationId: actor.organizationId,
          actorType: actor.type,
          actorId: actor.id,
          buildingId,
          operationalContext: input.operationalContext,
          operationalResourceId: input.operationalResourceId,
          status: 'PROVIDER_FAILURE',
          questionFingerprint: this.retrieval.questionFingerprint(
            input.question,
          ),
          sourceCount: hits.length,
          usedSourceCount: 0,
          uncertainty:
            'Le fournisseur de réponses est temporairement indisponible.',
          correlationId,
          completedAt: new Date(),
        },
      });
      return {
        interactionId: failed.id,
        correlationId,
        status: 'PROVIDER_FAILURE',
        provider,
        answer: null,
        uncertainty:
          'Le fournisseur de réponses est temporairement indisponible.',
        missingInformation: [],
        conflicts: [],
        citations: [],
        manualSuggestions: this.manualSuggestions(actor, input.question),
      };
    }
    const suspicious = this.grounding.suspicious(input.question);
    const status = suspicious
      ? 'BLOCKED'
      : grounded.answer
        ? 'ANSWERED'
        : 'INSUFFICIENT_EVIDENCE';
    const interaction = await this.prisma.coroKnowledgeInteraction.create({
      data: {
        organizationId: actor.organizationId,
        actorType: actor.type,
        actorId: actor.id,
        buildingId,
        operationalContext: input.operationalContext,
        operationalResourceId: input.operationalResourceId,
        status,
        questionFingerprint: this.retrieval.questionFingerprint(input.question),
        answerFingerprint: grounded.answer
          ? createHash('sha256').update(grounded.answer).digest('hex')
          : null,
        sourceCount: hits.length,
        usedSourceCount: grounded.usedCitationIds.length,
        uncertainty: grounded.uncertainty,
        suspiciousContent: suspicious,
        correlationId,
        completedAt: new Date(),
        sources: {
          create: hits.map((hit, index) => ({
            sourceType: hit.sourceType ?? 'PROJECT_FILE',
            sourceReference:
              hit.sourceReference ?? `project-file-citation:${hit.citationId}`,
            sourceVersion: hit.sourceVersion ?? String(hit.projectFileVersion),
            sourceFingerprint: hit.sourceFingerprint ?? hit.sourceSha256!,
            citationId:
              hit.sourceType === 'LIBRARY_PROCEDURE'
                ? undefined
                : hit.citationId,
            chunkId:
              hit.sourceType === 'LIBRARY_PROCEDURE' ? undefined : hit.chunkId,
            retrievalRank: index + 1,
            retrievalScore: hit.score,
            usedInAnswer: grounded.usedCitationIds.includes(hit.citationId),
          })),
        },
      },
    });
    return {
      interactionId: interaction.id,
      correlationId,
      status,
      provider,
      answer: grounded.answer,
      uncertainty: grounded.uncertainty,
      missingInformation: grounded.missingInformation,
      conflicts: grounded.conflicts,
      citations: hits
        .filter((hit) => grounded.usedCitationIds.includes(hit.citationId))
        .map((hit) => ({
          citationId: hit.citationId,
          sourceType: hit.sourceType ?? 'PROJECT_FILE',
          scope: hit.sourceScope,
          projectFileId: hit.projectFileId,
          version: hit.projectFileVersion,
          name: hit.documentName,
          clientApproved: hit.clientApproved === true,
          ...(hit.producedBy ? { producedBy: hit.producedBy } : {}),
          pageStart: hit.pageStart,
          pageEnd: hit.pageEnd,
          sectionPath: hit.sectionPath,
          sha256: hit.sourceFingerprint ?? hit.sourceSha256,
          href: hit.href ?? `/knowledge/sources/${hit.projectFileId}`,
        })),
      // Avertissement affiché : la réponse s'appuie sur un document fourni
      // par l'organisation cliente, non revu par CORO.
      clientProvidedSources: hits.some(
        (hit) => hit.clientApproved === true && grounded.usedCitationIds.includes(hit.citationId),
      ),
      manualSuggestions:
        status === 'ANSWERED' ? [] : this.manualSuggestions(actor, input.question),
    };
  }

  private async assertOperationalContext(
    actor: KnowledgeActor,
    context: OperationalContext,
    resourceId: string,
  ) {
    const scope = await this.authorization.scope(actor);
    let resource: { buildingId: string | null } | null = null;
    if (context === 'INCIDENT')
      resource = await this.prisma.incidentEvent.findFirst({
        where: { id: resourceId, organizationId: actor.organizationId },
        select: { buildingId: true },
      });
    else if (context === 'SENTINELLE')
      resource = await this.prisma.evacuationEvent.findFirst({
        where: { id: resourceId, organizationId: actor.organizationId },
        select: { buildingId: true },
      });
    else if (context === 'EXERCISE_REPORT')
      resource = await this.prisma.exerciseReport.findFirst({
        where: {
          id: resourceId,
          organizationId: actor.organizationId,
          project: {
            is: {
              isActive: true,
              ...(actor.type === 'INTERNAL_USER'
                ? projectAccessWhere({
                    userId: actor.id,
                    organizationId: actor.organizationId,
                    role: actor.role,
                  })
                : { organizationId: actor.organizationId }),
            },
          },
          building: {
            is: { isActive: true, organizationId: actor.organizationId },
          },
          ...(actor.type === 'CLIENT_USER'
            ? { status: 'PUBLISHED' as const }
            : {}),
        },
        select: { buildingId: true },
      });
    else if (context === 'CORRECTIVE_ACTION') {
      const client =
        actor.type === 'CLIENT_USER'
          ? await this.prisma.clientUser.findFirst({
              where: {
                id: actor.id,
                organizationId: actor.organizationId,
                isActive: true,
              },
              select: { clientId: true, role: true, buildingIds: true },
            })
          : null;
      if (actor.type === 'CLIENT_USER' && !client)
        throw new NotFoundException('Contexte non disponible.');
      // Reuse the canonical read authorization, including RESTRICTED/ADVISOR visibility.
      const action = await new CorrectiveActionsService(
        this.prisma,
      ).findAccessibleAction(resourceId, {
        organizationId: actor.organizationId,
        role: client?.role ?? actor.role,
        ...(client
          ? {
              sub: actor.id,
              clientId: client.clientId,
              buildingIds: client.buildingIds,
            }
          : {}),
      });
      resource = { buildingId: action.buildingId };
    } else if (context === 'NETWORK')
      resource = await this.prisma.building
        .findFirst({
          where: { id: resourceId, organizationId: actor.organizationId },
          select: { id: true },
        })
        .then((value) => (value ? { buildingId: value.id } : null));
    if (!resource?.buildingId)
      throw new NotFoundException('Contexte non disponible.');
    if (scope.buildingIds && !scope.buildingIds.includes(resource.buildingId))
      throw new NotFoundException('Contexte non disponible.');
    return resource.buildingId;
  }
}
