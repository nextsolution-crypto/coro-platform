"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";

type Revision = {
  revisionNumber: number;
  status: string;
  validUntil?: string | null;
  sentAt?: string | null;
  annualRecurringEquivalentMinor?: string | null;
  oneTimeTotalMinor?: string | null;
  firstYearCommitmentMinor?: string | null;
};
type Proposal = {
  id: string;
  reference: string;
  title: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
  organization?: { name: string } | null;
  prospect?: { displayName: string } | null;
  revisions: Revision[];
};
type LoadState = "LOADING" | "LOADED" | "ERROR" | "UNAUTHORIZED";
type TargetFilter = "ALL" | "PROSPECT" | "ORGANIZATION";
type Group = "IN_PROGRESS" | "SENT" | "ACCEPTED" | "CLOSED";

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD" };
const box: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18, minWidth: 0 };
const inputStyle: React.CSSProperties = { display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, padding: "8px 10px", borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14, fontWeight: 400, color: C.text, background: C.card };
const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 600, color: C.text };

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  INTERNAL_REVIEW: "En revue interne",
  READY: "Prête à envoyer",
  SENT: "Envoyée au client",
  ACCEPTED: "Acceptée",
  REJECTED: "Refusée",
  SUPERSEDED: "Remplacée",
  CANCELLED: "Annulée",
  OPEN: "Ouverte",
};
const STATUS_STYLE: Record<string, { color: string; bg: string }> = {
  DRAFT: { color: "#6C757D", bg: "#F1F3F5" },
  INTERNAL_REVIEW: { color: "#B9770E", bg: "#FEF5E7" },
  READY: { color: "#1D6FB8", bg: "#EAF2FB" },
  SENT: { color: "#1D6FB8", bg: "#EAF2FB" },
  ACCEPTED: { color: "#1E8449", bg: "#EAF7EF" },
  REJECTED: { color: "#C0392B", bg: "#FDEDEC" },
};
const GROUPS: Array<{ key: Group | "ALL"; label: string }> = [
  { key: "IN_PROGRESS", label: "En préparation" },
  { key: "SENT", label: "Envoyées" },
  { key: "ACCEPTED", label: "Acceptées" },
  { key: "CLOSED", label: "Refusées ou annulées" },
  { key: "ALL", label: "Toutes" },
];
const groupOf = (status: string): Group =>
  status === "SENT" ? "SENT" : status === "ACCEPTED" ? "ACCEPTED" : ["REJECTED", "CANCELLED", "SUPERSEDED"].includes(status) ? "CLOSED" : "IN_PROGRESS";
const money = (minor: string | null | undefined) =>
  minor === null || minor === undefined ? "—" : (Number(minor) / 100).toLocaleString("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric" }) : "—");
const daysUntil = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);

export default function ProposalsPage() {
  const [items, setItems] = useState<Proposal[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("LOADING");
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<TargetFilter>("ALL");
  const [group, setGroup] = useState<Group | "ALL">("ALL");

  const load = useCallback(async () => {
    setLoadState("LOADING");
    try {
      const response = await api.get("/admin/v1/commercial/proposals");
      setItems(Array.isArray(response.data) ? response.data : []);
      setLoadState("LOADED");
    } catch (error) {
      const responseStatus = (error as { response?: { status?: number } }).response?.status;
      setLoadState(responseStatus === 401 || responseStatus === 403 ? "UNAUTHORIZED" : "ERROR");
    }
  }, []);

  useEffect(() => {
    // Initial synchronization with the SUPER_ADMIN proposal index.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const statusOf = (p: Proposal) => p.revisions[0]?.status ?? p.status;
  const counts = useMemo(() => {
    const c: Record<Group | "ALL", number> = { IN_PROGRESS: 0, SENT: 0, ACCEPTED: 0, CLOSED: 0, ALL: items.length };
    for (const p of items) c[groupOf(statusOf(p))] += 1;
    return c;
  }, [items]);
  const totals = useMemo(() => {
    const open = items.filter((p) => ["IN_PROGRESS", "SENT"].includes(groupOf(statusOf(p))));
    const sum = (list: Proposal[]) => list.reduce((s, p) => s + Number(p.revisions[0]?.annualRecurringEquivalentMinor ?? 0), 0);
    return { open: sum(open), sent: sum(items.filter((p) => groupOf(statusOf(p)) === "SENT")) };
  }, [items]);
  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase("fr-CA");
    return items.filter((proposal) => {
      const customer = proposal.organization?.name ?? proposal.prospect?.displayName ?? "";
      return (
        (!needle || [proposal.reference, proposal.title, customer].some((value) => value.toLocaleLowerCase("fr-CA").includes(needle))) &&
        (target === "ALL" || (target === "PROSPECT" && Boolean(proposal.prospect)) || (target === "ORGANIZATION" && Boolean(proposal.organization))) &&
        (group === "ALL" || groupOf(statusOf(proposal)) === group)
      );
    });
  }, [items, search, group, target]);

  const th: React.CSSProperties = { textAlign: "left", fontSize: 12, fontWeight: 600, color: C.muted, padding: "8px 10px", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" };
  const td: React.CSSProperties = { fontSize: 13, color: C.text, padding: "10px", borderBottom: "1px solid #F1F3F5", verticalAlign: "top" };

  return (
    <AppLayout>
      <main style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 2200, margin: "0 auto", display: "grid", gap: 16 }}>
          <header style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: C.text }}>Propositions</h1>
              <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted }}>
                Toutes tes offres, leur étape, leur valeur et leur date de validité. Ouvre une proposition pour la compléter, l’envoyer ou enregistrer l’acceptation du client.
              </p>
            </div>
            <Link href="/admin/commercial/journey" style={{ padding: "9px 16px", borderRadius: 4, background: C.red, color: "#FFF", fontSize: 14, fontWeight: 700, textDecoration: "none" }}>
              Préparer une offre
            </Link>
          </header>

          {loadState === "LOADED" && items.length > 0 && (
            <section aria-label="Filtres des propositions" style={{ ...box, display: "grid", gap: 12 }}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
                <div role="group" aria-label="Filtrer par étape" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {GROUPS.map((g) => (
                    <button key={g.key} type="button" aria-pressed={group === g.key} onClick={() => setGroup(g.key)} style={{ padding: "6px 12px", borderRadius: 4, fontSize: 13, fontWeight: 600, cursor: "pointer", border: `1px solid ${group === g.key ? C.red : C.border}`, background: group === g.key ? "#FDEDEC" : C.card, color: group === g.key ? C.red : C.text }}>
                      {g.label} ({counts[g.key]})
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 13, color: C.muted }}>
                  Ouvertes : <strong style={{ color: C.text }}>{money(String(totals.open))} / an</strong> · dont envoyées : <strong style={{ color: C.text }}>{money(String(totals.sent))} / an</strong>
                </div>
              </div>
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)" }}>
                <label style={labelStyle}>
                  Rechercher
                  <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Référence, titre ou client" style={inputStyle} />
                </label>
                <label style={labelStyle}>
                  Client
                  <select value={target} onChange={(event) => setTarget(event.target.value as TargetFilter)} style={inputStyle}>
                    <option value="ALL">Tous</option>
                    <option value="PROSPECT">Prospects</option>
                    <option value="ORGANIZATION">Organisations (clients existants)</option>
                  </select>
                </label>
              </div>
            </section>
          )}

          <section style={{ ...box, padding: 0, overflow: "hidden" }}>
            {loadState === "LOADING" && (
              <p role="status" style={{ margin: 0, padding: 32, textAlign: "center", color: C.muted }}>
                Chargement des propositions…
              </p>
            )}
            {loadState === "ERROR" && <StateMessage title="Impossible de charger les propositions" detail="La liste n’a pas pu être récupérée. Réessayez dans un instant." onRetry={() => void load()} />}
            {loadState === "UNAUTHORIZED" && <StateMessage title="Accès non autorisé" detail="Cette liste est réservée aux Super Administrateurs." onRetry={() => void load()} />}
            {loadState === "LOADED" && items.length === 0 && (
              <div style={{ padding: 32, textAlign: "center" }}>
                <p style={{ margin: 0, fontWeight: 600, color: C.text }}>Aucune proposition enregistrée.</p>
                <p style={{ margin: "6px 0 0", fontSize: 13, color: C.muted }}>Préparez une offre depuis un prospect ou la configuration pour créer un premier brouillon.</p>
              </div>
            )}
            {loadState === "LOADED" && items.length > 0 && filtered.length === 0 && <p style={{ margin: 0, padding: 32, textAlign: "center", color: C.muted }}>Aucune proposition ne correspond aux filtres.</p>}
            {loadState === "LOADED" && filtered.length > 0 && (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={th}>Proposition</th>
                      <th style={th}>Client</th>
                      <th style={th}>Étape</th>
                      <th style={{ ...th, textAlign: "right" }}>Valeur annuelle</th>
                      <th style={{ ...th, textAlign: "right" }}>Frais uniques</th>
                      <th style={{ ...th, textAlign: "right" }}>1re année</th>
                      <th style={th}>Créée</th>
                      <th style={th}>Envoyée</th>
                      <th style={th}>Valide jusqu’au</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((proposal) => {
                      const revision = proposal.revisions[0];
                      const status = statusOf(proposal);
                      const st = STATUS_STYLE[status] ?? { color: C.muted, bg: "#F1F3F5" };
                      const left = revision?.validUntil ? daysUntil(revision.validUntil) : null;
                      const warn = left !== null && ["READY", "SENT"].includes(status) && left <= 14;
                      return (
                        <tr key={proposal.id}>
                          <td style={td}>
                            <Link href={`/admin/commercial/proposals/${proposal.id}`} style={{ color: C.text, fontWeight: 700, textDecoration: "none" }}>
                              {proposal.reference}
                            </Link>
                            <div style={{ fontSize: 12, color: C.muted }}>{proposal.title}</div>
                          </td>
                          <td style={td}>
                            {proposal.organization?.name ?? proposal.prospect?.displayName ?? "—"}
                            <div style={{ fontSize: 11, color: C.faint }}>{proposal.organization ? "Client existant" : "Prospect"}</div>
                          </td>
                          <td style={td}>
                            <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 4, color: st.color, background: st.bg, whiteSpace: "nowrap" }}>{STATUS_LABELS[status] ?? status}</span>
                            {revision && revision.revisionNumber > 1 && <div style={{ fontSize: 11, color: C.faint, marginTop: 3 }}>version {revision.revisionNumber}</div>}
                          </td>
                          <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{money(revision?.annualRecurringEquivalentMinor)}</td>
                          <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{Number(revision?.oneTimeTotalMinor ?? 0) > 0 ? money(revision?.oneTimeTotalMinor) : "—"}</td>
                          <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{money(revision?.firstYearCommitmentMinor)}</td>
                          <td style={td}>{day(proposal.createdAt)}</td>
                          <td style={td}>{day(revision?.sentAt)}</td>
                          <td style={{ ...td, color: warn ? C.red : C.text, fontWeight: warn ? 700 : 400 }}>
                            {day(revision?.validUntil)}
                            {warn && <div style={{ fontSize: 11 }}>{left! < 0 ? "expirée" : `dans ${left} j`}</div>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <p style={{ margin: 0, fontSize: 11, color: C.faint }}>Montants avant taxes, en dollars canadiens. « 1re année » = engagement total de la première année (abonnement et frais uniques).</p>
        </div>
      </main>
    </AppLayout>
  );
}

function StateMessage({ title, detail, onRetry }: { title: string; detail: string; onRetry: () => void }) {
  return (
    <div role="alert" style={{ padding: 32, textAlign: "center" }}>
      <p style={{ margin: 0, fontWeight: 600, color: C.text }}>{title}</p>
      <p style={{ margin: "6px 0 12px", fontSize: 13, color: C.muted }}>{detail}</p>
      <button type="button" onClick={onRetry} style={{ padding: "8px 14px", borderRadius: 4, border: `1px solid ${C.border}`, background: C.card, cursor: "pointer" }}>
        Réessayer
      </button>
    </div>
  );
}
