"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";

type Attention = { level: "OK" | "WATCH" | "ACTION"; reason: string | null };
type ContractRow = {
  id: string;
  reference: string;
  title: string;
  status: string;
  isPrimary: boolean;
  organization: { id: string; name: string };
  revisionNumber: number | null;
  startsAt: string | null;
  endsAt: string | null;
  renewalMode: string | null;
  signedAt: string | null;
  activatedAt: string | null;
  annualMinor: string | null;
  proposalId: string | null;
  attention: Attention;
};
type Portfolio = {
  asOf: string;
  summary: { active: number; inProgress: number; ended: number; activeAnnualMinor: string; needsAction: number };
  contracts: ContractRow[];
  organizationsWithoutContract: Array<{ id: string; name: string; relationship: string | null }>;
};
type Group = "ACTIVE" | "IN_PROGRESS" | "ENDED" | "ALL";

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD" };
const box: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18, minWidth: 0 };
const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  APPROVED: "Approuvé",
  SCHEDULED: "Planifié",
  ACTIVE: "Actif",
  EXPIRED: "Échu",
  TERMINATED: "Résilié",
  CANCELLED: "Annulé",
};
const STATUS_STYLE: Record<string, { color: string; bg: string }> = {
  DRAFT: { color: "#6C757D", bg: "#F1F3F5" },
  APPROVED: { color: "#B9770E", bg: "#FEF5E7" },
  SCHEDULED: { color: "#1D6FB8", bg: "#EAF2FB" },
  ACTIVE: { color: "#1E8449", bg: "#EAF7EF" },
};
const RENEWAL_LABELS: Record<string, string> = { NONE: "Sans renouvellement", MANUAL: "Renouvellement manuel", AUTO: "Renouvellement automatique" };
const RELATIONSHIP_LABELS: Record<string, string> = { DIRECT: "Client direct", PARTNER: "Partenaire", INTERNAL: "Interne" };
const groupOf = (s: string): Exclude<Group, "ALL"> => (s === "ACTIVE" ? "ACTIVE" : ["DRAFT", "APPROVED", "SCHEDULED"].includes(s) ? "IN_PROGRESS" : "ENDED");
const money = (minor: string | null | undefined) => (minor === null || minor === undefined ? "—" : (Number(minor) / 100).toLocaleString("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }));
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric" }) : "—");
const dossierUrl = (orgId: string) => `/admin/commercial/dossier/ORGANIZATION/${orgId}`;

export default function ContractsPage() {
  const [data, setData] = useState<Portfolio | null>(null);
  const [error, setError] = useState("");
  const [group, setGroup] = useState<Group>("ALL");
  const [search, setSearch] = useState("");

  const load = useCallback(() => {
    setError("");
    api
      .get("/admin/v1/commercial/contracts-portfolio")
      .then((r) => setData(r.data))
      .catch((e: { response?: { status?: number } }) => setError(e.response?.status === 403 ? "Accès réservé aux super administrateurs." : "Impossible de charger les contrats."));
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const needle = search.trim().toLocaleLowerCase("fr-CA");
    return data.contracts.filter(
      (c) => (group === "ALL" || groupOf(c.status) === group) && (!needle || [c.reference, c.title, c.organization.name].some((v) => v.toLocaleLowerCase("fr-CA").includes(needle))),
    );
  }, [data, group, search]);

  const th: React.CSSProperties = { textAlign: "left", fontSize: 12, fontWeight: 600, color: C.muted, padding: "8px 10px", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" };
  const td: React.CSSProperties = { fontSize: 13, color: C.text, padding: "10px", borderBottom: "1px solid #F1F3F5", verticalAlign: "top" };

  return (
    <AppLayout>
      <main style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 2200, margin: "0 auto", display: "grid", gap: 16 }}>
          <header>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: C.text }}>Contrats</h1>
            <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted, maxWidth: 900 }}>
              Tous les contrats de toutes les organisations : où ils en sont, ce qu’ils valent et quand ils se terminent. Un contrat se crée depuis une proposition acceptée ; signature et activation se font dans le dossier commercial du client.
            </p>
          </header>
          {error && (
            <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 6, background: "#FDEDEC", color: C.red }}>
              {error}{" "}
              <button type="button" onClick={load} style={{ border: 0, background: "none", color: C.red, textDecoration: "underline", cursor: "pointer" }}>
                Réessayer
              </button>
            </p>
          )}
          {!data && !error && <p aria-busy="true" style={{ color: C.muted }}>Chargement des contrats…</p>}
          {data && (
            <>
              <section aria-label="Résumé" style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
                <Tile label="Contrats actifs" value={String(data.summary.active)} />
                <Tile label="Valeur annuelle active" value={money(data.summary.activeAnnualMinor)} hint="selon les propositions acceptées" />
                <Tile label="En cours de signature" value={String(data.summary.inProgress)} hint="brouillon, approuvé ou planifié" />
                <Tile label="À traiter" value={String(data.summary.needsAction)} tone={data.summary.needsAction ? "critical" : undefined} hint="signature, activation ou fin de terme" />
                <Tile label="Échus ou résiliés" value={String(data.summary.ended)} />
              </section>

              <section style={{ ...box, padding: 0, overflow: "hidden" }}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "center", padding: 14, borderBottom: `1px solid ${C.border}` }}>
                  <div role="group" aria-label="Filtrer par état" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {(
                      [
                        ["ALL", "Tous"],
                        ["ACTIVE", "Actifs"],
                        ["IN_PROGRESS", "En cours de signature"],
                        ["ENDED", "Échus ou résiliés"],
                      ] as Array<[Group, string]>
                    ).map(([k, l]) => (
                      <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)} style={{ padding: "6px 12px", borderRadius: 4, fontSize: 13, fontWeight: 600, cursor: "pointer", border: `1px solid ${group === k ? C.red : C.border}`, background: group === k ? "#FDEDEC" : C.card, color: group === k ? C.red : C.text }}>
                        {l}
                      </button>
                    ))}
                  </div>
                  <input aria-label="Rechercher un contrat" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Référence, titre ou organisation" style={{ minWidth: 260, padding: "7px 10px", borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14 }} />
                </div>
                {data.contracts.length === 0 ? (
                  <div style={{ padding: 28, textAlign: "center" }}>
                    <p style={{ margin: 0, fontWeight: 600, color: C.text }}>Aucun contrat pour le moment.</p>
                    <p style={{ margin: "6px 0 0", fontSize: 13, color: C.muted }}>Le premier contrat apparaîtra ici dès qu’une proposition acceptée sera transformée en contrat.</p>
                  </div>
                ) : rows.length === 0 ? (
                  <p style={{ margin: 0, padding: 24, textAlign: "center", color: C.muted }}>Aucun contrat ne correspond aux filtres.</p>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr>
                          <th style={th}>Contrat</th>
                          <th style={th}>Organisation</th>
                          <th style={th}>État</th>
                          <th style={{ ...th, textAlign: "right" }}>Valeur annuelle</th>
                          <th style={th}>Début</th>
                          <th style={th}>Fin du terme</th>
                          <th style={th}>Renouvellement</th>
                          <th style={th}>À faire</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((c) => {
                          const st = STATUS_STYLE[c.status] ?? { color: C.muted, bg: "#F1F3F5" };
                          const a = c.attention;
                          return (
                            <tr key={c.id}>
                              <td style={td}>
                                <Link href={dossierUrl(c.organization.id)} style={{ color: C.text, fontWeight: 700, textDecoration: "none" }}>
                                  {c.reference}
                                </Link>
                                <div style={{ fontSize: 12, color: C.muted }}>
                                  {c.title}
                                  {c.revisionNumber && c.revisionNumber > 1 ? ` · version ${c.revisionNumber}` : ""}
                                  {c.isPrimary ? " · principal" : ""}
                                </div>
                              </td>
                              <td style={td}>
                                <Link href={`/admin/organizations/${c.organization.id}`} style={{ color: C.text }}>
                                  {c.organization.name}
                                </Link>
                              </td>
                              <td style={td}>
                                <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 4, color: st.color, background: st.bg, whiteSpace: "nowrap" }}>{STATUS_LABELS[c.status] ?? c.status}</span>
                                {c.signedAt && <div style={{ fontSize: 11, color: C.faint, marginTop: 3 }}>signé le {day(c.signedAt)}</div>}
                              </td>
                              <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>
                                {money(c.annualMinor)}
                                {c.proposalId && (
                                  <div>
                                    <Link href={`/admin/commercial/proposals/${c.proposalId}`} style={{ fontSize: 11, color: C.muted, fontWeight: 400 }}>
                                      voir la proposition
                                    </Link>
                                  </div>
                                )}
                              </td>
                              <td style={td}>{day(c.startsAt)}</td>
                              <td style={td}>{c.endsAt ? day(c.endsAt) : "Sans fin"}</td>
                              <td style={td}>{c.renewalMode ? (RENEWAL_LABELS[c.renewalMode] ?? c.renewalMode) : "—"}</td>
                              <td style={td}>
                                {a.reason ? (
                                  <Link href={dossierUrl(c.organization.id)} style={{ fontSize: 12, fontWeight: 700, color: a.level === "ACTION" ? C.red : "#B9770E" }}>
                                    {a.reason}
                                  </Link>
                                ) : (
                                  <span style={{ fontSize: 12, color: C.faint }}>—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section style={box}>
                <h2 style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 700, color: C.text }}>Organisations sans contrat ({data.organizationsWithoutContract.length})</h2>
                <p style={{ margin: "0 0 10px", fontSize: 12, color: C.muted }}>Organisations actives qui utilisent CORO (essai, démo ou usage interne) sans contrat enregistré.</p>
                {data.organizationsWithoutContract.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Toutes les organisations actives ont un contrat.</p>
                ) : (
                  <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))" }}>
                    {data.organizationsWithoutContract.map((o) => (
                      <li key={o.id}>
                        <Link href={dossierUrl(o.id)} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "8px 12px", borderRadius: 6, border: `1px solid ${C.border}`, textDecoration: "none", color: C.text, fontSize: 13 }}>
                          <span style={{ fontWeight: 600 }}>{o.name}</span>
                          <span style={{ color: C.muted, fontSize: 12 }}>{o.relationship ? (RELATIONSHIP_LABELS[o.relationship] ?? o.relationship) : "Relation non définie"}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </main>
    </AppLayout>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "critical" }) {
  return (
    <div style={{ ...box, padding: "12px 14px" }}>
      <div style={{ fontSize: 12, color: C.muted }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: tone === "critical" ? C.red : C.text, marginTop: 4 }}>{value}</div>
      {hint && <div style={{ fontSize: 11, color: C.faint, marginTop: 2 }}>{hint}</div>}
    </div>
  );
}
