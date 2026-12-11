/** Catégories de photos de visite terrain. */
export const FIELD_VISIT_CATEGORIES = [
  { key: 'PROTECTION_INCENDIE', label: 'Équipements de protection incendie' },
  { key: 'ISSUES_CIRCULATION', label: 'Issues, escaliers et circulation' },
  { key: 'EMPLACEMENTS_STRATEGIQUES', label: 'Emplacements stratégiques' },
  {
    key: 'MECANIQUE_BATIMENT',
    label: 'Mécanique du bâtiment (CVAC, plomberie, gaz)',
  },
  { key: 'ELECTRICITE', label: 'Électricité et énergie' },
  { key: 'MATIERES_DANGEREUSES', label: 'Matières dangereuses' },
  { key: 'SURETE_ACCES', label: 'Sûreté et contrôle d’accès' },
  { key: 'AFFICHAGE', label: 'Affichage et signalisation' },
  { key: 'AUTRE', label: 'Autre' },
] as const;
export type FieldVisitCategory = (typeof FIELD_VISIT_CATEGORIES)[number]['key'];

/**
 * Emplacements photo de la section 7 (PMU et PSI, même gabarit). Même liste et mêmes clés que l'éditeur
 * (coro-frontend/components/editor/Module7Section.tsx, PHOTO_SLOTS).
 */
export const PMU_PHOTO_SLOTS = [
  {
    key: '01_entree_principale',
    label: 'Entrée principale / Poste de commandement',
  },
  { key: '02_point_rassemblement', label: 'Point de rassemblement' },
  { key: '03_plan_mesures', label: 'Plan de mesures d’urgence affiché' },
  { key: '04_boite_cles', label: 'Boîte à clés' },
  { key: '13_panneau_alarme', label: 'Panneau d’alarme incendie' },
  { key: '14_salle_gicleurs', label: 'Salle des gicleurs / vanne principale' },
  { key: '15_raccord_pompier', label: 'Raccord pompier (siamois)' },
  { key: '16_extincteur', label: 'Extincteur portatif' },
  { key: '17_dea', label: 'Défibrillateur (DEA)' },
  { key: '05_ascenseur', label: 'Ascenseur' },
  { key: '06_escalier_urgence', label: 'Escalier d’urgence' },
  { key: '07_acces_toit', label: 'Accès au toit' },
  { key: '08_separation_coupe_feu', label: 'Séparation coupe-feu' },
  { key: '09_chute_ordures', label: 'Chute à ordures' },
  { key: '10_chauffage', label: 'Chauffage' },
  { key: '11_ventilation', label: 'Ventilation' },
  { key: '12_salle_electrique', label: 'Salle électrique principale' },
  { key: '18_generatrice', label: 'Génératrice' },
  {
    key: '19_matieres_dangereuses',
    label: 'Entreposage des matières dangereuses',
  },
] as const;

export function buildAnalysisPrompt() {
  const categories = FIELD_VISIT_CATEGORIES.map(
    (c) => `- ${c.key} : ${c.label}`,
  ).join('\n');
  const slots = PMU_PHOTO_SLOTS.map((s) => `- ${s.key} : ${s.label}`).join(
    '\n',
  );
  return `Tu assistes un conseiller en mesures d'urgence pendant le relevé technique d'un bâtiment au Québec.
Analyse la photo et propose son classement. Réponds UNIQUEMENT par un objet JSON, sans texte autour :
{"title": string, "category": string, "slotKey": string | null, "confidence": number, "containsPeople": boolean, "containsDocument": boolean, "note": string}

Règles :
- "title" : titre court et factuel en français (8 mots au plus), qui nomme l'équipement ou le lieu visible, par exemple « Panneau d'alarme incendie — hall principal ». N'invente pas de détail illisible.
- "category" : une seule clé parmi :
${categories}
- "slotKey" : la clé de l'emplacement photo du plan de mesures d'urgence qui correspond clairement à la photo, sinon null :
${slots}
- "confidence" : ta certitude entre 0 et 1 sur le classement.
- "containsPeople" : true si une personne est reconnaissable sur la photo.
- "containsDocument" : true si un document, un écran ou une affiche avec des renseignements personnels ou confidentiels est lisible.
- "note" : une phrase utile au conseiller (état apparent, élément à vérifier) ou une chaîne vide. Ne pose aucun diagnostic de conformité.`;
}
