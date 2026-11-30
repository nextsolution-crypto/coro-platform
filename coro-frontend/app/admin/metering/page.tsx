"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";

/* ─── Types ─────────────────────────────────────────────────────────────── */
type Family = "PROFESSIONAL" | "SENTINELLE" | "POPULATION";
type Metric = { code: string; family: Family; labelFr: string; descriptionFr: string; unit: string; allowedScopes: string[]; maxPeriodDays: number; minimumSourceQuality: string };
type Result = {
  id: string; metricCode: string; scope: string; clientId: string | null; buildingId: string | null; quantity: string; unit: string;
  sourceQuality: string; periodStart: string; periodEnd: string; timezone: string; calculatedAt: string; status: "CURRENT" | "SUPERSEDED";
  createdByDisplayName?: string | null; correctionReason?: string | null; sourceFingerprint: string;
};
type Target = { id: string; name: string; isActive: boolean; clients: Array<{ id: string; name: string; buildings: Array<{ id: string; name: string }> }> };
type Outcome = { metricCode: string; created?: boolean; quantity?: string; error?: string };

/* ─── Mise en forme ─────────────────────────────────────────────────────── */
const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", good: "#27AE60" };
const TIME_ZONE = "America/Toronto";
const FAMILY_LABELS: Record<Family, string> = {
  PROFESSIONAL: "CORO Professional (grille de prix)",
  SENTINELLE: "Sentinelle et incidents",
  POPULATION: "Alertes à la population",
};
const UNIT_LABELS: Record<string, [string, string]> = {
  SITE: ["bâtiment", "bâtiments"], USER: ["conseiller", "conseillers"], PROJECT: ["projet", "projets"], DOCUMENT: ["document", "documents"],
  INCIDENT: ["incident", "incidents"], EVACUATION: ["évacuation", "évacuations"], EVENT: ["événement", "événements"], ALERT: ["alerte", "alertes"],
};
const unitLabel = (unit: string, quantity: string) => {
  const pair = UNIT_LABELS[unit];
  if (!pair) return unit.toLowerCase();
  return Number(quantity) > 1 ? pair[1] : pair[0];
};
const SCOPE_LABELS: Record<string, string> = { ORGANIZATION: "Organisation", CLIENT: "Client", SITE: "Bâtiment" };
const QUALITY_LABELS: Record<string, string> = { CANONICAL: "Fiable", DERIVED: "Déduite" };
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("fr-CA", { timeZone: TIME_ZONE, day: "numeric", month: "short", year: "numeric" });
const fmtDateTime = (iso: string) => new Date(iso).toLocaleString("fr-CA", { timeZone: TIME_ZONE, dateStyle: "medium", timeStyle: "short" });

/* Bornes de période à l'heure de Montréal (instant UTC de minuit local). */
function zoneOffsetMs(instant: number) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(instant));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - instant;
}
function localMidnight(year: number, month: number, day = 1) {
  const naive = Date.UTC(year, month, day);
  let instant = naive - zoneOffsetMs(naive);
  instant = naive - zoneOffsetMs(instant);
  return new Date(instant);
}
function localToday() {
  const now = Date.now();
  const local = new Date(now + zoneOffsetMs(now));
  return { y: local.getUTCFullYear(), m: local.getUTCMonth(), d: local.getUTCDate() };
}
type PresetKey = "LAST_MONTH" | "THIS_MONTH" | "LAST_QUARTER" | "THIS_QUARTER" | "THIS_YEAR" | "CUSTOM";
const PRESETS: Array<[PresetKey, string]> = [
  ["LAST_MONTH", "Mois dernier"],
  ["THIS_MONTH", "Mois en cours"],
  ["LAST_QUARTER", "Trimestre dernier"],
  ["THIS_QUARTER", "Trimestre en cours"],
  ["THIS_YEAR", "Année en cours"],
  ["CUSTOM", "Personnalisée"],
];
function presetRange(key: PresetKey): { start: Date; end: Date } | null {
  const { y, m, d } = localToday();
  const q = Math.floor(m / 3) * 3;
  switch (key) {
    case "LAST_MONTH": return { start: localMidnight(y, m - 1), end: localMidnight(y, m) };
    case "THIS_MONTH": return { start: localMidnight(y, m), end: localMidnight(y, m, d + 1) };
    case "LAST_QUARTER": return { start: localMidnight(y, q - 3), end: localMidnight(y, q) };
    case "THIS_QUARTER": return { start: localMidnight(y, q), end: localMidnight(y, m, d + 1) };
    case "THIS_YEAR": return { start: localMidnight(y, 0), end: localMidnight(y, m, d + 1) };
    default: return null;
  }
}
function customRange(from: string, to: string) {
  if (!from || !to) return null;
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  // Fin incluse : jusqu'au lendemain minuit.
  return { start: localMidnight(fy, fm - 1, fd), end: localMidnight(ty, tm - 1, td + 1) };
}

const box: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18 };
const fieldStyle: React.CSSProperties = { border: `1px solid ${C.border}`, borderRadius: 4, padding: "7px 9px", fontSize: 14, color: C.text, width: "100%", background: "#fff" };
const labelStyle: React.CSSProperties = { display: "grid", gap: 4, fontSize: 13, fontWeight: 600, color: C.text };
const primary: React.CSSProperties = { background: C.red, color: "#fff", border: "none", borderRadius: 4, padding: "8px 14px", fontWeight: 600, fontSize: 14, cursor: "pointer" };
const secondary: React.CSSProperties = { background: "#fff", color: C.text, border: `1px solid ${C.border}`, borderRadius: 4, padding: "8px 14px", fontWeight: 600, fontSize: 14, cursor: "pointer" };

/* ─── Page ──────────────────────────────────────────────────────────────── */
export default function MeteringPage() {
  const params = useSearchParams();
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [organizationId, setOrganizationId] = useState(params.get("organizationId") ?? "");
  const [clientId, setClientId] = useState("");
  const [buildingId, setBuildingId] = useState("");
  const [preset, setPreset] = useState<PresetKey>("LAST_MONTH");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [families, setFamilies] = useState<Family[]>(["PROFESSIONAL", "SENTINELLE", "POPULATION"]);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [busy, setBusy] = useState(false);
  const [correcting, setCorrecting] = useState<Result | null>(null);
  const [reason, setReason] = useState("");
  const [showReplaced, setShowReplaced] = useState(false);

  useEffect(() => {
    Promise.all([api.get<Metric[]>("/admin/v1/metering/metrics"), api.get<Target[]>("/admin/v1/metering/targets")])
      .then(([m, t]) => {
        setMetrics(m.data);
        setTargets(t.data);
      })
      .catch(() => setMessage({ text: "Le registre des mesures est indisponible.", error: true }));
  }, []);

  const refresh = useCallback(async () => {
    if (!organizationId) return setResults([]);
    const r = await api.get(`/admin/v1/organizations/${organizationId}/metering?page=1&pageSize=100`);
    setResults(r.data.items ?? []);
  }, [organizationId]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh().catch(() => setMessage({ text: "Les résultats de mesure sont indisponibles.", error: true }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const org = targets.find((t) => t.id === organizationId);
  const client = org?.clients.find((c) => c.id === clientId);
  const scope = buildingId ? "SITE" : clientId ? "CLIENT" : "ORGANIZATION";
  const range = preset === "CUSTOM" ? customRange(from, to) : presetRange(preset);
  const metricByCode = useMemo(() => new Map(metrics.map((m) => [m.code, m])), [metrics]);
  const available = metrics.filter((m) => m.allowedScopes.includes(scope) && families.includes(m.family));
  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of targets) for (const c of t.clients) { map.set(c.id, c.name); for (const b of c.buildings) map.set(b.id, b.name); }
    return map;
  }, [targets]);

  const calculateAll = async () => {
    if (!organizationId || !range) return;
    setBusy(true);
    setMessage(null);
    setOutcomes([]);
    try {
      const r = await api.post<{ outcomes: Outcome[] }>(`/admin/v1/organizations/${organizationId}/metering/calculate-all`, {
        scope,
        ...(clientId ? { clientId } : {}),
        ...(buildingId ? { buildingId } : {}),
        periodStart: range.start.toISOString(),
        periodEnd: range.end.toISOString(),
        timezone: TIME_ZONE,
        families,
      });
      setOutcomes(r.data.outcomes);
      const created = r.data.outcomes.filter((o) => o.created).length;
      const same = r.data.outcomes.filter((o) => o.created === false).length;
      const errors = r.data.outcomes.filter((o) => o.error).length;
      setMessage({ text: `${created} mesure(s) figée(s), ${same} déjà identique(s)${errors ? `, ${errors} à revoir` : ""}.`, error: errors > 0 });
      await refresh();
    } catch (error: unknown) {
      const data = (error as { response?: { data?: { message?: string | string[] } } }).response?.data;
      setMessage({ text: [data?.message].flat().filter(Boolean).join(" ") || "Calcul impossible. Aucun résultat n’a été enregistré.", error: true });
    } finally {
      setBusy(false);
    }
  };

  const runMonthly = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await api.post<{ organizations: number; created: number; failed: number }>("/admin/v1/metering/monthly/run");
      setMessage({ text: `Calcul mensuel lancé : ${r.data.organizations} organisation(s) sous contrat, ${r.data.created} mesure(s) figée(s)${r.data.failed ? `, ${r.data.failed} erreur(s)` : ""}.`, error: r.data.failed > 0 });
      await refresh();
    } catch {
      setMessage({ text: "Le calcul mensuel n’a pas pu être lancé.", error: true });
    } finally {
      setBusy(false);
    }
  };

  const submitCorrection = async () => {
    if (!correcting || reason.trim().length < 3) return;
    setBusy(true);
    try {
      const r = await api.post(`/admin/v1/organizations/${organizationId}/metering/${correcting.id}/correct`, { reason });
      setMessage({ text: r.data.corrected ? "Correction enregistrée ; l’ancien résultat est conservé." : "Aucune correction : les données d’origine n’ont pas changé." });
      setCorrecting(null);
      setReason("");
      await refresh();
    } catch {
      setMessage({ text: "La correction est impossible.", error: true });
    } finally {
      setBusy(false);
    }
  };

  // Derniers chiffres en vigueur, portée organisation, par mesure.
  const latest = useMemo(() => {
    const map = new Map<string, Result>();
    for (const r of results)
      if (r.status === "CURRENT" && r.scope === "ORGANIZATION") {
        const prev = map.get(r.metricCode);
        if (!prev || r.periodEnd > prev.periodEnd) map.set(r.metricCode, r);
      }
    return map;
  }, [results]);
  const shown = results.filter((r) => showReplaced || r.status === "CURRENT");

  return (
    <AppLayout>
      <div style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 1600, margin: "0 auto", display: "grid", gap: 16 }}>
          <header>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: C.text }}>Mesure de l’usage</h1>
            <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted, maxWidth: 900 }}>
              Compteurs d’utilisation figés et traçables, par organisation, client ou bâtiment. Ils servent de preuve d’usage (par exemple le nombre de bâtiments d’un contrat). Les mesures sont immuables, versionnées et ne servent pas à la facturation automatique : une correction conserve toujours l’ancien chiffre.
            </p>
          </header>

          {/* ── Cible et période ── */}
          <section style={{ ...box, display: "grid", gap: 14 }}>
            <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <label style={labelStyle}>
                Organisation
                <select style={fieldStyle} value={organizationId} onChange={(e) => { setOrganizationId(e.target.value); setClientId(""); setBuildingId(""); setOutcomes([]); }}>
                  <option value="">Choisir…</option>
                  {targets.map((t) => <option key={t.id} value={t.id}>{t.name}{t.isActive ? "" : " (suspendue)"}</option>)}
                </select>
              </label>
              <label style={labelStyle}>
                Client (facultatif)
                <select style={fieldStyle} value={clientId} disabled={!org} onChange={(e) => { setClientId(e.target.value); setBuildingId(""); }}>
                  <option value="">Toute l’organisation</option>
                  {org?.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label style={labelStyle}>
                Bâtiment (facultatif)
                <select style={fieldStyle} value={buildingId} disabled={!client} onChange={(e) => setBuildingId(e.target.value)}>
                  <option value="">Tous les bâtiments du client</option>
                  {client?.buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
            </div>
            <div style={{ display: "grid", gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>Période d’observation (heure de Montréal)</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {PRESETS.map(([key, label]) => (
                  <button key={key} type="button" onClick={() => setPreset(key)} style={{ border: `1px solid ${preset === key ? C.text : C.border}`, background: preset === key ? C.text : "#fff", color: preset === key ? "#fff" : C.text, borderRadius: 4, padding: "5px 12px", fontSize: 13, cursor: "pointer" }}>
                    {label}
                  </button>
                ))}
              </div>
              {preset === "CUSTOM" && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 4 }}>
                  <label style={labelStyle}>Début de la période d’observation<input type="date" style={fieldStyle} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
                  <label style={labelStyle}>Fin (incluse)<input type="date" style={fieldStyle} value={to} onChange={(e) => setTo(e.target.value)} /></label>
                </div>
              )}
              <span style={{ fontSize: 12, color: C.muted }}>
                {range ? <>Du {fmtDate(range.start.toISOString())} au {fmtDate(new Date(range.end.getTime() - 1).toISOString())} inclusivement · portée : {SCOPE_LABELS[scope]}</> : "Choisissez les deux dates."}
              </span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
              {(Object.keys(FAMILY_LABELS) as Family[]).map((f) => (
                <label key={f} style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13, color: C.text }}>
                  <input type="checkbox" checked={families.includes(f)} onChange={(e) => setFamilies((v) => (e.target.checked ? [...v, f] : v.filter((x) => x !== f)))} />
                  {FAMILY_LABELS[f]}
                </label>
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
              <button type="button" disabled={busy || !organizationId || !range || !available.length} onClick={() => void calculateAll()} style={{ ...primary, opacity: busy || !organizationId || !range || !available.length ? 0.5 : 1 }}>
                {busy ? "Calcul en cours…" : `Tout calculer (${available.length} mesure${available.length > 1 ? "s" : ""})`}
              </button>
              <span style={{ fontSize: 12, color: C.muted }}>{available.map((m) => m.labelFr).join(" · ")}</span>
            </div>
            {message && <p role="status" style={{ margin: 0, padding: 10, borderRadius: 4, fontSize: 13, background: message.error ? "#FDEDEC" : "#E8F5E9", color: message.error ? C.red : "#1E7B47" }}>{message.text}</p>}
            {outcomes.some((o) => o.error) && (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: C.red }}>
                {outcomes.filter((o) => o.error).map((o) => <li key={o.metricCode}>{metricByCode.get(o.metricCode)?.labelFr ?? o.metricCode} : {o.error}</li>)}
              </ul>
            )}
          </section>

          {/* ── Derniers chiffres ── */}
          {organizationId && latest.size > 0 && (
            <section style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
              {metrics.filter((m) => latest.has(m.code)).map((m) => {
                const r = latest.get(m.code)!;
                return (
                  <div key={m.code} style={{ ...box, padding: "12px 14px" }} title={m.descriptionFr}>
                    <div style={{ fontSize: 12, color: C.muted }}>{m.labelFr}</div>
                    <div style={{ fontSize: 26, fontWeight: 700, color: C.text }}>{Number(r.quantity).toLocaleString("fr-CA")}</div>
                    <div style={{ fontSize: 11, color: C.faint }}>{fmtDate(r.periodStart)} → {fmtDate(new Date(new Date(r.periodEnd).getTime() - 1).toISOString())}</div>
                  </div>
                );
              })}
            </section>
          )}

          {/* ── Résultats ── */}
          <section style={box}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "center", marginBottom: 10 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: C.text }}>Mesures figées{org ? ` — ${org.name}` : ""}</h2>
              <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13, color: C.muted }}>
                <input type="checkbox" checked={showReplaced} onChange={(e) => setShowReplaced(e.target.checked)} /> Afficher aussi les résultats remplacés par une correction
              </label>
            </div>
            {!organizationId ? (
              <p style={{ margin: 0, fontSize: 14, color: C.muted }}>Choisissez une organisation.</p>
            ) : shown.length === 0 ? (
              <p style={{ margin: 0, fontSize: 14, color: C.muted }}>Aucune mesure enregistrée pour cette organisation. Choisissez une période et cliquez sur « Tout calculer ».</p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: "left", color: C.muted, fontSize: 12 }}>
                      {["Mesure", "Cible", "Période", "Quantité", "Fiabilité", "État", "Calculée", ""].map((h) => <th key={h} style={{ padding: "6px 8px", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" }}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => {
                      const m = metricByCode.get(r.metricCode);
                      return (
                        <tr key={r.id} style={{ borderBottom: "1px solid #F1F3F5", opacity: r.status === "CURRENT" ? 1 : 0.55 }}>
                          <td style={{ padding: "7px 8px", color: C.text, fontWeight: 600 }} title={m?.descriptionFr}>{m?.labelFr ?? r.metricCode}</td>
                          <td style={{ padding: "7px 8px", color: C.text }}>{r.buildingId ? names.get(r.buildingId) ?? "Bâtiment" : r.clientId ? names.get(r.clientId) ?? "Client" : "Toute l’organisation"}</td>
                          <td style={{ padding: "7px 8px", color: C.text, whiteSpace: "nowrap" }}>{fmtDate(r.periodStart)} → {fmtDate(new Date(new Date(r.periodEnd).getTime() - 1).toISOString())}</td>
                          <td style={{ padding: "7px 8px", color: C.text, fontWeight: 700, whiteSpace: "nowrap" }}>{Number(r.quantity).toLocaleString("fr-CA")} {unitLabel(r.unit, r.quantity)}</td>
                          <td style={{ padding: "7px 8px" }}><span style={{ background: r.sourceQuality === "CANONICAL" ? "#E8F5E9" : "#FDF2E1", color: r.sourceQuality === "CANONICAL" ? "#1E7B47" : "#8A4B0F", borderRadius: 4, padding: "2px 8px", fontSize: 11, fontWeight: 700 }} title={r.sourceQuality === "CANONICAL" ? "Compté directement dans les données d’origine" : "Calculé à partir de données indirectes (ex. connexions, état actuel)"}>{QUALITY_LABELS[r.sourceQuality] ?? r.sourceQuality}</span></td>
                          <td style={{ padding: "7px 8px", color: C.muted }}>{r.status === "CURRENT" ? "En vigueur" : "Remplacée"}{r.correctionReason ? ` · corrigée : « ${r.correctionReason} »` : ""}</td>
                          <td style={{ padding: "7px 8px", color: C.muted, whiteSpace: "nowrap" }}>{fmtDateTime(r.calculatedAt)}{r.createdByDisplayName ? ` · ${r.createdByDisplayName}` : ""}</td>
                          <td style={{ padding: "7px 8px" }}>{r.status === "CURRENT" && <button type="button" disabled={busy} onClick={() => { setCorrecting(r); setReason(""); }} style={{ border: "none", background: "none", color: C.red, textDecoration: "underline", cursor: "pointer", fontSize: 13 }}>Corriger</button>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* ── Calcul automatique ── */}
          <section style={{ ...box, display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: C.text }}>Calcul automatique mensuel</h2>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted, maxWidth: 900 }}>
                Le 1er de chaque mois à 2 h 30 (heure de Montréal), CORO fige toutes les mesures du mois écoulé, à l’échelle de l’organisation, pour chaque organisation sous contrat actif. Les bâtiments mesurés sont comparés au contrat dans le Centre de contrôle.
              </p>
            </div>
            <button type="button" disabled={busy} onClick={() => void runMonthly()} style={{ ...secondary, opacity: busy ? 0.5 : 1 }}>Lancer maintenant pour le mois écoulé</button>
          </section>
        </div>
      </div>

      {correcting && (
        <div role="dialog" aria-modal="true" aria-labelledby="correct-title" onClick={() => setCorrecting(null)} style={{ position: "fixed", inset: 0, background: "rgba(44,62,80,0.45)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, borderRadius: 6, padding: 24, width: "100%", maxWidth: 520, display: "grid", gap: 12 }}>
            <h2 id="correct-title" style={{ margin: 0, fontSize: 18, color: C.text }}>Corriger la mesure</h2>
            <p style={{ margin: 0, fontSize: 13, color: C.muted }}>
              {metricByCode.get(correcting.metricCode)?.labelFr ?? correcting.metricCode}, {fmtDate(correcting.periodStart)} → {fmtDate(new Date(new Date(correcting.periodEnd).getTime() - 1).toISOString())} : {Number(correcting.quantity).toLocaleString("fr-CA")}. CORO recalcule à partir des données actuelles ; l’ancien chiffre reste visible comme « remplacé ».
            </p>
            <label style={labelStyle}>
              Motif de la correction
              <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} style={{ ...fieldStyle, resize: "vertical" }} placeholder="Ex. bâtiment ajouté en retard dans CORO" />
            </label>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" onClick={() => setCorrecting(null)} style={secondary}>Annuler</button>
              <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => void submitCorrection()} style={{ ...primary, opacity: busy || reason.trim().length < 3 ? 0.5 : 1 }}>Corriger</button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
