"use client";

import { useEffect, useRef, useState } from "react";
import { createSafeTooltip, hasValidMapCoordinate, safeEntityPath } from "../map/map-safety";
import type { NetworkAttentionLevel } from "./network-attention";

export type NetworkMapBuilding = {
  id: string;
  name: string;
  latitude: number | null | undefined;
  longitude: number | null | undefined;
  level: NetworkAttentionLevel;
};

const LEVEL_COLORS: Record<NetworkAttentionLevel, string> = {
  CRITICAL: "#E74C3C",
  ATTENTION: "#F39C12",
  OK: "#27AE60",
};

const LEVEL_GLOW: Record<NetworkAttentionLevel, string> = {
  CRITICAL: "rgba(231,76,60,0.55)",
  ATTENTION: "rgba(243,156,18,0.5)",
  OK: "rgba(39,174,96,0.5)",
};

/** Point lumineux à halos pulsants (style de l'ancienne carte sombre). */
function markerHtml(level: NetworkAttentionLevel) {
  const color = LEVEL_COLORS[level];
  const glow = LEVEL_GLOW[level];
  // Un incident en cours pulse plus vite pour attirer l'œil.
  const speed = level === "CRITICAL" ? "1.3s" : "2.2s";
  return `<div class="coro-net-marker" style="--c:${color};--g:${glow};--s:${speed}">
    <span class="coro-net-halo"></span>
    <span class="coro-net-halo coro-net-halo-late"></span>
    <span class="coro-net-dot"></span>
  </div>`;
}

const DARK_MAP_CSS = `
.coro-network-map .leaflet-container { background: #0F1923; font-family: inherit; }
.coro-network-map .leaflet-tile { filter: invert(1) hue-rotate(180deg) brightness(0.85) saturate(0.7) contrast(0.9); }
.coro-network-map .coro-net-marker { position: relative; width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; }
.coro-network-map .coro-net-halo { position: absolute; width: 40px; height: 40px; border-radius: 50%; background: var(--c); opacity: 0.22; animation: coroNetPulse var(--s) ease-out infinite; }
.coro-network-map .coro-net-halo-late { width: 26px; height: 26px; opacity: 0.4; animation-delay: 0.35s; }
.coro-network-map .coro-net-dot { position: relative; width: 14px; height: 14px; border-radius: 50%; background: var(--c); border: 2px solid rgba(255,255,255,0.85); box-shadow: 0 0 12px var(--g), 0 0 26px var(--g); }
@keyframes coroNetPulse { 0% { transform: scale(1); opacity: 0.45; } 70% { transform: scale(2.4); opacity: 0; } 100% { transform: scale(1); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .coro-network-map .coro-net-halo { animation: none; } }
.coro-network-map .leaflet-control-zoom a { background: rgba(13,20,30,0.9); color: #8899AA; border-color: rgba(255,255,255,0.08); }
.coro-network-map .leaflet-control-zoom a:hover { background: rgba(255,255,255,0.1); color: #FFFFFF; }
.coro-network-map .leaflet-control-attribution { background: rgba(13,20,30,0.7); color: #8899AA; font-size: 10px; }
.coro-network-map .leaflet-control-attribution a { color: #A0AEC0; }
.coro-network-map .leaflet-tooltip.coro-net-tooltip { background: rgba(13,20,30,0.95); color: #E2E8F0; border: 1px solid rgba(255,255,255,0.12); border-radius: 6px; font-size: 12px; font-weight: 600; padding: 5px 10px; box-shadow: 0 4px 16px rgba(0,0,0,0.4); }
.coro-network-map .leaflet-tooltip-top.coro-net-tooltip::before { border-top-color: rgba(13,20,30,0.95); }
`;

/**
 * Carte du parc CORO Network : un point par bâtiment, coloré selon ce qui
 * demande de l'attention (incident en cours, retard, document manquant).
 * Fond OpenStreetMap avec attribution, comme la carte du portail.
 */
export default function NetworkMap({
  buildings,
  onOpen,
  fill = false,
}: {
  buildings: NetworkMapBuilding[];
  onOpen: (path: string) => void;
  /** Occupe toute la hauteur disponible de l'écran (vue globale du parc). */
  fill?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState("");
  const located = buildings.filter((building) => hasValidMapCoordinate(building));
  const [fitHeight, setFitHeight] = useState<number | null>(null);

  // Grand écran : la carte remplit exactement l'espace visible sous l'en-tête
  // de la page (sans dépasser le bas de l'écran). Ailleurs : hauteur CSS.
  useEffect(() => {
    if (!fill) return;
    const measure = () => {
      const node = containerRef.current;
      if (!node || window.innerWidth < 1200) {
        setFitHeight(null);
        return;
      }
      const top = node.getBoundingClientRect().top + window.scrollY;
      setFitHeight(Math.max(420, Math.round(window.innerHeight - top - 40)));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [fill, located.length]);

  useEffect(() => {
    if (!containerRef.current || located.length === 0) return;
    let cancelled = false;
    let map: import("leaflet").Map | null = null;
    // La carte suit la taille de son cadre (rotation, fenêtre redimensionnée).
    const resize = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => map?.invalidateSize())
      : null;
    resize?.observe(containerRef.current);
    import("leaflet")
      .then(({ default: L }) => {
        if (cancelled || !containerRef.current) return;
        map = L.map(containerRef.current, { zoomControl: false, attributionControl: false });
        L.control.zoom({ position: "bottomright" }).addTo(map);
        const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "© OpenStreetMap contributors",
          maxZoom: 19,
        });
        tiles.on("tileerror", () => setError("Le fond de carte est indisponible."));
        tiles.addTo(map);
        L.control.attribution({ position: "bottomleft", prefix: false }).addTo(map);
        const bounds = L.latLngBounds([]);
        for (const building of located) {
          const icon = L.divIcon({
            className: "",
            iconSize: [40, 40],
            iconAnchor: [20, 20],
            html: markerHtml(building.level),
          });
          const marker = L.marker([building.latitude, building.longitude], {
            icon,
            title: building.name,
            alt: building.name,
            keyboard: true,
          }).addTo(map);
          marker.bindTooltip(createSafeTooltip(document, building.name), {
            direction: "top",
            offset: [0, -18],
            className: "coro-net-tooltip",
          });
          const path = safeEntityPath("/network/buildings", building.id);
          if (path) marker.on("click", () => onOpen(path));
          bounds.extend([building.latitude, building.longitude]);
        }
        if (located.length === 1) map.setView(bounds.getCenter(), 14);
        else map.fitBounds(bounds, { padding: [60, 60] });
      })
      .catch(() => {
        if (!cancelled) setError("Impossible de charger la carte.");
      });
    return () => {
      cancelled = true;
      resize?.disconnect();
      map?.remove();
    };
    // La carte se reconstruit quand la liste ou les niveaux changent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located.map((b) => `${b.id}:${b.level}:${b.latitude}:${b.longitude}`).join("|")]);

  if (located.length === 0) {
    return (
      <p style={{ margin: 0, padding: 16, color: "#6C757D", fontSize: 14 }}>
        Aucun bâtiment n’a encore de coordonnées : la carte s’affichera dès que les adresses seront géolocalisées.
      </p>
    );
  }

  return (
    <div className="coro-network-map">
      <style>{DARK_MAP_CSS}</style>
      <div
        ref={containerRef}
        role="region"
        aria-label="Carte du parc"
        style={{
          height: fill ? (fitHeight ?? "var(--network-map-height, 420px)") : 380,
          borderRadius: 6,
          overflow: "hidden",
          border: "1px solid #1E2A36",
          background: "#0F1923",
          position: "relative",
          zIndex: 0,
        }}
      />
      <p style={{ margin: "8px 0 0", fontSize: 12, color: "#6C757D", display: "flex", gap: 14, flexWrap: "wrap" }}>
        <span><Dot color={LEVEL_COLORS.CRITICAL} /> Incident en cours</span>
        <span><Dot color={LEVEL_COLORS.ATTENTION} /> À surveiller</span>
        <span><Dot color={LEVEL_COLORS.OK} /> Rien à signaler</span>
        {located.length < buildings.length && (
          <span>{buildings.length - located.length} bâtiment(s) sans coordonnées</span>
        )}
        {error && <span role="status">{error}</span>}
      </p>
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: color, marginRight: 4, verticalAlign: "middle" }}
    />
  );
}
