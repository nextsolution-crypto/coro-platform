"use client";
/**
 * CORO Ops — routines du bâtiment dans la console du poste (lot 1d) :
 * lancer une ronde ou une vérification, et cocher ses étapes.
 */
import { useCallback, useEffect, useState } from "react";
import { apiGet, apiPost } from "../../store/auth";

type Available = { id: string; name: string; triggerLabel: string };
type Run = {
  id: string;
  protocolName: string;
  trigger: string;
  createdAt: string;
  steps: Array<{ id: string; kind: string; title: string; text: string | null; status: string; outcome: string | null; doneByLabel: string | null }>;
};

export default function OpsRoutinesPanel({ buildingId }: { buildingId: string }) {
  const base = `/client-portal/buildings/${buildingId}/ops/routines`;
  const [available, setAvailable] = useState<Available[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [a, r] = await Promise.all([apiGet(`${base}/available`).catch(() => []), apiGet(`${base}?open=1`).catch(() => [])]);
    setAvailable(Array.isArray(a) ? a : []);
    setRuns(Array.isArray(r) ? r : []);
  }, [base]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const every = setInterval(() => void load(), 30000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, [load]);

  const act = async (path: string) => {
    setBusy(true);
    setError("");
    try {
      await apiPost(path, {});
      await load();
    } catch (e) {
      setError((e as Error).message || "L’opération a échoué.");
    } finally {
      setBusy(false);
    }
  };

  if (available.length === 0 && runs.length === 0) return null;
  return (
    <section aria-label="Routines" style={{ background: "#FFFFFF", border: "1px solid #DEE2E6", borderRadius: 6, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: 15, color: "#2C3E50" }}>Routines (rondes et vérifications)</h2>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: "#922B21" }}>{error}</p>}
      {runs.map((r) => (
        <div key={r.id} style={{ border: "1px solid #E9ECEF", borderRadius: 6, padding: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#2C3E50" }}>{r.protocolName} <span style={{ fontWeight: 400, color: "#6C757D" }}>· depuis {new Date(r.createdAt).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit" })}</span></div>
          <ul style={{ margin: "6px 0 0", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
            {r.steps.map((st) => (
              <li key={st.id} style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span aria-hidden="true" style={{ width: 16, color: st.status === "DONE" ? "#1E6B34" : st.status === "ACTIVE" ? "#C0392B" : "#ADB5BD" }}>{st.status === "DONE" ? "✓" : st.status === "SKIPPED" ? "–" : st.status === "ACTIVE" ? "●" : "○"}</span>
                <span style={{ flex: "1 1 200px", color: st.status === "SKIPPED" ? "#868E96" : "#2C3E50" }} title={st.text ?? undefined}>
                  {st.kind === "CONDITION" ? `${st.title} — ${st.outcome === "YES" ? "oui" : st.outcome === "NO" ? "non" : "…"}` : st.title}
                  {st.doneByLabel ? <span style={{ color: "#6C757D" }}> · {st.doneByLabel}</span> : null}
                </span>
                {st.status === "ACTIVE" && st.kind !== "CONDITION" && (
                  <button type="button" disabled={busy} onClick={() => void act(`${base}/${r.id}/steps/${st.id}/complete`)} style={{ minHeight: 36, padding: "0 12px", borderRadius: 4, border: "1px solid #CED4DA", background: "#FFFFFF", fontSize: 13, cursor: "pointer" }}>Fait</button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {available.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {available.map((a) => (
            <button key={a.id} type="button" disabled={busy} onClick={() => void act(`${base}/launch/${a.id}`)} title={a.triggerLabel} style={{ minHeight: 40, padding: "0 14px", borderRadius: 4, border: "1px solid #2C3E50", background: "#FFFFFF", color: "#2C3E50", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              Lancer : {a.name}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
