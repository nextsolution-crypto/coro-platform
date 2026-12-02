// Règles d'activation des procédures de la bibliothèque.
// Doit refléter exactement ACTIVATION_RULES du générateur
// (coro-backend/src/generator/procedures/index.ts) — vérifié par
// coro-backend/src/procedures/procedure-library-admin.spec.ts.
// Une règle absente du générateur ferait disparaître la procédure des plans.

export const PROCEDURE_ACTIVATION_RULES: Record<string, string> = {
  always: 'Toujours incluse',
  double_signal: 'Alarme incendie à double signal',
  simple_signal: 'Alarme incendie à signal simple',
  has_gas: 'Gaz naturel présent',
  has_ammonia: 'Ammoniac présent',
  has_sprinklers: 'Gicleurs présents',
  has_elevators: 'Ascenseurs présents',
  has_hazmat: 'Matières dangereuses présentes',
  has_lithium: 'Batteries au lithium présentes',
  has_oxygen_detection: 'Détection d’appauvrissement en oxygène',
  has_co2_detection: 'Détection de CO₂',
  boma_certified: 'Immeuble certifié BOMA BEST',
  has_pool: 'Piscine',
  has_kitchen: 'Cuisine commerciale',
  manual: 'Ajout manuel seulement',
  is_industrial: 'Bâtiment industriel',
  industrial_with_double_signal: 'Industriel + alarme à double signal',
  industrial_with_gas: 'Industriel + gaz naturel',
  industrial_with_ammonia: 'Industriel + ammoniac',
  industrial_with_hazmat: 'Industriel + matières dangereuses',
  industrial_with_sprinklers: 'Industriel + gicleurs',
  industrial_with_lithium: 'Industriel + batteries au lithium',
  industrial_with_oxygen_detection: 'Industriel + détection d’oxygène',
  industrial_with_co2_detection: 'Industriel + détection de CO₂',
  industrial_with_elevators: 'Industriel + ascenseurs',
  has_sinistre: 'PCA — scénario sinistre',
  has_cyber: 'PCA — scénario cyberattaque',
  has_pandemie: 'PCA — scénario pandémie',
  has_electrique: 'PCA — scénario panne électrique',
  has_fournisseur: 'PCA — scénario défaillance fournisseur',
  has_personnel: 'PCA — scénario perte de personnel',
};

export const PROCEDURE_RULE_GROUPS: { label: string; keys: string[] }[] = [
  { label: 'Général', keys: ['always', 'manual', 'double_signal', 'simple_signal', 'boma_certified'] },
  { label: 'Risques et équipements', keys: ['has_gas', 'has_ammonia', 'has_sprinklers', 'has_elevators', 'has_hazmat', 'has_lithium', 'has_oxygen_detection', 'has_co2_detection', 'has_pool', 'has_kitchen'] },
  { label: 'Industriel', keys: ['is_industrial', 'industrial_with_double_signal', 'industrial_with_gas', 'industrial_with_ammonia', 'industrial_with_hazmat', 'industrial_with_sprinklers', 'industrial_with_lithium', 'industrial_with_oxygen_detection', 'industrial_with_co2_detection', 'industrial_with_elevators'] },
  { label: 'Continuité (PCA)', keys: ['has_sinistre', 'has_cyber', 'has_pandemie', 'has_electrique', 'has_fournisseur', 'has_personnel'] },
];

export const PROCEDURE_DOCUMENT_TYPES = ['PMU', 'PSI', 'PCA', 'PGC', 'PRA', 'PUE'];

export function activationRuleLabel(rule?: string) {
  if (!rule) return 'Règle non définie';
  return PROCEDURE_ACTIVATION_RULES[rule] || `Règle inconnue (${rule})`;
}
