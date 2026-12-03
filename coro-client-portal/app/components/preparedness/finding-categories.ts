/* Copie de coro-backend/src/preparedness/finding-categories.ts — garder identique. */
/**
 * Catégories communes des constats d'exercice (points positifs et lacunes).
 *
 * Elles permettent de compter les lacunes récurrentes d'un parc (« point de
 * rassemblement : 16 bâtiments »), de suivre une lacune d'une année à l'autre
 * et de séparer les correctifs techniques (à faire vérifier par un fournisseur)
 * des lacunes humaines. La liste est volontairement courte et stable : un code
 * publié ne change jamais de sens. Toute copie côté interface doit rester
 * identique (coro-frontend et coro-client-portal : finding-categories.ts).
 */
export const FINDING_CATEGORIES = [
  { code: 'EVACUATION', label: 'Évacuation des occupants', technical: false },
  { code: 'ASSEMBLY_POINT', label: 'Point de rassemblement', technical: false },
  { code: 'HEADCOUNT', label: 'Décompte et bilan des secteurs', technical: false },
  { code: 'TEAM_ROLES', label: 'Équipe d’urgence : rôles et maîtrise du PMU', technical: false },
  { code: 'PANEL_FIREFIGHTERS', label: 'Panneau d’alarme et compte rendu aux pompiers', technical: false },
  { code: 'COMMUNICATIONS', label: 'Communications et radio', technical: false },
  { code: 'REENTRY', label: 'Réintégration', technical: false },
  { code: 'NON_EVACUATION', label: 'Personnes qui n’évacuent pas ou retournent à l’intérieur', technical: false },
  { code: 'MOBILITY', label: 'Personnes à mobilité réduite', technical: false },
  { code: 'VEHICLES', label: 'Véhicules et circulation', technical: false },
  { code: 'TRAINING', label: 'Formation et participation des occupants', technical: false },
  { code: 'DOCUMENTATION', label: 'PMU et documentation', technical: false },
  { code: 'EXITS_DOORS', label: 'Issues, portes et signalisation', technical: true },
  { code: 'FIRE_ALARM', label: 'Alarme incendie et panneau', technical: true },
  { code: 'ELEVATORS', label: 'Ascenseurs, escaliers mécaniques et monte-charge', technical: true },
  { code: 'BUILDING_SYSTEMS', label: 'Autres systèmes du bâtiment', technical: true },
  { code: 'OTHER', label: 'Autre', technical: false },
] as const;

export type FindingCategoryCode = (typeof FINDING_CATEGORIES)[number]['code'];

export const FINDING_CATEGORY_CODES: readonly FindingCategoryCode[] =
  FINDING_CATEGORIES.map((c) => c.code);

const BY_CODE = new Map<string, (typeof FINDING_CATEGORIES)[number]>(
  FINDING_CATEGORIES.map((c) => [c.code, c]),
);

export function isFindingCategory(value: unknown): value is FindingCategoryCode {
  return typeof value === 'string' && BY_CODE.has(value);
}

export function findingCategoryLabel(code: string | null | undefined): string {
  return (code && BY_CODE.get(code)?.label) || 'Non classée';
}

export function isTechnicalCategory(code: string | null | undefined): boolean {
  return !!code && BY_CODE.get(code)?.technical === true;
}

/** À qui faire vérifier un correctif technique (liste proposée, texte libre permis). */
export const VERIFY_BY_SUGGESTIONS = [
  'Gestionnaire',
  'Fournisseur d’alarme incendie',
  'Fournisseur d’ascenseur',
  'Fournisseur de contrôle d’accès',
  'Centrale de surveillance',
  'Entreprise spécialisée',
] as const;
