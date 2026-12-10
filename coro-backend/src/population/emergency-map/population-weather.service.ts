import { Injectable, Logger } from '@nestjs/common';
import { LiveWeather, nearestFeature, parseCityPageFeature } from './weather';

// Conditions actuelles d'Environnement et Changement climatique Canada
// (API GeoMet, données ouvertes). Gardées 10 minutes par lieu : les stations
// publient environ une fois l'heure, inutile d'interroger plus souvent.
// Une panne de la source ne bloque jamais la page : la carte affiche alors
// « météo indisponible » et les distances de l'étude restent la référence.

const ENDPOINT = 'https://api.weather.gc.ca/collections/citypageweather-realtime/items';
const CACHE_MS = 10 * 60_000;
const FAILURE_CACHE_MS = 2 * 60_000;
const TIMEOUT_MS = 8_000;
const SEARCH_BOXES_DEG = [0.6, 1.5, 3];

type Cached = { at: number; weather: LiveWeather | null; error: string | null };

@Injectable()
export class PopulationWeatherService {
  private readonly logger = new Logger(PopulationWeatherService.name);
  private readonly cache = new Map<string, Cached>();

  async current(latitude: number, longitude: number): Promise<{ weather: LiveWeather | null; error: string | null }> {
    const key = `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
    const cached = this.cache.get(key);
    const now = Date.now();
    if (cached && now - cached.at < (cached.weather ? CACHE_MS : FAILURE_CACHE_MS)) {
      return { weather: cached.weather, error: cached.error };
    }

    let weather: LiveWeather | null = null;
    let error: string | null = null;
    try {
      for (const box of SEARCH_BOXES_DEG) {
        const features = await this.fetchBox(latitude, longitude, box);
        const feature = nearestFeature(features, { latitude, longitude });
        if (feature) {
          weather = parseCityPageFeature(feature, { latitude, longitude });
          if (weather) break;
        }
      }
      if (!weather) error = 'Aucune station météo à proximité du site';
    } catch (e) {
      error = 'Service météo d’Environnement Canada injoignable';
      this.logger.warn(`Météo ECCC indisponible : ${e instanceof Error ? e.message : e}`);
    }

    this.cache.set(key, { at: now, weather, error });
    if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value as string);
    return { weather, error };
  }

  private async fetchBox(latitude: number, longitude: number, box: number) {
    const bbox = [longitude - box, latitude - box, longitude + box, latitude + box].map((n) => n.toFixed(4)).join(',');
    const url = `${ENDPOINT}?f=json&lang=fr&limit=60&bbox=${bbox}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/geo+json, application/json', 'User-Agent': 'CORO-Sentinelle-Population/1.0 (+https://getcoro.io)' },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = (await response.json()) as { features?: unknown[] };
      return Array.isArray(body.features) ? (body.features as any[]) : [];
    } finally {
      clearTimeout(timer);
    }
  }
}
