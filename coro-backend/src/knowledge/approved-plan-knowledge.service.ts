import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';

/** Catégorie des copies de plan approuvé publiées pour CORO AI. */
export const APPROVED_PLAN_CATEGORY = 'plan_approuve';

const PLAN_LABELS: Record<string, string> = {
  PMU: 'Plan de mesures d’urgence',
  PSI: 'Plan de sécurité incendie',
  PCA: 'Plan de continuité des activités',
  PGC: 'Plan de gestion de crise',
  PRA: 'Plan de reprise des activités',
  PUE: 'Plan d’urgence',
};

/**
 * Publie la version française approuvée de chaque plan (PMU, PSI, PCA…) comme
 * document du bâtiment approuvé et partagé, pour que CORO AI y réponde.
 * La copie remplace la précédente (SUPERSEDED) ; l'indexation, l'exclusion du
 * registre de formation et les droits d'accès sont ceux des fichiers du
 * bâtiment.
 */
@Injectable()
export class ApprovedPlanKnowledgeService {
  private readonly logger = new Logger(ApprovedPlanKnowledgeService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  @Interval(120_000)
  async synchronize() {
    return PlatformMonitor.track('knowledge.sync', () =>
      this.synchronizeRun(),
    );
  }

  async synchronizeRun() {
    if (this.running) return;
    this.running = true;
    try {
      const projects = await this.prisma.project.findMany({
        where: { isActive: true, exportedPdfFr: { not: null } },
        select: { id: true, organizationId: true, exportedPdfFr: true },
        orderBy: { updatedAt: 'desc' },
        take: 200,
      });
      for (const project of projects) {
        const reference = project.exportedPdfFr!;
        const published = await this.prisma.projectFileLifecycleEvent.findFirst({
          where: {
            projectId: project.id,
            organizationId: project.organizationId,
            action: 'APPROVED',
            requestId: this.requestId(project.id, reference),
          },
          select: { id: true },
        });
        if (published) continue;
        try {
          await this.publish(project.id, project.organizationId, reference);
        } catch (error) {
          this.logger.warn(
            `Publication du plan approuvé échouée (${project.id}): ${error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'PUBLICATION_FAILED'}`,
          );
        }
      }
    } finally {
      this.running = false;
    }
  }

  private requestId(projectId: string, reference: string) {
    return `approved-plan:${projectId}:${createHash('sha256').update(reference).digest('hex').slice(0, 32)}`;
  }

  async publish(projectId: string, organizationId: string, reference: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId },
      select: {
        id: true,
        buildingId: true,
        documentType: true,
        building: { select: { name: true } },
        projectVersions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          select: { versionNumber: true },
        },
      },
    });
    if (!project?.buildingId) return null;
    const bytes = await this.storage.downloadOfficialPdfReference(reference);
    if (bytes.length < 5 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-')
      throw new Error('INVALID_APPROVED_PLAN_PDF');

    const versionNumber = project.projectVersions[0]?.versionNumber;
    const label = PLAN_LABELS[project.documentType] ?? 'Plan';
    const name = `${label} approuvé — ${project.building?.name ?? 'Bâtiment'}${versionNumber ? ` — v${versionNumber}` : ''}.pdf`;
    const id = randomUUID();
    const storageKey = `tenant-${organizationId}/building-files/${project.buildingId}/${id}/plan-approuve.pdf`;
    await this.storage.uploadPrivateImmutable(bytes, storageKey, 'application/pdf');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const requestId = this.requestId(project.id, reference);

    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${organizationId}:approved-plan:${project.id}`}, 0))`;
      const already = await tx.projectFileLifecycleEvent.findFirst({
        where: { projectId: project.id, organizationId, action: 'APPROVED', requestId },
        select: { projectFileId: true },
      });
      if (already) return already.projectFileId;
      const chain = await tx.projectFile.findMany({
        where: {
          organizationId,
          projectId: project.id,
          category: APPROVED_PLAN_CATEGORY,
          uploadedById: null,
          uploadedByClientId: null,
        },
        orderBy: { version: 'asc' },
      });
      const root = chain.find((file) => !file.parentId) ?? chain[0];
      const now = new Date();
      await tx.projectFile.create({
        data: {
          id,
          projectId: project.id,
          buildingId: project.buildingId,
          organizationId,
          name,
          category: APPROVED_PLAN_CATEGORY,
          size: bytes.length,
          mimeType: 'application/pdf',
          storageKey,
          url: 'private:project-file',
          version: (chain.at(-1)?.version ?? 0) + 1,
          parentId: root?.id ?? null,
          visibility: 'shared',
          status: 'valide',
          lifecycleState: 'APPROVED',
          sha256,
          // Document produit par CORO, pas un dépôt externe.
          malwareScanStatus: 'CLEAN',
          malwareScannedAt: now,
          approvedAt: now,
          effectiveAt: now,
        },
      });
      for (const previous of chain.filter((file) => file.lifecycleState === 'APPROVED')) {
        await tx.projectFile.update({
          where: { id: previous.id },
          data: {
            lifecycleState: 'SUPERSEDED',
            supersededAt: now,
            supersededEffectiveAt: now,
            supersededByFileId: id,
            lockVersion: { increment: 1 },
          },
        });
        await tx.projectFileLifecycleEvent.create({
          data: {
            projectFileId: previous.id,
            organizationId,
            projectId: project.id,
            requestId: `${requestId}:supersede:${previous.id}`,
            action: 'SUPERSEDED',
            fromState: 'APPROVED',
            toState: 'SUPERSEDED',
            actorType: 'SYSTEM',
            actorId: 'SYSTEM',
            metadata: { supersededByFileId: id },
          },
        });
      }
      await tx.projectFileLifecycleEvent.create({
        data: {
          projectFileId: id,
          organizationId,
          projectId: project.id,
          requestId,
          action: 'APPROVED',
          fromState: null,
          toState: 'APPROVED',
          actorType: 'SYSTEM',
          actorId: 'SYSTEM',
          metadata: { source: 'APPROVED_PLAN', versionNumber: versionNumber ?? null, sha256 },
        },
      });
      return id;
    });
  }
}
