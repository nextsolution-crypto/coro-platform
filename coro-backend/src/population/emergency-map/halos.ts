// Halos de dispersion (carte d'urgence, déc. 2026).
//
// Trois niveaux, aux distances DE L'ÉTUDE APPROUVÉE — CORO ne recalcule pas
// le panache :
//   ROUGE  = effets graves (AEGL-3 / ERPG-3 : menace pour la vie)
//   ORANGE = zone d'impact (AEGL-2 / ERPG-2 : effets sérieux, distance
//            d'impact du scénario — celle qui sert à la zone d'alerte)
//   VERT   = sensibilisation (AEGL-1 / ERPG-1 : inconfort, odeur)
// La météo en direct sert seulement à orienter ces distances sous le vent.

export type HaloLevel = 'SEVERE' | 'IMPACT' | 'AWARENESS';

export type Halo = {
  level: HaloLevel;
  color: string;
  labelFR: string;
  labelEN: string;
  distanceKm: number;
  endpointName: string | null;
};

export const HALO_STYLE: Record<HaloLevel, { color: string; labelFR: string; labelEN: string; defaultEndpoint: string }> = {
  SEVERE: { color: '#C0392B', labelFR: 'Effets graves', labelEN: 'Severe effects', defaultEndpoint: 'AEGL-3 / ERPG-3' },
  IMPACT: { color: '#E67E22', labelFR: 'Zone d’impact', labelEN: 'Impact zone', defaultEndpoint: 'AEGL-2 / ERPG-2' },
  AWARENESS: { color: '#27AE60', labelFR: 'Sensibilisation', labelEN: 'Awareness', defaultEndpoint: 'AEGL-1 / ERPG-1' },
};

type ScenarioDistances = {
  severeDistanceKm?: number | null;
  severeEndpointName?: string | null;
  impactDistanceKm?: number | null;
  toxicEndpointName?: string | null;
  awarenessDistanceKm?: number | null;
  awarenessEndpointName?: string | null;
};

const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Halos du scénario, du plus grand au plus petit (ordre de dessin). */
export function buildHalos(s: ScenarioDistances): Halo[] {
  const halos: Halo[] = [];
  const push = (level: HaloLevel, distance: number | null | undefined, endpoint: string | null | undefined) => {
    if (!valid(distance)) return;
    const style = HALO_STYLE[level];
    halos.push({
      level,
      color: style.color,
      labelFR: style.labelFR,
      labelEN: style.labelEN,
      distanceKm: distance,
      endpointName: endpoint?.trim() || style.defaultEndpoint,
    });
  };
  push('AWARENESS', s.awarenessDistanceKm, s.awarenessEndpointName);
  push('IMPACT', s.impactDistanceKm, s.toxicEndpointName);
  push('SEVERE', s.severeDistanceKm, s.severeEndpointName);
  return halos.sort((a, b) => b.distanceKm - a.distanceKm);
}

/** Incohérences à signaler à la saisie (le rouge doit être le plus proche). */
export function haloWarnings(s: ScenarioDistances): string[] {
  const warnings: string[] = [];
  if (valid(s.severeDistanceKm) && valid(s.impactDistanceKm) && s.severeDistanceKm > s.impactDistanceKm) {
    warnings.push('La distance des effets graves dépasse la distance d’impact : vérifiez l’étude.');
  }
  if (valid(s.awarenessDistanceKm) && valid(s.impactDistanceKm) && s.awarenessDistanceKm < s.impactDistanceKm) {
    warnings.push('La distance de sensibilisation est plus courte que la distance d’impact : vérifiez l’étude.');
  }
  return warnings;
}
