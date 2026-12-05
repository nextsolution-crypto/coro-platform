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
  CRITICAL: "#C0392B",
  ATTENTION: "#E67E22",
  OK: "#27AE60",
};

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

  useEffect(() => {
    if (!containerRef.current || located.length === 0) return;
    let cancelled = false;
    let map: import("leaflet").Map | null = null;
    import("leaflet")
      .then(({ default: L }) => {
        if (cancelled || !containerRef.current) return;
        map = L.map(containerRef.current, { zoomControl: true, attributionControl: false });
        const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "© OpenStreetMap contributors",
          maxZoom: 19,
        });
        tiles.on("tileerror", () => setError("Le fond de carte est indisponible."));
        tiles.addTo(map);
        L.control.attribution({ position: "bottomleft", prefix: false }).addTo(map);
        const bounds = L.latLngBounds([]);
        for (const building of located) {
          const color = LEVEL_COLORS[building.level];
          const icon = L.divIcon({
            className: "",
            iconSize: [18, 18],
            html: `<span style="display:block;width:16px;height:16px;border-radius:50%;background:${color};border:2px solid #FFFFFF;box-shadow:0 0 0 1px rgba(44,62,80,.35)"></span>`,
          });
          const marker = L.marker([building.latitude, building.longitude], {
            icon,
            title: building.name,
            alt: building.name,
            keyboard: true,
          }).addTo(map);
          marker.bindTooltip(createSafeTooltip(document, building.name), { direction: "top" });
          const path = safeEntityPath("/network/buildings", building.id);
          if (path) marker.on("click", () => onOpen(path));
          bounds.extend([building.latitude, building.longitude]);
        }
        if (located.length === 1) map.setView(bounds.getCenter(), 14);
        else map.fitBounds(bounds, { padding: [32, 32] });
      })
      .catch(() => {
        if (!cancelled) setError("Impossible de charger la carte.");
      });
    return () => {
      cancelled = true;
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
    <div>
      <div
        ref={containerRef}
        role="region"
        aria-label="Carte du parc"
        style={{
          height: fill ? "max(420px, calc(100vh - 220px))" : 380,
          borderRadius: 6,
          overflow: "hidden",
          border: "1px solid #DEE2E6",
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
