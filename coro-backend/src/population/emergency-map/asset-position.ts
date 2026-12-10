// Position approximative d'un établissement du milieu environnant
// (carte d'urgence, déc. 2026).
//
// Les PUE et rapports de dispersion décrivent souvent les récepteurs
// sensibles par une distance et une direction (« École … environ 1,5 km à
// l'ouest du site ») sans coordonnées GPS. Plutôt que de laisser
// l'établissement hors carte, CORO le place à cette distance dans cette
// direction à partir du site, en l'indiquant TOUJOURS comme position
// approximative. Une adresse ou des coordonnées saisies remplacent
// l'approximation.

// [mots (sans casse), abréviations (casse exacte : « NO » ≠ « no »), cap en degrés]
const DIRECTIONS: Array<[RegExp, RegExp | null, number]> = [
  // Composées d'abord (sinon « nord-est » serait lu « nord »).
  [/nord[\s-]?nord[\s-]?est|north[\s-]?north[\s-]?east/i, /\bNNE\b/, 22.5],
  [/est[\s-]?nord[\s-]?est|east[\s-]?north[\s-]?east/i, /\bENE\b/, 67.5],
  [/est[\s-]?sud[\s-]?est|east[\s-]?south[\s-]?east/i, /\bESE\b/, 112.5],
  [/sud[\s-]?sud[\s-]?est|south[\s-]?south[\s-]?east/i, /\bSSE\b/, 157.5],
  [/sud[\s-]?sud[\s-]?ouest|south[\s-]?south[\s-]?west/i, /\bSS[WO]\b/, 202.5],
  [/ouest[\s-]?sud[\s-]?ouest|west[\s-]?south[\s-]?west/i, /\b(?:WSW|OSO)\b/, 247.5],
  [/ouest[\s-]?nord[\s-]?ouest|west[\s-]?north[\s-]?west/i, /\b(?:WNW|ONO)\b/, 292.5],
  [/nord[\s-]?nord[\s-]?ouest|north[\s-]?north[\s-]?west/i, /\bNN[WO]\b/, 337.5],
  [/nord[\s-]?est|north[\s-]?east/i, /\bNE\b/, 45],
  [/sud[\s-]?est|south[\s-]?east/i, /\bSE\b/, 135],
  [/sud[\s-]?ouest|south[\s-]?west/i, /\bS[WO]\b/, 225],
  [/nord[\s-]?ouest|north[\s-]?west/i, /\bN[WO]\b/, 315],
  [/\bnord\b|\bnorth\b/i, /\bN\b/, 0],
  // « est » seul est ambigu en français (« c'est », « il est ») : on exige « à l'est », « vers l'est »…
  [/(?:à|vers|de)\s+l['’]est\b|\beast\b/i, /\bE\b/, 90],
  [/\bsud\b|\bsouth\b/i, /\bS\b/, 180],
  [/\bouest\b|\bwest\b/i, /\b[WO]\b/, 270],
];

const DISTANCE = /(\d+(?:[.,]\d+)?)\s*(km|kilom[eè]tres?|kilometers?|kilometres?|m|m[eè]tres?|meters?|metres?)(?![a-zà-ÿ])/i;

/**
 * Lit « 1,5 km à l'ouest », « 800 m au nord-est », « 2 km NE of the site ».
 * La direction doit suivre la distance de près (moins de 40 caractères),
 * pour ne pas confondre avec un autre mot de la phrase.
 */
export function parseRelativePosition(text: string | null | undefined): { distanceKm: number; bearingDeg: number } | null {
  if (!text) return null;
  const match = DISTANCE.exec(text);
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = match[2].toLowerCase();
  const distanceKm = unit.startsWith('k') ? value : value / 1000;
  if (distanceKm > 100) return null;
  const after = text.slice(match.index + match[0].length, match.index + match[0].length + 40);
  // On retient la direction qui apparaît le plus tôt après la distance.
  let best: { index: number; bearing: number } | null = null;
  for (const [words, abbreviation, bearing] of DIRECTIONS) {
    for (const pattern of [words, abbreviation]) {
      if (!pattern) continue;
      const found = pattern.exec(after);
      if (found && (best === null || found.index < best.index)) best = { index: found.index, bearing };
    }
  }
  if (best) return { distanceKm, bearingDeg: best.bearing };
  return null;
}

/** Point à une distance et un cap depuis une origine (sphère, suffisant à l'échelle locale). */
export function destinationPoint(latitude: number, longitude: number, bearingDeg: number, distanceKm: number) {
  const R = 6371.0088;
  const δ = distanceKm / R;
  const θ = (bearingDeg * Math.PI) / 180;
  const φ1 = (latitude * Math.PI) / 180;
  const λ1 = (longitude * Math.PI) / 180;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { latitude: (φ2 * 180) / Math.PI, longitude: ((((λ2 * 180) / Math.PI + 540) % 360) - 180) };
}

const validCoordinate = (lat: unknown, lon: unknown) =>
  typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

/**
 * Position à afficher pour un établissement : ses coordonnées si elles
 * existent, sinon une approximation tirée de sa description et du site.
 */
export function resolveAssetPosition(
  asset: { latitude: number | null; longitude: number | null; description?: string | null; name?: string | null },
  site: { latitude: number | null; longitude: number | null },
): { latitude: number; longitude: number; approximate: boolean } | null {
  if (validCoordinate(asset.latitude, asset.longitude)) {
    return { latitude: asset.latitude!, longitude: asset.longitude!, approximate: false };
  }
  if (!validCoordinate(site.latitude, site.longitude)) return null;
  const relative = parseRelativePosition(asset.description) ?? parseRelativePosition(asset.name);
  if (!relative) return null;
  return { ...destinationPoint(site.latitude!, site.longitude!, relative.bearingDeg, relative.distanceKm), approximate: true };
}
