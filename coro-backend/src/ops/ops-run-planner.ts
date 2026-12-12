// ============================================================
// CORO Ops — planificateur d'exécution (pur, sans base de données)
//
// Une étape en attente démarre quand toutes ses étapes préalables sont
// terminées et qu'au moins un lien est satisfait (étape faite, et branche
// de la condition respectée). Si aucun lien n'est satisfait (toutes les
// branches menant à elle ont été écartées), elle est ignorée, et ce qui en
// dépend aussi, en cascade.
// ============================================================

import { CONSOLE_ROLES, OpsDefinition, OpsStep, PLAN_ROLE_TO_SENTINELLE, SYSTEM_LANE } from './ops-definition';

export type RunStepStatus = 'WAITING' | 'ACTIVE' | 'DONE' | 'SKIPPED' | 'CANCELLED';
export interface RunStepState {
  status: RunStepStatus;
  outcome?: string | null;
}

const TERMINAL: RunStepStatus[] = ['DONE', 'SKIPPED', 'CANCELLED'];
export const isTerminal = (status: RunStepStatus) => TERMINAL.includes(status);

/** Étapes à démarrer et étapes à ignorer, compte tenu de l'état actuel. */
export function nextTransitions(definition: OpsDefinition, states: Record<string, RunStepState>): { activate: string[]; skip: string[] } {
  const activate: string[] = [];
  const skip: string[] = [];
  for (const step of definition.steps) {
    if (states[step.id]?.status !== 'WAITING') continue;
    if (step.after.length === 0) {
      activate.push(step.id);
      continue;
    }
    const parents = step.after.map((p) => ({ link: p, state: states[p.stepId] }));
    if (parents.some(({ state }) => !state || !isTerminal(state.status))) continue;
    const satisfied = parents.some(({ link, state }) => state!.status === 'DONE' && (!link.when || state!.outcome === link.when));
    (satisfied ? activate : skip).push(step.id);
  }
  return { activate, skip };
}

export function runFinished(definition: OpsDefinition, states: Record<string, RunStepState>): boolean {
  return definition.steps.every((s) => states[s.id] && isTerminal(states[s.id].status));
}

export interface ConditionContext {
  isExercise: boolean;
  originFloor: string | null;
  alarmStage: string | null;
  /** Rôles Sentinelle des membres d'urgence présents (COORDINATOR, EXIT_WARDEN…). */
  presentRoles: Set<string>;
  occupants: number;
  /** Heure et jour locaux du bâtiment (0 = dimanche). */
  localHour: number;
  localWeekday: number;
}

/** Heures ouvrables : du lundi au vendredi, de 7 h à 18 h (heure du bâtiment). */
export function isBusinessHours(hour: number, weekday: number) {
  return weekday >= 1 && weekday <= 5 && hour >= 7 && hour < 18;
}

export function evaluateCondition(step: OpsStep, ctx: ConditionContext): boolean {
  const c = step.condition;
  if (!c) return false;
  switch (c.predicate) {
    case 'IS_EXERCISE':
      return ctx.isExercise;
    case 'ORIGIN_FLOOR_KNOWN':
      return Boolean(ctx.originFloor && ctx.originFloor.trim());
    case 'ALARM_STAGE_GENERAL':
      return ctx.alarmStage !== 'ALERT';
    case 'ROLE_PRESENT': {
      const role = c.roleCode ? PLAN_ROLE_TO_SENTINELLE[c.roleCode] ?? (c.roleCode === 'ROLE-CU' ? 'COORDINATOR' : null) : null;
      return Boolean(role && ctx.presentRoles.has(role));
    }
    case 'OCCUPANTS_AT_LEAST':
      return ctx.occupants >= (c.minimum ?? 1);
    case 'OUTSIDE_BUSINESS_HOURS':
      return !isBusinessHours(ctx.localHour, ctx.localWeekday);
    default:
      return false;
  }
}

/** Qui exécute une étape de ce couloir : la console du poste ou un membre présent du rôle. */
export function laneAssignment(lane: string): { mode: 'CONSOLE' } | { mode: 'MEMBER'; sentinelleRole: string } {
  if (lane === SYSTEM_LANE || CONSOLE_ROLES.has(lane)) return { mode: 'CONSOLE' };
  const role = PLAN_ROLE_TO_SENTINELLE[lane];
  return role ? { mode: 'MEMBER', sentinelleRole: role } : { mode: 'CONSOLE' };
}

/** Rôles Sentinelle pris en charge par le protocole (leurs membres reçoivent leurs étapes, pas l'avis générique). */
export function coveredSentinelleRoles(definition: OpsDefinition): Set<string> {
  const roles = new Set<string>();
  for (const step of definition.steps) {
    if (step.kind !== 'TASK') continue;
    const a = laneAssignment(step.lane);
    if (a.mode === 'MEMBER') roles.add(a.sentinelleRole);
  }
  return roles;
}

/** Étapes du coordonnateur, dans l'ordre, pour son avis et la fiche de l'incident. */
export function coordinatorPreview(definition: OpsDefinition, procedureCode = 'OPS') {
  return definition.steps
    .filter((s) => s.kind === 'TASK' && (s.lane === 'ROLE-CU' || s.lane === 'ROLE-AS'))
    .sort((a, b) => (a.lane === b.lane ? 0 : a.lane === 'ROLE-CU' ? -1 : 1))
    .map((s, index) => ({ stepId: `${procedureCode}-${s.id}`, stepText: s.text || s.title, stepOrder: index }));
}

/** Heure locale du bâtiment. */
export function localClock(timeZone: string | null | undefined, now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'America/Toronto', hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? now.getUTCHours());
    const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')?.value ?? '');
    return { hour, weekday: weekday < 0 ? now.getUTCDay() : weekday };
  } catch {
    return { hour: now.getUTCHours(), weekday: now.getUTCDay() };
  }
}
