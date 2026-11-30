"use client";

import { useEffect, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import { BarChart, CHART, Legend } from "@/components/admin/cockpit/CockpitCharts";

type Dashboard = {
  periodDays: number;
  service: { enabled: boolean; observabilityEnabled: boolean; provider: string; bedrockInvocationEnabled: boolean };
  corpus: { sourceCount: number; lastSync: { status: string; startedAt: string; completedAt?: string | null } | null };
  totals: { events: number; sessions: number };
  byCategory: Array<{ category: string; _count: { _all: number } }>;
  byResult: Array<{ result: string; _count: { _all: number } }>;
  commercial: Array<{ status: string; _count: { _all: number } }>;
  latency: { p50Ms: number | null; p95Ms: number | null };
  recommendations: Array<{ id: string; category: string; description: string; frequencyObserved: number; status: string }>;
  usage?: { calls: number; failures: number; inputTokens: number; outputTokens: number; estimatedCostUsd: number; measuredSince: string; series: Array<{ day: string; calls: number; failures: number }> };
  unavailableMetrics: string[];
};

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", good: "#27AE60" };

const INTENT_LABELS: Record<string, string> = {
  GENERAL_INFORMATION: "Informations générales sur CORO",
  MODULE_UNDERSTANDING: "Comprendre un module",
  COMPLIANCE_NEED: "Besoin de conformité",
  DOCUMENT_CENTRALIZATION: "Centraliser les documents",
  BUILDING_MANAGEMENT: "Gestion de bâtiments",
  PEOPLE_MANAGEMENT: "Gestion des personnes",
  INCIDENT_MANAGEMENT: "Gestion des incidents",
  EMERGENCY_PREPAREDNESS: "Préparation aux urgences",
  EXERCISES_SIMULATIONS: "Exercices et simulations",
  BUSINESS_CONTINUITY: "Continuité des activités",
  TERRITORIAL_RESILIENCE: "Résilience territoriale",
  TECHNICAL_INTEGRATION: "Intégration technique",
  PRICING: "Prix",
  COMMERCIAL_REQUEST: "Demande commerciale",
  TECHNICAL_SUPPORT: "Soutien technique",
  OUT_OF_SCOPE: "Hors sujet",
};
const RESULT_LABELS: Record<string, string> = {
  SUCCESS: "Réponse donnée avec sources",
  ABSTENTION: "Pas de réponse (sources insuffisantes)",
  REJECTED: "Question refusée (hors sujet ou abus)",
  FAILURE: "Panne de l’assistant",
};
const box: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18, minWidth: 0 };
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short" });

export default function WebAIDashboardPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.get("/admin/v1/web-ai/dashboard").then((response) => setData(response.data)).catch(() => setError("Le tableau de bord de l’assistant est indisponible."));
  }, []);

  const total = (rows: Array<{ _count: { _all: number } }>) => rows.reduce((s, r) => s + r._count._all, 0);
  const answered = data ? data.byResult.find((r) => r.result === "SUCCESS")?._count._all ?? 0 : 0;
  const asked = data ? total(data.byResult) : 0;

  return (
    <AppLayout>
      <div style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 1600, margin: "0 auto", display: "grid", gap: 16 }}>
          <header>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: C.text }}>CORO AI · Assistant Web (Sophie)</h1>
            <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted, maxWidth: 900 }}>
              Ce que les visiteurs de getcoro.io demandent à Sophie, ce qu’elle sait répondre et ce que ça coûte, sur les {data?.periodDays ?? 30} derniers jours. Les conversations et les coordonnées des visiteurs ne sont jamais enregistrées ni affichées.
            </p>
          </header>
          {error && <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 6, background: "#FDEDEC", color: C.red }}>{error}</p>}
          {!data && !error && <p aria-busy="true" style={{ color: C.muted }}>Chargement des indicateurs…</p>}
          {data && (
            <>
              {!data.service.observabilityEnabled && (
                <p role="status" style={{ margin: 0, padding: 12, borderRadius: 6, background: "#FDEBD3", color: "#8A4B0F", fontSize: 14 }}>
                  La collecte des statistiques est désactivée sur le serveur : les compteurs ci-dessous restent à zéro.
                </p>
              )}
              <section aria-label="État du service" style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
                <Metric label="Sophie sur le site" value={data.service.enabled ? "En ligne" : "Désactivée"} tone={data.service.enabled ? "good" : "critical"} />
                <Metric label="Moteur" value={data.service.provider === "bedrock" ? "IA (Amazon Nova, Canada)" : "Réponses documentaires"} hint={data.service.bedrockInvocationEnabled ? "Bedrock réel activé" : "Bedrock réel désactivé"} />
                <Metric label="Sources approuvées" value={String(data.corpus.sourceCount)} hint={data.corpus.lastSync ? `Mise à jour ${new Date(data.corpus.lastSync.startedAt).toLocaleString("fr-CA", { dateStyle: "medium", timeStyle: "short" })}` : "jamais synchronisées"} />
                <Metric label="Questions posées" value={String(asked)} hint={`${data.totals.sessions} visiteur(s) distinct(s)`} />
                <Metric label="Taux de réponse" value={asked ? `${Math.round((answered / asked) * 100)} %` : "—"} hint="réponses avec sources" tone={asked && answered / asked < 0.6 ? "warning" : undefined} />
                <Metric label="Temps de réponse" value={data.latency.p50Ms === null ? "—" : `${(data.latency.p50Ms / 1000).toLocaleString("fr-CA", { maximumFractionDigits: 1 })} s`} hint={data.latency.p95Ms === null ? "médiane" : `médiane · 95 % sous ${(data.latency.p95Ms / 1000).toLocaleString("fr-CA", { maximumFractionDigits: 1 })} s`} />
                <Metric label="Demandes commerciales" value={String(data.commercial.find((c) => c.status === "PROCESSED")?._count._all ?? 0)} hint={data.commercial.some((c) => c.status === "FAILED") ? `${data.commercial.find((c) => c.status === "FAILED")?._count._all} en échec` : "prospects créés (30 j)"} />
                <Metric label="Coût estimé (30 j)" value={data.usage ? `${data.usage.estimatedCostUsd.toLocaleString("fr-CA", { style: "currency", currency: "USD", maximumFractionDigits: 2 })}` : "—"} hint={data.usage ? `${(data.usage.inputTokens + data.usage.outputTokens).toLocaleString("fr-CA")} jetons · ${data.usage.calls} appel(s)` : undefined} />
              </section>

              <section style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))" }}>
                <div style={box}>
                  <h2 style={h2}>Appels à l’IA par jour</h2>
                  {data.usage && data.usage.series.some((d) => d.calls || d.failures) ? (
                    <>
                      <BarChart ariaLabel="Appels à l’IA par jour" labels={data.usage.series.map((d) => shortDay(d.day))} series={[{ key: "ok", label: "Appels réussis", color: CHART.series[0], values: data.usage.series.map((d) => d.calls) }, { key: "ko", label: "Échecs", color: CHART.critical, values: data.usage.series.map((d) => d.failures) }]} />
                      <Legend series={[{ label: "Appels réussis", color: CHART.series[0] }, { label: "Échecs", color: CHART.critical }]} />
                    </>
                  ) : (
                    <p style={empty}>Aucun appel mesuré depuis le {data.usage?.measuredSince ?? "30 novembre 2026"} (début du suivi).</p>
                  )}
                  <p style={{ margin: "8px 0 0", fontSize: 11, color: C.faint }}>Coût estimé avec le tarif public d’Amazon Nova Lite (0,06 $ US par million de jetons lus, 0,24 $ US par million écrits). La facture AWS fait foi.</p>
                </div>
                <Breakdown title="Ce que les visiteurs demandent" rows={data.byCategory.map((row) => [INTENT_LABELS[row.category] ?? row.category, row._count._all])} />
                <Breakdown title="Ce que Sophie a répondu" rows={data.byResult.map((row) => [RESULT_LABELS[row.result] ?? row.result, row._count._all])} />
              </section>

              <section style={box}>
                <h2 style={h2}>Sujets à documenter</h2>
                <p style={{ margin: "2px 0 10px", fontSize: 12, color: C.muted }}>Questions fréquentes auxquelles Sophie n’a pas pu répondre faute de source publique : un article ou une page à ajouter au site.</p>
                {data.recommendations.length === 0 ? (
                  <p style={empty}>Aucune lacune relevée pour le moment.</p>
                ) : (
                  <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                    {data.recommendations.map((item) => (
                      <li key={item.id} style={{ padding: "8px 0", borderBottom: "1px solid #F1F3F5" }}>
                        <strong style={{ color: C.text, fontSize: 14 }}>{INTENT_LABELS[item.category] ?? item.category}</strong>
                        <span style={{ marginLeft: 8, fontSize: 12, color: C.muted }}>{item.frequencyObserved} fois</span>
                        <p style={{ margin: "2px 0 0", fontSize: 13, color: C.muted }}>{item.description}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <p style={{ margin: 0, fontSize: 12, color: C.muted }}>
                Sophie ne donne aucun prix. Quand un visiteur veut une démo ou une offre, elle lui propose un court formulaire (consentement obligatoire) qui crée un prospect dans Commercial → Prospects. Ce tableau de bord ne permet pas d’activer Bedrock, de modifier le corpus public ni de consulter des conversations individuelles.
              </p>
            </>
          )}
        </div>
      </div>
    </AppLayout>
  );
}

const h2: React.CSSProperties = { margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: C.text };
const empty: React.CSSProperties = { margin: 0, fontSize: 13, color: C.muted };

function Metric({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "warning" | "critical" }) {
  const color = tone === "good" ? C.good : tone === "warning" ? "#E67E22" : tone === "critical" ? C.red : C.text;
  return (
    <div style={{ ...box, padding: "12px 14px" }}>
      <div style={{ fontSize: 12, color: C.muted }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color, marginTop: 4 }}>{value}</div>
      {hint && <div style={{ fontSize: 11, color: C.faint, marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: Array<[string, number]> }) {
  const max = Math.max(1, ...rows.map(([, v]) => v));
  return (
    <div style={box}>
      <h2 style={h2}>{title}</h2>
      {rows.length === 0 ? (
        <p style={empty}>Aucune donnée pour le moment.</p>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {rows.map(([label, value]) => (
            <div key={label}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: C.text }}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: "#EEF0F2", marginTop: 3 }} aria-hidden="true">
                <div style={{ width: `${(value / max) * 100}%`, height: "100%", borderRadius: 3, background: CHART.series[0] }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
