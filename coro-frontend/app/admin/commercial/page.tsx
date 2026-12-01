"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import { BarChart, CHART, Legend, LineChart } from "@/components/admin/cockpit/CockpitCharts";

type FollowUp = {
  key: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  kind: "NO_ANSWER" | "EXPIRING" | "EXPIRED" | "WEB_LEAD" | "TRIAL_ENDING" | "RENEWAL";
  title: string;
  detail: string;
  href: string;
  at: string | null;
};
type Sales = {
  asOf: string;
  funnel: {
    prospects: { count: number };
    preparing: { count: number; annualMinor: number };
    sent: { count: number; annualMinor: number };
    accepted12m: { count: number; annualMinor: number };
    activeContracts: { count: number };
    winRate12m: number | null;
    rejected12m: number;
    prospectConversion: number | null;
  };
  followUps: FollowUp[];
  monthly: Array<{ month: string; prospects: number; sent: number; accepted: number; acceptedAnnualMinor: number }>;
  sources: Record<"SOPHIE" | "SIMULATOR" | "MANUAL", { active: number; total: number }>;
  openProposals: Array<{ id: string; reference: string; name: string; stage: string; annualMinor: number; oneTimeMinor: number; sentAt: string | null; validUntil: string | null }>;
};
type Overview = {
  expirations: { contracts: number; entitlements: number };
  partnerDistributions: number;
  mismatches: { acceptedProposalsWithoutContract: number; activeContractsWithoutEntitlement: number };
};

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", redHover: "#A93226", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD" };
const box: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18, minWidth: 0 };
const h2: React.CSSProperties = { margin: "0 0 10px", fontSize: 15, fontWeight: 700, color: C.text };
const empty: React.CSSProperties = { margin: 0, fontSize: 13, color: C.muted };

const money = (minor: number) => (minor / 100).toLocaleString("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
const moneyShort = (dollars: number) =>
  dollars >= 1_000_000 ? `${(dollars / 1_000_000).toLocaleString("fr-CA", { maximumFractionDigits: 1 })} M$` : dollars >= 1000 ? `${Math.round(dollars / 1000)} k$` : `${Math.round(dollars)} $`;
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)} %`);
const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("fr-CA", { month: "short", year: "2-digit" });
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("fr-CA", { day: "numeric", month: "short" }) : "—");

const STAGE_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  INTERNAL_REVIEW: "Revue interne",
  READY: "Prête à envoyer",
  SENT: "Envoyée",
};
const KIND_LABELS: Record<FollowUp["kind"], string> = {
  NO_ANSWER: "Sans réponse",
  EXPIRING: "Expire bientôt",
  EXPIRED: "Expirée",
  WEB_LEAD: "Demande Sophie",
  TRIAL_ENDING: "Fin d’essai",
  RENEWAL: "Renouvellement",
};
const SEVERITY = {
  HIGH: { label: "Prioritaire", color: C.red, bg: "#FDEDEC" },
  MEDIUM: { label: "Cette semaine", color: "#B9770E", bg: "#FEF5E7" },
  LOW: { label: "À surveiller", color: C.muted, bg: "#F1F3F5" },
};
const SOURCE_LABELS = { SOPHIE: "Sophie (site web)", MANUAL: "Saisie manuelle", SIMULATOR: "Simulateur" } as const;

export default function CommercialSalesDashboardPage() {
  const [sales, setSales] = useState<Sales | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([api.get("/admin/v1/commercial/sales"), api.get("/admin/v1/commercial/overview")])
      .then(([s, o]) => {
        setSales(s.data);
        setOverview(o.data);
        setError(false);
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <AppLayout>
      <div style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 2400, margin: "0 auto", display: "grid", gap: 16 }}>
          <header style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: C.text }}>Tableau commercial</h1>
              <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted }}>
                Ton tableau de vente : où en sont tes prospects et propositions, qui relancer cette semaine et comment évoluent tes signatures.
              </p>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" onClick={load} disabled={loading} style={{ padding: "9px 14px", borderRadius: 4, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: 13, cursor: "pointer" }}>
                {loading ? "Actualisation…" : "Actualiser"}
              </button>
              <Link href="/admin/commercial/journey" style={{ padding: "9px 16px", borderRadius: 4, background: C.red, color: "#FFF", fontSize: 14, fontWeight: 700, textDecoration: "none" }}>
                Préparer une offre
              </Link>
            </div>
          </header>

          {error && (
            <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 6, background: "#FDEDEC", color: C.red }}>
              Impossible de charger le tableau commercial.
            </p>
          )}
          {!sales && !error && <p aria-busy="true" style={{ color: C.muted }}>Chargement…</p>}

          {sales && (
            <>
              <Funnel sales={sales} />

              <section style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 560px), 1fr))" }}>
                <FollowUps items={sales.followUps} />
                <OpenProposals rows={sales.openProposals} />
              </section>

              <section style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 460px), 1fr))" }}>
                <div style={box}>
                  <h2 style={h2}>Activité commerciale par mois (12 mois)</h2>
                  {sales.monthly.some((m) => m.prospects || m.sent || m.accepted) ? (
                    <>
                      <LineChart
                        ariaLabel="Nouveaux prospects, propositions envoyées et signatures par mois"
                        area={false}
                        labels={sales.monthly.map((m) => monthLabel(m.month))}
                        series={[
                          { key: "p", label: "Nouveaux prospects", color: CHART.series[0], values: sales.monthly.map((m) => m.prospects) },
                          { key: "s", label: "Propositions envoyées", color: CHART.series[1], values: sales.monthly.map((m) => m.sent) },
                          { key: "a", label: "Signatures", color: CHART.series[2], values: sales.monthly.map((m) => m.accepted) },
                        ]}
                        format={(n) => String(Math.round(n))}
                      />
                      <Legend series={[{ label: "Nouveaux prospects", color: CHART.series[0] }, { label: "Propositions envoyées", color: CHART.series[1] }, { label: "Signatures", color: CHART.series[2] }]} />
                    </>
                  ) : (
                    <p style={empty}>Aucune activité encore : le graphique se remplira avec tes premiers prospects.</p>
                  )}
                </div>
                <div style={box}>
                  <h2 style={h2}>Nouveau revenu annuel signé par mois</h2>
                  {sales.monthly.some((m) => m.acceptedAnnualMinor) ? (
                    <BarChart
                      ariaLabel="Revenu annuel récurrent signé par mois"
                      labels={sales.monthly.map((m) => monthLabel(m.month))}
                      series={[{ key: "arr", label: "Revenu annuel signé", color: CHART.series[2], values: sales.monthly.map((m) => m.acceptedAnnualMinor / 100) }]}
                      format={moneyShort}
                    />
                  ) : (
                    <p style={empty}>Aucune signature sur les 12 derniers mois.</p>
                  )}
                  <p style={{ margin: "8px 0 0", fontSize: 11, color: C.faint }}>Valeur annuelle récurrente des propositions acceptées, au mois de l’acceptation.</p>
                </div>
                <Sources sources={sales.sources} />
              </section>

              {overview && <Controls overview={overview} />}
              <p style={{ margin: 0, fontSize: 11, color: C.faint }}>
                Données au {new Date(sales.asOf).toLocaleString("fr-CA", { dateStyle: "medium", timeStyle: "short" })}. Le revenu récurrent global et la facturation sont au Centre de contrôle.
              </p>
            </>
          )}
        </div>
      </div>
    </AppLayout>
  );
}

function Funnel({ sales }: { sales: Sales }) {
  const f = sales.funnel;
  const steps: Array<{ label: string; count: number; value?: number; href: string; hint?: string }> = [
    { label: "Prospects actifs", count: f.prospects.count, href: "/admin/commercial/prospects", hint: `conversion ${pct(f.prospectConversion)}` },
    { label: "Propositions en préparation", count: f.preparing.count, value: f.preparing.annualMinor, href: "/admin/commercial/proposals" },
    { label: "Propositions envoyées", count: f.sent.count, value: f.sent.annualMinor, href: "/admin/commercial/proposals" },
    { label: "Acceptées (12 mois)", count: f.accepted12m.count, value: f.accepted12m.annualMinor, href: "/admin/commercial/proposals", hint: `taux de signature ${pct(f.winRate12m)}` },
    { label: "Contrats actifs", count: f.activeContracts.count, href: "/admin/commercial/contracts" },
  ];
  const max = Math.max(1, ...steps.map((s) => s.count));
  return (
    <section aria-label="Entonnoir de vente" style={box}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
        <h2 style={{ ...h2, margin: 0 }}>Entonnoir de vente</h2>
        <div style={{ fontSize: 13, color: C.muted }}>
          En jeu (envoyées, non signées) : <strong style={{ color: C.text, fontSize: 18 }}>{money(f.sent.annualMinor)}</strong> / an
        </div>
      </div>
      <ol style={{ listStyle: "none", margin: "14px 0 0", padding: 0, display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))" }}>
        {steps.map((s, i) => (
          <li key={s.label}>
            <Link href={s.href} style={{ display: "block", textDecoration: "none", padding: "12px 14px", borderRadius: 6, border: `1px solid ${C.border}`, background: "#FBFCFD" }}>
              <div style={{ fontSize: 12, color: C.muted }}>
                {i + 1}. {s.label}
              </div>
              <div style={{ fontSize: 28, fontWeight: 700, color: C.text, marginTop: 2 }}>{s.count}</div>
              <div style={{ height: 6, borderRadius: 3, background: "#EEF0F2", marginTop: 6 }} aria-hidden="true">
                <div style={{ width: `${(s.count / max) * 100}%`, height: "100%", borderRadius: 3, background: CHART.series[0] }} />
              </div>
              <div style={{ fontSize: 12, color: C.muted, marginTop: 6, minHeight: 16 }}>
                {s.value !== undefined && <span style={{ color: C.text, fontWeight: 600 }}>{money(s.value)} / an</span>}
                {s.value !== undefined && s.hint && " · "}
                {s.hint}
              </div>
            </Link>
          </li>
        ))}
      </ol>
      {f.rejected12m > 0 && <p style={{ margin: "10px 0 0", fontSize: 12, color: C.muted }}>{f.rejected12m} proposition(s) refusée(s) sur 12 mois.</p>}
    </section>
  );
}

function FollowUps({ items }: { items: FollowUp[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 8);
  return (
    <section style={box} aria-label="À relancer">
      <h2 style={h2}>
        À relancer cette semaine <span style={{ fontWeight: 400, color: C.muted }}>({items.length})</span>
      </h2>
      {items.length === 0 ? (
        <p style={empty}>Rien à relancer pour l’instant.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {shown.map((f) => {
            const sev = SEVERITY[f.severity];
            return (
              <li key={f.key} style={{ borderBottom: "1px solid #F1F3F5" }}>
                <Link href={f.href} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "9px 2px", textDecoration: "none" }}>
                  <span style={{ flex: "0 0 auto", fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 4, color: sev.color, background: sev.bg }}>{sev.label}</span>
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: C.text }}>{f.title}</span>
                    <span style={{ display: "block", fontSize: 12, color: C.muted }}>
                      {KIND_LABELS[f.kind]} · {f.detail}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {items.length > 8 && (
        <button type="button" onClick={() => setAll(!all)} style={{ marginTop: 8, border: 0, background: "transparent", color: C.red, fontSize: 13, cursor: "pointer", padding: 0 }}>
          {all ? "Réduire" : `Voir les ${items.length - 8} autres`}
        </button>
      )}
    </section>
  );
}

function OpenProposals({ rows }: { rows: Sales["openProposals"] }) {
  const th: React.CSSProperties = { textAlign: "left", fontSize: 12, fontWeight: 600, color: C.muted, padding: "6px 8px", borderBottom: `1px solid ${C.border}` };
  const td: React.CSSProperties = { fontSize: 13, color: C.text, padding: "8px", borderBottom: "1px solid #F1F3F5" };
  return (
    <section style={box} aria-label="Propositions ouvertes">
      <h2 style={h2}>Propositions ouvertes</h2>
      {rows.length === 0 ? (
        <p style={empty}>Aucune proposition ouverte.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>Client</th>
                <th style={th}>Étape</th>
                <th style={{ ...th, textAlign: "right" }}>Valeur annuelle</th>
                <th style={th}>Envoyée</th>
                <th style={th}>Valide jusqu’au</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td style={td}>
                    <Link href={`/admin/commercial/proposals/${r.id}`} style={{ color: C.text, fontWeight: 600, textDecoration: "none" }}>
                      {r.name}
                    </Link>
                    <div style={{ fontSize: 11, color: C.faint }}>{r.reference}</div>
                  </td>
                  <td style={td}>{STAGE_LABELS[r.stage] ?? r.stage}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                    {money(r.annualMinor)}
                    {r.oneTimeMinor > 0 && <div style={{ fontSize: 11, color: C.muted }}>+ {money(r.oneTimeMinor)} unique</div>}
                  </td>
                  <td style={td}>{date(r.sentAt)}</td>
                  <td style={td}>{date(r.validUntil)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Sources({ sources }: { sources: Sales["sources"] }) {
  const rows = (Object.keys(SOURCE_LABELS) as Array<keyof typeof SOURCE_LABELS>).map((k) => ({ key: k, label: SOURCE_LABELS[k], ...sources[k] }));
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <div style={box}>
      <h2 style={h2}>D’où viennent les prospects</h2>
      <div style={{ display: "grid", gap: 10 }}>
        {rows.map((r) => (
          <div key={r.key}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: C.text }}>
              <span>{r.label}</span>
              <span>
                <strong>{r.total}</strong> <span style={{ color: C.muted }}>({r.active} actif{r.active > 1 ? "s" : ""})</span>
              </span>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: "#EEF0F2", marginTop: 3 }} aria-hidden="true">
              <div style={{ width: `${(r.total / max) * 100}%`, height: "100%", borderRadius: 3, background: CHART.series[0] }} />
            </div>
          </div>
        ))}
      </div>
      <p style={{ margin: "10px 0 0", fontSize: 11, color: C.faint }}>Tous les prospects enregistrés depuis le début.</p>
    </div>
  );
}

function Controls({ overview }: { overview: Overview }) {
  const items = [
    { label: "Propositions acceptées sans contrat", value: overview.mismatches.acceptedProposalsWithoutContract, href: "/admin/commercial/reconciliation", alarm: true },
    { label: "Contrats sans activation", value: overview.mismatches.activeContractsWithoutEntitlement, href: "/admin/commercial/reconciliation", alarm: true },
    { label: "Contrats arrivant à échéance", value: overview.expirations.contracts, href: "/admin/commercial/contracts", alarm: false },
    { label: "Droits d’accès arrivant à échéance", value: overview.expirations.entitlements, href: "/admin/commercial/entitlements", alarm: false },
    { label: "Distributions partenaires", value: overview.partnerDistributions, href: "/admin/commercial/entitlements", alarm: false },
  ];
  const problems = items.filter((i) => i.alarm && i.value > 0).length;
  return (
    <section style={box} aria-label="Contrôles">
      <h2 style={h2}>
        Contrôles{" "}
        <span style={{ fontWeight: 400, fontSize: 13, color: problems ? C.red : "#27AE60" }}>{problems ? `· ${problems} écart(s) à corriger` : "· aucun écart"}</span>
      </h2>
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))" }}>
        {items.map((i) => {
          const bad = i.alarm && i.value > 0;
          return (
            <Link key={i.label} href={i.href} style={{ textDecoration: "none", padding: "10px 12px", borderRadius: 6, border: `1px solid ${bad ? "#F5B7B1" : C.border}`, background: bad ? "#FDEDEC" : "#FBFCFD" }}>
              <div style={{ fontSize: 12, color: bad ? C.red : C.muted }}>{i.label}</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: bad ? C.red : C.text }}>{i.value}</div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
