import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { APPROVED_PLAN_CATEGORY } from '../knowledge/approved-plan-knowledge.service';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';

const PLAN_LABELS: Record<string, string> = {
  PMU: 'Plan de mesures d’urgence',
  PSI: 'Plan de sécurité incendie',
  PCA: 'Plan de continuité des activités',
  PGC: 'Plan de gestion de crise',
  PRA: 'Plan de reprise des activités',
  PUE: 'Plan d’urgence',
};

/**
 * Publication des plans approuvés par une organisation partenaire dans les
 * documents du bâtiment du client, pour chaque mandat actif.
 *
 * La copie est un plan approuvé du bâtiment du client (catégorie
 * plan_approuve, partagé) : elle remplace la version précédente du même plan
 * du même mandat, CORO Knowledge l'indexe et CORO AI la cite avec le nom du
 * partenaire. Une publication est rejouable sans doublon (requestId).
 * Un mandat révoqué ou terminé ne publie plus ; les plans déjà publiés
 * restent ceux du client.
 */
@Injectable()
export class PartnerMandatePublicationService {
  private readonly logger = new Logger(PartnerMandatePublicationService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  @Interval(120_000)
  async synchronize() {
    return PlatformMonitor.track('partner-mandates.sync', () =>
      this.synchronizeRun(),
    );
  }

  async synchronizeRun() {
    if (this.running) return;
    this.running = true;
    try {
      const links = await this.prisma.partnerMandateBuilding.findMany({
        where: { producerBuildingId: { not: null }, mandate: { status: 'ACTIVE', producerOrganizationId: { not: null } } },
        include: { mandate: true },
        take: 500,
      });
      for (const link of links) {
        const mandate = link.mandate;
        const projects = await this.prisma.project.findMany({
          where: {
            organizationId: mandate.producerOrganizationId!,
            buildingId: link.producerBuildingId!,
            isActive: true,
            exportedPdfFr: { not: null },
            ...(mandate.documentTypes.length ? { documentType: { in: mandate.documentTypes as any } } : {}),
          },
          select: { id: true, exportedPdfFr: true },
          orderBy: { updatedAt: 'desc' },
          take: 50,
        });
        for (const project of projects) {
          const requestId = this.requestId(link.id, project.id, project.exportedPdfFr!);
          const done = await this.prisma.projectFileLifecycleEvent.findFirst({
            where: { organizationId: mandate.ownerOrganizationId, requestId },
            select: { id: true },
          });
          if (done) continue;
          try {
            await this.publish(link.id, project.id);
          } catch (error) {
            this.logger.warn(
              `Publication partenaire échouée (${link.id}/${project.id}): ${error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'PUBLICATION_FAILED'}`,
            );
          }
        }
      }
      // Un seul plan en vigueur par type et par bâtiment.
      const buildings = await this.prisma.projectFile.findMany({
        where: { partnerMandateId: { not: null }, category: APPROVED_PLAN_CATEGORY, lifecycleState: 'APPROVED', buildingId: { not: null } },
        select: { organizationId: true, buildingId: true },
        distinct: ['organizationId', 'buildingId'],
        take: 500,
      });
      for (const b of buildings) {
        try {
          await this.reconcileBuildingPlans(b.organizationId, b.buildingId!);
        } catch {
          this.logger.warn(`Rapprochement des plans échoué (${b.buildingId})`);
        }
      }
    } finally {
      this.running = false;
    }
  }

  /**
   * Pour un même type de plan dans un bâtiment, le plan approuvé le plus
   * récent fait foi, qu'il vienne de l'organisation du client ou d'un
   * partenaire mandaté : les autres copies en vigueur sont remplacées
   * (SUPERSEDED), ce qui les retire de CORO AI sans les effacer.
   * Ne s'applique qu'aux types où un plan de partenaire est en jeu.
   */
  async reconcileBuildingPlans(organizationId: string, buildingId: string) {
    const files = await this.prisma.projectFile.findMany({
      where: { organizationId, buildingId, category: APPROVED_PLAN_CATEGORY, lifecycleState: 'APPROVED' },
      select: { id: true, projectId: true, partnerSourceProjectId: true, partnerMandateId: true, approvedAt: true, createdAt: true },
    });
    if (files.length < 2) return 0;
    const projectIds = [...new Set(files.map((f) => f.partnerSourceProjectId ?? f.projectId).filter((id): id is string => !!id))];
    const projects = await this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, documentType: true } });
    const typeOf = new Map(projects.map((p) => [p.id, String(p.documentType)]));
    const groups = new Map<string, typeof files>();
    for (const file of files) {
      const type = typeOf.get(file.partnerSourceProjectId ?? file.projectId ?? '');
      if (!type) continue;
      groups.set(type, [...(groups.get(type) ?? []), file]);
    }
    let superseded = 0;
    for (const [type, group] of groups) {
      if (group.length < 2 || !group.some((f) => f.partnerMandateId)) continue;
      const time = (f: (typeof group)[number]) => (f.approvedAt ?? f.createdAt).getTime();
      const current = group.reduce((a, b) => (time(b) > time(a) ? b : a));
      const now = new Date();
      for (const old of group.filter((f) => f.id !== current.id)) {
        const changed = await this.prisma.projectFile.updateMany({
          where: { id: old.id, lifecycleState: 'APPROVED' },
          data: { lifecycleState: 'SUPERSEDED', supersededAt: now, supersededEffectiveAt: now, supersededByFileId: current.id, lockVersion: { increment: 1 } },
        });
        if (changed.count !== 1) continue;
        superseded += 1;
        await this.prisma.projectFileLifecycleEvent.create({
          data: {
            projectFileId: old.id,
            organizationId,
            projectId: old.projectId,
            requestId: `plan-type-current:${current.id}:supersede:${old.id}`,
            action: 'SUPERSEDED',
            fromState: 'APPROVED',
            toState: 'SUPERSEDED',
            actorType: 'SYSTEM',
            actorId: 'SYSTEM',
            metadata: { supersededByFileId: current.id, planType: type, reason: 'NEWER_APPROVED_PLAN_SAME_TYPE' },
          },
        });
      }
    }
    return superseded;
  }

  requestId(linkId: string, projectId: string, reference: string) {
    return `partner-plan:${linkId}:${projectId}:${createHash('sha256').update(reference).digest('hex').slice(0, 24)}`;
  }

  async publish(linkId: string, projectId: string) {
    const link = await this.prisma.partnerMandateBuilding.findUnique({
      where: { id: linkId },
      include: { mandate: true },
    });
    const mandate = link?.mandate;
    if (!link?.producerBuildingId || !mandate || mandate.status !== 'ACTIVE' || !mandate.producerOrganizationId)
      throw new Error('MANDATE_NOT_ACTIVE');
    const ownerOrganizationId = mandate.ownerOrganizationId;
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId: mandate.producerOrganizationId, buildingId: link.producerBuildingId },
      select: {
        id: true,
        documentType: true,
        exportedPdfFr: true,
        projectVersions: { orderBy: { versionNumber: 'desc' }, take: 1, select: { versionNumber: true } },
      },
    });
    if (!project?.exportedPdfFr) throw new Error('PROJECT_NOT_APPROVED');
    if (mandate.documentTypes.length && !mandate.documentTypes.includes(project.documentType))
      throw new Error('DOCUMENT_TYPE_OUT_OF_MANDATE');
    const [building, producer] = await Promise.all([
      this.prisma.building.findFirst({
        where: { id: link.ownerBuildingId, organizationId: ownerOrganizationId },
        select: { id: true, name: true },
      }),
      this.prisma.organization.findUnique({
        where: { id: mandate.producerOrganizationId },
        select: { name: true, companyName: true },
      }),
    ]);
    if (!building) throw new Error('OWNER_BUILDING_MISSING');
    const producerName = producer?.companyName || producer?.name || 'Organisation partenaire';
    const reference = project.exportedPdfFr;
    const bytes = await this.storage.downloadOfficialPdfReference(reference);
    if (bytes.length < 5 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-')
      throw new Error('INVALID_APPROVED_PLAN_PDF');

    const versionNumber = project.projectVersions[0]?.versionNumber;
    const label = PLAN_LABELS[project.documentType] ?? 'Plan';
    const name = `${label} approuvé — ${building.name}${versionNumber ? ` — v${versionNumber}` : ''}.pdf`;
    const id = randomUUID();
    const storageKey = `tenant-${ownerOrganizationId}/building-files/${building.id}/${id}/plan-partenaire.pdf`;
    await this.storage.uploadPrivateImmutable(bytes, storageKey, 'application/pdf');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const requestId = this.requestId(link.id, project.id, reference);

    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${ownerOrganizationId}:partner-plan:${link.id}:${project.id}`}, 0))`;
      // Le mandat peut avoir été révoqué pendant le téléchargement.
      const still = await tx.partnerMandate.findFirst({ where: { id: mandate.id, status: 'ACTIVE' }, select: { id: true } });
      if (!still) throw new Error('MANDATE_NOT_ACTIVE');
      const already = await tx.projectFileLifecycleEvent.findFirst({
        where: { organizationId: ownerOrganizationId, requestId },
        select: { projectFileId: true },
      });
      if (already) return already.projectFileId;
      const chain = await tx.projectFile.findMany({
        where: {
          organizationId: ownerOrganizationId,
          buildingId: building.id,
          partnerMandateId: mandate.id,
          partnerSourceProjectId: project.id,
        },
        orderBy: { version: 'asc' },
      });
      const root = chain.find((file) => !file.parentId) ?? chain[0];
      const now = new Date();
      await tx.projectFile.create({
        data: {
          id,
          projectId: null,
          buildingId: building.id,
          organizationId: ownerOrganizationId,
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
          // Plan produit par la plateforme chez le partenaire, pas un dépôt externe.
          malwareScanStatus: 'CLEAN',
          malwareScannedAt: now,
          approvedAt: now,
          effectiveAt: now,
          partnerMandateId: mandate.id,
          partnerSourceProjectId: project.id,
          producedByOrganizationName: producerName,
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
            organizationId: ownerOrganizationId,
            projectId: null,
            requestId: `${requestId}:supersede:${previous.id}`,
            action: 'SUPERSEDED',
            fromState: 'APPROVED',
            toState: 'SUPERSEDED',
            actorType: 'PARTNER_ORGANIZATION',
            actorId: mandate.producerOrganizationId!,
            metadata: { supersededByFileId: id, partnerMandateId: mandate.id },
          },
        });
      }
      await tx.projectFileLifecycleEvent.create({
        data: {
          projectFileId: id,
          organizationId: ownerOrganizationId,
          projectId: null,
          requestId,
          action: 'APPROVED',
          fromState: null,
          toState: 'APPROVED',
          actorType: 'PARTNER_ORGANIZATION',
          actorId: mandate.producerOrganizationId!,
          metadata: { source: 'PARTNER_MANDATE', partnerMandateId: mandate.id, producedBy: producerName, versionNumber: versionNumber ?? null, sha256 },
        },
      });
      await tx.partnerMandateEvent.create({
        data: {
          mandateId: mandate.id,
          organizationId: mandate.producerOrganizationId,
          action: 'PUBLISHED',
          actorType: 'SYSTEM',
          actorId: 'SYSTEM',
          actorName: producerName,
          metadata: { documentName: name, documentType: project.documentType, versionNumber: versionNumber ?? null, ownerBuildingId: building.id },
        },
      });
      return id;
    });
  }
}
