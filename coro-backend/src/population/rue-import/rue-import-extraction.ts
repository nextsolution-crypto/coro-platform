import type { ExtractedPage } from '../../knowledge/knowledge.types';
import {
  ASSET_TYPES,
  AUTHORITY_TYPES,
  MEASURE_PHASES,
  PROTECTIVE_ACTIONS,
  SCENARIO_TYPES,
  ZONE_PURPOSES,
} from '../rue-configuration/rue-configuration.fields';

// Extraction des données RUE d'un document du client (PUE, analyse de
// dispersion) par CORO AI. L'IA ne fait que proposer : chaque élément porte
// ses pages et une courte citation pour que le client vérifie, et rien n'est
// appliqué sans son choix. Les valeurs sont bornées et nettoyées ici.

export const RUE_IMPORT_MODEL = 'claude-sonnet-4-6';
export const RUE_IMPORT_OPERATION = 'RUE_DOCUMENT_EXTRACTION';
/** ~90 000 jetons de texte au plus ; au-delà, le document est tronqué (signalé). */
export const MAX_DOCUMENT_CHARS = 350_000;

export type ProposalItem = { id: string; pages: number[]; quote: string | null; [key: string]: unknown };
export type RueProposal = {
  summary: string | null;
  assessment: ProposalItem | null;
  substances: ProposalItem[];
  containers: ProposalItem[];
  scenarios: ProposalItem[];
  zones: ProposalItem[];
  measures: ProposalItem[];
  assets: ProposalItem[];
  authorities: ProposalItem[];
  warnings: string[];
};

const page = { type: 'array', items: { type: 'integer' }, description: 'Pages du document où l’information apparaît.' };
const quote = { type: 'string', description: 'Citation exacte et courte (200 caractères au plus) qui appuie l’élément.' };
const str = { type: 'string' };
const num = { type: 'number' };

export const RUE_IMPORT_TOOL = {
  name: 'proposer_donnees_rue',
  description: 'Renvoie les données RUE trouvées dans le document, sans rien inventer.',
  input_schema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'Deux phrases : de quel document il s’agit et ce qu’il contient.' },
      assessment: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['CONFIRMED_SUBJECT', 'CONFIRMED_NOT_SUBJECT', 'ASSESSMENT_IN_PROGRESS'] },
          reference: str, pages: page, quote,
        },
      },
      substances: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: str, casNumber: { type: 'string', description: 'Numéro CAS, ex. 7664-41-7.' },
            schedulePart: { type: 'integer', description: 'Partie de l’annexe 1 (1 ou 2) si le document la donne.' },
            maximumQuantityTonnes: { type: 'number', description: 'Quantité maximale prévue sur le site, en tonnes.' },
            concentrationPercent: num, pages: page, quote,
          },
          required: ['name', 'pages'],
        },
      },
      containers: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            substanceCasNumber: str, name: str, code: str,
            maximumCapacityTonnes: num, maximumExpectedQuantityTonnes: num, locationDescription: str, pages: page, quote,
          },
          required: ['name', 'pages'],
        },
      },
      scenarios: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            key: { type: 'string', description: 'Identifiant court (S1, S2…) repris par les zones et mesures.' },
            nameFR: str, type: { type: 'string', enum: [...SCENARIO_TYPES] }, substanceCasNumber: str, eventType: str,
            releaseDescription: str, potentialEffects: str,
            impactDistanceKm: { type: 'number', description: 'Distance jusqu’au seuil retenu, en km.' },
            dispersionModelName: str, dispersionModelVersion: str,
            dispersionStudyTitle: { type: 'string', description: 'Titre du rapport, tel qu’en page titre.' },
            dispersionStudyReference: { type: 'string', description: 'Auteur ou firme et numéro de dossier ou de projet du rapport.' },
            dispersionStudyDate: { type: 'string', description: 'AAAA-MM-JJ' },
            toxicEndpointName: str, toxicEndpointConcentrationPpm: num, toxicEndpointAveragingTimeSeconds: num,
            windSpeedMetersPerSecond: num, atmosphericStabilityClass: str, releaseDurationSeconds: num, receptorHeightMeters: num,
            severeDistanceKm: { type: 'number', description: 'Distance au seuil d’effets graves (AEGL-3, ERPG-3), en km, si le document la donne.' },
            severeEndpointName: str,
            awarenessDistanceKm: { type: 'number', description: 'Distance au seuil de sensibilisation (AEGL-1, ERPG-1), en km, si le document la donne.' },
            awarenessEndpointName: str,
            dispersionAssumptions: str, dispersionLimitations: str,
            defaultProtectiveAction: { type: 'string', enum: [...PROTECTIVE_ACTIONS] },
            publicInstructionFR: { type: 'string', description: 'Consigne au public telle qu’écrite dans le document seulement.' },
            pages: page, quote,
          },
          required: ['key', 'nameFR', 'pages'],
        },
      },
      zones: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            scenarioKey: str, code: str, nameFR: str,
            maxDistanceKm: { type: 'number', description: 'Rayon autour du site, en km.' },
            purpose: { type: 'string', enum: [...ZONE_PURPOSES] },
            protectiveAction: { type: 'string', enum: [...PROTECTIVE_ACTIONS] },
            instructionFR: str, determinationMethod: str, pages: page, quote,
          },
          required: ['scenarioKey', 'nameFR', 'maxDistanceKm', 'pages'],
        },
      },
      measures: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            scenarioKey: str, phase: { type: 'string', enum: [...MEASURE_PHASES] }, titleFR: str,
            descriptionFR: str, responsiblePosition: str, pages: page, quote,
          },
          required: ['scenarioKey', 'phase', 'titleFR', 'pages'],
        },
      },
      assets: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: [...ASSET_TYPES] }, name: str,
            description: { type: 'string', description: 'Distance et direction depuis le site si le document les donne (ex. « 1,5 km à l’ouest »).' },
            address: str, city: str,
            latitude: num, longitude: num, estimatedOccupancy: num, publicPhone: str, pages: page, quote,
          },
          required: ['type', 'name', 'pages'],
        },
      },
      authorities: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: [...AUTHORITY_TYPES] }, name: str, jurisdiction: str,
            publicPhone: str, publicEmail: str, roleDescription: str, pages: page, quote,
          },
          required: ['type', 'name', 'pages'],
        },
      },
      warnings: {
        type: 'array',
        items: { type: 'string' },
        description: 'Contradictions, données manquantes ou ambiguës à signaler au client.',
      },
    },
    required: ['summary', 'substances', 'scenarios', 'zones', 'warnings'],
  },
} as const;

/** Texte paginé pour l'IA, borné en longueur. */
export function buildDocumentText(pages: ExtractedPage[]): { text: string; truncated: boolean } {
  let text = '';
  let truncated = false;
  for (const p of pages) {
    const chunk = `\n\n=== PAGE ${p.pageNumber} ===\n${p.text.trim()}`;
    if (text.length + chunk.length > MAX_DOCUMENT_CHARS) {
      text += chunk.slice(0, Math.max(0, MAX_DOCUMENT_CHARS - text.length));
      truncated = true;
      break;
    }
    text += chunk;
  }
  return { text, truncated };
}

export function buildRuePrompt(input: { fileName: string; buildingName: string; documentKind: string; text: string; truncated: boolean }) {
  return [
    `Tu aides un exploitant à paramétrer Sentinelle Population (alertes à la population) à partir de son document « ${input.fileName} »`,
    `(${input.documentKind === 'DISPERSION' ? 'analyse de dispersion' : 'plan d’urgence environnementale'}) pour le site « ${input.buildingName} ».`,
    'Le cadre est le Règlement sur les urgences environnementales (DORS/2019-51) du Canada.',
    '',
    'Règles :',
    '- Ne propose QUE ce qui est écrit dans le document. N’invente, n’estime et ne complète rien. En cas de doute, n’inclus pas l’élément et ajoute un avertissement.',
    '- Un gabarit peut contenir des espaces réservés entre crochets (« [Quantité réelle] tm », « [distance] km », « [Nom] ») : ce ne sont PAS des valeurs. Ignore-les et signale dans warnings les sections laissées en gabarit.',
    '- Les tableaux en anglais produits par un logiciel de modélisation (Phast, ALOHA, RMP*Comp) en annexe sont des sources valables ; le corps du rapport prime s’il y a un écart.',
    '- Chaque élément cite ses pages (marqueurs « === PAGE n === ») et une citation exacte et courte.',
    '- Convertis les unités : quantités en tonnes (« tm » = tonnes métriques ; 1 kg = 0,001 t ; 1 lb = 0,000453592 t), distances en kilomètres (3 714,32 m = 3,71432 km), durées en secondes, vent en m/s. Ne convertis que si l’unité d’origine est claire. Si deux quantités sont données (lb et kg), garde la valeur métrique.',
    '- Seuil toxique : nom (AEGL-2, ERPG-2…), concentration en ppm et durée de moyenne réellement utilisée dans le modèle (ex. « Toxic averaging time 600 s »), pas la durée nominale du seuil.',
    '- Référence de l’étude, pour chaque scénario modélisé : titre du rapport (dispersionStudyTitle), auteur ou firme avec numéro de dossier ou de projet (dispersionStudyReference, ex. « Pinchin Ltd., dossier 0337180.008 ») et date du rapport (dispersionStudyDate, AAAA-MM-JJ). Ces informations sont souvent en page titre, en en-tête ou en pied de page : cherche-les et remplis-les dès qu’elles sont écrites.',
    '- Distances par niveau d’effet, si le document les donne : effets graves (AEGL-3, ERPG-3) dans severeDistanceKm, seuil retenu (AEGL-2, ERPG-2) dans impactDistanceKm, sensibilisation (AEGL-1, ERPG-1) dans awarenessDistanceKm, avec le nom de chaque seuil. Ne déduis jamais une distance manquante.',
    '- Type de scénario : WORST_CASE ou ALTERNATIVE seulement si le document le dit pour ce scénario précis ; sinon OTHER. S’il y a des termes ambigus (« pire scénario crédible », « alternatif de pire cas »), garde OTHER et explique dans warnings.',
    '- Zones : un rayon autour du site (maxDistanceKm). La « zone de planification des mesures d’urgence » (ZPU) est une zone. Si le document donne une distance d’impact pour un scénario sans définir de zone, propose une zone « Z1 » de ce rayon avec l’usage MODELED_IMPACT.',
    '- Substances : nom et numéro CAS tels qu’écrits.',
    '- Milieu environnant : établissements nommés (écoles, hôpitaux, garderies, résidences pour aînés) et récepteurs décrits (secteur résidentiel, autoroute, parc, terres agricoles), avec distance et direction dans description. Pas de coordonnées GPS sauf si le document les donne.',
    '- Autorités et organismes : seulement ceux nommés, avec leurs numéros publics (municipalité, service incendie, Urgence-Environnement, CANUTEC…).',
    '- Signale dans warnings : contradictions, valeurs illisibles, hypothèses de dispersion absentes, document daté de plus de 5 ans.',
    input.truncated ? '- Le document a été tronqué : signale-le dans warnings.' : '',
    '',
    'Document :',
    input.text,
  ].filter((line) => line !== '').join('\n');
}

// ── Nettoyage ──────────────────────────────────────────────────────────────

const text = (value: unknown, max: number) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed ? trimmed.slice(0, max) : null;
};
const longText = (value: unknown, max: number) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
};
const number = (value: unknown, min: number, max: number) => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(',', '.')) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const integer = (value: unknown, min: number, max: number) => {
  const n = number(value, min, max);
  return n === null ? null : Math.round(n);
};
const oneOf = <T extends readonly string[]>(value: unknown, allowed: T) =>
  (allowed as readonly string[]).includes(value as string) ? (value as T[number]) : null;
const pagesOf = (value: unknown, pageCount: number) =>
  Array.isArray(value)
    ? [...new Set(value.map((v) => integer(v, 1, pageCount)).filter((v): v is number => v !== null))].sort((a, b) => a - b).slice(0, 12)
    : [];
const cas = (value: unknown) => {
  const t = text(value, 20);
  return t && /^\d{2,7}-\d{2}-\d$/.test(t) ? t : null;
};
const list = (value: unknown, max: number) => (Array.isArray(value) ? value.slice(0, max) : []);
const keep = (item: Record<string, unknown>) => Object.fromEntries(Object.entries(item).filter(([, v]) => v !== null));

export function sanitizeRueProposal(raw: unknown, pageCount: number): RueProposal {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const base = (prefix: string, i: number, item: any) => ({
    id: `${prefix}${i + 1}`,
    pages: pagesOf(item?.pages, pageCount),
    quote: text(item?.quote, 240),
  });

  const a = input.assessment;
  const assessmentStatus = oneOf(a?.status, ['CONFIRMED_SUBJECT', 'CONFIRMED_NOT_SUBJECT', 'ASSESSMENT_IN_PROGRESS'] as const);
  const assessment = assessmentStatus
    ? ({ ...base('a', 0, a), assessmentStatus, assessmentReference: text(a?.reference, 300) } as ProposalItem)
    : null;

  const substances = list(input.substances, 40)
    .map((s, i) => keep({ ...base('sub', i, s), name: text(s?.name, 200), casNumber: cas(s?.casNumber), schedulePart: integer(s?.schedulePart, 1, 2),
      maximumQuantityTonnes: number(s?.maximumQuantityTonnes, 0, 100_000_000), concentrationPercent: number(s?.concentrationPercent, 0, 100) }) as ProposalItem)
    .filter((s) => s.name);

  const containers = list(input.containers, 80)
    .map((c, i) => keep({ ...base('ct', i, c), substanceCasNumber: cas(c?.substanceCasNumber), name: text(c?.name, 160), code: text(c?.code, 40),
      maximumCapacityTonnes: number(c?.maximumCapacityTonnes, 0, 100_000_000), maximumExpectedQuantityTonnes: number(c?.maximumExpectedQuantityTonnes, 0, 100_000_000),
      locationDescription: text(c?.locationDescription, 300) }) as ProposalItem)
    .filter((c) => c.name);

  const scenarioKeys = new Set<string>();
  const scenarios = list(input.scenarios, 20)
    .map((s, i) => {
      let key = text(s?.key, 20) ?? `S${i + 1}`;
      if (scenarioKeys.has(key)) key = `${key}-${i + 1}`;
      scenarioKeys.add(key);
      const date = text(s?.dispersionStudyDate, 10);
      return keep({
        ...base('sc', i, s), key, nameFR: text(s?.nameFR, 200), type: oneOf(s?.type, SCENARIO_TYPES), substanceCasNumber: cas(s?.substanceCasNumber),
        eventType: text(s?.eventType, 120), releaseDescription: longText(s?.releaseDescription, 4000), potentialEffects: longText(s?.potentialEffects, 4000),
        impactDistanceKm: number(s?.impactDistanceKm, 0, 500), dispersionModelName: text(s?.dispersionModelName, 120),
        dispersionModelVersion: text(s?.dispersionModelVersion, 60), dispersionStudyTitle: text(s?.dispersionStudyTitle, 300),
        dispersionStudyReference: text(s?.dispersionStudyReference, 300),
        dispersionStudyDate: date && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : null,
        toxicEndpointName: text(s?.toxicEndpointName, 120), toxicEndpointConcentrationPpm: number(s?.toxicEndpointConcentrationPpm, 0, 1_000_000),
        toxicEndpointAveragingTimeSeconds: integer(s?.toxicEndpointAveragingTimeSeconds, 0, 86_400 * 30),
        windSpeedMetersPerSecond: number(s?.windSpeedMetersPerSecond, 0, 100), atmosphericStabilityClass: text(s?.atmosphericStabilityClass, 10),
        severeDistanceKm: number(s?.severeDistanceKm, 0, 500), severeEndpointName: text(s?.severeEndpointName, 120),
        awarenessDistanceKm: number(s?.awarenessDistanceKm, 0, 500), awarenessEndpointName: text(s?.awarenessEndpointName, 120),
        releaseDurationSeconds: integer(s?.releaseDurationSeconds, 0, 86_400 * 30), receptorHeightMeters: number(s?.receptorHeightMeters, 0, 1000),
        dispersionAssumptions: longText(s?.dispersionAssumptions, 4000), dispersionLimitations: longText(s?.dispersionLimitations, 4000),
        defaultProtectiveAction: oneOf(s?.defaultProtectiveAction, PROTECTIVE_ACTIONS), publicInstructionFR: longText(s?.publicInstructionFR, 1000),
      }) as ProposalItem;
    })
    .filter((s) => s.nameFR);
  const knownKeys = new Set(scenarios.map((s) => s.key as string));

  const zones = list(input.zones, 60)
    .map((z, i) => {
      const code = (text(z?.code, 20) ?? `Z${i + 1}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20) || `Z${i + 1}`;
      return keep({ ...base('z', i, z), scenarioKey: text(z?.scenarioKey, 20), code, nameFR: text(z?.nameFR, 160),
        maxDistanceKm: number(z?.maxDistanceKm, 0.01, 500), purpose: oneOf(z?.purpose, ZONE_PURPOSES),
        protectiveAction: oneOf(z?.protectiveAction, PROTECTIVE_ACTIONS), instructionFR: longText(z?.instructionFR, 1000),
        determinationMethod: text(z?.determinationMethod, 300) }) as ProposalItem;
    })
    .filter((z) => z.nameFR && z.maxDistanceKm && knownKeys.has(z.scenarioKey as string));

  const measures = list(input.measures, 120)
    .map((m, i) => keep({ ...base('m', i, m), scenarioKey: text(m?.scenarioKey, 20), phase: oneOf(m?.phase, MEASURE_PHASES),
      titleFR: text(m?.titleFR, 200), descriptionFR: longText(m?.descriptionFR, 4000), responsiblePosition: text(m?.responsiblePosition, 160) }) as ProposalItem)
    .filter((m) => m.titleFR && m.phase && knownKeys.has(m.scenarioKey as string));

  const assets = list(input.assets, 120)
    .map((a2, i) => keep({ ...base('as', i, a2), type: oneOf(a2?.type, ASSET_TYPES), name: text(a2?.name, 200), description: text(a2?.description, 500), address: text(a2?.address, 300),
      city: text(a2?.city, 120), latitude: number(a2?.latitude, -90, 90), longitude: number(a2?.longitude, -180, 180),
      estimatedOccupancy: integer(a2?.estimatedOccupancy, 0, 10_000_000), publicPhone: text(a2?.publicPhone, 40) }) as ProposalItem)
    .filter((a2) => a2.name && a2.type);

  const authorities = list(input.authorities, 60)
    .map((au, i) => {
      const email = text(au?.publicEmail, 200);
      return keep({ ...base('au', i, au), type: oneOf(au?.type, AUTHORITY_TYPES), name: text(au?.name, 200), jurisdiction: text(au?.jurisdiction, 200),
        publicPhone: text(au?.publicPhone, 40), publicEmail: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
        roleDescription: text(au?.roleDescription, 1000) }) as ProposalItem;
    })
    .filter((au) => au.name && au.type);

  return {
    summary: text(input.summary, 600),
    assessment,
    substances,
    containers,
    scenarios,
    zones,
    measures,
    assets,
    authorities,
    warnings: list(input.warnings, 30).map((w) => text(w, 1200)).filter((w): w is string => !!w),
  };
}

/** « fichier.pdf, p. 3-4 » — provenance gardée sur chaque élément appliqué. */
export function sourceReference(fileName: string, pages: number[]) {
  if (!pages.length) return fileName.slice(0, 200);
  const label = pages.length === 1 ? `p. ${pages[0]}` : `p. ${pages.join(', ')}`;
  return `${fileName.slice(0, 180)}, ${label}`;
}
