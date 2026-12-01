import { CapabilityCode } from '@prisma/client';
import { COMMERCIAL_FAMILY_REGISTRY } from '../commercial-simulator/commercial-family.registry';
import { FIRST_WAVE_COMPONENTS } from '../commercial-simulator/first-wave-commercial.registry';

export const COMMERCIAL_FUNCTIONAL_FEATURES = Object.freeze([
  'CLIENTS_BUILDINGS',
  'COMPLIANCE_DOCUMENTS',
  'PMU_PSI_PCA',
  'PROJECTS_MANDATES',
  'ACTIVITIES_TASKS_ASSIGNMENTS',
  'BOOKING',
  'PLANNER_AVAILABILITY',
  'EXERCISES_SIMULATIONS',
  'EXERCISE_REPORTS',
  'REX',
  'CORRECTIVE_ACTIONS',
  'CLIENT_PORTAL',
  'USER_ROLE_MANAGEMENT',
  'PERFORMANCE_CORO_INDEX',
  'BUILDING_BRIDGE',
  // Ajouts de novembre 2026 — socle CORO Professional
  'BUILDING_MAP',
  'DEADLINES_ALERTS',
  'PARTNER_MANDATES',
  'CLIENT_DOCUMENT_APPROVAL',
  'PROJECT_FILES',
  'AI_PROCEDURE_GENERATOR',
  'REPTOX',
  'KNOWLEDGE_AI_CORE',
  'ACCESS_SECURITY',
  'CORO_NETWORK',
  'CORO_DISPLAY',
  'CENTRAL_LIBRARY',
  'PROJECT_DUPLICATION',
  'DOCUMENT_SIGNATURE',
  'OFFLINE_DOCUMENTS',
  'INSPECTIONS_SURVEYS',
  'TRAINING_QUESTIONNAIRES',
  'TEAM_PERFORMANCE',
  'SUPPORT_CENTER',
  // CORO Sentinelle (affichées seulement si Sentinelle est dans l'offre)
  'SENTINELLE_KIOSK_CHECKIN',
  'SENTINELLE_EVACUATION',
  'SENTINELLE_FIRE_ALARM_STAGES',
  'SENTINELLE_INCIDENTS',
  'SENTINELLE_PANIC',
  'SENTINELLE_MASS_NOTIFICATIONS',
  'SENTINELLE_REX',
  'SENTINELLE_RESILIENCE_INTELLIGENCE',
  'SENTINELLE_EMPLOYEE_IMPORT',
  'SENTINELLE_VISITORS',
  'SENTINELLE_FIRST_RESPONDER_LINK',
  // Non compris
  'CORO_REPORT_SECURITY_WORKSTATION',
  'SMS_OVERAGE',
  'ADDITIONAL_PROFESSIONAL_SERVICES',
  'PGC_PRA_PUE',
] as const);

/**
 * Fonctions propres à une famille : elles ne figurent dans « Ce qui est
 * compris » que si la famille fait partie de l'offre.
 *
 * Périmètre du 1er déc. 2026 (docs/CORO_PERIMETRE_MODULES.md) : CORO Incident,
 * l'alarme incendie, le bouton panique et le rapport post-incident font partie
 * du socle. Leurs codes historiques (SENTINELLE_INCIDENTS,
 * SENTINELLE_FIRE_ALARM_STAGES, SENTINELLE_PANIC, SENTINELLE_REX) restent
 * valides mais ne dépendent plus de la vente de Sentinelle.
 */
export const COMMERCIAL_FEATURE_FAMILY: Readonly<Record<string, string>> =
  Object.freeze({
    SENTINELLE_KIOSK_CHECKIN: 'SENTINELLE',
    SENTINELLE_EVACUATION: 'SENTINELLE',
    SENTINELLE_MASS_NOTIFICATIONS: 'SENTINELLE',
    SENTINELLE_RESILIENCE_INTELLIGENCE: 'SENTINELLE',
    SENTINELLE_EMPLOYEE_IMPORT: 'SENTINELLE',
    SENTINELLE_VISITORS: 'SENTINELLE',
    SENTINELLE_FIRST_RESPONDER_LINK: 'SENTINELLE',
  });

const targets = {
  FAMILY: new Set<string>(COMMERCIAL_FAMILY_REGISTRY.map((item) => item.code)),
  CAPABILITY: new Set<string>(Object.values(CapabilityCode)),
  COMPONENT: new Set<string>(Object.keys(FIRST_WAVE_COMPONENTS)),
  FUNCTIONAL_FEATURE: new Set<string>(COMMERCIAL_FUNCTIONAL_FEATURES),
};

export function isKnownCommercialContentTarget(
  type: keyof typeof targets,
  code: string,
) {
  return targets[type].has(code);
}
