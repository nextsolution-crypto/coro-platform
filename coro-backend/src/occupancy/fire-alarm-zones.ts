/**
 * Alarme incendie à double étape : calcul des étages en alerte et règles de
 * dénombrement, d'après la configuration du bâtiment (PMU ou programmation du
 * panneau d'alarme). Fonctions pures, sans accès à la base.
 */
export type FireAlarmStages = 'SINGLE' | 'TWO_STAGE';
export type AlertZoneRule = 'ORIGIN_ADJACENT' | 'ORIGIN_ONLY' | 'WHOLE_BUILDING' | 'CUSTOM';
export type FloorReportingMode = 'FLOOR' | 'TENANT';

export interface FireAlarmConfigLike {
  stages: string;
  alertZoneRule: string;
  floors: string[];
  customZones?: unknown;
  floorReporting?: unknown;
}

export const FIRE_ALARM_STAGES: FireAlarmStages[] = ['SINGLE', 'TWO_STAGE'];
export const ALERT_ZONE_RULES: AlertZoneRule[] = ['ORIGIN_ADJACENT', 'ORIGIN_ONLY', 'WHOLE_BUILDING', 'CUSTOM'];

/** Libellé d'étage comparable : « 5 », « 5e », « Étage 5 » restent distincts, mais casse et espaces ignorés. */
export function floorKey(value: string | null | undefined): string {
  return (value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isTwoStage(config: FireAlarmConfigLike | null | undefined): boolean {
  return config?.stages === 'TWO_STAGE';
}

/** Étages alertés pour une origine donnée ; libellés tels que configurés. */
export function computeAlertFloors(config: FireAlarmConfigLike, originFloor: string | null | undefined): string[] {
  const floors = config.floors ?? [];
  const origin = floorKey(originFloor);
  const index = floors.findIndex((floor) => floorKey(floor) === origin);
  if (!origin || config.alertZoneRule === 'WHOLE_BUILDING') return [...floors];
  if (config.alertZoneRule === 'CUSTOM') {
    const zones = (config.customZones ?? {}) as Record<string, unknown>;
    const entry = Object.entries(zones).find(([key]) => floorKey(key) === origin)?.[1];
    if (Array.isArray(entry) && entry.length) return entry.map(String);
    // Origine sans zone définie : prudence, tout le bâtiment.
    return [...floors];
  }
  if (index < 0) return originFloor ? [originFloor.trim()] : [...floors];
  if (config.alertZoneRule === 'ORIGIN_ONLY') return [floors[index]];
  return floors.slice(Math.max(0, index - 1), index + 2);
}

/**
 * Un occupant est avisé de l'alerte s'il est sur un étage en alerte, ou si son
 * étage est inconnu (mieux vaut un avis de trop qu'un oubli).
 */
export function isInAlertZone(occupantFloor: string | null | undefined, alertFloors: string[]): boolean {
  if (!floorKey(occupantFloor)) return true;
  const keys = new Set(alertFloors.map(floorKey));
  return keys.has(floorKey(occupantFloor));
}

export function floorReportingMode(config: FireAlarmConfigLike | null | undefined, floor: string): FloorReportingMode {
  const map = (config?.floorReporting ?? {}) as Record<string, unknown>;
  const value = Object.entries(map).find(([key]) => floorKey(key) === floorKey(floor))?.[1];
  return value === 'TENANT' ? 'TENANT' : 'FLOOR';
}
