// Météo en direct pour la carte d'urgence (déc. 2026).
//
// Source : conditions actuelles d'Environnement et Changement climatique
// Canada (API GeoMet, collection « citypageweather-realtime », données
// ouvertes). Le vent y est donné en « provenance » (d'où il souffle) ; le
// panache va dans le sens opposé.
//
// Usage dans CORO : ORIENTER les halos de l'étude sous le vent et AVERTIR
// si les conditions sont plus défavorables que l'hypothèse de l'étude.
// CORO ne recalcule jamais les distances : elles restent celles de l'étude
// d'ingénierie approuvée.

export type LiveWeather = {
  source: 'ECCC';
  observedAt: string | null;
  fetchedAt: string;
  station: { name: string | null; code: string | null; latitude: number | null; longitude: number | null; distanceKm: number | null };
  locationName: string | null;
  condition: string | null;
  temperatureC: number | null;
  pressureKPa: number | null;
  relativeHumidity: number | null;
  wind: {
    /** Provenance du vent (degrés, 0 = nord). */
    fromDeg: number | null;
    /** Sens de déplacement du panache (opposé à la provenance). */
    towardDeg: number | null;
    fromLabel: string | null;
    towardLabel: string | null;
    speedKmh: number | null;
    speedMs: number | null;
    gustKmh: number | null;
    calm: boolean;
  };
  isNight: boolean | null;
  estimatedStability: { classes: string; labelFR: string } | null;
};

const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};

/** Les valeurs ECCC sont souvent bilingues : { en, fr } ou { value: { en, fr } }. */
function pick(v: unknown, lang: 'fr' | 'en' = 'fr'): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  if ('value' in o) return pick(o.value, lang);
  if (lang in o) return o[lang];
  if ('en' in o) return o.en;
  return null;
}

/** « 48.65N » / « 123.43W » / « 123.43O » → nombre signé. */
export function parseCoordinate(v: unknown): number | null {
  const raw = pick(v, 'en');
  if (typeof raw === 'number') return raw;
  if (typeof raw !== 'string') return null;
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*([NSEWO])?\s*$/i.exec(raw);
  if (!m) return null;
  const value = Number(m[1]);
  const hemisphere = (m[2] ?? '').toUpperCase();
  return hemisphere === 'S' || hemisphere === 'W' || hemisphere === 'O' ? -Math.abs(value) : value;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371.0088;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const COMPASS_FR = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
const COMPASS_8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const COMPASS_8_FR: Record<string, string> = { N: 'nord', NE: 'nord-est', E: 'est', SE: 'sud-est', S: 'sud', SW: 'sud-ouest', W: 'ouest', NW: 'nord-ouest' };

export function compassFR(deg: number | null) {
  if (deg === null) return null;
  return COMPASS_FR[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

/** Direction (8 secteurs, codes du ciblage directionnel CORO : N, NE, …, NW). */
export function sector8(deg: number | null) {
  if (deg === null) return null;
  return COMPASS_8[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

export function sector8LabelFR(code: string | null) {
  return code ? COMPASS_8_FR[code] ?? code : null;
}

/** Hauteur du soleil (degrés) : approximation suffisante pour savoir s'il fait jour. */
export function solarElevationDeg(date: Date, latitude: number, longitude: number) {
  const rad = Math.PI / 180;
  const dayOfYear = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 0)) / 86_400_000);
  const declination = -23.44 * Math.cos(rad * (360 / 365) * (dayOfYear + 10));
  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60;
  const solarTime = utcHours + longitude / 15; // heure solaire locale approximative
  const hourAngle = (solarTime - 12) * 15;
  const sinElevation =
    Math.sin(rad * latitude) * Math.sin(rad * declination) + Math.cos(rad * latitude) * Math.cos(rad * declination) * Math.cos(rad * hourAngle);
  return Math.asin(Math.max(-1, Math.min(1, sinElevation))) / rad;
}

/**
 * Stabilité de l'air estimée (Pasquill-Gifford simplifié, à partir du vent,
 * du jour/nuit et du ciel). Indicative : elle sert seulement à comparer avec
 * l'hypothèse de l'étude.
 */
export function estimateStability(speedMs: number | null, isNight: boolean | null, condition: string | null) {
  if (speedMs === null || isNight === null) return null;
  const overcast = /couvert|overcast|pluie|rain|neige|snow|bruine|drizzle|brouillard|fog/i.test(condition ?? '');
  const clear = /dégagé|clear|ensoleillé|sunny|généralement ensoleillé|mainly sunny/i.test(condition ?? '');
  if (overcast) return { classes: 'D', labelFR: 'neutre (ciel couvert)' };
  if (isNight) {
    if (speedMs < 2) return { classes: 'F', labelFR: 'très stable (nuit, vent faible) : le nuage se disperse mal' };
    if (speedMs < 3) return { classes: 'E', labelFR: 'stable (nuit)' };
    return { classes: 'D', labelFR: 'neutre' };
  }
  if (speedMs < 2) return { classes: clear ? 'A-B' : 'B', labelFR: 'instable (jour, vent faible)' };
  if (speedMs < 5) return { classes: clear ? 'B-C' : 'C', labelFR: 'instable à neutre (jour)' };
  return { classes: 'D', labelFR: 'neutre (vent soutenu)' };
}

type Feature = { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> };

/** Conditions actuelles d'une entité « citypageweather ». */
export function parseCityPageFeature(feature: Feature, site: { latitude: number; longitude: number }, now = new Date()): LiveWeather | null {
  const cc = feature?.properties?.currentConditions as Record<string, any> | undefined;
  if (!cc || typeof cc !== 'object') return null;

  const stationLat = parseCoordinate(cc.station?.lat);
  const stationLon = parseCoordinate(cc.station?.lon);
  const fromDeg = num(pick(cc.wind?.bearing));
  const speedKmh = num(pick(cc.wind?.speed));
  const gustKmh = num(pick(cc.wind?.gust));
  const calm = speedKmh === 0 || /calme|calm/i.test(String(pick(cc.wind?.direction) ?? ''));
  const observed = pick(cc.timestamp, 'en');
  const observedAt = typeof observed === 'string' && !Number.isNaN(Date.parse(observed)) ? new Date(observed).toISOString() : null;
  const at = observedAt ? new Date(observedAt) : now;
  const elevation = solarElevationDeg(at, site.latitude, site.longitude);
  const isNight = elevation < 0;
  const condition = (pick(cc.condition) as string | null) ?? null;
  const speedMs = speedKmh === null ? null : Math.round((speedKmh / 3.6) * 10) / 10;
  const towardDeg = fromDeg === null || calm ? null : (fromDeg + 180) % 360;
  const name = pick(feature.properties?.name) ?? pick(feature.properties?.nameFr) ?? null;

  return {
    source: 'ECCC',
    observedAt,
    fetchedAt: now.toISOString(),
    station: {
      name: (pick(cc.station) as string | null) ?? null,
      code: (pick(cc.station?.code) as string | null) ?? null,
      latitude: stationLat,
      longitude: stationLon,
      distanceKm:
        stationLat !== null && stationLon !== null
          ? Math.round(haversineKm(site.latitude, site.longitude, stationLat, stationLon) * 10) / 10
          : null,
    },
    locationName: typeof name === 'string' ? name : null,
    condition,
    temperatureC: num(pick(cc.temperature)),
    pressureKPa: num(pick(cc.pressure)),
    relativeHumidity: num(pick(cc.relativeHumidity)),
    wind: {
      fromDeg: calm ? null : fromDeg,
      towardDeg,
      fromLabel: calm ? 'calme' : compassFR(fromDeg),
      towardLabel: compassFR(towardDeg),
      speedKmh,
      speedMs,
      gustKmh,
      calm,
    },
    isNight,
    estimatedStability: estimateStability(speedMs, isNight, condition),
  };
}

/** Entité la plus proche du site (par la station d'observation, sinon le point de la ville). */
export function nearestFeature(features: Feature[], site: { latitude: number; longitude: number }) {
  let best: { feature: Feature; distance: number } | null = null;
  for (const feature of features) {
    const cc = feature?.properties?.currentConditions as Record<string, any> | undefined;
    if (!cc || num(pick(cc.wind?.speed)) === null) continue; // sans observation de vent, inutile ici
    let lat = parseCoordinate(cc.station?.lat);
    let lon = parseCoordinate(cc.station?.lon);
    if (lat === null || lon === null) {
      const coords = feature.geometry?.coordinates;
      if (Array.isArray(coords) && coords.length >= 2) {
        lon = num(coords[0]);
        lat = num(coords[1]);
      }
    }
    if (lat === null || lon === null) continue;
    const distance = haversineKm(site.latitude, site.longitude, lat, lon);
    if (!best || distance < best.distance) best = { feature, distance };
  }
  return best?.feature ?? null;
}

const STABILITY_ORDER: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7 };

/** Classe la plus stable d'une notation « B-C », « F », « E/F ». */
function mostStable(classes: string | null | undefined): number | null {
  if (!classes) return null;
  const letters = classes.toUpperCase().match(/[A-G]/g);
  if (!letters?.length) return null;
  return Math.max(...letters.map((l) => STABILITY_ORDER[l]));
}

export type StudyComparison = {
  verdict: 'LESS_FAVORABLE' | 'COMPARABLE' | 'UNKNOWN';
  reasons: string[];
  messageFR: string;
};

/**
 * Compare la météo réelle à l'hypothèse météo de l'étude. « Plus
 * défavorable » = vent plus faible ou air plus stable que l'hypothèse :
 * le nuage peut aller plus loin que la distance modélisée.
 */
export function compareWithStudy(
  weather: LiveWeather | null,
  study: { windSpeedMetersPerSecond?: number | null; atmosphericStabilityClass?: string | null },
): StudyComparison {
  const studyWind = study.windSpeedMetersPerSecond ?? null;
  const studyStability = mostStable(study.atmosphericStabilityClass);
  if (!weather || weather.wind.speedMs === null) {
    return { verdict: 'UNKNOWN', reasons: [], messageFR: 'Météo en direct indisponible : fiez-vous aux distances de l’étude.' };
  }
  if (studyWind === null && studyStability === null) {
    return { verdict: 'UNKNOWN', reasons: [], messageFR: 'L’étude ne précise pas son hypothèse météo : comparaison impossible.' };
  }
  const reasons: string[] = [];
  const fmt = (n: number) => n.toLocaleString('fr-CA', { maximumFractionDigits: 1 });
  if (weather.wind.calm) {
    reasons.push('Vent calme : le nuage reste près du sol et se disperse lentement.');
  } else if (studyWind !== null && weather.wind.speedMs < studyWind - 0.2) {
    reasons.push(`Vent réel (${fmt(weather.wind.speedMs)} m/s) plus faible que l’hypothèse de l’étude (${fmt(studyWind)} m/s).`);
  }
  const liveStability = mostStable(weather.estimatedStability?.classes);
  if (studyStability !== null && liveStability !== null && liveStability > studyStability) {
    reasons.push(
      `Air plus stable que l’hypothèse : classe ${weather.estimatedStability!.classes} estimée, l’étude suppose ${study.atmosphericStabilityClass}.`,
    );
  }
  if (reasons.length) {
    return {
      verdict: 'LESS_FAVORABLE',
      reasons,
      messageFR: 'Conditions plus défavorables que l’étude : le nuage peut aller plus loin que les distances affichées. Envisagez d’élargir la zone.',
    };
  }
  return { verdict: 'COMPARABLE', reasons: [], messageFR: 'Conditions comparables ou plus favorables que l’hypothèse de l’étude.' };
}
