import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdviserActor,
  projectAccessWhere,
  projectReadWhere,
} from '../auth/project-access';
import {
  buildEvolution,
  buildYear,
  RawActivity,
  RawBuilding,
  RawProject,
  RawReport,
} from './preparedness.compute';
import { findingCategoryLabel, isFindingCategory, isTechnicalCategory } from './finding-categories';

/** Utilisateur du portail client, tel que fourni par ClientJwtGuard. */
export interface PortalActor {
  sub: string;
  clientId: string;
  organizationId: string;
  role: string;
  buildingIds?: string[];
}

interface Scope {
  organizationId: string;
  clientId: string;
  /** null : tous les bâtiments du client. */
  buildingIds: string[] | null;
  /** Restriction supplémentaire des projets (visibilité d'un conseiller). */
  projectWhere: Prisma.ProjectWhereInput;
  /** Portail : seulement ce qui est publié et visible du client. */
  portal: boolean;
}

const OPEN_ACTION_STATUSES = ['PLANNED', 'IN_PROGRESS'];

@Injectable()
export class PreparednessService {
  constructor(private prisma: PrismaService) {}

  // ── Portées ────────────────────────────────────────────────────────────

  portalScope(user: PortalActor): Scope {
    return {
      organizationId: user.organizationId,
      clientId: user.clientId,
      buildingIds: user.role === 'CLIENT_MANAGER' ? (user.buildingIds ?? []) : null,
      projectWhere: {},
      portal: true,
    };
  }

  private async adviserScope(actor: AdviserActor, clientId: string): Promise<Scope> {
    const client = await this.prisma.client.findFirst({
      where: { id: clientId, organizationId: actor.organizationId },
      select: { id: true },
    });
    if (!client) throw new NotFoundException('Client introuvable');
    return {
      organizationId: actor.organizationId,
      clientId,
      buildingIds: null,
      projectWhere: projectReadWhere(actor),
      portal: false,
    };
  }

  // ── Lecture ────────────────────────────────────────────────────────────

  async forPortal(user: PortalActor, year?: number) {
    return this.overview(this.portalScope(user), year, user.role === 'CLIENT_CORPORATE');
  }

  async buildingForPortal(user: PortalActor, buildingId: string) {
    const scope = this.portalScope(user);
    if (scope.buildingIds && !scope.buildingIds.includes(buildingId))
      throw new NotFoundException('Bâtiment introuvable');
    return this.building(scope, buildingId);
  }

  async forAdviser(actor: AdviserActor, clientId: string, year?: number) {
    return this.overview(await this.adviserScope(actor, clientId), year, true);
  }

  async buildingForAdviser(actor: AdviserActor, buildingId: string) {
    const building = await this.prisma.building.findFirst({
      where: { id: buildingId, organizationId: actor.organizationId },
      select: { clientId: true },
    });
    if (!building?.clientId) throw new NotFoundException('Bâtiment introuvable');
    return this.building(await this.adviserScope(actor, building.clientId), buildingId);
  }

  private async buildings(scope: Scope): Promise<RawBuilding[]> {
    const rows = await this.prisma.building.findMany({
      where: {
        organizationId: scope.organizationId,
        clientId: scope.clientId,
        ...(scope.buildingIds ? { id: { in: scope.buildingIds } } : {}),
      },
      select: { id: true, name: true, address: true, city: true },
      orderBy: { name: 'asc' },
    });
    const ids = rows.map((b) => b.id);
    const memberships = ids.length
      ? await this.prisma.customerPortfolioBuildingMembership.findMany({
          where: { organizationId: scope.organizationId, buildingId: { in: ids } },
          select: { buildingId: true, portfolioId: true, regionId: true },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const [portfolios, regions] = memberships.length
      ? await Promise.all([
          this.prisma.customerPortfolio.findMany({
            where: { id: { in: [...new Set(memberships.map((m) => m.portfolioId))] } },
            select: { id: true, name: true },
          }),
          this.prisma.customerPortfolioRegion.findMany({
            where: { id: { in: [...new Set(memberships.map((m) => m.regionId))] } },
            select: { id: true, name: true },
          }),
        ])
      : [[], []];
    const portfolioName = new Map(portfolios.map((p) => [p.id, p.name]));
    const regionName = new Map(regions.map((r) => [r.id, r.name]));
    const groupOf = new Map<string, { portfolio: string | null; region: string | null }>();
    for (const m of memberships)
      if (!groupOf.has(m.buildingId))
        groupOf.set(m.buildingId, {
          portfolio: portfolioName.get(m.portfolioId) ?? null,
          region: regionName.get(m.regionId) ?? null,
        });
    return rows.map((b) => ({ ...b, group: groupOf.get(b.id) ?? null }));
  }

  private async load(scope: Scope, buildingIds: string[], years: number[] | null) {
    const projects: RawProject[] = buildingIds.length
      ? await this.prisma.project.findMany({
          where: {
            AND: [
              scope.projectWhere,
              {
                organizationId: scope.organizationId,
                clientId: scope.clientId,
                buildingId: { in: buildingIds },
                ...(years ? { year: { in: years } } : {}),
              },
            ],
          },
          select: { id: true, buildingId: true, year: true, documentType: true },
        })
      : [];
    const projectIds = projects.map((p) => p.id);
    const projectYear = new Map(projects.map((p) => [p.id, p.year]));
    const [activities, reports] = projectIds.length
      ? await Promise.all([
          this.prisma.projectActivity.findMany({
            where: {
              organizationId: scope.organizationId,
              projectId: { in: projectIds },
              ...(scope.portal ? { clientVisible: true } : {}),
            },
            select: {
              id: true,
              projectId: true,
              type: true,
              label: true,
              customLabel: true,
              scheduledDate: true,
              reportedDate: true,
              status: true,
              activityType: { select: { code: true, nameFR: true } },
            },
          }),
          this.prisma.exerciseReport.findMany({
            where: {
              organizationId: scope.organizationId,
              projectId: { in: projectIds },
              status: scope.portal ? 'PUBLISHED' : { not: 'ARCHIVED' },
            },
            select: {
              id: true,
              buildingId: true,
              activityId: true,
              projectId: true,
              type: true,
              status: true,
              occurredAt: true,
              scheduledAt: true,
              globalRating: true,
              evacuationSeconds: true,
              occupantCount: true,
              occupantCountNote: true,
              findings: {
                select: {
                  id: true,
                  type: true,
                  title: true,
                  description: true,
                  category: true,
                  urgent: true,
                  verifyBy: true,
                },
                orderBy: { order: 'asc' },
              },
              recommendations: { select: { findingId: true, text: true }, orderBy: { order: 'asc' } },
            },
          }),
        ])
      : [[], []];
    const raw: RawReport[] = reports.map((r) => ({
      ...r,
      projectYear: projectYear.get(r.projectId) ?? 0,
    }));
    return { projects, activities: activities as RawActivity[], reports: raw };
  }

  private async yearsOf(scope: Scope, buildingIds: string[]) {
    if (!buildingIds.length) return [];
    const rows = await this.prisma.project.findMany({
      where: {
        AND: [
          scope.projectWhere,
          {
            organizationId: scope.organizationId,
            clientId: scope.clientId,
            buildingId: { in: buildingIds },
          },
        ],
      },
      select: { year: true },
      distinct: ['year'],
    });
    return rows.map((r) => r.year).sort((a, b) => b - a);
  }

  private async overview(scope: Scope, requestedYear: number | undefined, corporate: boolean) {
    const buildings = await this.buildings(scope);
    const ids = buildings.map((b) => b.id);
    const years = await this.yearsOf(scope, ids);
    const current = new Date().getFullYear();
    const year =
      requestedYear && Number.isInteger(requestedYear)
        ? requestedYear
        : years.includes(current)
          ? current
          : (years[0] ?? current);
    const data = await this.load(scope, ids, [year]);
    const [openActions, assessments, review] = await Promise.all([
      ids.length
        ? this.prisma.correctiveAction.groupBy({
            by: ['buildingId'],
            where: {
              organizationId: scope.organizationId,
              buildingId: { in: ids },
              status: { in: OPEN_ACTION_STATUSES },
            },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      this.prisma.buildingYearAssessment.findMany({
        where: { organizationId: scope.organizationId, clientId: scope.clientId, year, buildingId: { in: ids } },
        select: { buildingId: true, rating: true, comment: true },
      }),
      this.prisma.annualReview.findUnique({
        where: { clientId_year: { clientId: scope.clientId, year } },
        select: { id: true, status: true, publishedAt: true, versions: { select: { versionNumber: true }, orderBy: { versionNumber: 'desc' }, take: 1 } },
      }),
    ]);
    const result = buildYear({
      year,
      today: new Date(),
      buildings,
      ...data,
      openActionsByBuilding: new Map(
        (openActions as Array<{ buildingId: string | null; _count: { _all: number } }>)
          .filter((g) => g.buildingId)
          .map((g) => [g.buildingId as string, g._count._all]),
      ),
      assessments: new Map(
        assessments.map((a) => [a.buildingId, { rating: a.rating, comment: a.comment }]),
      ),
    });
    const published = review && (review.versions.length > 0);
    return {
      ...result,
      years: [...new Set([...years, year])].sort((a, b) => b - a),
      corporate,
      annualReview: review && (!scope.portal || published)
        ? {
            id: review.id,
            status: review.status,
            publishedAt: review.publishedAt,
            version: review.versions[0]?.versionNumber ?? null,
          }
        : null,
      // Portail : le bilan global et les comptes du parc sont réservés au rôle corporatif.
      summary: corporate ? result.summary : null,
    };
  }

  private async building(scope: Scope, buildingId: string) {
    const buildings = await this.buildings({ ...scope, buildingIds: [buildingId] });
    const building = buildings[0];
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    const years = await this.yearsOf(scope, [buildingId]);
    const data = await this.load(scope, [buildingId], null);
    const evolution = buildEvolution({
      years,
      today: new Date(),
      building,
      ...data,
    });
    const assessments = await this.prisma.buildingYearAssessment.findMany({
      where: { organizationId: scope.organizationId, buildingId },
      select: { year: true, rating: true, comment: true, updatedAt: true },
      orderBy: { year: 'desc' },
    });
    const yearDetails = years.map((year) => {
      const y = buildYear({
        year,
        today: new Date(),
        buildings: [building],
        ...data,
        openActionsByBuilding: new Map(),
        assessments: new Map(),
      });
      const reports = data.reports
        .filter((r) => r.projectYear === year)
        .map((r) => ({
          id: r.id,
          type: r.type,
          status: r.status,
          date: (r.occurredAt ?? r.scheduledAt)?.toISOString() ?? null,
          rating: r.globalRating,
          positives: r.findings
            .filter((f) => f.type === 'POSITIVE')
            .map((f) => ({ title: f.title, description: f.description, category: f.category })),
          gaps: r.findings
            .filter((f) => f.type === 'GAP')
            .map((f) => ({
              title: f.title,
              description: f.description,
              category: f.category,
              urgent: f.urgent,
              verifyBy: f.verifyBy,
              recommendations: (r.recommendations ?? [])
                .filter((rec) => rec.findingId === f.id)
                .map((rec) => rec.text),
            })),
        }));
      return { year, building: y.buildings[0], reports };
    });
    return {
      building: { id: building.id, name: building.name, address: building.address, city: building.city, group: building.group },
      years: yearDetails,
      evolution,
      assessments: assessments.map((a) => ({ ...a, updatedAt: a.updatedAt.toISOString() })),
    };
  }

  /**
   * Données figées d'un bilan annuel : ce que voit le client dans son portail
   * (activités visibles, rapports publiés), pour tout le parc du client.
   */
  async computeForReview(organizationId: string, clientId: string, year: number) {
    const scope: Scope = { organizationId, clientId, buildingIds: null, projectWhere: {}, portal: true };
    const client = await this.prisma.client.findFirst({ where: { id: clientId, organizationId }, select: { name: true } });
    if (!client) throw new NotFoundException('Client introuvable');
    const buildings = await this.buildings(scope);
    const ids = buildings.map((b) => b.id);
    const years = await this.yearsOf(scope, ids);
    const data = await this.load(scope, ids, null);
    const assessments = await this.prisma.buildingYearAssessment.findMany({
      where: { organizationId, clientId, year, buildingId: { in: ids } },
      select: { buildingId: true, rating: true, comment: true },
    });
    const y = buildYear({
      year,
      today: new Date(),
      buildings,
      ...data,
      openActionsByBuilding: new Map(),
      assessments: new Map(assessments.map((a) => [a.buildingId, { rating: a.rating, comment: a.comment }])),
    });
    const nameOf = new Map(buildings.map((b) => [b.id, b.name]));
    const yearReports = data.reports
      .filter((r) => r.projectYear === year)
      .sort((a, b) => ((a.occurredAt ?? a.scheduledAt)?.getTime() ?? 0) - ((b.occurredAt ?? b.scheduledAt)?.getTime() ?? 0));
    const reports = yearReports.map((r) => ({
      id: r.id,
      buildingId: r.buildingId,
      type: r.type,
      date: (r.occurredAt ?? r.scheduledAt)?.toISOString() ?? null,
      rating: r.globalRating,
      evacuationSeconds: r.evacuationSeconds,
      occupants: r.occupantCount !== null ? r.occupantCount.toLocaleString('fr-CA') : r.occupantCountNote?.trim() || null,
      positives: r.findings.filter((f) => f.type === 'POSITIVE').map((f) => ({ title: f.title, description: f.description, category: f.category })),
      gaps: r.findings.filter((f) => f.type === 'GAP').map((f) => ({
        title: f.title,
        description: f.description,
        category: f.category,
        urgent: f.urgent,
        verifyBy: f.verifyBy,
        recommendations: (r.recommendations ?? []).filter((rec) => rec.findingId === f.id).map((rec) => rec.text),
      })),
    }));
    const recurring = new Map<string, Set<string>>();
    for (const r of reports)
      for (const g of r.gaps)
        if (isFindingCategory(g.category))
          recurring.set(g.category, (recurring.get(g.category) ?? new Set()).add(nameOf.get(r.buildingId) ?? ''));
    const technicalFixes = reports.flatMap((r) =>
      r.gaps
        .filter((g) => isTechnicalCategory(g.category))
        .map((g) => ({
          buildingId: r.buildingId,
          buildingName: nameOf.get(r.buildingId) ?? '',
          category: g.category as string,
          label: findingCategoryLabel(g.category),
          description: g.description,
          urgent: g.urgent,
          verifyBy: g.verifyBy,
        })),
    ).sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.buildingName.localeCompare(b.buildingName, 'fr'));
    const evolution: Record<string, any> = {};
    for (const b of buildings) {
      const projects = data.projects.filter((p) => p.buildingId === b.id && p.year <= year);
      const e = buildEvolution({
        years: years.filter((yy) => yy <= year && projects.some((p) => p.year === yy)),
        today: new Date(),
        building: b,
        projects,
        activities: data.activities,
        reports: data.reports.filter((r) => r.buildingId === b.id && r.projectYear <= year),
      });
      evolution[b.id] = {
        years: e.years.map((yy) => ({
          year: yy.year,
          percent: yy.progress.percent,
          exercises: yy.exercises.map((x) => ({ type: x.type, date: x.date, rating: x.rating, evacuationSeconds: x.evacuationSeconds })),
        })),
        gapTrends: e.gapTrends.map((t) => ({ category: t.category, label: t.label, trend: t.trend, years: t.years })),
      };
    }
    return {
      year,
      clientName: client.name,
      generatedAt: new Date().toISOString(),
      summary: {
        buildings: y.summary.buildings,
        progress: { done: y.summary.progress.done, total: y.summary.progress.total, late: y.summary.progress.late, percent: y.summary.progress.percent },
        exercises: reports.length,
        evacuations: reports.filter((r) => r.type === 'EVACUATION').length,
        tabletops: reports.filter((r) => r.type === 'TABLETOP').length,
        evacuationsUnder10Min: y.summary.evacuationsUnder10Min,
        buildingsLate: y.summary.buildingsLate,
        buildingsWithoutExercise: y.summary.buildingsWithoutExercise,
        urgentFixes: y.summary.urgentFixes,
        unclassifiedGaps: y.summary.unclassifiedGaps,
      },
      buildings: y.buildings.map((b) => ({ id: b.id, name: b.name, address: b.address, city: b.city, progress: b.progress, activities: b.activities, assessment: b.assessment })),
      reports,
      recurringGaps: [...recurring.entries()]
        .map(([category, names]) => ({ category, label: findingCategoryLabel(category), technical: isTechnicalCategory(category), buildings: [...names].sort((a, b) => a.localeCompare(b, 'fr')) }))
        .sort((a, b) => b.buildings.length - a.buildings.length || a.label.localeCompare(b.label, 'fr')),
      technicalFixes,
      evolution,
    };
  }

  // ── Écriture (conseiller) ──────────────────────────────────────────────

  async saveAssessment(
    actor: AdviserActor,
    buildingId: string,
    body: { year?: unknown; rating?: unknown; comment?: unknown },
  ) {
    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100)
      throw new ForbiddenException('Année invalide');
    const rating =
      body.rating === null || body.rating === undefined || body.rating === ''
        ? null
        : Number(body.rating);
    if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5))
      throw new ForbiddenException('L’appréciation va de 1 à 5.');
    const comment =
      typeof body.comment === 'string' ? body.comment.trim().slice(0, 2000) || null : null;
    // Écriture : propriétaire d'un projet du bâtiment pour l'année, ou administrateur.
    const project = await this.prisma.project.findFirst({
      where: { ...projectAccessWhere(actor), buildingId, year },
      select: { clientId: true },
    });
    if (!project)
      throw new ForbiddenException(
        'Seuls le conseiller responsable du bâtiment pour cette année et un administrateur peuvent l’apprécier.',
      );
    return this.prisma.buildingYearAssessment.upsert({
      where: { buildingId_year: { buildingId, year } },
      create: {
        organizationId: actor.organizationId,
        clientId: project.clientId,
        buildingId,
        year,
        rating,
        comment,
        updatedById: actor.userId,
      },
      update: { rating, comment, updatedById: actor.userId },
      select: { year: true, rating: true, comment: true, updatedAt: true },
    });
  }
}
