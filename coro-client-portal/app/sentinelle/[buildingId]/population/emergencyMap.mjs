// Carte d'urgence Sentinelle Population (déc. 2026) — géométrie pure.
//
// Les halos reprennent les distances DE L'ÉTUDE APPROUVÉE. Avec un vent
// observé, ils sont dessinés en cône sous le vent ; sans vent (calme ou
// météo indisponible), en cercles complets. CORO ne recalcule jamais le
// panache : il l'oriente.

const R = 6371.0088;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function distanceKm(lat1, lon1, lat2, lon2) {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Cap (degrés, 0 = nord) du site vers un point. */
export function bearingDeg(lat1, lon1, lat2, lon2) {
  const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function destination(lat, lon, bearing, km) {
  const δ = km / R;
  const θ = rad(bearing);
  const φ1 = rad(lat);
  const λ1 = rad(lon);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return [deg(φ2), ((deg(λ2) + 540) % 360) - 180];
}

const angleGap = (a, b) => {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
};

/**
 * Demi-ouverture du cône : plus large par vent faible, parce que la
 * direction du vent varie davantage (méandres).
 */
export function coneHalfAngle(speedMs) {
  if (speedMs === null || speedMs === undefined) return 45;
  if (speedMs < 2) return 45;
  if (speedMs < 5) return 30;
  return 22.5;
}

/** Le panache est-il orientable ? (vent mesuré, non calme) */
export function downwind(weather) {
  const w = weather?.wind;
  return Boolean(w && !w.calm && typeof w.towardDeg === "number");
}

/** Polygone [lat, lon][] d'un cône partant du site. */
export function conePolygon(site, towardDeg, km, halfAngle, steps = 24) {
  const points = [[site.latitude, site.longitude]];
  for (let i = 0; i <= steps; i += 1) {
    const b = towardDeg - halfAngle + (2 * halfAngle * i) / steps;
    points.push(destination(site.latitude, site.longitude, b, km));
  }
  points.push([site.latitude, site.longitude]);
  return points;
}

/**
 * Halo qui touche un point (le plus grave d'abord). Avec un vent orienté,
 * « sous le panache » indique si le point est dans le cône.
 */
export function classifyPoint(point, site, halos, weather) {
  const d = distanceKm(site.latitude, site.longitude, point.latitude, point.longitude);
  const byGravity = [...(halos ?? [])].sort((a, b) => a.distanceKm - b.distanceKm);
  const halo = byGravity.find((h) => d <= h.distanceKm) ?? null;
  let underPlume = null;
  if (downwind(weather)) {
    const b = bearingDeg(site.latitude, site.longitude, point.latitude, point.longitude);
    underPlume = d < 0.05 || angleGap(b, weather.wind.towardDeg) <= coneHalfAngle(weather.wind.speedMs);
  }
  return { distanceKm: d, halo, underPlume };
}

const ASSET_TYPE_FR = {
  HOSPITAL: ["Hôpital", "H"],
  SCHOOL: ["École", "É"],
  DAYCARE: ["Garderie", "G"],
  SENIORS_RESIDENCE: ["Résidence pour aînés", "A"],
  RESIDENTIAL_BUILDING: ["Résidentiel", "R"],
  COMMERCIAL_BUILDING: ["Commerce", "C"],
  INDUSTRIAL_BUILDING: ["Industrie", "I"],
  HIGHWAY: ["Autoroute", "≡"],
  PUBLIC_TRANSIT: ["Transport collectif", "T"],
  PARK: ["Parc", "P"],
  FOREST: ["Forêt", "F"],
  WILDLIFE_HABITAT: ["Habitat faunique", "F"],
  WATER_SOURCE: ["Prise d’eau", "E"],
  WATER_BODY: ["Plan d’eau", "E"],
  OTHER: ["Autre", "•"],
};

export function assetTypeLabel(type) {
  return (ASSET_TYPE_FR[type] ?? ASSET_TYPE_FR.OTHER)[0];
}

export function assetTypeLetter(type) {
  return (ASSET_TYPE_FR[type] ?? ASSET_TYPE_FR.OTHER)[1];
}

/** Décompte des établissements par halo (pour la légende). */
export function countByHalo(assets, site, halos, weather) {
  const counts = { SEVERE: 0, IMPACT: 0, AWARENESS: 0, OUTSIDE: 0, UNDER_PLUME: 0 };
  for (const asset of assets) {
    if (typeof asset.latitude !== "number" || typeof asset.longitude !== "number") continue;
    const c = classifyPoint(asset, site, halos, weather);
    counts[c.halo?.level ?? "OUTSIDE"] += 1;
    if (c.halo && c.underPlume) counts.UNDER_PLUME += 1;
  }
  return counts;
}

export function formatKm(km) {
  return `${km.toLocaleString("fr-CA", { maximumFractionDigits: km < 10 ? 2 : 1 })} km`;
}
