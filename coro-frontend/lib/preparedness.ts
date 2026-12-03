/* Copie de coro-client-portal/app/components/preparedness/preparedness.ts — garder identique. */
/**
 * Avancement du client (portail, lecture seule) : types de la réponse
 * GET /client-portal/preparedness et fonctions pures d'affichage et de filtre.
 * Aucun classement des bâtiments : l'ordre reste alphabétique.
 */
export type ActivityState = 'DONE' | 'PLANNED' | 'LATE' | 'UNSCHEDULED';

export interface Progress { done: number; total: number; late: number; planned: number; unscheduled: number; percent: number | null }

export interface BuildingRow {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  group: { portfolio: string | null; region: string | null } | null;
  progress: Progress;
  activities: Array<{ id: string; label: string; typeKey: string; typeLabel: string; date: string | null; state: ActivityState; report: { id: string; status: string; rating: string | null } | null }>;
  lastExercise: { reportId: string; date: string | null; type: string; rating: string | null; evacuationSeconds: number | null; occupants: string | null } | null;
  exercisesCount: number;
  urgentFixes: number;
  technicalFixes: number;
  gapCategories: string[];
  openActions: number;
  assessment: { rating: number | null; comment: string | null } | null;
}

export interface Overview {
  year: number;
  years: number[];
  corporate: boolean;
  columns: Array<{ key: string; label: string }>;
  summary: null | {
    buildings: number;
    progress: Progress;
    buildingsLate: number;
    buildingsWithoutExercise: number;
    urgentFixes: number;
    buildingsWithUrgentFixes: number;
    exercises: number;
    evacuations: number;
    evacuationsUnder10Min: number;
    unclassifiedGaps: number;
    recurringGaps: Array<{ category: string; label: string; technical: boolean; buildings: number }>;
  };
  annualReview: { id: string; status: string; publishedAt: string | null; version: number | null } | null;
  buildings: BuildingRow[];
}

export const STATE_LABEL: Record<ActivityState, string> = {
  DONE: 'Réalisée',
  PLANNED: 'Planifiée',
  LATE: 'En retard',
  UNSCHEDULED: 'À planifier',
};

export type StatusFilter = '' | 'late' | 'urgent' | 'noexercise' | 'uptodate';
export const STATUS_FILTERS: Array<[StatusFilter, string]> = [
  ['', 'Tous les bâtiments'],
  ['late', 'Activités en retard'],
  ['urgent', 'Correctif urgent'],
  ['noexercise', 'Aucun exercice cette année'],
  ['uptodate', 'Tout est à jour'],
];

export type GroupBy = '' | 'portfolio' | 'region' | 'city';
export const GROUPS: Array<[GroupBy, string]> = [
  ['', 'Sans regroupement'],
  ['portfolio', 'Par portefeuille'],
  ['region', 'Par région'],
  ['city', 'Par ville'],
];

export function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function matchesStatus(b: BuildingRow, filter: StatusFilter): boolean {
  switch (filter) {
    case 'late': return b.progress.late > 0;
    case 'urgent': return b.urgentFixes > 0;
    case 'noexercise': return b.exercisesCount === 0;
    case 'uptodate': return b.progress.total > 0 && b.progress.late === 0 && b.progress.unscheduled === 0;
    default: return true;
  }
}

/** Bâtiments dont une activité de ce type n'est pas encore réalisée. */
export function matchesType(b: BuildingRow, typeKey: string): boolean {
  if (!typeKey) return true;
  return b.activities.some((a) => a.typeKey === typeKey && a.state !== 'DONE');
}

export function filterBuildings(rows: BuildingRow[], q: string, status: StatusFilter, typeKey: string): BuildingRow[] {
  const needle = normalize(q);
  return rows.filter((b) =>
    (!needle || normalize(`${b.name} ${b.address ?? ''} ${b.city ?? ''}`).includes(needle)) &&
    matchesStatus(b, status) &&
    matchesType(b, typeKey),
  );
}

export function groupKey(b: BuildingRow, by: GroupBy): string {
  if (by === 'portfolio') return b.group?.portfolio || 'Hors portefeuille';
  if (by === 'region') return b.group?.region || 'Sans région';
  if (by === 'city') return b.city || 'Ville non précisée';
  return '';
}

export function groupBuildings(rows: BuildingRow[], by: GroupBy): Array<{ key: string; rows: BuildingRow[]; progress: Progress }> {
  if (!by) return [{ key: '', rows, progress: sumProgress(rows) }];
  const map = new Map<string, BuildingRow[]>();
  for (const r of rows) {
    const k = groupKey(r, by);
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b, 'fr'))
    .map(([key, list]) => ({ key, rows: list, progress: sumProgress(list) }));
}

export function sumProgress(rows: BuildingRow[]): Progress {
  const p = rows.reduce(
    (acc, r) => ({
      done: acc.done + r.progress.done,
      total: acc.total + r.progress.total,
      late: acc.late + r.progress.late,
      planned: acc.planned + r.progress.planned,
      unscheduled: acc.unscheduled + r.progress.unscheduled,
    }),
    { done: 0, total: 0, late: 0, planned: 0, unscheduled: 0 },
  );
  return { ...p, percent: p.total ? Math.round((p.done / p.total) * 100) : null };
}

/** Position (0 à 100 %) d'une date dans l'année affichée ; null hors de l'année. */
export function yearPosition(iso: string | null, year: number): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (d.getFullYear() !== year) return null;
  const start = new Date(year, 0, 1).getTime();
  const end = new Date(year + 1, 0, 1).getTime();
  return Math.min(100, Math.max(0, ((d.getTime() - start) / (end - start)) * 100));
}

export function evacuationTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (!m) return `${s} s`;
  return s ? `${m} min ${String(s).padStart(2, '0')} s` : `${m} min`;
}

export function shortDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });
}

export function exerciseTypeLabel(type: string): string {
  return type === 'EVACUATION' ? 'Évacuation' : type === 'TABLETOP' ? 'Exercice de table' : type;
}

/** Paramètres de la page gardés dans l'adresse (favori, lien envoyé à un collègue). */
export function readParams(search: URLSearchParams) {
  const year = Number(search.get('annee'));
  return {
    year: Number.isInteger(year) && year > 2000 ? year : undefined,
    view: (['lignes', 'compact', 'grille'].includes(search.get('vue') ?? '') ? search.get('vue') : 'lignes') as 'lignes' | 'compact' | 'grille',
    q: search.get('q') ?? '',
    status: (STATUS_FILTERS.some(([k]) => k === search.get('etat')) ? search.get('etat') : '') as StatusFilter,
    type: search.get('type') ?? '',
    group: (GROUPS.some(([k]) => k === search.get('groupe')) ? search.get('groupe') : '') as GroupBy,
  };
}

export function writeParams(p: ReturnType<typeof readParams>): string {
  const s = new URLSearchParams();
  if (p.year) s.set('annee', String(p.year));
  if (p.view !== 'lignes') s.set('vue', p.view);
  if (p.q) s.set('q', p.q);
  if (p.status) s.set('etat', p.status);
  if (p.type) s.set('type', p.type);
  if (p.group) s.set('groupe', p.group);
  const out = s.toString();
  return out ? `?${out}` : '';
}
