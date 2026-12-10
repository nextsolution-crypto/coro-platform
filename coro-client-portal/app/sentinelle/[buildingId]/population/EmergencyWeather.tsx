"use client";

import { useEffect, useState } from "react";
import { apiGet } from "../../../store/auth";
import type { LiveWeather } from "./PopulationOperationalMap";

// Météo en direct pour la carte d'urgence (Environnement Canada, via CORO).
// Actualisée toutes les 5 minutes ; une panne n'empêche rien : les halos
// restent en cercles et les distances de l'étude font foi.

export type WeatherComparison = {
  verdict: "LESS_FAVORABLE" | "COMPARABLE" | "UNKNOWN";
  reasons: string[];
  messageFR: string;
};

export type LiveWeatherState = {
  weather: LiveWeather | null;
  error: string | null;
  comparison: WeatherComparison | null;
  suggestedPropagation: { code: string; labelFR: string } | null;
};

const REFRESH_MS = 5 * 60_000;

/** « l’est », « l’ouest », « le nord-est »… */
export function towardPhrase(label: string) {
  return /^[eéo]/i.test(label) ? `l’${label}` : `le ${label}`;
}

export function useLiveWeather(buildingId: string, scenarioId: string | null | undefined, enabled = true) {
  const [state, setState] = useState<LiveWeatherState | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = () => {
      const query = scenarioId ? `?scenarioId=${encodeURIComponent(scenarioId)}` : "";
      apiGet(`/client-portal/buildings/${buildingId}/population/weather${query}`)
        .then((result: LiveWeatherState) => {
          if (!cancelled) setState(result);
        })
        .catch(() => {
          if (!cancelled)
            setState({ weather: null, error: "Météo indisponible", comparison: null, suggestedPropagation: null });
        });
    };
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [buildingId, scenarioId, enabled]);

  return state;
}

/**
 * Bandeau sous la carte : météo réelle comparée à l'hypothèse de l'étude,
 * et proposition de secteur sous le vent (la personne confirme).
 */
export function WeatherStudyNotice({
  state,
  onUseWind,
  useWindHint,
}: {
  state: LiveWeatherState | null;
  onUseWind?: (code: string) => void;
  useWindHint?: string;
}) {
  if (!state) {
    return <p style={{ margin: "8px 0 0", fontSize: 12, color: "#6C757D" }}>Météo en direct : chargement…</p>;
  }
  if (!state.weather) {
    return (
      <p style={{ margin: "8px 0 0", fontSize: 12, color: "#6C757D" }}>
        Météo en direct indisponible ({state.error ?? "source injoignable"}) : les halos sont dessinés en cercles, aux
        distances de l’étude.
      </p>
    );
  }
  const worse = state.comparison?.verdict === "LESS_FAVORABLE";
  return (
    <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
      {state.comparison && state.comparison.verdict !== "UNKNOWN" && (
        <div
          role={worse ? "alert" : undefined}
          style={{
            padding: "10px 12px",
            borderRadius: 4,
            background: worse ? "#FDEDEC" : "#E8F6EF",
            border: `1px solid ${worse ? "#E6B0AA" : "#A9DFBF"}`,
            color: worse ? "#922B21" : "#1E7E4F",
            fontSize: 13,
          }}
        >
          <strong>{state.comparison.messageFR}</strong>
          {state.comparison.reasons.length > 0 && (
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {state.comparison.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {onUseWind && state.suggestedPropagation && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => onUseWind(state.suggestedPropagation!.code)}
            style={{
              padding: "9px 14px",
              borderRadius: 4,
              border: "1px solid #2C3E50",
              background: "#FFFFFF",
              color: "#2C3E50",
              fontSize: 13,
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            Cibler sous le vent : vers {towardPhrase(state.suggestedPropagation.labelFR)}
          </button>
          <span style={{ fontSize: 12, color: "#6C757D" }}>
            {useWindHint ??
              "Propose le secteur selon le vent observé (et les secteurs voisins, par prudence). Vérifiez puis confirmez le périmètre."}
          </span>
        </div>
      )}
    </div>
  );
}
