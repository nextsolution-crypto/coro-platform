/**
 * Bilan annuel : contenu rédigé (textes) et données calculées, ébauche sans IA,
 * consigne et schéma de l'outil CORO AI, nettoyage strict de sa réponse.
 * Fonctions pures, testées directement.
 */
import { cleanText } from '../exercise-reports/exercise-prefill';
import { findingCategoryLabel, isTechnicalCategory } from '../preparedness/finding-categories';
import type { BuildingYearRow } from '../preparedness/preparedness.compute';

export const ANNUAL_REVIEW_MODEL = 'claude-sonnet-4-6';

export interface GlobalContent {
  summary: string;
  strengths: string[];
  weaknesses: string[];
  rootCause: string;
  keyMessages: string[];
  proposals: string[];
}
export interface BuildingContent {
  strengths: string[];
  weaknesses: string[];
  recommendations: string[];
}
export interface ReviewContent {
  global: GlobalContent;
  buildings: Record<string, BuildingContent>;
  meta?: { aiStatus: 'NONE' | 'PROCESSING' | 'READY' | 'FAILED'; aiError?: string | null; aiStartedAt?: string | null };
}

export interface ComputedReport {
  id: string;
  buildingId: string;
  type: string;
  date: string | null;
  rating: string | null;
  evacuationSeconds: number | null;
  occupants: string | null;
  positives: Array<{ title: string | null; description: string; category: string | null }>;
  gaps: Array<{ title: string | null; description: string; category: string | null; urgent: boolean; verifyBy: string | null; recommendations: string[] }>;
}

export interface ReviewComputed {
  year: number;
  clientName: string;
  generatedAt: string;
  summary: {
    buildings: number;
    progress: { done: number; total: number; late: number; percent: number | null };
    exercises: number;
    evacuations: number;
    tabletops: number;
    evacuationsUnder10Min: number;
    buildingsLate: number;
    buildingsWithoutExercise: number;
    urgentFixes: number;
    unclassifiedGaps: number;
  };
  buildings: Array<Pick<BuildingYearRow, 'id' | 'name' | 'address' | 'city' | 'progress' | 'activities' | 'assessment'>>;
  reports: ComputedReport[];
  recurringGaps: Array<{ category: string; label: string; technical: boolean; buildings: string[] }>;
  technicalFixes: Array<{ buildingId: string; buildingName: string; category: string; label: string; description: string; urgent: boolean; verifyBy: string | null }>;
  evolution: Record<string, {
    years: Array<{ year: number; percent: number | null; exercises: Array<{ type: string; date: string | null; rating: string | null; evacuationSeconds: number | null }> }>;
    gapTrends: Array<{ category: string; label: string; trend: string; years: number[] }>;
  }>;
}

export function emptyContent(): ReviewContent {
  return {
    global: { summary: '', strengths: [], weaknesses: [], rootCause: '', keyMessages: [], proposals: [] },
    buildings: {},
    meta: { aiStatus: 'NONE' },
  };
}

/** Ébauche calculée, sans IA : chaque phrase vient des rapports publiés. */
export function fallbackContent(c: ReviewComputed): ReviewContent {
  const content = emptyContent();
  const s = c.summary;
  content.global.summary = [
    `En ${c.year}, ${s.exercises} exercice${s.exercises > 1 ? 's' : ''} ${s.exercises > 1 ? 'ont été réalisés' : 'a été réalisé'} dans ${s.buildings} bâtiment${s.buildings > 1 ? 's' : ''} (${s.evacuations} évacuation${s.evacuations > 1 ? 's' : ''}, ${s.tabletops} exercice${s.tabletops > 1 ? 's' : ''} sur table).`,
    s.progress.percent !== null ? `${s.progress.percent} % des activités prévues au mandat sont réalisées (${s.progress.done} sur ${s.progress.total}).` : '',
    c.recurringGaps[0] ? `La lacune la plus fréquente concerne : ${c.recurringGaps[0].label.toLowerCase()} (${c.recurringGaps[0].buildings.length} bâtiment${c.recurringGaps[0].buildings.length > 1 ? 's' : ''}).` : '',
  ].filter(Boolean).join(' ');
  if (s.evacuations) content.global.strengths.push(`${s.evacuationsUnder10Min} évacuation${s.evacuationsUnder10Min > 1 ? 's' : ''} sur ${s.evacuations} réalisée${s.evacuations > 1 ? 's' : ''} en 10 minutes ou moins.`);
  content.global.weaknesses = c.recurringGaps
    .filter((g) => !g.technical)
    .slice(0, 6)
    .map((g) => `${g.label} : ${g.buildings.length} bâtiment${g.buildings.length > 1 ? 's' : ''} (${g.buildings.join(', ')}).`);
  const urgent = c.technicalFixes.filter((f) => f.urgent);
  if (urgent.length)
    content.global.keyMessages.push(`Les correctifs techniques urgents ont besoin d’un responsable et d’une date : ${urgent.map((f) => `${f.buildingName} (${f.label.toLowerCase()})`).join(', ')}.`);
  for (const b of c.buildings) {
    const reports = c.reports.filter((r) => r.buildingId === b.id);
    content.buildings[b.id] = {
      strengths: reports.flatMap((r) => r.positives.map((p) => p.title || p.description)).slice(0, 8),
      weaknesses: reports.flatMap((r) => r.gaps.map((g) => `${findingCategoryLabel(g.category)} : ${g.description}`)).slice(0, 8),
      recommendations: reports.flatMap((r) => r.gaps.flatMap((g) => g.recommendations)).slice(0, 8),
    };
  }
  return content;
}

const list = { type: 'array', items: { type: 'string' } } as const;

export const ANNUAL_REVIEW_TOOL = {
  name: 'rediger_bilan_annuel',
  description: 'Rédige les textes du bilan annuel du client à partir des données fournies uniquement.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['summary', 'strengths', 'weaknesses', 'rootCause', 'keyMessages', 'proposals', 'buildings'],
    properties: {
      summary: { type: 'string', description: 'Sommaire de 3 à 5 phrases : le résultat global, le maillon faible et ce qui est à régler.' },
      strengths: { ...list, description: 'Bons coups à souligner pour l’ensemble du parc (4 à 6), avec les bâtiments concernés.' },
      weaknesses: { ...list, description: 'Lacunes récurrentes (3 à 6), avec le nombre de bâtiments touchés.' },
      rootCause: { type: 'string', description: 'L’enjeu de fond qui explique plusieurs lacunes, seulement s’il ressort des données ; sinon chaîne vide.' },
      keyMessages: { ...list, description: 'Trois messages clés pour la direction, actionnables.' },
      proposals: { ...list, description: 'Propositions pour l’année suivante (3 à 6).' },
      buildings: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['buildingId', 'buildingName', 'strengths', 'weaknesses', 'recommendations'],
          properties: {
            buildingId: { type: 'string', description: 'Identifiant exact du bâtiment (après « ### Bâtiment »), sans le nom.' },
            buildingName: { type: 'string' },
            strengths: { ...list, description: 'Bons coups du bâtiment (2 à 4 phrases courtes).' },
            weaknesses: { ...list, description: 'Lacunes du bâtiment (2 à 4 phrases courtes).' },
            recommendations: { ...list, description: 'Recommandations du bâtiment (1 à 4).' },
          },
        },
      },
    },
  },
} as const;

function fmtSeconds(s: number | null): string {
  if (s === null) return 'temps non consigné';
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m ? `${m} min${r ? ` ${r} s` : ''}` : `${r} s`;
}

export function buildAnnualPrompt(c: ReviewComputed, maxChars = 160000): string {
  const s = c.summary;
  const lines: string[] = [
    `Client : ${c.clientName} — année ${c.year}`,
    `Bâtiments : ${s.buildings} ; activités du mandat réalisées : ${s.progress.done} sur ${s.progress.total} ; en retard : ${s.progress.late}`,
    `Exercices : ${s.exercises} (${s.evacuations} évacuations dont ${s.evacuationsUnder10Min} en 10 minutes ou moins ; ${s.tabletops} sur table)`,
    `Lacunes récurrentes (catégorie : bâtiments) : ${c.recurringGaps.map((g) => `${g.label} : ${g.buildings.length} (${g.buildings.join(', ')})`).join(' | ') || 'aucune'}`,
    `Correctifs techniques : ${c.technicalFixes.map((f) => `${f.buildingName} — ${f.label}${f.urgent ? ' (URGENT)' : ''} : ${f.description}${f.verifyBy ? ` [à faire vérifier par ${f.verifyBy}]` : ''}`).join(' | ') || 'aucun'}`,
    '',
  ];
  for (const b of c.buildings) {
    const reports = c.reports.filter((r) => r.buildingId === b.id);
    const ev = c.evolution[b.id];
    lines.push(`### Bâtiment ${b.id} — ${b.name}`);
    lines.push(`Avancement : ${b.progress.done} sur ${b.progress.total} activités ; en retard : ${b.progress.late}`);
    if (b.assessment?.comment) lines.push(`Commentaire du conseiller : ${b.assessment.comment}`);
    for (const r of reports) {
      lines.push(`- ${r.type === 'EVACUATION' ? 'Évacuation' : 'Exercice de table'} du ${r.date?.slice(0, 10) ?? 'date inconnue'} : cote ${r.rating ?? 'non précisée'}${r.type === 'EVACUATION' ? `, ${r.occupants ?? 'occupants non précisés'}, ${fmtSeconds(r.evacuationSeconds)}` : ''}`);
      for (const p of r.positives) lines.push(`  + ${p.title ? `${p.title} : ` : ''}${p.description}`);
      for (const g of r.gaps) lines.push(`  - [${findingCategoryLabel(g.category)}] ${g.description}${g.recommendations.length ? ` → ${g.recommendations.join(' ; ')}` : ''}`);
    }
    if (ev?.gapTrends.length) lines.push(`Évolution des lacunes : ${ev.gapTrends.map((t) => `${t.label} (${t.trend === 'RECURRING' ? 'récurrente' : t.trend === 'NEW' ? 'nouvelle' : t.trend === 'RESOLVED' ? 'réglée' : 'antérieure'})`).join(', ')}`);
    lines.push('');
  }
  let data = lines.join('\n');
  if (data.length > maxChars) data = `${data.slice(0, maxChars)}\n[… données tronquées]`;
  return `Tu es CORO AI, assistant d'une firme-conseil en mesures d'urgence au Québec. Tu rédiges le bilan annuel des exercices et de la préparation d'un client (gestionnaire immobilier), destiné à sa direction.

Règles :
- N'utilise que les données ci-dessous. N'invente aucun bâtiment, chiffre, nom ni constat.
- Français professionnel, clair, phrases courtes, à la troisième personne. Ton factuel et constructif.
- Ne classe pas les bâtiments les uns par rapport aux autres et n'en désigne aucun comme « le pire ». Tu peux souligner des réussites remarquables et nommer les bâtiments concernés par une lacune.
- Les correctifs techniques ne sont pas des avis de conformité : ils doivent être confirmés par l'entreprise spécialisée.
- Pour chaque bâtiment listé, rends une entrée dans buildings avec son identifiant exact (buildingId).
- Si un bâtiment n'a aucun exercice, dis-le simplement dans ses lacunes ou recommandations.

Données :

${data}

Réponds uniquement en appelant l'outil ${ANNUAL_REVIEW_TOOL.name}.`;
}

function strings(value: unknown, max: number, maxLen: number): string[] {
  return (Array.isArray(value) ? value : [])
    .map((v) => cleanText(v, maxLen))
    .filter((v): v is string => !!v)
    .slice(0, max);
}

/** Nettoie la réponse de l'IA ; un bâtiment inconnu est ignoré, un bâtiment absent garde l'ébauche calculée. */
export function sanitizeAnnualContent(
  raw: unknown,
  fallback: ReviewContent,
  buildingIds: string[],
  buildingNames: Record<string, string> = {},
): ReviewContent {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const known = new Set(buildingIds);
  const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const byName = new Map(Object.entries(buildingNames).map(([id, name]) => [norm(name), id]));
  const buildings: Record<string, BuildingContent> = { ...fallback.buildings };
  for (const b of Array.isArray(input.buildings) ? input.buildings : []) {
    const item = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
    const given = typeof item.buildingId === 'string' ? item.buildingId.trim() : '';
    // L'IA reprend parfois le nom du bâtiment ou « id — nom » au lieu de l'identifiant seul.
    const id = known.has(given)
      ? given
      : (buildingIds.find((k) => given.includes(k)) ??
        byName.get(norm(given)) ??
        byName.get(norm(String(item.buildingName ?? ''))) ??
        '');
    if (!known.has(id)) continue;
    buildings[id] = {
      strengths: strings(item.strengths, 8, 600),
      weaknesses: strings(item.weaknesses, 8, 600),
      recommendations: strings(item.recommendations, 8, 600),
    };
  }
  return {
    global: {
      summary: cleanText(input.summary, 3000) ?? fallback.global.summary,
      strengths: strings(input.strengths, 10, 800),
      weaknesses: strings(input.weaknesses, 10, 800),
      rootCause: cleanText(input.rootCause, 2000) ?? '',
      keyMessages: strings(input.keyMessages, 5, 800),
      proposals: strings(input.proposals, 10, 600),
    },
    buildings,
    meta: { aiStatus: 'READY' },
  };
}

/** Contenu modifié par le conseiller : bornes et nettoyage (mêmes règles que l'IA). */
export function sanitizeEditedContent(raw: unknown, buildingIds: string[], meta: ReviewContent['meta']): ReviewContent {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const g = (input.global && typeof input.global === 'object' ? input.global : {}) as Record<string, unknown>;
  const b = (input.buildings && typeof input.buildings === 'object' ? input.buildings : {}) as Record<string, unknown>;
  const buildings: Record<string, BuildingContent> = {};
  for (const id of buildingIds) {
    const item = (b[id] && typeof b[id] === 'object' ? b[id] : {}) as Record<string, unknown>;
    buildings[id] = {
      strengths: strings(item.strengths, 15, 800),
      weaknesses: strings(item.weaknesses, 15, 800),
      recommendations: strings(item.recommendations, 15, 800),
    };
  }
  return {
    global: {
      summary: cleanText(g.summary, 4000) ?? '',
      strengths: strings(g.strengths, 15, 1000),
      weaknesses: strings(g.weaknesses, 15, 1000),
      rootCause: cleanText(g.rootCause, 3000) ?? '',
      keyMessages: strings(g.keyMessages, 6, 1000),
      proposals: strings(g.proposals, 15, 800),
    },
    buildings,
    meta,
  };
}

export { isTechnicalCategory };
