// Description des formulaires du configurateur RUE (Sentinelle Population).
// Un seul éditeur générique les affiche ; seules les valeurs modifiées sont
// envoyées (modifier l'étude de dispersion efface sa revue côté serveur).

export type FieldDef = {
  key: string;
  label: string;
  type?: 'text' | 'textarea' | 'number' | 'select' | 'checkbox' | 'date';
  options?: [string, string][];
  required?: boolean;
  hint?: string;
  wide?: boolean;
};

export const PROTECTIVE: [string, string][] = [
  ['SHELTER_IN_PLACE', 'Confinement à l’intérieur'],
  ['EVACUATE', 'Évacuation'],
  ['AVOID_AREA', 'Éviter le secteur'],
  ['OTHER', 'Autre'],
];

export const ASSESSMENT: [string, string][] = [
  ['NOT_ASSESSED', 'Non évalué'],
  ['ASSESSMENT_IN_PROGRESS', 'Évaluation en cours'],
  ['CONFIRMED_SUBJECT', 'Assujetti au RUE'],
  ['CONFIRMED_NOT_SUBJECT', 'Non assujetti'],
  ['EXEMPT', 'Exempté'],
];

export const ASSET_TYPES: [string, string][] = [
  ['HOSPITAL', 'Hôpital'], ['SCHOOL', 'École'], ['DAYCARE', 'Garderie / CPE'], ['SENIORS_RESIDENCE', 'Résidence pour aînés'],
  ['RESIDENTIAL_BUILDING', 'Résidentiel'], ['COMMERCIAL_BUILDING', 'Commercial'], ['INDUSTRIAL_BUILDING', 'Industriel'],
  ['HIGHWAY', 'Route / autoroute'], ['PUBLIC_TRANSIT', 'Transport en commun'], ['PARK', 'Parc'], ['FOREST', 'Forêt'],
  ['WILDLIFE_HABITAT', 'Habitat faunique'], ['WATER_SOURCE', 'Prise d’eau potable'], ['WATER_BODY', 'Plan d’eau'], ['OTHER', 'Autre'],
];

export const AUTHORITY_TYPES: [string, string][] = [
  ['FIRE_DEPARTMENT', 'Service incendie'], ['MUNICIPALITY', 'Municipalité'], ['CIVIL_SECURITY', 'Sécurité civile'],
  ['POLICE', 'Police'], ['EMS', 'Services préhospitaliers'], ['ENVIRONMENTAL_AUTHORITY', 'Environnement'],
  ['PUBLIC_HEALTH', 'Santé publique'], ['TRANSPORT_AUTHORITY', 'Transport'], ['PUBLIC_UTILITY', 'Services publics'],
  ['OTHER_GOVERNMENT', 'Autre gouvernement'], ['COMMUNITY_OR_INTEREST_GROUP', 'Groupe communautaire'], ['OTHER', 'Autre'],
];

export const label = (options: [string, string][], value: string | null | undefined) =>
  options.find(([v]) => v === value)?.[1] ?? value ?? '—';

export const PROFILE_FIELDS: FieldDef[] = [
  { key: 'assessmentStatus', label: 'Statut au regard du RUE', type: 'select', options: ASSESSMENT },
  { key: 'assessmentReference', label: 'Référence (avis, PUE, étude)' },
  { key: 'assessmentNotes', label: 'Notes', type: 'textarea', wide: true },
];

export const SUBSTANCE_FIELDS: FieldDef[] = [
  { key: 'maximumQuantityTonnes', label: 'Quantité maximale sur le site (t)', type: 'number' },
  { key: 'concentrationPercent', label: 'Concentration (%)', type: 'number' },
  { key: 'hasQuantityOutsideContainerSystem', label: 'Quantité hors réservoir (procédé, transport)', type: 'checkbox' },
  { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
];

export const CONTAINER_FIELDS: FieldDef[] = [
  { key: 'name', label: 'Réservoir ou contenant', required: true },
  { key: 'code', label: 'Code' },
  { key: 'maximumCapacityTonnes', label: 'Capacité maximale (t)', type: 'number', required: true },
  { key: 'maximumExpectedQuantityTonnes', label: 'Quantité maximale prévue (t)', type: 'number' },
  { key: 'locationDescription', label: 'Emplacement' },
  { key: 'latitude', label: 'Latitude', type: 'number' },
  { key: 'longitude', label: 'Longitude', type: 'number' },
  { key: 'containerDescription', label: 'Description', type: 'textarea', wide: true },
];

export const SCENARIO_FIELDS: FieldDef[] = [
  { key: 'nameFR', label: 'Nom du scénario', required: true },
  { key: 'nameEN', label: 'Name (EN)' },
  { key: 'type', label: 'Type', type: 'select', options: [['WORST_CASE', 'Pire scénario'], ['ALTERNATIVE', 'Scénario alternatif'], ['OTHER', 'Autre']] },
  { key: 'facilitySubstanceId', label: 'Substance en cause', type: 'select', options: [] },
  { key: 'eventType', label: 'Type d’événement (fuite, incendie…)' },
  { key: 'releaseDescription', label: 'Description du rejet', type: 'textarea', wide: true },
  { key: 'potentialEffects', label: 'Effets possibles', type: 'textarea', wide: true },
  { key: 'defaultProtectiveAction', label: 'Mesure de protection par défaut', type: 'select', options: PROTECTIVE },
  { key: 'publicInstructionFR', label: 'Consigne au public (FR)', type: 'textarea', wide: true, hint: 'Texte envoyé à la population.' },
  { key: 'publicInstructionEN', label: 'Public instruction (EN)', type: 'textarea', wide: true },
];

/** Analyse de dispersion : alimente le rayon des zones. */
export const DISPERSION_FIELDS: FieldDef[] = [
  { key: 'impactDistanceKm', label: 'Halo orange — distance d’impact (km)', type: 'number', hint: 'Distance au seuil retenu (AEGL-2, ERPG-2). Sert aussi au rayon de la zone d’alerte.' },
  { key: 'severeDistanceKm', label: 'Halo rouge — effets graves (km)', type: 'number', hint: 'Distance au seuil AEGL-3 / ERPG-3, si l’étude la donne.' },
  { key: 'severeEndpointName', label: 'Seuil des effets graves (AEGL-3…)' },
  { key: 'awarenessDistanceKm', label: 'Halo vert — sensibilisation (km)', type: 'number', hint: 'Distance au seuil AEGL-1 / ERPG-1, si l’étude la donne.' },
  { key: 'awarenessEndpointName', label: 'Seuil de sensibilisation (AEGL-1…)' },
  { key: 'dispersionModelName', label: 'Modèle (ALOHA, RMP*Comp, PHAST…)' },
  { key: 'dispersionModelVersion', label: 'Version' },
  { key: 'dispersionStudyTitle', label: 'Titre de l’étude' },
  { key: 'dispersionStudyReference', label: 'Référence / auteur' },
  { key: 'dispersionStudyDate', label: 'Date de l’étude', type: 'date' },
  { key: 'toxicEndpointName', label: 'Seuil retenu (AEGL-2, ERPG-2…)' },
  { key: 'toxicEndpointConcentrationPpm', label: 'Concentration du seuil (ppm)', type: 'number' },
  { key: 'toxicEndpointAveragingTimeSeconds', label: 'Durée d’exposition (s)', type: 'number' },
  { key: 'windSpeedMetersPerSecond', label: 'Vent de l’étude (m/s)', type: 'number', hint: 'Comparé à la météo en direct pendant une urgence.' },
  { key: 'atmosphericStabilityClass', label: 'Stabilité de l’étude (A à F)', hint: 'F = nuit calme, la plus défavorable.' },
  { key: 'releaseDurationSeconds', label: 'Durée du rejet (s)', type: 'number' },
  { key: 'receptorHeightMeters', label: 'Hauteur du récepteur (m)', type: 'number' },
  { key: 'impactMethod', label: 'Méthode' },
  { key: 'dispersionAssumptions', label: 'Hypothèses', type: 'textarea', wide: true },
  { key: 'dispersionLimitations', label: 'Limites', type: 'textarea', wide: true },
];

export const ZONE_FIELDS: FieldDef[] = [
  { key: 'code', label: 'Code (ex. Z1)', required: true },
  { key: 'nameFR', label: 'Nom de la zone', required: true },
  { key: 'maxDistanceKm', label: 'Rayon autour du site (km)', type: 'number', required: true, hint: 'Cercle centré sur le bâtiment.' },
  { key: 'purpose', label: 'Usage', type: 'select', options: [
    ['MODELED_IMPACT', 'Impact modélisé'], ['PUBLIC_NOTIFICATION', 'Avis au public'], ['SHELTER_IN_PLACE', 'Confinement'],
    ['EVACUATION', 'Évacuation'], ['EXCLUSION', 'Périmètre d’exclusion'], ['RESPONDER_STAGING', 'Rassemblement des intervenants'], ['OTHER', 'Autre'],
  ] },
  { key: 'protectiveAction', label: 'Mesure de protection', type: 'select', options: PROTECTIVE },
  { key: 'nameEN', label: 'Name (EN)' },
  { key: 'instructionFR', label: 'Consigne propre à la zone (FR)', type: 'textarea', wide: true },
  { key: 'instructionEN', label: 'Zone instruction (EN)', type: 'textarea', wide: true },
  { key: 'determinationMethod', label: 'Comment le rayon a été établi', wide: true },
];

export const MEASURE_FIELDS: FieldDef[] = [
  { key: 'phase', label: 'Phase', type: 'select', required: true, options: [['PREVENTION', 'Prévention'], ['PREPAREDNESS', 'Préparation'], ['RESPONSE', 'Intervention'], ['RECOVERY', 'Rétablissement']] },
  { key: 'titleFR', label: 'Mesure', required: true },
  { key: 'responsiblePosition', label: 'Responsable (poste)' },
  { key: 'sortOrder', label: 'Ordre', type: 'number' },
  { key: 'descriptionFR', label: 'Description', type: 'textarea', wide: true },
];

export const ASSET_FIELDS: FieldDef[] = [
  { key: 'type', label: 'Type', type: 'select', options: ASSET_TYPES, required: true },
  { key: 'name', label: 'Nom', required: true },
  { key: 'description', label: 'Distance et direction (ex. 1,5 km à l’ouest)' },
  { key: 'address', label: 'Adresse' },
  { key: 'city', label: 'Ville' },
  { key: 'latitude', label: 'Latitude', type: 'number' },
  { key: 'longitude', label: 'Longitude', type: 'number' },
  { key: 'estimatedOccupancy', label: 'Occupation estimée', type: 'number' },
  { key: 'publicPhone', label: 'Téléphone' },
  { key: 'isSensitive', label: 'Établissement sensible', type: 'checkbox' },
  { key: 'isCritical', label: 'Infrastructure essentielle', type: 'checkbox' },
];

export const AUTHORITY_FIELDS: FieldDef[] = [
  { key: 'type', label: 'Type', type: 'select', options: AUTHORITY_TYPES, required: true },
  { key: 'name', label: 'Nom', required: true },
  { key: 'jurisdiction', label: 'Territoire' },
  { key: 'publicPhone', label: 'Téléphone' },
  { key: 'publicEmail', label: 'Courriel' },
  { key: 'roleDescription', label: 'Rôle prévu', wide: true },
  { key: 'expectedEmergencyResponder', label: 'Intervient lors d’une urgence', type: 'checkbox' },
  { key: 'involvedInPlanDevelopment', label: 'A participé au PUE', type: 'checkbox' },
  { key: 'publicCommunicationConsulted', label: 'Consultée sur la communication au public', type: 'checkbox' },
  { key: 'planMadeAvailable', label: 'PUE transmis', type: 'checkbox' },
];

export const CONTACT_FIELDS: FieldDef[] = [
  { key: 'firstName', label: 'Prénom' },
  { key: 'lastName', label: 'Nom' },
  { key: 'title', label: 'Titre' },
  { key: 'phone', label: 'Téléphone' },
  { key: 'email', label: 'Courriel' },
  { key: 'is24x7', label: 'Joignable 24/7', type: 'checkbox' },
  { key: 'isEmergency', label: 'Contact d’urgence', type: 'checkbox' },
];

/** Valeur du formulaire à partir d'un élément enregistré. */
export function toFormValue(field: FieldDef, value: unknown): string | boolean {
  if (field.type === 'checkbox') return value === true;
  if (value === null || value === undefined) return '';
  if (field.type === 'date') return String(value).slice(0, 10);
  return String(value);
}

/** Seulement les champs modifiés (ou tous à la création). */
export function changedValues(fields: FieldDef[], form: Record<string, string | boolean>, original?: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const value = form[field.key];
    if (original && value === toFormValue(field, original[field.key])) continue;
    if (!original && (value === '' || value === false || value === undefined)) continue;
    out[field.key] = value === '' ? null : value;
  }
  return out;
}
