// ============================================================
// CORO Ops — génération d'un protocole à partir d'une procédure du plan
//
// Chaque section par rôle de la procédure devient un couloir ; ses étapes
// s'enchaînent dans l'ordre écrit et tous les couloirs démarrent ensemble
// au déclenchement. Un intertitre en gras (« Réintégration du bâtiment »,
// « Post-événement ») devient une attente confirmée à la main : la suite du
// couloir ne démarre qu'après. Rien n'est inventé : chaque étape garde sa
// source (procédure, rôle, identifiants des étapes du plan).
// ============================================================

import { roleDefinition, isGenericRole, sentenceCase } from '../generator/role-registry';
import { CONSOLE_ROLES, OpsDefinition, OpsStep, normalizeDefinition } from './ops-definition';

/** Type d'incident → procédures du plan, par ordre de préférence (bureaux puis industriel). */
export const INCIDENT_TYPE_PROCEDURES: Record<string, string[]> = {
  SMOKE_DISCOVERY: ['P002'],
  FIRE_ALERT: ['P003', 'P101'],
  FIRE_ALARM: ['P004', 'P102'],
  GAS_LEAK: ['P005', 'P103'],
  ACTIVE_THREAT: ['P011'],
  MEDICAL: ['P013', 'P106'],
  TOXIC_GAS: ['P014'],
  SUSPICIOUS_PACKAGE: ['P015'],
  POWER_OUTAGE: ['P016'],
  HAZMAT: ['P018', 'P107'],
  BOMB_THREAT: ['P019'],
  LITHIUM_BATTERY: ['P026'],
  FLOODING: ['P024'],
  VIOLENT_WINDS: ['P022'],
  ELEVATOR_ENTRAPMENT: ['P012'],
  FIRE_PROTECTION_IMPAIRMENT: ['P032'],
  HAZARDOUS_ATMOSPHERE: ['P029'],
  EMERGENCY_POWER_FAILURE: ['P030'],
  SEVERE_ICE_CONDITIONS: ['P025'],
  CRITICAL_SAFETY_SYSTEM_LOSS: ['P031'],
  OTHER: ['P001'],
};

export const INCIDENT_TYPE_NAMES: Record<string, string> = {
  SMOKE_DISCOVERY: 'Découverte de fumée ou de flamme',
  FIRE_ALERT: 'Alerte incendie (1re étape)',
  FIRE_ALARM: 'Alarme incendie générale',
  GAS_LEAK: 'Fuite de gaz',
  ACTIVE_THREAT: 'Menace active',
  MEDICAL: 'Urgence médicale',
  TOXIC_GAS: 'Gaz toxique — confinement',
  SUSPICIOUS_PACKAGE: 'Colis suspect',
  POWER_OUTAGE: 'Panne de courant',
  HAZMAT: 'Matières dangereuses',
  BOMB_THREAT: 'Alerte à la bombe',
  LITHIUM_BATTERY: 'Feu de batterie au lithium',
  FLOODING: 'Inondation',
  VIOLENT_WINDS: 'Vents violents',
  ELEVATOR_ENTRAPMENT: 'Personne coincée dans un ascenseur',
  FIRE_PROTECTION_IMPAIRMENT: 'Protection incendie compromise',
  HAZARDOUS_ATMOSPHERE: 'Atmosphère dangereuse',
  EMERGENCY_POWER_FAILURE: 'Perte de l’alimentation d’urgence',
  SEVERE_ICE_CONDITIONS: 'Verglas',
  CRITICAL_SAFETY_SYSTEM_LOSS: 'Perte d’un système de sécurité',
  OTHER: 'Autre incident',
};

/** Délai d'accusé par défaut de la première étape de chaque couloir (2 min). */
export const DEFAULT_FIRST_ACK_SECONDS = 120;

export interface PlanProcedure {
  code?: string;
  titleFR?: string;
  roleSections?: Array<{
    roleCode?: string;
    roleLabelFR?: string;
    roleLabelEN?: string;
    steps?: Array<{ id?: string; textFR?: string; textEN?: string; subSteps?: Array<{ id?: string; textFR?: string; textEN?: string }> }>;
  }>;
}

const plain = (text: string, address?: string) => {
  const value = (text || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  return address ? value.replace(/\[ADRESSE COMPLÈTE DU SITE\]/g, address) : value;
};

/** Intertitre : texte entièrement en gras, sans sous-étapes (« **Post-événement** »). */
export function isHeadingStep(step: { textFR?: string; subSteps?: unknown[] }): boolean {
  const text = (step.textFR || '').trim();
  // « **Réintégration du bâtiment** (après autorisation du service d'incendie) » compte aussi.
  return /^\*\*[^*]+\*\*\s*(\([^()]*\))?\.?$/.test(text) && !(Array.isArray(step.subSteps) && step.subSteps.length > 0);
}

/** Titre court : la première phrase, ou les premiers mots. */
export function shortTitle(text: string): string {
  const first = text.split(/(?<=[.;:])\s/)[0].replace(/\s*[.;:]$/, '').trim();
  if (first.length <= 90) return first;
  return `${first.slice(0, 87).replace(/\s+\S*$/, '')}…`;
}

function safeId(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
}

/**
 * Construit la définition à partir d'une procédure (celle du plan approuvé,
 * ou celle de la bibliothèque si le plan ne la contient pas).
 */
export function definitionFromProcedure(
  procedure: PlanProcedure,
  opts: { originType: 'PLAN' | 'LIBRARY'; roleLabels?: Record<string, string>; address?: string } = { originType: 'PLAN' },
): OpsDefinition {
  const code = procedure.code || 'P000';
  const lanes: OpsDefinition['lanes'] = [];
  const steps: OpsStep[] = [];
  for (const section of procedure.roleSections || []) {
    const roleCode = section.roleCode || '';
    if (!roleCode || isGenericRole(roleCode)) continue;
    const label = opts.roleLabels?.[roleCode] || roleDefinition(roleCode)?.labelFR || section.roleLabelFR || roleCode;
    const labelEN = roleDefinition(roleCode)?.labelEN || section.roleLabelEN || undefined;
    if (!lanes.some((l) => l.roleCode === roleCode)) lanes.push({ roleCode, label, ...(labelEN ? { labelEN } : {}) });
    let previous: string | null = null;
    let first = true;
    (section.steps || []).forEach((raw, index) => {
      const planStepId = raw.id || `${code}-${roleCode}-${index}`;
      const id = safeId(`${code}_${roleCode}_${index}`);
      const after = previous ? [{ stepId: previous }] : [];
      const origin = { type: opts.originType, procedureCode: code, roleCode, stepIds: [planStepId] };
      if (isHeadingStep(raw)) {
        const titleEN = raw.textEN ? shortTitle(plain(raw.textEN, opts.address)) : '';
        steps.push({
          id, kind: 'WAIT', lane: roleCode, after, origin,
          ...(titleEN ? { titleEN } : {}),
          title: shortTitle(plain(raw.textFR || raw.textEN || '', opts.address)),
          wait: { mode: 'MANUAL', reminderSeconds: 900 },
        });
      } else {
        const main = plain(raw.textFR || raw.textEN || '', opts.address);
        const details = (raw.subSteps || []).map((sub) => plain(sub.textFR || sub.textEN || '', opts.address)).filter(Boolean);
        const text = details.length ? `${main} ${details.join(' ')}` : main;
        if (!text) return;
        const mainEN = plain(raw.textEN || '', opts.address);
        const detailsEN = (raw.subSteps || []).map((sub) => plain(sub.textEN || '', opts.address)).filter(Boolean);
        const textEN = mainEN ? (detailsEN.length ? `${mainEN} ${detailsEN.join(' ')}` : mainEN) : '';
        steps.push({
          id, kind: 'TASK', lane: roleCode, after, origin,
          title: shortTitle(main || text),
          text,
          ...(textEN ? { titleEN: shortTitle(mainEN || textEN), textEN } : {}),
          ackSeconds: first ? DEFAULT_FIRST_ACK_SECONDS : null,
          escalation: first ? (CONSOLE_ROLES.has(roleCode) ? ['ALTERNATE', 'OPERATOR', 'BUILDING_MANAGER'] : ['ALTERNATE', 'OPERATOR']) : [],
        });
        first = false;
      }
      previous = id;
    });
  }
  return normalizeDefinition({ lanes, steps });
}

/** Choisit, dans les procédures du plan, celle qui sert un type d'incident. */
export function pickPlanProcedure(planProcedures: PlanProcedure[], incidentType: string): PlanProcedure | null {
  const codes = INCIDENT_TYPE_PROCEDURES[incidentType] || [];
  for (const code of codes) {
    const found = planProcedures.find((p) => p?.code === code);
    if (found && (found.roleSections || []).some((s) => s.roleCode && !isGenericRole(s.roleCode))) return found;
  }
  return null;
}

/**
 * Noms de rôles tels que renommés dans l'organigramme du plan (module 3).
 * Un nom identique au nom officiel (à la casse près) n'est pas repris.
 */
export function roleLabelsFromPlan(content: any): Record<string, string> {
  const labels: Record<string, string> = {};
  const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const visit = (node: any, depth: number) => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (Array.isArray(node)) return node.forEach((n) => visit(n, depth + 1));
    const code = node.roleCode;
    const label = typeof node.label === 'string' ? node.label : '';
    if (typeof code === 'string' && /^ROLE-/.test(code) && label.trim() && node.isActive !== false && !labels[code]) {
      const official = roleDefinition(code)?.labelFR || '';
      if (fold(label) !== fold(official)) labels[code] = sentenceCase(label);
    }
    for (const value of Object.values(node)) if (value && typeof value === 'object') visit(value, depth + 1);
  };
  visit(content?.module3, 0);
  visit((Array.isArray(content?.modules_fr) ? content.modules_fr : []).find((m: any) => m?.moduleNumber === 3), 0);
  return labels;
}

/**
 * Procédures du plan approuvé, telles qu'enregistrées dans le document :
 * module 4 de `modules_fr` (forme actuelle), sinon `module4.procedures`.
 */
export function planProceduresFromContent(content: any): PlanProcedure[] {
  const modules = Array.isArray(content?.modules_fr) ? content.modules_fr : [];
  const fromModules = modules.find((m: any) => m?.moduleNumber === 4)?.procedures;
  if (Array.isArray(fromModules) && fromModules.length) return fromModules;
  return Array.isArray(content?.module4?.procedures) ? content.module4.procedures : [];
}
