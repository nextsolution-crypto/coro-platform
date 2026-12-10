import { BadRequestException } from '@nestjs/common';

// Champs saisis par le client dans le configurateur RUE (Sentinelle
// Population, déc. 2026). Chaque fonction ne garde que les champs connus,
// nettoyés et bornés ; « undefined » = champ non transmis (inchangé).

export const ASSESSMENT_STATUSES = ['NOT_ASSESSED', 'ASSESSMENT_IN_PROGRESS', 'CONFIRMED_SUBJECT', 'CONFIRMED_NOT_SUBJECT', 'EXEMPT'] as const;
export const SCENARIO_TYPES = ['WORST_CASE', 'ALTERNATIVE', 'OTHER'] as const;
export const PROTECTIVE_ACTIONS = ['SHELTER_IN_PLACE', 'EVACUATE', 'AVOID_AREA', 'OTHER'] as const;
export const ZONE_PURPOSES = ['MODELED_IMPACT', 'PUBLIC_NOTIFICATION', 'SHELTER_IN_PLACE', 'EVACUATION', 'EXCLUSION', 'RESPONDER_STAGING', 'OTHER'] as const;
export const ASSET_TYPES = ['HOSPITAL', 'SCHOOL', 'DAYCARE', 'SENIORS_RESIDENCE', 'RESIDENTIAL_BUILDING', 'COMMERCIAL_BUILDING', 'INDUSTRIAL_BUILDING', 'HIGHWAY', 'PUBLIC_TRANSIT', 'PARK', 'FOREST', 'WILDLIFE_HABITAT', 'WATER_SOURCE', 'WATER_BODY', 'OTHER'] as const;
export const AUTHORITY_TYPES = ['MUNICIPALITY', 'CIVIL_SECURITY', 'FIRE_DEPARTMENT', 'POLICE', 'EMS', 'ENVIRONMENTAL_AUTHORITY', 'PUBLIC_HEALTH', 'TRANSPORT_AUTHORITY', 'PUBLIC_UTILITY', 'OTHER_GOVERNMENT', 'COMMUNITY_OR_INTEREST_GROUP', 'OTHER'] as const;
export const MEASURE_PHASES = ['PREVENTION', 'PREPAREDNESS', 'RESPONSE', 'RECOVERY'] as const;
/** Types d'établissement sensibles par nature (cochés d'office). */
export const SENSITIVE_ASSET_TYPES = new Set(['HOSPITAL', 'SCHOOL', 'DAYCARE', 'SENIORS_RESIDENCE']);

type Out = Record<string, unknown>;

export function str(value: unknown, max: number, label: string, required = false): string | null | undefined {
  if (value === undefined) return required ? fail(`${label} requis`) : undefined;
  if (value === null || value === '') return required ? fail(`${label} requis`) : null;
  if (typeof value !== 'string') fail(`${label} invalide`);
  const trimmed = (value as string).trim();
  if (!trimmed) return required ? fail(`${label} requis`) : null;
  if (trimmed.length > max) fail(`${label} : ${max} caractères au plus`);
  return trimmed;
}

export function num(value: unknown, label: string, min: number, max: number): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) fail(`${label} : valeur entre ${min} et ${max}`);
  return n;
}

export function int(value: unknown, label: string, min: number, max: number): number | null | undefined {
  const n = num(value, label, min, max);
  if (n === undefined || n === null) return n;
  if (!Number.isInteger(n)) fail(`${label} : nombre entier`);
  return n;
}

export function bool(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  return value === true;
}

export function pick<T extends readonly string[]>(value: unknown, allowed: T, label: string, required = false): T[number] | null | undefined {
  if (value === undefined) return required ? fail(`${label} requis`) : undefined;
  if (value === null || value === '') return required ? fail(`${label} requis`) : null;
  if (!(allowed as readonly string[]).includes(value as string)) fail(`${label} invalide`);
  return value as T[number];
}

export function date(value: unknown, label: string): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const d = new Date(value as string);
  if (Number.isNaN(d.getTime())) fail(`${label} invalide`);
  return d;
}

function fail(message: string): never {
  throw new BadRequestException(message);
}

function compact(out: Out): Out {
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

export const latitude = (v: unknown) => num(v, 'Latitude', -90, 90);
export const longitude = (v: unknown) => num(v, 'Longitude', -180, 180);
const tonnes = (v: unknown, label: string) => num(v, label, 0, 100_000_000);

export function profileFields(b: any): Out {
  return compact({
    assessmentStatus: pick(b?.assessmentStatus, ASSESSMENT_STATUSES, 'Statut de l’évaluation'),
    assessmentReference: str(b?.assessmentReference, 300, 'Référence'),
    assessmentNotes: str(b?.assessmentNotes, 4000, 'Notes'),
  });
}

export function substanceFields(b: any): Out {
  return compact({
    concentrationPercent: num(b?.concentrationPercent, 'Concentration', 0, 100),
    maximumQuantityTonnes: tonnes(b?.maximumQuantityTonnes, 'Quantité maximale'),
    hasQuantityOutsideContainerSystem: bool(b?.hasQuantityOutsideContainerSystem),
    notes: str(b?.notes, 2000, 'Notes'),
  });
}

export function containerFields(b: any, creating = false): Out {
  return compact({
    code: str(b?.code, 40, 'Code'),
    name: str(b?.name, 160, 'Nom du réservoir', creating),
    maximumCapacityTonnes: creating
      ? (tonnes(b?.maximumCapacityTonnes, 'Capacité maximale') ?? fail('Capacité maximale requise'))
      : tonnes(b?.maximumCapacityTonnes, 'Capacité maximale'),
    maximumExpectedQuantityTonnes: tonnes(b?.maximumExpectedQuantityTonnes, 'Quantité maximale prévue'),
    locationDescription: str(b?.locationDescription, 300, 'Emplacement'),
    containerDescription: str(b?.containerDescription, 500, 'Description'),
    processDescription: str(b?.processDescription, 500, 'Procédé'),
    latitude: latitude(b?.latitude),
    longitude: longitude(b?.longitude),
    notes: str(b?.notes, 2000, 'Notes'),
  });
}

export function scenarioFields(b: any, creating = false): Out {
  return compact({
    nameFR: str(b?.nameFR, 200, 'Nom du scénario', creating),
    nameEN: str(b?.nameEN, 200, 'Name (EN)'),
    description: str(b?.description, 4000, 'Description'),
    type: pick(b?.type, SCENARIO_TYPES, 'Type de scénario'),
    eventType: str(b?.eventType, 120, 'Type d’événement'),
    releaseDescription: str(b?.releaseDescription, 4000, 'Description du rejet'),
    potentialEffects: str(b?.potentialEffects, 4000, 'Effets possibles'),
    impactDistanceKm: num(b?.impactDistanceKm, 'Distance d’impact', 0, 500),
    impactMethod: str(b?.impactMethod, 300, 'Méthode'),
    dispersionModelName: str(b?.dispersionModelName, 120, 'Modèle de dispersion'),
    dispersionModelVersion: str(b?.dispersionModelVersion, 60, 'Version du modèle'),
    dispersionStudyTitle: str(b?.dispersionStudyTitle, 300, 'Titre de l’étude'),
    dispersionStudyReference: str(b?.dispersionStudyReference, 300, 'Référence de l’étude'),
    dispersionStudyDate: date(b?.dispersionStudyDate, 'Date de l’étude'),
    toxicEndpointName: str(b?.toxicEndpointName, 120, 'Seuil toxique'),
    toxicEndpointConcentrationPpm: num(b?.toxicEndpointConcentrationPpm, 'Concentration du seuil', 0, 1_000_000),
    toxicEndpointAveragingTimeSeconds: int(b?.toxicEndpointAveragingTimeSeconds, 'Durée d’exposition', 0, 86_400 * 30),
    windSpeedMetersPerSecond: num(b?.windSpeedMetersPerSecond, 'Vitesse du vent', 0, 100),
    atmosphericStabilityClass: str(b?.atmosphericStabilityClass, 10, 'Classe de stabilité'),
    severeDistanceKm: num(b?.severeDistanceKm, 'Distance des effets graves', 0, 500),
    severeEndpointName: str(b?.severeEndpointName, 120, 'Seuil des effets graves'),
    awarenessDistanceKm: num(b?.awarenessDistanceKm, 'Distance de sensibilisation', 0, 500),
    awarenessEndpointName: str(b?.awarenessEndpointName, 120, 'Seuil de sensibilisation'),
    releaseDurationSeconds: int(b?.releaseDurationSeconds, 'Durée du rejet', 0, 86_400 * 30),
    receptorHeightMeters: num(b?.receptorHeightMeters, 'Hauteur du récepteur', 0, 1000),
    dispersionAssumptions: str(b?.dispersionAssumptions, 4000, 'Hypothèses'),
    dispersionLimitations: str(b?.dispersionLimitations, 4000, 'Limites'),
    defaultProtectiveAction: pick(b?.defaultProtectiveAction, PROTECTIVE_ACTIONS, 'Mesure de protection'),
    publicInstructionFR: str(b?.publicInstructionFR, 1000, 'Consigne au public (FR)'),
    publicInstructionEN: str(b?.publicInstructionEN, 1000, 'Consigne au public (EN)'),
  });
}

/** Champs de l'étude de dispersion : une modification annule sa revue. */
export const DISPERSION_FIELDS = [
  'impactDistanceKm', 'impactMethod', 'dispersionModelName', 'dispersionModelVersion', 'dispersionStudyTitle',
  'dispersionStudyReference', 'dispersionStudyDate', 'toxicEndpointName', 'toxicEndpointConcentrationPpm',
  'toxicEndpointAveragingTimeSeconds', 'windSpeedMetersPerSecond', 'atmosphericStabilityClass',
  'severeDistanceKm', 'severeEndpointName', 'awarenessDistanceKm', 'awarenessEndpointName',
  'releaseDurationSeconds', 'receptorHeightMeters', 'dispersionAssumptions', 'dispersionLimitations',
];

export function zoneFields(b: any, creating = false): Out {
  const code = str(b?.code, 20, 'Code de zone', creating);
  if (code && !/^[A-Za-z0-9_-]+$/.test(code)) fail('Code de zone : lettres, chiffres, - ou _');
  return compact({
    code: code ?? undefined,
    nameFR: str(b?.nameFR, 160, 'Nom de la zone', creating),
    nameEN: str(b?.nameEN, 160, 'Name (EN)'),
    description: str(b?.description, 2000, 'Description'),
    purpose: pick(b?.purpose, ZONE_PURPOSES, 'Usage de la zone'),
    maxDistanceKm: creating
      ? (num(b?.maxDistanceKm, 'Rayon', 0.01, 500) ?? fail('Rayon de la zone requis'))
      : num(b?.maxDistanceKm, 'Rayon', 0.01, 500),
    protectiveAction: pick(b?.protectiveAction, PROTECTIVE_ACTIONS, 'Mesure de protection'),
    instructionFR: str(b?.instructionFR, 1000, 'Consigne (FR)'),
    instructionEN: str(b?.instructionEN, 1000, 'Consigne (EN)'),
    determinationMethod: str(b?.determinationMethod, 300, 'Méthode'),
  });
}

export function assetFields(b: any, creating = false): Out {
  const type = pick(b?.type, ASSET_TYPES, 'Type', creating);
  return compact({
    type,
    name: str(b?.name, 200, 'Nom', creating),
    description: str(b?.description, 2000, 'Description'),
    address: str(b?.address, 300, 'Adresse'),
    city: str(b?.city, 120, 'Ville'),
    province: str(b?.province, 60, 'Province'),
    postalCode: str(b?.postalCode, 20, 'Code postal'),
    latitude: latitude(b?.latitude),
    longitude: longitude(b?.longitude),
    estimatedOccupancy: int(b?.estimatedOccupancy, 'Occupation estimée', 0, 10_000_000),
    // Hôpital, école, garderie, résidence pour aînés : sensibles d'office.
    isSensitive: creating && type && SENSITIVE_ASSET_TYPES.has(type) ? true : bool(b?.isSensitive),
    isCritical: bool(b?.isCritical),
    publicPhone: str(b?.publicPhone, 40, 'Téléphone'),
    publicEmail: str(b?.publicEmail, 200, 'Courriel'),
    websiteUrl: str(b?.websiteUrl, 300, 'Site web'),
  });
}

export function authorityFields(b: any, creating = false): Out {
  return compact({
    type: pick(b?.type, AUTHORITY_TYPES, 'Type', creating),
    name: str(b?.name, 200, 'Nom', creating),
    jurisdiction: str(b?.jurisdiction, 200, 'Territoire'),
    address: str(b?.address, 300, 'Adresse'),
    city: str(b?.city, 120, 'Ville'),
    province: str(b?.province, 60, 'Province'),
    postalCode: str(b?.postalCode, 20, 'Code postal'),
    publicPhone: str(b?.publicPhone, 40, 'Téléphone'),
    publicEmail: str(b?.publicEmail, 200, 'Courriel'),
    websiteUrl: str(b?.websiteUrl, 300, 'Site web'),
    roleDescription: str(b?.roleDescription, 1000, 'Rôle'),
    involvedInPlanDevelopment: bool(b?.involvedInPlanDevelopment),
    publicCommunicationConsulted: bool(b?.publicCommunicationConsulted),
    planMadeAvailable: bool(b?.planMadeAvailable),
    expectedEmergencyResponder: bool(b?.expectedEmergencyResponder),
    notes: str(b?.notes, 2000, 'Notes'),
  });
}

export function contactFields(b: any): Out {
  const out = compact({
    firstName: str(b?.firstName, 80, 'Prénom'),
    lastName: str(b?.lastName, 80, 'Nom'),
    title: str(b?.title, 120, 'Titre'),
    phone: str(b?.phone, 40, 'Téléphone'),
    email: str(b?.email, 200, 'Courriel'),
    roleDescription: str(b?.roleDescription, 300, 'Rôle'),
    isPrimary: bool(b?.isPrimary),
    isEmergency: bool(b?.isEmergency),
    is24x7: bool(b?.is24x7),
  });
  if (typeof out.email === 'string' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) fail('Courriel invalide');
  return out;
}

export function measureFields(b: any, creating = false): Out {
  return compact({
    phase: pick(b?.phase, MEASURE_PHASES, 'Phase', creating),
    titleFR: str(b?.titleFR, 200, 'Mesure', creating),
    titleEN: str(b?.titleEN, 200, 'Measure (EN)'),
    descriptionFR: str(b?.descriptionFR, 4000, 'Description'),
    descriptionEN: str(b?.descriptionEN, 4000, 'Description (EN)'),
    sortOrder: int(b?.sortOrder, 'Ordre', 0, 10_000),
    responsiblePosition: str(b?.responsiblePosition, 160, 'Responsable'),
    isRequired: bool(b?.isRequired),
    notes: str(b?.notes, 2000, 'Notes'),
  });
}
