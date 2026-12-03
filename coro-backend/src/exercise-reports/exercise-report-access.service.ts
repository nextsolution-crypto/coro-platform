import { Injectable, NotFoundException } from '@nestjs/common';
import { PlatformPermission, Prisma } from '@prisma/client';
import { PlatformAuthorityService } from '../auth/platform-authority.service';
import { AdviserActor, projectAccessWhere, projectReadWhere } from '../auth/project-access';
import { PrismaService } from '../prisma/prisma.service';

export interface ExerciseReportResourceScope {
  id: string;
  organizationId: string;
  projectId: string;
  buildingId: string;
  authorization: 'CUSTOMER_PROJECT_SCOPE' | 'PLATFORM_AUTHORITY';
}

@Injectable()
export class ExerciseReportAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authority: PlatformAuthorityService,
  ) {}

  /** Lecture (consultation, aperçu, suivi) : comme les plans, tout collègue de l'organisation
   * qui voit le projet peut lire le rapport — nécessaire pour le réviser. */
  readReport(id: string, actor: AdviserActor, permission: PlatformPermission) {
    return this.report(id, actor, permission, 'read');
  }

  async report(
    id: string,
    actor: AdviserActor,
    permission: PlatformPermission,
    mode: 'read' | 'write' = 'write',
  ): Promise<ExerciseReportResourceScope> {
    const canonical = await this.prisma.exerciseReport.findUnique({
      where: { id },
      select: {
        id: true,
        organizationId: true,
        projectId: true,
        buildingId: true,
        project: {
          select: { organizationId: true, buildingId: true, isActive: true },
        },
        building: { select: { organizationId: true, isActive: true } },
      },
    });
    if (
      !canonical ||
      !canonical.project.isActive ||
      !canonical.building.isActive ||
      canonical.project.organizationId !== canonical.organizationId ||
      canonical.building.organizationId !== canonical.organizationId ||
      canonical.project.buildingId !== canonical.buildingId
    ) {
      throw this.notFound();
    }
    if (actor.organizationId === canonical.organizationId) {
      const accessible = await this.prisma.exerciseReport.count({
        where: { id, project: { is: mode === 'read' ? projectReadWhere(actor) : projectAccessWhere(actor) } },
      });
      if (accessible !== 1) throw this.notFound();
      return { ...this.scope(canonical), authorization: 'CUSTOMER_PROJECT_SCOPE' };
    }
    try {
      await this.authority.requirePermission(
        actor,
        permission,
        canonical.organizationId,
      );
    } catch {
      throw this.notFound();
    }
    return { ...this.scope(canonical), authorization: 'PLATFORM_AUTHORITY' };
  }

  /** Cycle de vie et exports : les conseillers de l'organisation du rapport y accèdent
   * par leur projet (lecture) ; les autres identités passent par l'autorité de plateforme,
   * évaluée sur l'organisation canonique du rapport. */
  async governedReport(
    id: string,
    actor: AdviserActor,
    permission: PlatformPermission,
  ): Promise<ExerciseReportResourceScope> {
    const canonical = await this.prisma.exerciseReport.findUnique({
      where: { id },
      select: {
        id: true,
        organizationId: true,
        projectId: true,
        buildingId: true,
        project: { select: { organizationId: true, buildingId: true, isActive: true } },
        building: { select: { organizationId: true, isActive: true } },
      },
    });
    if (
      !canonical ||
      !canonical.project.isActive ||
      !canonical.building.isActive ||
      canonical.project.organizationId !== canonical.organizationId ||
      canonical.building.organizationId !== canonical.organizationId ||
      canonical.project.buildingId !== canonical.buildingId
    ) throw this.notFound();
    // Circuit des documents de conformité (comme les plans) : le conseiller produit,
    // un collègue de la même organisation révise, approuve ou renvoie en correction.
    // La règle « le producteur ne s'approuve pas » est appliquée par la gouvernance.
    if (actor.organizationId === canonical.organizationId) {
      const readable = await this.prisma.exerciseReport.count({
        where: { id, project: { is: projectReadWhere(actor) } },
      });
      if (readable !== 1) throw this.notFound();
      return { ...this.scope(canonical), authorization: 'CUSTOMER_PROJECT_SCOPE' };
    }
    try {
      await this.authority.requirePermission(actor, permission, canonical.organizationId);
    } catch {
      throw this.notFound();
    }
    return { ...this.scope(canonical), authorization: 'PLATFORM_AUTHORITY' };
  }

  async activity(
    id: string,
    actor: AdviserActor,
    permission: PlatformPermission,
  ): Promise<ExerciseReportResourceScope> {
    const canonical = await this.prisma.projectActivity.findUnique({
      where: { id },
      select: {
        id: true,
        organizationId: true,
        projectId: true,
        project: {
          select: { organizationId: true, buildingId: true, isActive: true },
        },
      },
    });
    if (
      !canonical ||
      !canonical.project.isActive ||
      canonical.project.organizationId !== canonical.organizationId
    ) {
      throw this.notFound();
    }
    if (actor.organizationId === canonical.organizationId) {
      const accessible = await this.prisma.projectActivity.count({
        where: { id, project: { is: projectAccessWhere(actor) } },
      });
      if (accessible !== 1) throw this.notFound();
      return {
        id,
        organizationId: canonical.organizationId,
        projectId: canonical.projectId,
        buildingId: canonical.project.buildingId,
        authorization: 'CUSTOMER_PROJECT_SCOPE',
      };
    }
    try {
      await this.authority.requirePermission(
        actor,
        permission,
        canonical.organizationId,
      );
    } catch {
      throw this.notFound();
    }
    return {
      id,
      organizationId: canonical.organizationId,
      projectId: canonical.projectId,
      buildingId: canonical.project.buildingId,
      authorization: 'PLATFORM_AUTHORITY',
    };
  }

  private scope(resource: {
    id: string;
    organizationId: string;
    projectId: string;
    buildingId: string;
  }) {
    return {
      id: resource.id,
      organizationId: resource.organizationId,
      projectId: resource.projectId,
      buildingId: resource.buildingId,
    };
  }

  private notFound() {
    return new NotFoundException('Rapport exercice introuvable');
  }
}
