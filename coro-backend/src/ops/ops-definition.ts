// ============================================================
// CORO Ops — définition d'un protocole (pure, sans base de données)
//
// Un protocole = des couloirs (les rôles de l'organigramme du plan) et des
// étapes reliées entre elles. Une étape démarre quand toutes les étapes dont
// elle dépend sont terminées ; un lien peut exiger la réponse « oui » ou
// « non » d'une condition. Une étape sans prérequis démarre au déclenchement.
// ============================================================

export const OPS_DEFINITION_SCHEMA = 1;

export type OpsStepKind = 'TASK' | 'CONDITION' | 'WAIT';
export type OpsEscalationLevel = 'ALTERNATE' | 'OPERATOR' | 'BUILDING_MANAGER';
export type OpsConditionPredicate =
  | 'IS_EXERCISE'
  | 'ORIGIN_FLOOR_KNOWN'
  | 'ALARM_STAGE_GENERAL'
  | 'ROLE_PRESENT'
  | 'OCCUPANTS_AT_LEAST'
  | 'OUTSIDE_BUSINESS_HOURS';

export interface OpsLane {
  roleCode: string;
  label: string;
  /** Libellé anglais du rôle (avis bilingues aux membres). */
  labelEN?: string;
}

export interface OpsStepOrigin {
  type: 'PLAN' | 'LIBRARY' | 'EDITOR';
  procedureCode?: string;
  roleCode?: string;
  stepIds?: string[];
}

export interface OpsPrerequisite {
  stepId: string;
  /** Pour un lien sortant d'une condition : branche exigée. */
  when?: 'YES' | 'NO';
}

export interface OpsStep {
  id: string;
  kind: OpsStepKind;
  /** Couloir (code de rôle) ; « SYSTEM » pour une condition ou une attente automatique. */
  lane: string;
  title: string;
  text?: string;
  /** Version anglaise (tirée du plan, ou proposée dans l'éditeur) ; à défaut, le français est repris. */
  titleEN?: string;
  textEN?: string;
  origin: OpsStepOrigin;
  after: OpsPrerequisite[];
  /** Accusé de réception exigé en secondes ; null = pas d'accusé (exécution seulement). */
  ackSeconds?: number | null;
  escalation?: OpsEscalationLevel[];
  condition?: { predicate: OpsConditionPredicate; roleCode?: string; minimum?: number };
  wait?: { mode: 'MANUAL' | 'DURATION'; seconds?: number; reminderSeconds?: number };
  /** Commencer par l'étage d'origine du signal (consigne transmise à l'intervenant). */
  originFloorFirst?: boolean;
}

export interface OpsDefinition {
  schema: number;
  lanes: OpsLane[];
  steps: OpsStep[];
}

export const SYSTEM_LANE = 'SYSTEM';
export const MAX_STEPS = 120;
export const MAX_TEXT = 2000;
export const MAX_TITLE = 160;
export const ACK_MIN_SECONDS = 30;
export const ACK_MAX_SECONDS = 3600;
const STEP_ID = /^[A-Za-z0-9_-]{1,64}$/;
const PREDICATES: OpsConditionPredicate[] = ['IS_EXERCISE', 'ORIGIN_FLOOR_KNOWN', 'ALARM_STAGE_GENERAL', 'ROLE_PRESENT', 'OCCUPANTS_AT_LEAST', 'OUTSIDE_BUSINESS_HOURS'];
const ESCALATIONS: OpsEscalationLevel[] = ['ALTERNATE', 'OPERATOR', 'BUILDING_MANAGER'];

export const CONDITION_LABELS: Record<OpsConditionPredicate, string> = {
  IS_EXERCISE: 'S’agit-il d’un exercice ?',
  ORIGIN_FLOOR_KNOWN: 'L’étage d’origine est-il connu ?',
  ALARM_STAGE_GENERAL: 'Est-ce l’alarme générale ?',
  ROLE_PRESENT: 'Un intervenant de ce rôle est-il présent ?',
  OCCUPANTS_AT_LEAST: 'Y a-t-il au moins N personnes présentes ?',
  OUTSIDE_BUSINESS_HOURS: 'Est-ce en dehors des heures ouvrables ?',
};

/**
 * Rôle du plan (organigramme) → rôle d'urgence Sentinelle des membres
 * présents. Un rôle sans correspondance est confié au coordonnateur, qui
 * délègue (comme le prévoit le plan).
 */
export const PLAN_ROLE_TO_SENTINELLE: Record<string, string> = {
  'ROLE-CU': 'COORDINATOR',
  'ROLE-EPI': 'EPI',
  'ROLE-RPR': 'ASSEMBLY_WARDEN',
  'ROLE-SS': 'EXIT_WARDEN',
  'ROLE-BRI': 'BRIGADIER',
  'ROLE-RS': 'SECTOR_WARDEN',
  'ROLE-RM': 'MECHANICAL_LEAD',
  'ROLE-CHE': 'SEARCHER',
  'ROLE-ACC': 'PNA_ESCORT',
};

/** Rôles tenus au poste (checklist de la console) plutôt que par un membre pointé. */
export const CONSOLE_ROLES = new Set(['ROLE-CU', 'ROLE-AS']);

export class OpsDefinitionError extends Error {
  constructor(message: string, readonly stepId?: string) {
    super(message);
  }
}

function clean(value: unknown, max: number): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Valide et normalise une définition reçue (éditeur ou générateur). Refuse
 * les cycles, les liens vers des étapes inconnues, une branche sur une étape
 * qui n'est pas une condition, et une condition sans branche.
 */
export function normalizeDefinition(raw: any): OpsDefinition {
  if (!raw || typeof raw !== 'object') throw new OpsDefinitionError('Définition absente.');
  const rawSteps: any[] = Array.isArray(raw.steps) ? raw.steps : [];
  if (rawSteps.length === 0) throw new OpsDefinitionError('Le protocole doit contenir au moins une étape.');
  if (rawSteps.length > MAX_STEPS) throw new OpsDefinitionError(`Au plus ${MAX_STEPS} étapes par protocole.`);

  const lanes: OpsLane[] = [];
  const laneCodes = new Set<string>();
  for (const lane of Array.isArray(raw.lanes) ? raw.lanes : []) {
    const roleCode = clean(lane?.roleCode, 32);
    if (!roleCode || laneCodes.has(roleCode)) continue;
    laneCodes.add(roleCode);
    const labelEN = clean(lane?.labelEN, 120);
    lanes.push({ roleCode, label: clean(lane?.label, 120) || roleCode, ...(labelEN ? { labelEN } : {}) });
  }

  const ids = new Set<string>();
  const steps: OpsStep[] = rawSteps.map((s) => {
    const id = String(s?.id ?? '');
    if (!STEP_ID.test(id)) throw new OpsDefinitionError('Identifiant d’étape invalide.', id);
    if (ids.has(id)) throw new OpsDefinitionError('Deux étapes portent le même identifiant.', id);
    ids.add(id);
    const kind: OpsStepKind = ['TASK', 'CONDITION', 'WAIT'].includes(s?.kind) ? s.kind : 'TASK';
    const lane = clean(s?.lane, 32) || SYSTEM_LANE;
    if (lane !== SYSTEM_LANE && !laneCodes.has(lane)) {
      laneCodes.add(lane);
      lanes.push({ roleCode: lane, label: lane });
    }
    const title = clean(s?.title, MAX_TITLE);
    if (!title) throw new OpsDefinitionError('Chaque étape doit avoir un titre.', id);
    const originType = ['PLAN', 'LIBRARY', 'EDITOR'].includes(s?.origin?.type) ? s.origin.type : 'EDITOR';
    const step: OpsStep = {
      id,
      kind,
      lane,
      title,
      text: clean(s?.text, MAX_TEXT) || undefined,
      ...(clean(s?.titleEN, MAX_TITLE) ? { titleEN: clean(s?.titleEN, MAX_TITLE) } : {}),
      ...(clean(s?.textEN, MAX_TEXT) ? { textEN: clean(s?.textEN, MAX_TEXT) } : {}),
      origin: {
        type: originType,
        ...(s?.origin?.procedureCode ? { procedureCode: clean(s.origin.procedureCode, 16) } : {}),
        ...(s?.origin?.roleCode ? { roleCode: clean(s.origin.roleCode, 32) } : {}),
        ...(Array.isArray(s?.origin?.stepIds) ? { stepIds: s.origin.stepIds.slice(0, 20).map((x: unknown) => clean(x, 80)).filter(Boolean) } : {}),
      },
      after: (Array.isArray(s?.after) ? s.after : []).slice(0, 20).map((p: any) => ({
        stepId: String(p?.stepId ?? ''),
        ...(p?.when === 'YES' || p?.when === 'NO' ? { when: p.when } : {}),
      })),
    };
    if (kind === 'TASK') {
      const ack = s?.ackSeconds;
      step.ackSeconds = ack == null || ack === '' ? null : Math.min(ACK_MAX_SECONDS, Math.max(ACK_MIN_SECONDS, Math.round(Number(ack) || 0)));
      const escalation = (Array.isArray(s?.escalation) ? s.escalation : []).filter((e: any) => ESCALATIONS.includes(e));
      step.escalation = Array.from(new Set<OpsEscalationLevel>(escalation));
      if (s?.originFloorFirst) step.originFloorFirst = true;
    }
    if (kind === 'CONDITION') {
      const predicate = s?.condition?.predicate;
      if (!PREDICATES.includes(predicate)) throw new OpsDefinitionError('Condition inconnue.', id);
      step.condition = { predicate };
      if (predicate === 'ROLE_PRESENT') {
        const roleCode = clean(s?.condition?.roleCode, 32);
        if (!roleCode) throw new OpsDefinitionError('Choisissez le rôle dont on vérifie la présence.', id);
        step.condition.roleCode = roleCode;
      }
      if (predicate === 'OCCUPANTS_AT_LEAST') {
        step.condition.minimum = Math.max(1, Math.min(100000, Math.round(Number(s?.condition?.minimum) || 1)));
      }
    }
    if (kind === 'WAIT') {
      const mode = s?.wait?.mode === 'DURATION' ? 'DURATION' : 'MANUAL';
      step.wait = { mode };
      if (mode === 'DURATION') {
        const seconds = Math.round(Number(s?.wait?.seconds) || 0);
        if (seconds < 10 || seconds > 24 * 3600) throw new OpsDefinitionError('Une attente dure de 10 secondes à 24 heures.', id);
        step.wait.seconds = seconds;
      }
      const reminder = Math.round(Number(s?.wait?.reminderSeconds) || 0);
      if (mode === 'MANUAL' && reminder >= 60) step.wait.reminderSeconds = Math.min(reminder, 6 * 3600);
    }
    return step;
  });

  const byId = new Map(steps.map((s) => [s.id, s]));
  for (const step of steps) {
    const seen = new Set<string>();
    for (const p of step.after) {
      const parent = byId.get(p.stepId);
      if (!parent) throw new OpsDefinitionError('Une étape dépend d’une étape qui n’existe plus.', step.id);
      if (p.stepId === step.id) throw new OpsDefinitionError('Une étape ne peut pas dépendre d’elle-même.', step.id);
      if (seen.has(p.stepId)) throw new OpsDefinitionError('Lien en double.', step.id);
      seen.add(p.stepId);
      if (p.when && parent.kind !== 'CONDITION') throw new OpsDefinitionError('Seule une condition a des branches oui/non.', step.id);
      if (!p.when && parent.kind === 'CONDITION') throw new OpsDefinitionError('Indiquez la branche (oui ou non) qui suit la condition.', step.id);
    }
  }
  for (const step of steps.filter((s) => s.kind === 'CONDITION')) {
    const children = steps.filter((s) => s.after.some((p) => p.stepId === step.id));
    if (children.length === 0) throw new OpsDefinitionError('Une condition doit mener à au moins une étape.', step.id);
  }
  // Le plan reste propre : pas de couloir sans étape.
  const usedLanes = new Set(steps.map((s) => s.lane));
  const definition: OpsDefinition = {
    schema: OPS_DEFINITION_SCHEMA,
    lanes: lanes.filter((l) => usedLanes.has(l.roleCode)),
    steps,
  };
  topologicalOrder(definition); // lève une erreur s'il y a un cycle
  return definition;
}

/** Ordre d'exécution possible ; lève une erreur si les liens forment une boucle. */
export function topologicalOrder(definition: OpsDefinition): string[] {
  const indegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const s of definition.steps) {
    indegree.set(s.id, s.after.length);
    for (const p of s.after) children.set(p.stepId, [...(children.get(p.stepId) ?? []), s.id]);
  }
  const queue = definition.steps.filter((s) => s.after.length === 0).map((s) => s.id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const child of children.get(id) ?? []) {
      const left = (indegree.get(child) ?? 0) - 1;
      indegree.set(child, left);
      if (left === 0) queue.push(child);
    }
  }
  if (order.length !== definition.steps.length) throw new OpsDefinitionError('Les liens entre les étapes forment une boucle.');
  return order;
}

/**
 * Mise en page automatique : colonne = profondeur dans le déroulement,
 * ligne = couloir (rôle). Deux étapes d'un même couloir dans une même colonne
 * sont décalées d'une colonne.
 */
export function layoutDefinition(definition: OpsDefinition): {
  lanes: Array<OpsLane & { index: number }>;
  positions: Record<string, { lane: number; column: number }>;
  columns: number;
} {
  const order = topologicalOrder(definition);
  const byId = new Map(definition.steps.map((s) => [s.id, s]));
  const laneList = [...definition.lanes];
  if (definition.steps.some((s) => s.lane === SYSTEM_LANE) && !laneList.some((l) => l.roleCode === SYSTEM_LANE)) {
    laneList.unshift({ roleCode: SYSTEM_LANE, label: 'Système et conditions' });
  }
  const laneIndex = new Map(laneList.map((l, i) => [l.roleCode, i]));
  const occupied = new Set<string>();
  const positions: Record<string, { lane: number; column: number }> = {};
  let columns = 0;
  for (const id of order) {
    const step = byId.get(id)!;
    let column = 0;
    for (const p of step.after) column = Math.max(column, (positions[p.stepId]?.column ?? 0) + 1);
    const lane = laneIndex.get(step.lane) ?? 0;
    while (occupied.has(`${lane}:${column}`)) column += 1;
    occupied.add(`${lane}:${column}`);
    positions[id] = { lane, column };
    columns = Math.max(columns, column + 1);
  }
  return { lanes: laneList.map((l, index) => ({ ...l, index })), positions, columns };
}

/**
 * Règle du client (décision du 12 déc. 2026) : il ajuste le protocole mais ne
 * retire pas une étape tirée du plan approuvé, ni n'en change le texte.
 * Renvoie la liste des étapes du plan touchées.
 */
export function planStepsChangedByClient(previous: OpsDefinition, next: OpsDefinition): string[] {
  const nextById = new Map(next.steps.map((s) => [s.id, s]));
  const touched: string[] = [];
  for (const step of previous.steps) {
    if (step.origin.type === 'EDITOR') continue;
    const now = nextById.get(step.id);
    if (!now || now.title !== step.title || (now.text ?? '') !== (step.text ?? '') || (now.titleEN ?? '') !== (step.titleEN ?? '') || (now.textEN ?? '') !== (step.textEN ?? '') || now.lane !== step.lane) touched.push(step.id);
  }
  return touched;
}

/** Résumé lisible pour la liste des protocoles. */
export function summarizeDefinition(definition: OpsDefinition) {
  return {
    lanes: definition.lanes.length,
    steps: definition.steps.length,
    tasks: definition.steps.filter((s) => s.kind === 'TASK').length,
    conditions: definition.steps.filter((s) => s.kind === 'CONDITION').length,
    waits: definition.steps.filter((s) => s.kind === 'WAIT').length,
    acknowledged: definition.steps.filter((s) => s.kind === 'TASK' && s.ackSeconds).length,
  };
}
