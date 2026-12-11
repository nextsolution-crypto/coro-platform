/**
 * Relevé technique → configurateur PMU/PSI : consigne pour CORO AI, schéma de
 * l'outil, contrôle strict de la réponse et fusion dans la configuration.
 * Fonctions pures, testables sans IA ni base.
 *
 * Principe : CORO AI ne propose que ce que le conseiller a dit (ou ce que
 * montre une photo qu'il a validée), avec la citation exacte ; chaque
 * proposition est vérifiée contre le questionnaire (clé connue, choix
 * existant, type) ; le conseiller coche ce qu'il garde.
 */

export const PREFILL_MODEL = 'claude-sonnet-4-6';
export const MAX_PREFILL_CHARS = 200_000;

export type QuestionField = {
  key: string;
  label?: string;
  type: string;
  options?: string[];
  schema?: QuestionField[];
};
export type QuestionSection = { id: string; title: string; fields: QuestionField[] };

export type PrefillNote = { index: number; recordedAt: Date | null; transcript: string };
export type PrefillPhoto = { index: number; title: string; note: string | null };

export type ProposalItem = {
  id: string;
  section: string;
  fieldKey: string;
  label: string;
  type: string;
  /** SET : remplace la valeur ; ADD : ajoute à la liste (cases ou lignes). */
  mode: 'SET' | 'ADD';
  value: unknown;
  current: unknown;
  source: { kind: 'NOTE' | 'PHOTO'; index: number };
  quote: string;
  confidence: number;
};

export type Proposal = { items: ProposalItem[]; unused: string[] };

const SCALAR_TYPES = new Set(['text', 'number', 'select', 'boolean', 'date', 'time']);

export function flattenFields(sections: QuestionSection[]) {
  const map = new Map<string, QuestionField & { section: string }>();
  for (const section of sections) for (const field of section.fields ?? []) map.set(field.key, { ...field, section: section.title });
  return map;
}

function describeField(field: QuestionField): string {
  const options = field.options?.length ? ` ; choix : ${field.options.map((o) => `« ${o} »`).join(', ')}` : '';
  if (field.type === 'dynamic_list') {
    const columns = (field.schema ?? []).map((c) => `${c.key} (${c.type}${c.options?.length ? ` : ${c.options.map((o) => `« ${o} »`).join(', ')}` : ''})`).join(' ; ');
    return `- ${field.key} [liste de lignes] ${field.label ?? ''} — colonnes : ${columns}`;
  }
  return `- ${field.key} [${field.type}] ${field.label ?? ''}${options}`;
}

function isEmpty(value: unknown) {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}

function shortValue(value: unknown) {
  const text = Array.isArray(value) ? `${value.length} élément(s)` : String(value);
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

export function buildPrefillPrompt(input: {
  documentType: string;
  projectName: string;
  buildingName: string | null;
  sections: QuestionSection[];
  config: Record<string, unknown>;
  notes: PrefillNote[];
  photos: PrefillPhoto[];
}) {
  const questionnaire = input.sections
    .map((s) => `## ${s.title}\n${s.fields.map(describeField).join('\n')}`)
    .join('\n\n');
  const filled = Object.entries(input.config)
    .filter(([key, value]) => !isEmpty(value) && !key.startsWith('_') && typeof value !== 'object')
    .map(([key, value]) => `- ${key} = ${shortValue(value)}`)
    .slice(0, 300)
    .join('\n');
  const lists = Object.entries(input.config)
    .filter(([, value]) => Array.isArray(value) && value.length && typeof value[0] === 'object')
    .map(([key, value]) => `- ${key} : ${(value as unknown[]).length} ligne(s) déjà saisie(s) : ${JSON.stringify(value).slice(0, 600)}`)
    .join('\n');
  const notes = input.notes
    .map((n) => `### Note ${n.index}${n.recordedAt ? ` (${n.recordedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC)` : ''}\n${n.transcript}`)
    .join('\n\n');
  const photos = input.photos.map((p) => `- Photo ${p.index} : ${p.title}${p.note ? ` — ${p.note}` : ''}`).join('\n');
  return `Tu assistes un conseiller en mesures d'urgence au Québec. Il vient de faire le relevé technique du bâtiment « ${input.buildingName ?? input.projectName} » pour un ${input.documentType}. Pendant la visite, il a dicté des notes (transcrites ci-dessous) et validé des photos.

Ta tâche : proposer des valeurs pour le questionnaire du configurateur, UNIQUEMENT à partir de ce que disent les notes ou les photos. Appelle l'outil "proposer_configuration".

Règles strictes :
1. N'invente rien. Chaque proposition doit reposer sur une phrase précise d'une note (ou sur le titre/la note d'une photo). Dans "quote", recopie mot pour mot le passage tiré du texte de la note (40 mots au plus), jamais l'en-tête « Note N » ni la date. Si ce n'est pas dit dans le texte, ne propose pas (ne déduis pas la date du relevé ni le type de document de l'en-tête).
2. "fieldKey" doit être une clé du questionnaire, telle quelle.
3. Pour un champ [select], la valeur doit être exactement l'un des choix (même orthographe). Si rien ne correspond clairement, ne propose pas ce champ.
4. [boolean] : true ou false seulement si la note l'affirme clairement (« il y a une génératrice » → true ; « pas de gaz naturel » → false).
5. [number] : un nombre seul, sans unité. [date] : AAAA-MM-JJ. [time] : HH:MM (24 h).
6. [checkbox_group] : une liste de choix existants, à ajouter.
7. [liste de lignes] : chaque nouvelle ligne à ajouter, avec seulement les colonnes indiquées ; n'ajoute pas une ligne déjà saisie.
8. Si une valeur est déjà saisie (liste ci-dessous) et que la note dit la même chose, ne la propose pas. Si la note la contredit, propose la nouvelle valeur.
9. "confidence" entre 0 et 1 : ta certitude que la valeur correspond au champ.
10. Dans "unused", résume en une phrase chaque information utile des notes qui ne correspond à aucun champ (pour que le conseiller l'ajoute lui-même).
11. Les textes proposés sont en français, sobres et factuels.

# Questionnaire du configurateur
${questionnaire}

# Valeurs déjà saisies
${filled || '(aucune)'}
${lists ? `\n# Listes déjà saisies\n${lists}` : ''}

# Notes du relevé
${notes || '(aucune)'}

# Photos validées
${photos || '(aucune)'}`;
}

export const PREFILL_TOOL = {
  name: 'proposer_configuration',
  description: 'Propositions de valeurs pour le configurateur, chacune appuyée par une citation des notes ou des photos du relevé.',
  input_schema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            fieldKey: { type: 'string' },
            value: { description: 'Valeur proposée : texte, nombre, booléen, liste de choix, ou liste de lignes (objets) pour une liste de lignes.' },
            sourceKind: { type: 'string', enum: ['NOTE', 'PHOTO'] },
            sourceIndex: { type: 'integer' },
            quote: { type: 'string' },
            confidence: { type: 'number' },
          },
          required: ['fieldKey', 'value', 'sourceKind', 'sourceIndex', 'quote', 'confidence'],
        },
      },
      unused: { type: 'array', items: { type: 'string' } },
    },
    required: ['items'],
  },
} as const;

const norm = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Choix existant correspondant (accents et apostrophes ignorés), sinon null. */
export function matchOption(value: unknown, options: string[] | undefined): string | null {
  if (typeof value !== 'string' || !options?.length) return null;
  const wanted = norm(value);
  return options.find((o) => norm(o) === wanted) ?? null;
}

/** Valeur contrôlée selon le type du champ, ou undefined si elle ne convient pas. */
export function coerceValue(field: QuestionField, value: unknown): unknown {
  switch (field.type) {
    case 'text': {
      if (typeof value !== 'string' && typeof value !== 'number') return undefined;
      const text = String(value).trim().slice(0, 2000);
      return text || undefined;
    }
    case 'number': {
      const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(',', '.').replace(/\s/g, '')) : NaN;
      return Number.isFinite(n) && n >= 0 && n < 1e9 ? n : undefined;
    }
    case 'select':
      return matchOption(value, field.options) ?? undefined;
    case 'boolean':
      if (value === true || value === false) return value;
      if (value === 'true' || value === 'oui') return true;
      if (value === 'false' || value === 'non') return false;
      return undefined;
    case 'date':
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) && !Number.isNaN(Date.parse(value.trim())) ? value.trim() : undefined;
    case 'time': {
      const m = typeof value === 'string' ? value.trim().match(/^(\d{1,2})[:h](\d{2})$/) : null;
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return undefined;
      return `${m[1].padStart(2, '0')}:${m[2]}`;
    }
    case 'checkbox_group': {
      const list = Array.isArray(value) ? value : [value];
      const picked = Array.from(new Set(list.map((v) => matchOption(v, field.options)).filter((v): v is string => !!v)));
      return picked.length ? picked : undefined;
    }
    case 'dynamic_list': {
      const rows = (Array.isArray(value) ? value : [value]).filter((r) => r && typeof r === 'object' && !Array.isArray(r)) as Record<string, unknown>[];
      const columns = field.schema ?? [];
      const clean = rows
        .map((row) => {
          const out: Record<string, unknown> = {};
          for (const column of columns) {
            if (!(column.key in row)) continue;
            const v = coerceValue(column, row[column.key]);
            if (v !== undefined) out[column.key] = v;
          }
          return out;
        })
        .filter((row) => Object.keys(row).length > 0)
        .slice(0, 50);
      return clean.length ? clean : undefined;
    }
    default:
      return undefined;
  }
}

function sameValue(a: unknown, b: unknown) {
  if (typeof a === 'string' && typeof b === 'string') return norm(a) === norm(b);
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * La citation vient-elle vraiment de la source ? Chaque morceau (séparé par
 * des points de suspension) doit s'y retrouver, accents et ponctuation
 * ignorés. Écarte les valeurs déduites d'ailleurs (date, en-tête de note…).
 */
export function quoteFound(quote: string, source: string) {
  const clean = (v: string) => norm(v).replace(/[«»"“”.,;:!?()[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  const haystack = clean(source);
  const parts = quote.split(/\.\.\.|…/).map(clean).filter((p) => p.length >= 3);
  return parts.length > 0 && parts.every((p) => haystack.includes(p));
}

/** Nettoie la réponse de l'IA : rien qui ne corresponde pas au questionnaire ou aux sources. */
export function sanitizeProposal(
  raw: unknown,
  sections: QuestionSection[],
  config: Record<string, unknown>,
  counts: { notes: number; photos: number },
  sources?: { notes: string[]; photos: string[] },
): Proposal {
  const fields = flattenFields(sections);
  const input = (raw ?? {}) as { items?: unknown; unused?: unknown };
  const items: ProposalItem[] = [];
  const seen = new Set<string>();
  for (const entry of Array.isArray(input.items) ? input.items.slice(0, 400) : []) {
    const e = entry as { fieldKey?: unknown; value?: unknown; sourceKind?: unknown; sourceIndex?: unknown; quote?: unknown; confidence?: unknown };
    if (typeof e.fieldKey !== 'string') continue;
    const field = fields.get(e.fieldKey);
    if (!field) continue;
    const kind = e.sourceKind === 'PHOTO' ? 'PHOTO' : 'NOTE';
    const index = Number(e.sourceIndex);
    const max = kind === 'PHOTO' ? counts.photos : counts.notes;
    if (!Number.isInteger(index) || index < 1 || index > max) continue;
    const quote = typeof e.quote === 'string' ? e.quote.trim().slice(0, 400) : '';
    if (!quote) continue;
    if (sources && !quoteFound(quote, (kind === 'PHOTO' ? sources.photos : sources.notes)[index - 1] ?? '')) continue;
    const value = coerceValue(field, e.value);
    if (value === undefined) continue;
    const current = config[field.key];
    const mode: ProposalItem['mode'] = field.type === 'checkbox_group' || field.type === 'dynamic_list' ? 'ADD' : 'SET';
    if (mode === 'SET' && !isEmpty(current) && sameValue(current, value)) continue;
    if (mode === 'ADD' && field.type === 'checkbox_group') {
      const existing = Array.isArray(current) ? current : [];
      const fresh = (value as string[]).filter((v) => !existing.some((x) => sameValue(x, v)));
      if (!fresh.length) continue;
      (value as string[]).splice(0, (value as string[]).length, ...fresh);
    }
    const dedupe = mode === 'SET' ? field.key : `${field.key}:${JSON.stringify(value)}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    items.push({
      id: `p${items.length + 1}`,
      section: field.section,
      fieldKey: field.key,
      label: field.label ?? field.key,
      type: field.type,
      mode,
      value,
      current: isEmpty(current) ? null : current,
      source: { kind, index },
      quote,
      confidence: Math.min(1, Math.max(0, Number(e.confidence) || 0)),
    });
  }
  const unused = Array.isArray(input.unused)
    ? input.unused.filter((u): u is string => typeof u === 'string' && !!u.trim()).map((u) => u.trim().slice(0, 300)).slice(0, 40)
    : [];
  return { items, unused };
}

/** Applique les éléments retenus à la configuration (copie) : remplace ou ajoute. */
export function applyItems(config: Record<string, unknown>, items: ProposalItem[]) {
  const next: Record<string, unknown> = { ...config };
  for (const item of items) {
    if (item.mode === 'SET') next[item.fieldKey] = item.value;
    else {
      const existing = Array.isArray(next[item.fieldKey]) ? (next[item.fieldKey] as unknown[]) : [];
      const added = (item.value as unknown[]).filter((v) => !existing.some((x) => sameValue(x, v)));
      next[item.fieldKey] = [...existing, ...added];
    }
  }
  return next;
}
