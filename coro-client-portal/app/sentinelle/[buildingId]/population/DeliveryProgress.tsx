"use client";

import { useEffect, useState } from "react";
import { apiGet } from "../../../store/auth";
import { formatDuration } from "./rapidSend.mjs";

// Suivi d'un envoi en direct : SMS et courriels partis, confirmés livrés,
// vitesse mesurée et fin estimée. Rafraîchi toutes les 3 s tant que
// l'envoi n'est pas terminé (comptes agrégés seulement).

type ChannelProgress = {
  channel: "SMS" | "EMAIL";
  total: number;
  sent: number;
  delivered: number;
  failed: number;
  waiting: number;
  suppressed: number;
  ratePerSecond: number;
  etaSeconds: number | null;
  done: boolean;
  durationSeconds: number | null;
};

type Progress = {
  alertId: string;
  status: string;
  deliveryMode: "SANDBOX" | "LIVE" | null;
  done: boolean;
  channels: ChannelProgress[];
};

const REFRESH_MS = 3_000;
const fr = (n: number) => n.toLocaleString("fr-CA");

function Bar({ c }: { c: ChannelProgress }) {
  const label = c.channel === "SMS" ? "SMS" : "Courriels";
  if (c.total === 0) {
    return (
      <div style={{ fontSize: 13, color: "#6C757D" }}>
        <strong style={{ color: "#2C3E50" }}>{label} :</strong>{" "}
        {c.suppressed > 0 ? `${fr(c.suppressed)} non envoyé${c.suppressed > 1 ? "s" : ""} (mode test ou désinscrits)` : "aucun destinataire"}
      </div>
    );
  }
  const pct = Math.round(((c.sent + c.failed) / c.total) * 100);
  const deliveredPct = Math.round((c.delivered / c.total) * 100);
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", fontSize: 13, color: "#2C3E50" }}>
        <span>
          <strong>{label} :</strong> {fr(c.sent)} / {fr(c.total)} envoyés · {fr(c.delivered)} livrés
          {c.failed > 0 && <span style={{ color: "#C0392B" }}> · {fr(c.failed)} en échec</span>}
        </span>
        <span style={{ color: "#6C757D" }}>
          {c.done
            ? c.durationSeconds !== null
              ? `Terminé en ${formatDuration(c.durationSeconds * 1000)}`
              : "Terminé"
            : `${fr(c.ratePerSecond)}/s · ${c.etaSeconds === null ? "démarrage…" : `fin estimée dans ${formatDuration(c.etaSeconds * 1000)}`}`}
        </span>
      </div>
      <div style={{ position: "relative", height: 10, marginTop: 4, borderRadius: 5, background: "#E9ECEF", overflow: "hidden" }}>
        <div style={{ position: "absolute", inset: 0, width: `${pct}%`, background: "#85C1E9" }} />
        <div style={{ position: "absolute", inset: 0, width: `${deliveredPct}%`, background: "#1E7E4F" }} />
      </div>
    </div>
  );
}

export default function DeliveryProgress({ buildingId, alertId, title }: { buildingId: string; alertId: string; title?: string }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    // Après la fin, on continue un peu : les confirmations de livraison
    // des opérateurs arrivent avec quelques secondes de retard.
    let refreshesAfterDone = 20;
    const load = () => {
      apiGet(`/client-portal/buildings/${buildingId}/population/alerts/${alertId}/progress`)
        .then((result: Progress) => {
          if (cancelled) return;
          setProgress(result);
          setError(null);
          if (result.done) refreshesAfterDone -= 1;
          if (refreshesAfterDone > 0) timer = window.setTimeout(load, REFRESH_MS);
        })
        .catch(() => {
          if (cancelled) return;
          setError("Suivi momentanément indisponible");
          timer = window.setTimeout(load, REFRESH_MS * 2);
        });
    };
    load();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [buildingId, alertId]);

  return (
    <div
      aria-live="polite"
      style={{ marginTop: 12, padding: "12px 14px", borderRadius: 4, background: "#FFFFFF", border: "1px solid #DEE2E6", display: "grid", gap: 10 }}
    >
      <strong style={{ fontSize: 12, color: "#6C757D", textTransform: "uppercase", letterSpacing: "0.04em" }}>
        {title ?? "Suivi de l’envoi en direct"}
        {progress?.deliveryMode === "SANDBOX" ? " · mode test" : ""}
      </strong>
      {!progress && !error && <span style={{ fontSize: 13, color: "#6C757D" }}>Chargement…</span>}
      {error && <span style={{ fontSize: 13, color: "#8A5A00" }}>{error}</span>}
      {progress?.channels.map((c) => <Bar key={c.channel} c={c} />)}
      {progress && !progress.done && (
        <span style={{ fontSize: 12, color: "#6C757D" }}>
          Bleu = parti chez le fournisseur · vert = livré confirmé. Les SMS partent d’abord aux personnes les plus proches du site.
        </span>
      )}
    </div>
  );
}
