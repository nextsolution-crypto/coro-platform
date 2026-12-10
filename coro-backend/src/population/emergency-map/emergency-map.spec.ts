import { buildHalos, haloWarnings } from './halos';
import { destinationPoint, parseRelativePosition, resolveAssetPosition } from './asset-position';
import { compareWithStudy, estimateStability, nearestFeature, parseCityPageFeature, parseCoordinate, sector8, solarElevationDeg } from './weather';

const v = (x: unknown) => ({ en: x, fr: x });
// Structure réelle d'une entité « citypageweather-realtime » d'ECCC (abrégée).
const feature = (over: { lat?: string; lon?: string; bearing?: number; speed?: number; ts?: string; condition?: string } = {}) => ({
  geometry: { coordinates: [-73.45, 45.6, 0] },
  properties: {
    name: { en: 'Montréal', fr: 'Montréal' },
    currentConditions: {
      condition: { en: 'Mostly Cloudy', fr: over.condition ?? 'Généralement nuageux' },
      pressure: { units: v('kPa'), value: v(101.5) },
      relativeHumidity: { value: v(80) },
      station: { code: v('yul'), lat: v(over.lat ?? '45.47N'), lon: { en: over.lon ?? '73.74W', fr: (over.lon ?? '73.74W').replace('W', 'O') }, value: { en: "Montréal-Trudeau Int'l Airport", fr: 'Aéroport int. Montréal-Trudeau' } },
      temperature: { units: v('C'), value: v(-4.2) },
      timestamp: v(over.ts ?? '2026-12-10T16:00:00Z'),
      wind: {
        bearing: { units: v('degrees'), value: v(over.bearing ?? 270) },
        direction: { value: v('W') },
        gust: { value: v(30) },
        speed: { units: v('km/h'), value: v(over.speed ?? 18) },
      },
    },
  },
});
const site = { latitude: 45.5952, longitude: -73.4357 };

describe('halos de dispersion', () => {
  it('trois niveaux aux distances de l’étude, du plus grand au plus petit', () => {
    const halos = buildHalos({ severeDistanceKm: 1.2, impactDistanceKm: 4.85, toxicEndpointName: 'AEGL-2 (160 ppm)', awarenessDistanceKm: 9 });
    expect(halos.map((h) => h.level)).toEqual(['AWARENESS', 'IMPACT', 'SEVERE']);
    expect(halos[1]).toMatchObject({ color: '#E67E22', endpointName: 'AEGL-2 (160 ppm)', distanceKm: 4.85 });
    expect(halos[0].endpointName).toBe('AEGL-1 / ERPG-1');
  });
  it('ignore les distances absentes et signale les incohérences', () => {
    expect(buildHalos({ impactDistanceKm: 2 })).toHaveLength(1);
    expect(haloWarnings({ severeDistanceKm: 3, impactDistanceKm: 2 })).toHaveLength(1);
  });
});

describe('position approximative des établissements', () => {
  it('lit distance et direction en français et en anglais', () => {
    expect(parseRelativePosition('Environ 1,5 km à l’ouest du site')).toEqual({ distanceKm: 1.5, bearingDeg: 270 });
    expect(parseRelativePosition('à 800 m au nord-est')).toEqual({ distanceKm: 0.8, bearingDeg: 45 });
    expect(parseRelativePosition('2 km south-east of the plant')).toEqual({ distanceKm: 2, bearingDeg: 135 });
    expect(parseRelativePosition('1,2 km à l’est')).toEqual({ distanceKm: 1.2, bearingDeg: 90 });
    expect(parseRelativePosition('3 km NO du site')).toEqual({ distanceKm: 3, bearingDeg: 315 });
  });
  it('ne devine pas sans direction claire', () => {
    expect(parseRelativePosition('École à 2 km, c’est proche')).toBeNull();
    expect(parseRelativePosition('Aucune distance')).toBeNull();
    expect(parseRelativePosition('2 km no access road')).toBeNull();
  });
  it('place le point à la bonne distance et le marque approximatif', () => {
    const p = destinationPoint(45.5, -73.5, 90, 10);
    expect(p.latitude).toBeCloseTo(45.4997, 3);
    expect(p.longitude).toBeGreaterThan(-73.38);
    const r = resolveAssetPosition({ latitude: null, longitude: null, description: 'Environ 1,5 km à l’ouest du site' }, site)!;
    expect(r.approximate).toBe(true);
    expect(r.longitude).toBeLessThan(site.longitude);
    expect(resolveAssetPosition({ latitude: 45.6, longitude: -73.4 }, site)).toEqual({ latitude: 45.6, longitude: -73.4, approximate: false });
  });
});

describe('météo en direct', () => {
  it('lit les coordonnées de station ECCC', () => {
    expect(parseCoordinate(v('48.65N'))).toBe(48.65);
    expect(parseCoordinate({ en: '123.43W', fr: '123.43O' })).toBe(-123.43);
  });
  it('vent d’ouest : le panache part vers l’est', () => {
    const w = parseCityPageFeature(feature(), site)!;
    expect(w.wind).toMatchObject({ fromDeg: 270, towardDeg: 90, fromLabel: 'O', towardLabel: 'E', speedKmh: 18, speedMs: 5, calm: false });
    expect(w.station.name).toBe('Aéroport int. Montréal-Trudeau');
    expect(w.station.distanceKm).toBeGreaterThan(20);
    expect(w.temperatureC).toBe(-4.2);
    expect(sector8(w.wind.towardDeg)).toBe('E');
  });
  it('vent calme : pas de direction de panache', () => {
    const w = parseCityPageFeature(feature({ speed: 0 }), site)!;
    expect(w.wind.calm).toBe(true);
    expect(w.wind.towardDeg).toBeNull();
  });
  it('choisit la station la plus proche', () => {
    const far = feature({ lat: '46.80N', lon: '71.38W' });
    const near = feature({ lat: '45.52N', lon: '73.42W' });
    expect(nearestFeature([far, near], site)).toBe(near);
  });
  it('jour et nuit', () => {
    expect(solarElevationDeg(new Date('2026-12-10T17:30:00Z'), 45.6, -73.4)).toBeGreaterThan(15);
    expect(solarElevationDeg(new Date('2026-12-10T04:00:00Z'), 45.6, -73.4)).toBeLessThan(-20);
  });
  it('stabilité estimée', () => {
    expect(estimateStability(1, true, 'Dégagé')?.classes).toBe('F');
    expect(estimateStability(6, false, 'Ensoleillé')?.classes).toBe('D');
    expect(estimateStability(1, false, 'Couvert')?.classes).toBe('D');
  });
});

describe('comparaison avec l’hypothèse de l’étude', () => {
  it('nuit et vent faible pire qu’une étude à 5 m/s en D', () => {
    const w = parseCityPageFeature(feature({ speed: 4, ts: '2026-12-10T05:00:00Z', condition: 'Dégagé' }), site)!;
    const c = compareWithStudy(w, { windSpeedMetersPerSecond: 5, atmosphericStabilityClass: 'D' });
    expect(c.verdict).toBe('LESS_FAVORABLE');
    expect(c.reasons).toHaveLength(2);
  });
  it('étude pire cas (1,5 m/s F) : conditions normales comparables', () => {
    const w = parseCityPageFeature(feature(), site)!;
    expect(compareWithStudy(w, { windSpeedMetersPerSecond: 1.5, atmosphericStabilityClass: 'F' }).verdict).toBe('COMPARABLE');
  });
  it('sans météo ou sans hypothèse : inconnu', () => {
    expect(compareWithStudy(null, { windSpeedMetersPerSecond: 1.5 }).verdict).toBe('UNKNOWN');
    expect(compareWithStudy(parseCityPageFeature(feature(), site), {}).verdict).toBe('UNKNOWN');
  });
});
