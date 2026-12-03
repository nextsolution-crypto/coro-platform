/**
 * Pré-remplissage d'un rapport d'exercice par CORO AI à partir des notes vocales
 * et des transcriptions importées. Fonctions pures : schéma de l'outil, consigne,
 * et nettoyage strict de la réponse avant qu'un humain la valide.
 */

export const PREFILL_MODEL = 'claude-sonnet-4-6';
export const NOTE_TAGS = ['NOTE', 'INPUT', 'RESPONSE', 'POSITIVE', 'GAP'] as const;
export type NoteTag = (typeof NOTE_TAGS)[number];
export const PRIORITIES = ['Élevée', 'Moyenne', 'Faible'] as const;
export const RATINGS = [
  'Excellent',
  'Satisfaisant',
  'À améliorer',
  'Insatisfaisant',
] as const;

export const TAG_LABELS: Record<NoteTag, string> = {
  NOTE: 'Note libre',
  INPUT: 'Intrant (injecté par l’animateur)',
  RESPONSE: 'Réaction des participants',
  POSITIVE: 'Point positif',
  GAP: 'Lacune',
};

export interface PrefillNote {
  index: number;
  kind: string;
  tag: string;
  recordedAt: Date | null;
  fileName: string | null;
  transcript: string;
}

export interface PrefillContext {
  type: string;
  activityLabel: string;
  buildingName: string;
  clientName: string | null;
  scheduledAt: Date | null;
  existingParticipants: string[];
  existingFindings: number;
}

export interface PrefillProposal {
  summaryTitle: string | null;
  scenario: string | null;
  positiveIntro: string | null;
  globalRating: string | null;
  conclusion: string | null;
  durationMinutes: number | null;
  participants: Array<{
    name: string;
    teamFunction: string | null;
    simulatedRole: string | null;
    observations: string | null;
    sourceNotes: number[];
  }>;
  timeline: Array<{
    time: string | null;
    type: 'INPUT' | 'RESPONSE';
    event: string;
    description: string | null;
    sourceNotes: number[];
  }>;
  positives: Array<{
    theme: string | null;
    title: string;
    description: string;
    sourceNotes: number[];
  }>;
  gaps: Array<{
    ref: string;
    theme: string | null;
    title: string;
    description: string;
    priority: string | null;
    impact: string | null;
    recommendation: string | null;
    sourceNotes: number[];
  }>;
  actions: Array<{
    title: string;
    description: string | null;
    gapRef: string | null;
    assignedTo: string | null;
    priority: string | null;
  }>;
  missingInformation: string[];
}

const nullableString = { type: ['string', 'null'] } as const;
const sourceNotes = {
  type: 'array',
  items: { type: 'integer' },
  description: 'Numéros des notes [N] qui justifient cet élément.',
} as const;

export const PREFILL_TOOL = {
  name: 'proposer_rapport_exercice',
  description:
    "Propose le contenu du rapport d'exercice, section par section, uniquement à partir des notes fournies.",
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'summaryTitle',
      'scenario',
      'positiveIntro',
      'globalRating',
      'conclusion',
      'durationMinutes',
      'participants',
      'timeline',
      'positives',
      'gaps',
      'actions',
      'missingInformation',
    ],
    properties: {
      summaryTitle: nullableString,
      scenario: {
        ...nullableString,
        description: "Contexte, scénario et objectif de l'exercice.",
      },
      positiveIntro: {
        ...nullableString,
        description: "Une ou deux phrases d'introduction aux points positifs.",
      },
      globalRating: {
        type: ['string', 'null'],
        enum: [...RATINGS, null],
      },
      conclusion: nullableString,
      durationMinutes: { type: ['integer', 'null'] },
      participants: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'teamFunction', 'simulatedRole', 'observations', 'sourceNotes'],
          properties: {
            name: { type: 'string', description: 'Nom ou fonction tel que dit dans les notes.' },
            teamFunction: nullableString,
            simulatedRole: nullableString,
            observations: nullableString,
            sourceNotes,
          },
        },
      },
      timeline: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['time', 'type', 'event', 'description', 'sourceNotes'],
          properties: {
            time: { ...nullableString, description: 'Heure HH:MM si elle est connue, sinon null.' },
            type: { type: 'string', enum: ['INPUT', 'RESPONSE'] },
            event: { type: 'string' },
            description: nullableString,
            sourceNotes,
          },
        },
      },
      positives: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['theme', 'title', 'description', 'sourceNotes'],
          properties: {
            theme: nullableString,
            title: { type: 'string' },
            description: { type: 'string' },
            sourceNotes,
          },
        },
      },
      gaps: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['ref', 'theme', 'title', 'description', 'priority', 'impact', 'recommendation', 'sourceNotes'],
          properties: {
            ref: { type: 'string', description: 'L1, L2, L3…' },
            theme: nullableString,
            title: { type: 'string' },
            description: { type: 'string' },
            priority: { type: ['string', 'null'], enum: [...PRIORITIES, null] },
            impact: nullableString,
            recommendation: nullableString,
            sourceNotes,
          },
        },
      },
      actions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'description', 'gapRef', 'assignedTo', 'priority'],
          properties: {
            title: { type: 'string' },
            description: nullableString,
            gapRef: { ...nullableString, description: 'Référence de la lacune traitée (L1…).' },
            assignedTo: nullableString,
            priority: { type: ['string', 'null'], enum: [...PRIORITIES, null] },
          },
        },
      },
      missingInformation: {
        type: 'array',
        items: { type: 'string' },
        description: "Informations utiles au rapport qui n'apparaissent pas dans les notes.",
      },
    },
  },
} as const;

const TYPE_LABELS: Record<string, string> = {
  EVACUATION: "exercice d'évacuation",
  TABLETOP: 'exercice de table (simulation)',
};

export function buildPrefillPrompt(context: PrefillContext, notes: PrefillNote[]) {
  const header = [
    `Type : ${TYPE_LABELS[context.type] ?? context.type}`,
    `Activité : ${context.activityLabel}`,
    `Bâtiment : ${context.buildingName}`,
    context.clientName ? `Client : ${context.clientName}` : null,
    context.scheduledAt
      ? `Date prévue : ${context.scheduledAt.toISOString().slice(0, 10)}`
      : null,
    context.existingParticipants.length
      ? `Participants déjà inscrits au rapport : ${context.existingParticipants.join(', ')}`
      : null,
  ]
    .filter(Boolean)
    .join('\n');
  const body = notes
    .map((note) => {
      const when = note.recordedAt
        ? note.recordedAt.toISOString().slice(11, 16) + ' UTC'
        : 'heure inconnue';
      const origin =
        note.kind === 'AUDIO'
          ? 'note vocale'
          : note.kind === 'PDF'
            ? `transcription importée${note.fileName ? ` (${note.fileName})` : ''}`
            : 'texte saisi';
      const tag = TAG_LABELS[note.tag as NoteTag] ?? 'Note libre';
      return `[${note.index}] ${origin} · ${when} · étiquette : ${tag}\n${note.transcript}`;
    })
    .join('\n\n---\n\n');
  return `Tu es CORO AI, assistant d'un conseiller en mesures d'urgence au Québec. Tu prépares le brouillon d'un rapport d'exercice à partir des notes de terrain du conseiller. Le conseiller relira et validera chaque élément.

Règles :
- N'utilise que ce qui est dit dans les notes. N'invente aucun nom, heure, chiffre, lieu ni constat. Si une information manque, laisse le champ à null et ajoute-la dans missingInformation.
- Écris en français professionnel, clair et factuel, à la troisième personne, comme dans un rapport remis au client.
- Reformule le langage oral (hésitations, répétitions) sans changer le sens.
- Chronologie : un intrant (INPUT) est une information ou un événement injecté par l'animateur ou survenu ; une réaction (RESPONSE) est ce que les participants ont fait. Garde l'ordre des notes. Les heures des notes vocales sont en UTC : convertis-les à l'heure de l'Est (UTC-5 en hiver, UTC-4 en été) seulement si le contexte le permet, sinon reprends l'heure dite dans la note.
- Points positifs : regroupe-les par thème lorsque c'est utile (ex. alerte, évacuation, rassemblement, communication, rôles).
- Lacunes : numérote-les L1, L2… ; pour chacune, priorité (Élevée, Moyenne, Faible), impact sur la sécurité ou la conformité, et recommandation concrète.
- Actions : une action par recommandation importante, liée à sa lacune par gapRef. Ne mets un responsable que s'il est nommé dans les notes.
- globalRating : seulement si les notes permettent de juger l'ensemble, sinon null.
- Les étiquettes des notes (Intrant, Réaction, Point positif, Lacune) sont des indices posés par le conseiller : respecte-les sauf contradiction évidente.
- Indique dans sourceNotes les numéros [N] des notes utilisées pour chaque élément.

Contexte de l'exercice :
${header}

Notes du conseiller :

${body}

Réponds uniquement en appelant l'outil proposer_rapport_exercice.`;
}

const ALLOWED_EXTRA = new Set('’‘“”–—…•œŒ€«»'.split(''));

/** Ne garde que des caractères imprimables compatibles avec le rendu PDF officiel. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const replaced = value
    .replace(/→|⇒/g, '->')
    .replace(/←/g, '<-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/[   ]/g, ' ');
  let out = '';
  for (const char of replaced) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '\n') out += '\n';
    else if (code < 0x20 || code === 0x7f) out += ' ';
    else if (code <= 0xff || ALLOWED_EXTRA.has(char)) out += char;
    else out += ' ';
  }
  const trimmed = out.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function pick<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function sources(value: unknown, noteCount: number): number[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value.filter(
        (n): n is number => Number.isInteger(n) && n >= 1 && n <= noteCount,
      ),
    ),
  ].slice(0, 20);
}

function list(value: unknown, max: number): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value
        .filter((v): v is Record<string, unknown> => !!v && typeof v === 'object')
        .slice(0, max)
    : [];
}

/** Valide et borne la proposition de l'IA ; tout ce qui sort du gabarit est écarté. */
export function sanitizeProposal(raw: unknown, noteCount: number): PrefillProposal {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const duration = Number(input.durationMinutes);
  const gaps = list(input.gaps, 60)
    .map((gap) => ({
      ref: '',
      originalRef: typeof gap.ref === 'string' ? gap.ref.trim() : '',
      theme: cleanText(gap.theme, 120),
      title: cleanText(gap.title, 300),
      description: cleanText(gap.description, 4000),
      priority: pick(gap.priority, PRIORITIES),
      impact: cleanText(gap.impact, 2000),
      recommendation: cleanText(gap.recommendation, 4000),
      sourceNotes: sources(gap.sourceNotes, noteCount),
    }))
    .filter((gap) => gap.title && gap.description)
    .map((gap, index) => ({ ...gap, ref: `L${index + 1}` }));
  // Les lacunes sont renumérotées L1… ; les actions suivent la nouvelle numérotation.
  const refMap = new Map(
    gaps.filter((g) => g.originalRef).map((g) => [g.originalRef, g.ref]),
  );
  return {
    summaryTitle: cleanText(input.summaryTitle, 300),
    scenario: cleanText(input.scenario, 8000),
    positiveIntro: cleanText(input.positiveIntro, 3000),
    globalRating: pick(input.globalRating, RATINGS),
    conclusion: cleanText(input.conclusion, 8000),
    durationMinutes:
      Number.isInteger(duration) && duration > 0 && duration <= 10080 ? duration : null,
    participants: list(input.participants, 150)
      .map((p) => ({
        name: cleanText(p.name, 200),
        teamFunction: cleanText(p.teamFunction, 200),
        simulatedRole: cleanText(p.simulatedRole, 200),
        observations: cleanText(p.observations, 3000),
        sourceNotes: sources(p.sourceNotes, noteCount),
      }))
      .filter((p): p is PrefillProposal['participants'][number] => !!p.name),
    timeline: list(input.timeline, 300)
      .map((t) => ({
        time:
          typeof t.time === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(t.time.trim())
            ? t.time.trim().padStart(5, '0')
            : null,
        type: (t.type === 'INPUT' ? 'INPUT' : 'RESPONSE') as 'INPUT' | 'RESPONSE',
        event: cleanText(t.event, 450),
        description: cleanText(t.description, 4000),
        sourceNotes: sources(t.sourceNotes, noteCount),
      }))
      .filter((t): t is PrefillProposal['timeline'][number] => !!t.event),
    positives: list(input.positives, 80)
      .map((p) => ({
        theme: cleanText(p.theme, 120),
        title: cleanText(p.title, 300),
        description: cleanText(p.description, 4000),
        sourceNotes: sources(p.sourceNotes, noteCount),
      }))
      .filter(
        (p): p is PrefillProposal['positives'][number] => !!p.title && !!p.description,
      ),
    gaps: gaps.map(({ originalRef: _o, ...gap }) => gap) as PrefillProposal['gaps'],
    actions: list(input.actions, 120)
      .map((a) => {
        const ref = typeof a.gapRef === 'string' ? a.gapRef.trim() : '';
        return {
          title: cleanText(a.title, 450),
          description: cleanText(a.description, 4000),
          gapRef: refMap.get(ref) ?? null,
          assignedTo: cleanText(a.assignedTo, 250),
          priority: pick(a.priority, PRIORITIES),
        };
      })
      .filter((a) => !!a.title)
      .map((a) => ({ ...a, title: a.title as string })),
    missingInformation: (Array.isArray(input.missingInformation)
      ? input.missingInformation
      : []
    )
      .map((m) => cleanText(m, 300))
      .filter((m): m is string => !!m)
      .slice(0, 20),
  };
}
