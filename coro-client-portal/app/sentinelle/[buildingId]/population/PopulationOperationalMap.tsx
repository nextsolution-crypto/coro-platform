'use client';

import { useEffect, useRef, useState } from 'react';
import {
  assetTypeLabel,
  assetTypeLetter,
  classifyPoint,
  coneHalfAngle,
  conePolygon,
  countByHalo,
  destination,
  downwind,
  formatKm,
} from './emergencyMap.mjs';

type PopulationMapBuilding = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  province: string | null;
  latitude: number | null;
  longitude: number | null;
};

type PopulationMapZone = {
  id: string;
  code: string;
  nameFR: string;
  nameEN: string | null;
  geometry: unknown | null;
  maxDistanceKm: number | null;
  protectiveAction: string | null;
  instructionFR: string | null;
  instructionEN: string | null;
  targetCount: number;
  smsTargetCount: number;
  emailTargetCount: number;
};

export type MapHalo = {
  level: 'SEVERE' | 'IMPACT' | 'AWARENESS';
  color: string;
  labelFR: string;
  distanceKm: number;
  endpointName: string | null;
};

export type MapAsset = {
  id: string;
  type: string;
  name: string;
  latitude?: number | null;
  longitude?: number | null;
  positionApproximate?: boolean;
  isSensitive: boolean;
};

export type LiveWeather = {
  observedAt: string | null;
  station: { name: string | null; distanceKm: number | null };
  condition: string | null;
  temperatureC: number | null;
  pressureKPa: number | null;
  wind: {
    fromDeg: number | null;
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

type Props = {
  building: PopulationMapBuilding;
  zones: PopulationMapZone[];
  directionalPlanning?: PopulationDirectionalPlanning | null;
  /** Halos de l'étude (rouge, orange, vert). */
  halos?: MapHalo[];
  /** Météo en direct : oriente les halos sous le vent. */
  weather?: LiveWeather | null;
  /** Établissements du milieu environnant à repérer d'un coup d'œil. */
  sensitiveAssets?: MapAsset[];
};

const HALO_ORDER: Record<string, number> = { SEVERE: 0, IMPACT: 1, AWARENESS: 2 };
// Valeurs par défaut stables : un nouveau tableau à chaque rendu
// reconstruirait la carte en boucle.
const NO_HALOS: MapHalo[] = [];
const NO_ASSETS: MapAsset[] = [];

type PopulationDirectionalPlanning = {
  targetingMode: 'GLOBAL' | 'DIRECTIONAL';
  propagationDirection: string | null;
  windFromDirection: string | null;
  includedDirections: string[];
  radialDistancesKm: number[];
  sectorGrid: Array<{ direction: string; geometry: unknown }>;
  selectedGeometry: unknown | null;
  method: 'CONSERVATIVE_DIRECTIONAL_SECTOR';
};

type GeoJsonGeometry = {
  type: 'Polygon' | 'MultiPolygon';
  coordinates: unknown;
};

const LEAFLET_MAP_STYLE_ID = 'coro-population-leaflet-map-style';

function isValidCoordinate(value: number | null): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isSupportedGeometry(value: unknown): value is GeoJsonGeometry {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as {
    type?: unknown;
    coordinates?: unknown;
  };

  return (candidate.type === 'Polygon' || candidate.type === 'MultiPolygon') && Array.isArray(candidate.coordinates);
}

async function loadLeaflet(): Promise<typeof import('leaflet')> {
  if (typeof window === 'undefined') {
    throw new Error('Leaflet requires a browser.');
  }

  if (!document.getElementById(LEAFLET_MAP_STYLE_ID)) {
    const style = document.createElement('style');

    style.id = LEAFLET_MAP_STYLE_ID;
    style.textContent = `
      .coro-population-map .leaflet-tile {
        filter: invert(1) hue-rotate(180deg) brightness(0.85) saturate(0.7) contrast(0.9);
      }

      .coro-population-map .leaflet-container {
        background: #1F2D3A;
        font-family: inherit;
      }

      .coro-population-map .leaflet-control-zoom a {
        color: #2C3E50;
      }

      .coro-population-map .leaflet-control-attribution {
        font-size: 8px;
      }

      .coro-population-site-marker {
        width: 18px;
        height: 18px;
        border: 3px solid #FFFFFF;
        border-radius: 50%;
        background: #C0392B;
        box-shadow: 0 0 0 5px rgba(192, 57, 43, 0.24);
      }

      .coro-population-direction-label {
        display: grid;
        place-items: center;
        width: 28px;
        height: 28px;
        border: 1px solid rgba(255,255,255,0.75);
        border-radius: 50%;
        background: rgba(31,45,58,0.9);
        color: #FFFFFF;
        font-size: 10px;
        font-weight: 900;
        box-shadow: 0 2px 8px rgba(0,0,0,0.28);
      }

      .coro-population-asset-marker {
        display: grid;
        place-items: center;
        width: 22px;
        height: 22px;
        border: 2px solid #FFFFFF;
        border-radius: 5px;
        color: #FFFFFF;
        font-size: 11px;
        font-weight: 900;
        box-shadow: 0 1px 6px rgba(0,0,0,0.45);
      }

      .coro-population-asset-marker.is-approximate {
        border-style: dashed;
      }

      .coro-population-asset-marker.is-outside-plume {
        opacity: 0.55;
      }

      .coro-population-wind-arrow {
        display: grid;
        place-items: center;
        width: 34px;
        height: 34px;
        border-radius: 50%;
        background: rgba(255,255,255,0.92);
        box-shadow: 0 2px 8px rgba(0,0,0,0.35);
      }

      .coro-population-direction-label.is-selected {
        border-color: #00D6A3;
        background: #007D67;
      }
    `;

    document.head.appendChild(style);
  }

  const leaflet = await import('leaflet');
  return leaflet.default;
}

function formatProtectiveAction(action: string | null) {
  if (!action) {
    return 'Mesure à confirmer';
  }

  const labels: Record<string, string> = {
    SHELTER_IN_PLACE: 'Mise à l’abri',
    EVACUATE: 'Évacuation',
    AVOID_AREA: 'Éviter le secteur',
    MONITOR: 'Surveillance',
    OTHER: 'Autre mesure',
  };

  return labels[action] || action.replaceAll('_', ' ');
}

export default function PopulationOperationalMap({ building, zones, directionalPlanning, halos = NO_HALOS, weather = null, sensitiveAssets = NO_ASSETS }: Props) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  // Cadrage du contenu (site, halos, zones, établissements). Recalculé une
  // fois la carte à sa taille réelle : calculé dans un conteneur pas encore
  // dimensionné, il dézoomait jusqu'à toute la région.
  const contentBoundsRef = useRef<import('leaflet').LatLngBounds | null>(null);

  const [mapError, setMapError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const initializeMap = async () => {
      if (!mapContainerRef.current) {
        return;
      }

      if (!isValidCoordinate(building.latitude) || !isValidCoordinate(building.longitude)) {
        setMapError('Les coordonnées du site sont requises pour afficher la carte opérationnelle.');
        return;
      }

      try {
        setMapError(null);

        const L = await loadLeaflet();

        if (cancelled || !mapContainerRef.current) {
          return;
        }

        if (mapInstanceRef.current) {
          mapInstanceRef.current.remove();
          mapInstanceRef.current = null;
        }

        const sitePosition: [number, number] = [building.latitude, building.longitude];

        const map = L.map(mapContainerRef.current, {
          center: sitePosition,
          zoom: 13,
          // Zoom fractionnaire : la zone remplit le cadre au lieu de sauter
          // au niveau entier inférieur (marges perdues de chaque côté).
          zoomSnap: 0.25,
          zoomDelta: 0.5,
          // La molette fait défiler la page tant qu'on n'a pas cliqué sur la
          // carte : sinon, en descendant la page, la carte se dézoome seule.
          scrollWheelZoom: false,
          zoomControl: false,
          attributionControl: false,
        });

        mapInstanceRef.current = map;
        map.on('click', () => map.scrollWheelZoom.enable());
        map.on('mouseout', () => map.scrollWheelZoom.disable());

        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '© OpenStreetMap contributors',
          maxZoom: 19,
        }).addTo(map);

        L.control
          .zoom({
            position: 'bottomright',
          })
          .addTo(map);

        L.control
          .attribution({
            position: 'bottomleft',
            prefix: false,
          })
          .addAttribution('© OpenStreetMap contributors')
          .addTo(map);

        const siteIcon = L.divIcon({
          className: '',
          html: '<div class="coro-population-site-marker"></div>',
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });

        const siteMarker = L.marker(sitePosition, {
          icon: siteIcon,
          zIndexOffset: 1000,
        }).addTo(map);

        const siteDetails = document.createElement('div');

        const siteTitle = document.createElement('strong');
        siteTitle.textContent = building.name;
        siteDetails.appendChild(siteTitle);

        const addressParts = [building.address, building.city, building.province].filter(Boolean);

        if (addressParts.length > 0) {
          const address = document.createElement('div');
          address.textContent = addressParts.join(', ');
          address.style.marginTop = '3px';
          siteDetails.appendChild(address);
        }

        siteMarker.bindPopup(siteDetails);

        const displayLayers: any[] = [siteMarker];
        const site = { latitude: building.latitude, longitude: building.longitude };
        const oriented = downwind(weather);
        const halfAngle = coneHalfAngle(weather?.wind.speedMs ?? null);

        // Halos de l'étude, du plus grand au plus petit (le rouge au-dessus).
        [...halos]
          .sort((a, b) => b.distanceKm - a.distanceKm)
          .forEach((halo) => {
            const label = `${halo.labelFR} · ${halo.endpointName ?? ''} · ${formatKm(halo.distanceKm)}`;
            if (oriented) {
              // Cercle de référence (toutes directions), discret.
              const ring = L.circle(sitePosition, {
                radius: halo.distanceKm * 1000,
                color: halo.color,
                weight: 1,
                opacity: 0.6,
                fillOpacity: 0,
                dashArray: '4 6',
                interactive: false,
              }).addTo(map);
              displayLayers.push(ring);
              const cone = L.polygon(conePolygon(site, weather!.wind.towardDeg!, halo.distanceKm, halfAngle) as [number, number][], {
                color: halo.color,
                weight: 2,
                opacity: 0.95,
                fillColor: halo.color,
                fillOpacity: halo.level === 'SEVERE' ? 0.32 : 0.2,
              }).addTo(map);
              cone.bindTooltip(`${label} · sous le vent`, { sticky: true });
              displayLayers.push(cone);
            } else {
              const circle = L.circle(sitePosition, {
                radius: halo.distanceKm * 1000,
                color: halo.color,
                weight: 2,
                opacity: 0.9,
                fillColor: halo.color,
                fillOpacity: halo.level === 'SEVERE' ? 0.22 : 0.1,
              }).addTo(map);
              circle.bindTooltip(label, { sticky: true });
              displayLayers.push(circle);
            }
          });

        // Flèche du vent : dans le sens où va le panache.
        if (oriented) {
          const largest = Math.max(1, ...halos.map((h) => h.distanceKm));
          const arrowAt = destination(site.latitude, site.longitude, weather!.wind.towardDeg!, Math.min(largest * 0.45, largest - 0.2));
          const arrow = L.marker(arrowAt as [number, number], {
            interactive: false,
            icon: L.divIcon({
              className: '',
              html: `<div class="coro-population-wind-arrow" title="Le panache se déplace vers ${weather!.wind.towardLabel ?? ''}"><svg width="22" height="22" viewBox="0 0 24 24" style="transform: rotate(${weather!.wind.towardDeg}deg)"><path d="M12 2 L19 14 L13.5 12 L13.5 22 L10.5 22 L10.5 12 L5 14 Z" fill="#1F2D3A"/></svg></div>`,
              iconSize: [34, 34],
              iconAnchor: [17, 17],
            }),
          }).addTo(map);
          displayLayers.push(arrow);
        }

        // Établissements : repérés d'un coup d'œil, colorés selon le halo qui les touche.
        sensitiveAssets.forEach((asset) => {
          if (typeof asset.latitude !== 'number' || typeof asset.longitude !== 'number') return;
          const c = classifyPoint({ latitude: asset.latitude, longitude: asset.longitude }, site, halos, weather);
          const color = c.halo?.color ?? '#7F8C8D';
          const outside = c.underPlume === false;
          const marker = L.marker([asset.latitude, asset.longitude], {
            zIndexOffset: 900,
            icon: L.divIcon({
              className: '',
              html: `<div class="coro-population-asset-marker${asset.positionApproximate ? ' is-approximate' : ''}${outside ? ' is-outside-plume' : ''}" style="background:${color}">${assetTypeLetter(asset.type)}</div>`,
              iconSize: [22, 22],
              iconAnchor: [11, 11],
            }),
          }).addTo(map);
          const box = document.createElement('div');
          const title = document.createElement('strong');
          title.textContent = asset.name;
          box.appendChild(title);
          const lines = [
            `${assetTypeLabel(asset.type)}${asset.isSensitive ? ' · sensible' : ''}`,
            `${formatKm(c.distanceKm)} du site · ${c.halo ? c.halo.labelFR : 'hors des halos de l’étude'}`,
            c.underPlume === true ? 'Sous le panache (vent actuel)' : c.underPlume === false ? 'Hors du panache (vent actuel)' : '',
            asset.positionApproximate ? 'Position approximative (distance et direction du document)' : '',
          ].filter(Boolean);
          lines.forEach((text) => {
            const line = document.createElement('div');
            line.textContent = text;
            line.style.marginTop = '3px';
            box.appendChild(line);
          });
          marker.bindPopup(box);
          marker.bindTooltip(asset.name, { direction: 'top', offset: [0, -10] });
          displayLayers.push(marker);
        });

        directionalPlanning?.radialDistancesKm.forEach((distanceKm) => {
          const ring = L.circle(sitePosition, {
            radius: distanceKm * 1000,
            color: '#F4D03F',
            weight: 1,
            opacity: 0.75,
            fillOpacity: 0,
            dashArray: '5 6',
          }).addTo(map);
          ring.bindTooltip(`${distanceKm.toLocaleString('fr-CA')} km`, {
            sticky: true,
          });
          displayLayers.push(ring);
        });

        directionalPlanning?.sectorGrid.forEach((sector) => {
          if (!isSupportedGeometry(sector.geometry)) return;
          const selected = directionalPlanning.includedDirections.includes(sector.direction);
          const layer = L.geoJSON(
            {
              type: 'Feature',
              properties: {},
              geometry: sector.geometry,
            } as any,
            {
              style: {
                color: selected ? '#00D6A3' : '#FFFFFF',
                weight: selected ? 2.5 : 1,
                opacity: selected ? 1 : 0.48,
                fillColor: selected ? '#00A982' : '#FFFFFF',
                fillOpacity: selected ? 0.2 : 0.015,
              },
            },
          ).addTo(map);
          layer.bindTooltip(selected ? `${sector.direction} · secteur retenu` : sector.direction, { sticky: true });
          displayLayers.push(layer);

          const bounds = layer.getBounds?.();
          if (bounds?.isValid?.()) {
            const directionLabel = L.marker(bounds.getCenter(), {
              interactive: false,
              icon: L.divIcon({
                className: '',
                html: `<span class="coro-population-direction-label${selected ? ' is-selected' : ''}">${sector.direction}</span>`,
                iconSize: [28, 28],
                iconAnchor: [14, 14],
              }),
            }).addTo(map);
            displayLayers.push(directionLabel);
          }
        });

        zones.forEach((zone, index) => {
          // Zone d'alerte approuvée : contour bleu, pour ne pas confondre
          // avec les couleurs des halos (rouge, orange, vert).
          const zoneStyle = {
            color: index % 2 === 0 ? '#2E86DE' : '#8E44AD',
            weight: 2.5,
            opacity: 0.95,
            fillOpacity: halos.length ? 0.03 : 0.15,
            dashArray: halos.length ? '8 5' : undefined,
          };

          let layer: any = null;

          if (isSupportedGeometry(zone.geometry)) {
            try {
              layer = L.geoJSON(
                {
                  type: 'Feature',
                  properties: {},
                  geometry: zone.geometry,
                } as any,
                {
                  style: zoneStyle,
                },
              ).addTo(map);
            } catch {
              layer = null;
            }
          } else if (zone.geometry === null && typeof zone.maxDistanceKm === 'number' && Number.isFinite(zone.maxDistanceKm) && zone.maxDistanceKm > 0) {
            layer = L.circle(sitePosition, {
              radius: zone.maxDistanceKm * 1000,
              ...zoneStyle,
            }).addTo(map);
          }

          if (!layer) {
            return;
          }

          const tooltip = document.createElement('div');

          const title = document.createElement('strong');
          title.textContent = `Zone ${zone.code} · ${zone.nameFR}`;
          tooltip.appendChild(title);

          const population = document.createElement('div');
          population.textContent = `${zone.targetCount.toLocaleString('fr-CA')} personne${zone.targetCount > 1 ? 's' : ''} ciblée${zone.targetCount > 1 ? 's' : ''}`;
          population.style.marginTop = '4px';
          tooltip.appendChild(population);

          const channels = document.createElement('div');
          channels.textContent = `${zone.smsTargetCount.toLocaleString('fr-CA')} SMS · ` + `${zone.emailTargetCount.toLocaleString('fr-CA')} courriels`;
          channels.style.marginTop = '2px';
          tooltip.appendChild(channels);

          const action = document.createElement('div');
          action.textContent = formatProtectiveAction(zone.protectiveAction);
          action.style.marginTop = '4px';
          action.style.fontWeight = '700';
          tooltip.appendChild(action);

          if (zone.instructionFR) {
            const instruction = document.createElement('div');
            instruction.textContent = zone.instructionFR;
            instruction.style.marginTop = '4px';
            tooltip.appendChild(instruction);
          }

          layer.bindPopup(tooltip);
          displayLayers.push(layer);
        });

        contentBoundsRef.current = null;
        if (displayLayers.length > 1) {
          const featureGroup = L.featureGroup(displayLayers);
          const bounds = featureGroup.getBounds();

          if (bounds.isValid()) {
            contentBoundsRef.current = bounds.pad(0.04);
            map.fitBounds(contentBoundsRef.current, {
              maxZoom: 15,
            });
          }
        }

        window.setTimeout(() => {
          if (!cancelled && mapInstanceRef.current) {
            mapInstanceRef.current.invalidateSize();
            if (contentBoundsRef.current) {
              mapInstanceRef.current.fitBounds(contentBoundsRef.current, { maxZoom: 15 });
            }
          }
        }, 60);
      } catch {
        if (!cancelled) {
          setMapError('La carte opérationnelle n’a pas pu être chargée.');
        }
      }
    };

    initializeMap();

    return () => {
      cancelled = true;

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [building, zones, directionalPlanning, halos, weather, sensitiveAssets]);

  useEffect(() => {
    const container = mapContainerRef.current;

    if (!container || typeof ResizeObserver === 'undefined') {
      return;
    }

    let animationFrame: number | null = null;
    // Largeur à laquelle le cadrage a été fait : s'il a été calculé alors que
    // la carte n'avait pas encore sa taille, on recadre une fois.
    let framedWidth = container.clientWidth;
    const observer = new ResizeObserver(() => {
      if (animationFrame !== null) {
        window.cancelAnimationFrame(animationFrame);
      }

      animationFrame = window.requestAnimationFrame(() => {
        const map = mapInstanceRef.current;
        if (!map) return;
        map.invalidateSize({ pan: false });
        const width = container.clientWidth;
        if (contentBoundsRef.current && width > 0 && (framedWidth === 0 || Math.abs(width - framedWidth) > 200)) {
          framedWidth = width;
          map.fitBounds(contentBoundsRef.current, { maxZoom: 15 });
        }
      });
    });

    observer.observe(container);

    return () => {
      observer.disconnect();

      if (animationFrame !== null) {
        window.cancelAnimationFrame(animationFrame);
      }
    };
  }, [mapError]);

  const mapSite =
    isValidCoordinate(building.latitude) && isValidCoordinate(building.longitude)
      ? { latitude: building.latitude, longitude: building.longitude }
      : null;
  const haloCounts = mapSite ? countByHalo(sensitiveAssets, mapSite, halos, weather) : null;
  const unplacedAssets = sensitiveAssets.filter((asset) => typeof asset.latitude !== 'number' || typeof asset.longitude !== 'number');
  const approximateCount = sensitiveAssets.filter((asset) => asset.positionApproximate).length;
  const oriented = downwind(weather);
  const legendHalos = [...halos].sort((a, b) => HALO_ORDER[a.level] - HALO_ORDER[b.level]);

  const mappedZoneCount = zones.filter((zone) => isSupportedGeometry(zone.geometry) || (zone.geometry === null && typeof zone.maxDistanceKm === 'number' && Number.isFinite(zone.maxDistanceKm) && zone.maxDistanceKm > 0)).length;

  return (
    <div
      style={{
        overflow: 'hidden',
        border: '1px solid #DDE3E8',
        borderRadius: 12,
        backgroundColor: '#FFFFFF',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 14,
          padding: '14px 16px',
          borderBottom: '1px solid #E9ECEF',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <p
            style={{
              margin: '0 0 3px',
              color: '#167D6A',
              fontSize: 8,
              fontWeight: 900,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
            }}
          >
            Territoire opérationnel
          </p>

          <strong
            style={{
              display: 'block',
              color: '#2C3E50',
              fontSize: 12,
            }}
          >
            {building.name}
          </strong>

          <span
            style={{
              display: 'block',
              marginTop: 3,
              color: '#ADB5BD',
              fontSize: 9,
            }}
          >
            Périmètres, orientations et population agrégée
          </span>
        </div>

        <div
          style={{
            padding: '5px 9px',
            borderRadius: 20,
            backgroundColor: '#F1F3F5',
            color: '#6C757D',
            fontSize: 8,
            fontWeight: 800,
          }}
        >
          {mappedZoneCount}/{zones.length} zone
          {zones.length > 1 ? 's' : ''} cartographiée
          {mappedZoneCount > 1 ? 's' : ''}
        </div>
      </div>

      {mapError ? (
        <div
          style={{
            padding: 18,
            backgroundColor: '#FDEDEC',
            color: '#922B21',
            fontSize: 10,
            lineHeight: 1.5,
          }}
        >
          {mapError}
        </div>
      ) : (
        <div
          className="coro-population-map"
          style={{
            position: 'relative',
            // Contexte d'empilement propre : la carte ne passe jamais devant le bandeau.
            isolation: 'isolate',
            // Hauteur généreuse : la cible et les établissements se lisent
            // sans zoomer (environ deux tiers de l'écran).
            height: 'clamp(460px, 68vh, 760px)',
            backgroundColor: '#1F2D3A',
          }}
        >
          <div
            ref={mapContainerRef}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
            }}
          />

          <button
            type="button"
            onClick={() => {
              if (mapInstanceRef.current && contentBoundsRef.current) {
                mapInstanceRef.current.fitBounds(contentBoundsRef.current, { maxZoom: 15 });
              }
            }}
            style={{
              position: 'absolute',
              zIndex: 500,
              bottom: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '7px 14px',
              border: '1px solid rgba(255,255,255,0.3)',
              borderRadius: 4,
              backgroundColor: 'rgba(31,45,58,0.92)',
              color: '#FFFFFF',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Recentrer sur le site
          </button>

          {weather && (
            <div
              aria-label="Météo en direct au site"
              style={{
                position: 'absolute',
                zIndex: 500,
                top: 12,
                left: 12,
                maxWidth: 250,
                padding: '9px 11px',
                border: '1px solid rgba(255,255,255,0.18)',
                borderRadius: 9,
                backgroundColor: 'rgba(31,45,58,0.94)',
                color: '#FFFFFF',
                pointerEvents: 'none',
              }}
            >
              <strong style={{ display: 'block', fontSize: 11 }}>
                {weather.wind.calm
                  ? 'Vent calme'
                  : `Vent ${weather.wind.fromLabel ?? '?'} · ${weather.wind.speedKmh ?? '?'} km/h`}
                {weather.wind.gustKmh ? ` (rafales ${weather.wind.gustKmh})` : ''}
              </strong>
              {oriented && (
                <span style={{ display: 'block', marginTop: 2, fontSize: 11, fontWeight: 800, color: '#F5B041' }}>
                  Panache vers {weather.wind.towardLabel}
                </span>
              )}
              <span style={{ display: 'block', marginTop: 4, color: '#D5DDE3', fontSize: 9, lineHeight: 1.45 }}>
                {[
                  weather.temperatureC !== null ? `${weather.temperatureC.toLocaleString('fr-CA')} °C` : null,
                  weather.condition,
                  weather.isNight === null ? null : weather.isNight ? 'nuit' : 'jour',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span style={{ display: 'block', marginTop: 2, color: '#AEB6BF', fontSize: 8, lineHeight: 1.4 }}>
                {weather.station.name ?? 'Station ECCC'}
                {weather.station.distanceKm !== null ? ` (${weather.station.distanceKm.toLocaleString('fr-CA')} km)` : ''}
                {weather.observedAt
                  ? ` · observé à ${new Date(weather.observedAt).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })}`
                  : ''}
              </span>
            </div>
          )}

          <div
            style={{
              position: 'absolute',
              zIndex: 500,
              top: 12,
              right: 12,
              maxWidth: 210,
              padding: '9px 11px',
              border: '1px solid rgba(255,255,255,0.18)',
              borderRadius: 9,
              backgroundColor: 'rgba(31,45,58,0.92)',
              color: '#FFFFFF',
              pointerEvents: 'none',
            }}
          >
            <strong
              style={{
                display: 'block',
                marginBottom: 3,
                fontSize: 9,
              }}
            >
              Vue agrégée
            </strong>

            <span
              style={{
                display: 'block',
                color: '#D5DDE3',
                fontSize: 8,
                lineHeight: 1.45,
              }}
            >
              Aucun citoyen ni emplacement individuel n’est affiché.
            </span>
          </div>
        </div>
      )}

      {(legendHalos.length > 0 || sensitiveAssets.length > 0) && (
        <div
          aria-label="Légende de la carte d’urgence"
          style={{
            display: 'grid',
            gap: 8,
            padding: '12px 16px',
            borderTop: '1px solid #E9ECEF',
            color: '#2C3E50',
            fontSize: 11,
          }}
        >
          {legendHalos.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
              {legendHalos.map((halo) => (
                <span key={halo.level} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 12, height: 12, borderRadius: 3, background: halo.color, display: 'inline-block' }} />
                  <strong>{halo.labelFR}</strong>
                  <span style={{ color: '#6C757D' }}>
                    {formatKm(halo.distanceKm)}
                    {halo.endpointName ? ` · ${halo.endpointName}` : ''}
                    {haloCounts ? ` · ${haloCounts[halo.level]} établissement${haloCounts[halo.level] > 1 ? 's' : ''}` : ''}
                  </span>
                </span>
              ))}
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 12, height: 0, borderTop: '2.5px dashed #2E86DE', display: 'inline-block' }} />
                <span style={{ color: '#6C757D' }}>Zone d’alerte approuvée</span>
              </span>
            </div>
          )}
          {sensitiveAssets.length > 0 && (
            <div style={{ color: '#495057' }}>
              <strong>Établissements : </strong>
              É école · G garderie · H hôpital · A résidence pour aînés · carré pointillé = position approximative
              {oriented && haloCounts ? ` · ${haloCounts.UNDER_PLUME} sous le panache` : ''}
              {approximateCount > 0 && ` · ${approximateCount} placé${approximateCount > 1 ? 's' : ''} d’après la distance et la direction du document`}
              {unplacedAssets.length > 0 && (
                <span style={{ display: 'block', marginTop: 3, color: '#8A5A00' }}>
                  Non placés (ni coordonnées ni distance + direction) : {unplacedAssets.map((asset) => asset.name).join(', ')}
                </span>
              )}
            </div>
          )}
          {legendHalos.length > 0 && (
            <span style={{ color: '#7C5A10', fontSize: 10, lineHeight: 1.45 }}>
              Distances de l’étude de dispersion approuvée{oriented ? ', orientées selon le vent observé (cône sous le vent ; cercles pointillés = toutes directions)' : ', en cercles (vent calme ou météo indisponible)'}. CORO ne recalcule pas le panache. Les halos aident à décider : la zone d’alerte approuvée reste la référence pour avertir la population.
            </span>
          )}
        </div>
      )}

      {directionalPlanning && (
        <div
          aria-label="Légende du ciblage directionnel"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            padding: '11px 16px',
            borderTop: '1px solid #E9ECEF',
            color: '#495057',
            fontSize: 10,
          }}
        >
          <strong style={{ color: '#2C3E50' }}>{directionalPlanning.targetingMode === 'DIRECTIONAL' ? `Propagation vers ${directionalPlanning.propagationDirection}` : 'Périmètre global'}</strong>
          {directionalPlanning.windFromDirection && <span>Vent provenant de {directionalPlanning.windFromDirection}</span>}
          {directionalPlanning.includedDirections.length > 0 && <span>Secteurs retenus : {directionalPlanning.includedDirections.join(', ')}</span>}
          <span>Distances : {directionalPlanning.radialDistancesKm.map((distance) => `${distance.toLocaleString('fr-CA')} km`).join(' · ')}</span>
          <span style={{ flexBasis: '100%', color: '#7C5A10' }}>Anneaux et secteurs indicatifs de planification. Ils ne remplacent pas la géométrie du rapport de dispersion ni la zone de protection approuvée par l’autorité compétente.</span>
        </div>
      )}
    </div>
  );
}
