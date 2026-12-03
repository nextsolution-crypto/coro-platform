/**
 * Calcul de l'avancement d'un client : par bâtiment et par année, à partir des
 * activités des projets (PMU, formations, exercices) et des rapports d'exercice.
 * Fonctions pures (aucun accès base de données) : testées directement.
 *
 * Règles :
 * - Une activité « termine » ou « fait » est réalisée ; « annule » est exclue.
 * - Une activité non réalisée dont la date (reportée, sinon prévue) est passée
 *   est en retard ; sans date, elle est « à planifier ».
 * - Aucun classement des bâtiments : l'ordre reste alphabétique.
 */
import {
  findingCategoryLabel,
  isFindingCategory,
  isTechnicalCategory,
} from './finding-categories';

export type ActivityState = 'DONE' | 'PLANNED' | 'LATE' | 'UNSCHEDULED';

export interface RawActivity {
  id: string;
  projectId: string;
  type: string;
  label: string;
  customLabel?: string | null;
  scheduledDate: Date | null;
  reportedDate: Date | null;
  status: string;
  activityType?: { code: string; nameFR: string } | null;
}

export interface RawFinding {
  id: string;
  type: string;
  title: string | null;
  description: string;
  category: string | null;
  urgent: boolean;
  verifyBy: string | null;
}

export interface RawReport {
  id: string;
  buildingId: string;
  activityId: string;
  projectYear: number;
  type: string;
  status: string;
  occurredAt: Date | null;
  scheduledAt: Date | null;
  globalRating: string | null;
  evacuationSeconds: number | null;
  occupantCount: number | null;
  occupantCountNote: string | null;
  findings: RawFinding[];
  recommendations?: Array<{ findingId: string; text: string }>;
}

export interface RawBuilding {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  group?: { portfolio: string | null; region: string | null } | null;
}

export interface RawProject {
  id: string;
  buildingId: string;
  year: number;
  documentType: string;
}

const DONE = new Set(['termine', 'fait']);

export function startOfDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function activityState(a: RawActivity, today: Date): ActivityState | null {
  if (a.status === 'annule') return null;
  if (DONE.has(a.status)) return 'DONE';
  const date = a.reportedDate ?? a.scheduledDate;
  if (!date) return 'UNSCHEDULED';
  return date.getTime() < today.getTime() ? 'LATE' : 'PLANNED';
}

export function activityTypeKey(a: RawActivity): { key: string; label: string } {
  if (a.activityType) return { key: a.activityType.code, label: a.activityType.nameFR };
  return { key: a.type || 'autre', label: a.label || a.type || 'Activité' };
}

export function reportDate(r: RawReport): Date | null {
  return r.occurredAt ?? r.scheduledAt;
}

export interface ProgressCounts {
  done: number;
  total: number;
  late: number;
  planned: number;
  unscheduled: number;
  percent: number | null;
}

function counts(states: ActivityState[]): ProgressCounts {
  const c = { done: 0, total: states.length, late: 0, planned: 0, unscheduled: 0 };
  for (const s of states) {
    if (s === 'DONE') c.done++;
    else if (s === 'LATE') c.late++;
    else if (s === 'PLANNED') c.planned++;
    else c.unscheduled++;
  }
  return { ...c, percent: c.total ? Math.round((c.done / c.total) * 100) : null };
}

export interface BuildingYearRow {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  group: { portfolio: string | null; region: string | null } | null;
  progress: ProgressCounts;
  activities: Array<{
    id: string;
    label: string;
    typeKey: string;
    typeLabel: string;
    date: string | null;
    state: ActivityState;
    report: { id: string; status: string; rating: string | null } | null;
  }>;
  lastExercise: {
    reportId: string;
    date: string | null;
    type: string;
    rating: string | null;
    evacuationSeconds: number | null;
    occupants: string | null;
  } | null;
  exercisesCount: number;
  urgentFixes: number;
  technicalFixes: number;
  gapCategories: string[];
  openActions: number;
  assessment: { rating: number | null; comment: string | null } | null;
}

export function occupantsLabel(count: number | null, note: string | null): string | null {
  if (count !== null && count !== undefined) return count.toLocaleString('fr-CA');
  return note?.trim() || null;
}

export function buildYear(input: {
  year: number;
  today: Date;
  buildings: RawBuilding[];
  projects: RawProject[];
  activities: RawActivity[];
  reports: RawReport[];
  openActionsByBuilding: Map<string, number>;
  assessments: Map<string, { rating: number | null; comment: string | null }>;
}) {
  const today = startOfDay(input.today);
  const projectBuilding = new Map(
    input.projects.filter((p) => p.year === input.year).map((p) => [p.id, p.buildingId]),
  );
  const reportByActivity = new Map(input.reports.map((r) => [r.activityId, r]));
  const yearReports = input.reports.filter((r) => r.projectYear === input.year);
  const columns = new Map<string, string>();

  const rows: BuildingYearRow[] = input.buildings.map((b) => {
    const acts = input.activities
      .filter((a) => projectBuilding.get(a.projectId) === b.id)
      .map((a) => {
        const report = reportByActivity.get(a.id);
        // Un exercice dont le rapport est publié est réalisé, même si l'activité n'a pas été cochée.
        const state = report?.status === 'PUBLISHED' && a.status !== 'annule' ? 'DONE' : activityState(a, today);
        if (!state) return null;
        const t = activityTypeKey(a);
        columns.set(t.key, t.label);
        const date = state === 'DONE' && report ? (reportDate(report) ?? a.reportedDate ?? a.scheduledDate) : (a.reportedDate ?? a.scheduledDate);
        return {
          id: a.id,
          label: a.customLabel || a.label,
          typeKey: t.key,
          typeLabel: t.label,
          date: date ? date.toISOString() : null,
          state,
          report: report
            ? { id: report.id, status: report.status, rating: report.globalRating }
            : null,
        };
      })
      .filter((a): a is NonNullable<typeof a> => !!a)
      .sort((x, y) => (x.date ?? '9999').localeCompare(y.date ?? '9999'));
    const reports = yearReports
      .filter((r) => r.buildingId === b.id)
      .sort((x, y) => (reportDate(y)?.getTime() ?? 0) - (reportDate(x)?.getTime() ?? 0));
    const last = reports[0];
    const gaps = reports.flatMap((r) => r.findings.filter((f) => f.type === 'GAP'));
    const technical = gaps.filter((f) => isTechnicalCategory(f.category));
    return {
      id: b.id,
      name: b.name,
      address: b.address,
      city: b.city,
      group: b.group ?? null,
      progress: counts(acts.map((a) => a.state)),
      activities: acts,
      lastExercise: last
        ? {
            reportId: last.id,
            date: reportDate(last)?.toISOString() ?? null,
            type: last.type,
            rating: last.globalRating,
            evacuationSeconds: last.evacuationSeconds,
            occupants: occupantsLabel(last.occupantCount, last.occupantCountNote),
          }
        : null,
      exercisesCount: reports.length,
      urgentFixes: technical.filter((f) => f.urgent).length,
      technicalFixes: technical.length,
      gapCategories: [
        ...new Set(gaps.map((f) => f.category).filter(isFindingCategory)),
      ] as string[],
      openActions: input.openActionsByBuilding.get(b.id) ?? 0,
      assessment: input.assessments.get(b.id) ?? null,
    };
  });

  rows.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const all = rows.flatMap((r) => r.activities.map((a) => a.state));
  const recurring = new Map<string, number>();
  for (const r of rows)
    for (const c of r.gapCategories) recurring.set(c, (recurring.get(c) ?? 0) + 1);
  const evacuations = yearReports.filter((r) => r.type === 'EVACUATION');
  return {
    year: input.year,
    columns: [...columns.entries()].map(([key, label]) => ({ key, label })),
    summary: {
      buildings: rows.length,
      progress: counts(all),
      buildingsLate: rows.filter((r) => r.progress.late > 0).length,
      buildingsWithoutExercise: rows.filter((r) => r.exercisesCount === 0).length,
      urgentFixes: rows.reduce((n, r) => n + r.urgentFixes, 0),
      buildingsWithUrgentFixes: rows.filter((r) => r.urgentFixes > 0).length,
      exercises: yearReports.length,
      evacuations: evacuations.length,
      evacuationsUnder10Min: evacuations.filter(
        (r) => r.evacuationSeconds !== null && r.evacuationSeconds <= 600,
      ).length,
      unclassifiedGaps: yearReports
        .flatMap((r) => r.findings)
        .filter((f) => f.type === 'GAP' && !isFindingCategory(f.category)).length,
      recurringGaps: [...recurring.entries()]
        .map(([category, buildings]) => ({
          category,
          label: findingCategoryLabel(category),
          technical: isTechnicalCategory(category),
          buildings,
        }))
        .sort((a, b) => b.buildings - a.buildings || a.label.localeCompare(b.label, 'fr')),
    },
    buildings: rows,
  };
}

export type GapTrend = 'RECURRING' | 'RESOLVED' | 'NEW' | 'PAST';

/**
 * Évolution d'un bâtiment d'une année à l'autre : avancement, exercices et
 * catégories de lacunes (récurrente, réglée, nouvelle).
 */
export function buildEvolution(input: {
  years: number[];
  today: Date;
  building: RawBuilding;
  projects: RawProject[];
  activities: RawActivity[];
  reports: RawReport[];
}) {
  const years = [...new Set(input.years)].sort((a, b) => a - b);
  const perYear = years.map((year) => {
    const y = buildYear({
      year,
      today: input.today,
      buildings: [input.building],
      projects: input.projects,
      activities: input.activities,
      reports: input.reports,
      openActionsByBuilding: new Map(),
      assessments: new Map(),
    });
    const row = y.buildings[0];
    const reports = input.reports
      .filter((r) => r.projectYear === year)
      .sort((a, b) => (reportDate(a)?.getTime() ?? 0) - (reportDate(b)?.getTime() ?? 0));
    return {
      year,
      progress: row.progress,
      exercises: reports.map((r) => ({
        reportId: r.id,
        date: reportDate(r)?.toISOString() ?? null,
        type: r.type,
        status: r.status,
        rating: r.globalRating,
        evacuationSeconds: r.evacuationSeconds,
        occupants: occupantsLabel(r.occupantCount, r.occupantCountNote),
      })),
      gapCategories: row.gapCategories,
    };
  });
  const latest = perYear[perYear.length - 1];
  const previous = perYear[perYear.length - 2];
  const allCategories = new Set(perYear.flatMap((y) => y.gapCategories));
  const gapTrends = [...allCategories]
    .map((category) => {
      const present = perYear.filter((y) => y.gapCategories.includes(category)).map((y) => y.year);
      const inLatest = !!latest?.gapCategories.includes(category);
      const inPrevious = !!previous?.gapCategories.includes(category);
      const trend: GapTrend = inLatest
        ? inPrevious
          ? 'RECURRING'
          : 'NEW'
        : inPrevious
          ? 'RESOLVED'
          : 'PAST';
      return {
        category,
        label: findingCategoryLabel(category),
        technical: isTechnicalCategory(category),
        years: present,
        trend,
      };
    })
    .sort((a, b) => {
      const order: Record<GapTrend, number> = { RECURRING: 0, NEW: 1, RESOLVED: 2, PAST: 3 };
      return order[a.trend] - order[b.trend] || a.label.localeCompare(b.label, 'fr');
    });
  // Recommandations de l'année précédente : point de départ de « la suite donnée ».
  const previousRecommendations = previous
    ? input.reports
        .filter((r) => r.projectYear === previous.year)
        .flatMap((r) =>
          (r.recommendations ?? []).map((rec) => {
            const finding = r.findings.find((f) => f.id === rec.findingId);
            return {
              reportId: r.id,
              text: rec.text,
              category: finding?.category ?? null,
              stillObserved:
                !!finding?.category && !!latest?.gapCategories.includes(finding.category),
            };
          }),
        )
    : [];
  return { years: perYear, gapTrends, previousRecommendations };
}
