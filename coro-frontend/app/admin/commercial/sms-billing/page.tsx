"use client";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";

type Usage = { segments: number; credits: number; messages: number; estimatedMinor: number | null };
type Overview = {
  settings: { enabled: boolean; creditCostMicros: number | null; markupPercent: number };
  currentPeriod: string;
  previousPeriod: string;
  organizations: {
    organizationId: string;
    name: string;
    internal: boolean;
    current: Usage;
    previous: Usage;
    unbilledOlderSegments: number;
    buildings: { buildingId: string | null; name: string; clientName: string | null; current: Usage; previous: Usage }[];
  }[];
  invoices: { id: string; organizationId: string; organizationName: string | null; status: string; totalMinor: number; periodStart: string; number: string | null }[];
};
type Outcome = { organizationId: string; organizationName: string; period: string; segments: number; amountMinor: number; status: string; detail?: string };

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", redHover: "#A93226", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", green: "#1E7A46", greenSoft: "#E8F5EC", amber: "#B9770E", amberSoft: "#FEF5E7" };
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const monthLabel = (p: string) => `${MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;
const money = (minor: number | null) => (minor === null ? "—" : (minor / 100).toLocaleString("fr-CA", { style: "currency", currency: "CAD" }));
const num = (n: number) => n.toLocaleString("fr-CA", { maximumFractionDigits: 2 });
const OUTCOME: Record<string, { label: string; color: string }> = {
  INVOICE_DRAFTED: { label: "Brouillon de facture créé", color: C.green },
  SKIPPED_INTERNAL: { label: "Organisation interne : non facturée", color: C.muted },
  NO_SUBSCRIPTION: { label: "À régulariser : aucun abonnement actif", color: C.amber },
  NO_TAX_CONFIGURATION: { label: "À régulariser : taxes non configurées", color: C.amber },
  ZERO_AMOUNT: { label: "Montant nul", color: C.muted },
  ERROR: { label: "Erreur", color: C.red },
};
const INVOICE_STATUS: Record<string, string> = { DRAFT: "Brouillon", APPROVED: "Approuvée", ISSUED: "Émise", PARTIAL: "Payée en partie", PAID: "Payée", PAST_DUE: "En retard", CANCELLED: "Annulée" };

const card: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18 };
const th: React.CSSProperties = { textAlign: "left", fontSize: 12, fontWeight: 600, color: C.muted, padding: "8px 10px", borderBottom: `1px solid ${C.border}`, background: C.bg };
const td: React.CSSProperties = { padding: "8px 10px", borderBottom: "1px solid #F1F3F5", fontSize: 14, color: C.text, verticalAlign: "top" };
const input: React.CSSProperties = { padding: "7px 9px", borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14, color: C.text };
const button = (primary: boolean, disabled = false): React.CSSProperties => ({ padding: "8px 14px", borderRadius: 4, border: primary ? "none" : `1px solid ${C.border}`, background: primary ? C.red : C.card, color: primary ? "#FFFFFF" : C.text, fontWeight: 600, fontSize: 14, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.6 : 1 });

export default function SmsBillingPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [cost, setCost] = useState("");
  const [markup, setMarkup] = useState("15");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    try {
      const d: Overview = (await api.get("/admin/v1/commercial/sms-billing")).data;
      setData(d);
      setEnabled(d.settings.enabled);
      setCost(d.settings.creditCostMicros ? (d.settings.creditCostMicros / 1_000_000).toFixed(4) : "");
      setMarkup(String(d.settings.markupPercent));
      setError("");
    } catch {
      setError("Chargement impossible.");
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const costMicros = cost.trim() ? Math.round(Number(cost.replace(",", ".")) * 1_000_000) : null;
  const costValid = costMicros === null || (Number.isFinite(costMicros) && costMicros > 0);
  const canSave = costValid && reason.trim().length > 0 && (!enabled || costMicros !== null) && !busy;

  async function save() {
    setBusy(true);
    try {
      await api.post("/admin/v1/commercial/sms-billing/settings", { enabled, creditCostMicros: costMicros, markupPercent: Number(markup), reason: reason.trim() });
      setMessage("Réglages enregistrés.");
      setReason("");
      await load();
    } catch {
      setMessage("Enregistrement refusé : vérifiez le coût par crédit et la raison.");
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    setBusy(true);
    try {
      const out: Outcome[] = (await api.post("/admin/v1/commercial/sms-billing/run", {})).data;
      setOutcomes(out);
      setMessage(out.length ? "Préparation terminée." : "Aucun SMS non facturé pour les mois terminés.");
      await load();
    } catch {
      setMessage("Préparation impossible : enregistrez d’abord le coût par crédit.");
    } finally {
      setBusy(false);
    }
  }

  const s = data?.settings;
  return (
    <AppLayout>
      <main style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 1400, margin: "0 auto", display: "grid", gap: 16 }}>
          <header>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: C.text }}>Refacturation des SMS</h1>
            <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted, maxWidth: 960 }}>
              L’envoi des SMS n’est jamais limité. Chaque SMS accepté par Brevo est compté par bâtiment. Le 1er de chaque mois à 7 h, CORO prépare un brouillon de facture par organisation pour le mois écoulé, avec une ligne par bâtiment (coût Brevo + majoration) : chaque client peut imputer les frais au budget du bon immeuble. Vous l’approuvez et l’émettez ensuite dans la facturation du client.
            </p>
          </header>
          {error && <p role="alert" style={{ margin: 0, color: C.red }}>{error}</p>}
          {message && <p role="status" style={{ margin: 0, padding: 10, borderRadius: 6, background: C.card, border: `1px solid ${C.border}`, fontSize: 14, color: C.text }}>{message}</p>}

          <section style={card} aria-labelledby="sms-settings">
            <h2 id="sms-settings" style={{ margin: "0 0 4px", fontSize: 17, color: C.text }}>Réglages</h2>
            <p style={{ margin: "0 0 14px", fontSize: 13, color: C.muted }}>
              État : {s?.enabled ? <strong style={{ color: C.green }}>refacturation automatique active</strong> : <strong style={{ color: C.amber }}>inactive (les SMS sont comptés, aucune facture n’est préparée)</strong>}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-end" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: C.text }}>
                <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                Préparer les factures automatiquement
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: 13, color: C.muted }}>
                Coût d’un crédit SMS Brevo ($ CAD)
                <input style={{ ...input, width: 140 }} inputMode="decimal" placeholder="ex. 0,0350" value={cost} onChange={(e) => setCost(e.target.value)} />
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: 13, color: C.muted }}>
                Majoration (%)
                <input style={{ ...input, width: 90 }} inputMode="numeric" value={markup} onChange={(e) => setMarkup(e.target.value.replace(/[^0-9]/g, ""))} />
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: 13, color: C.muted, flex: "1 1 260px" }}>
                Raison du changement (obligatoire)
                <input style={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="ex. Tarif Brevo de décembre" />
              </label>
              <button type="button" style={button(true, !canSave)} disabled={!canSave} onClick={() => void save()}>Enregistrer</button>
            </div>
            {!costValid && <p style={{ margin: "8px 0 0", fontSize: 13, color: C.red }}>Coût invalide.</p>}
            <p style={{ margin: "10px 0 0", fontSize: 12, color: C.muted }}>
              Le coût d’un crédit se lit sur votre dernier achat de crédits Brevo (prix du lot ÷ nombre de crédits). Un SMS vers le Canada peut consommer plus d’un crédit : CORO utilise le nombre de crédits réellement débités par Brevo.
            </p>
          </section>

          <section style={card} aria-labelledby="sms-usage">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
              <h2 id="sms-usage" style={{ margin: 0, fontSize: 17, color: C.text }}>Usage par organisation</h2>
              <button type="button" style={button(false, busy || !s?.creditCostMicros)} disabled={busy || !s?.creditCostMicros} onClick={() => void run()}>
                Préparer maintenant les factures des mois terminés
              </button>
            </div>
            {data && data.organizations.length === 0 && <p style={{ margin: 0, fontSize: 14, color: C.muted }}>Aucun SMS envoyé depuis le début du mois précédent.</p>}
            {data && data.organizations.length > 0 && (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={th}>Organisation</th>
                      <th style={th}>{monthLabel(data.currentPeriod)} (en cours)</th>
                      <th style={th}>{monthLabel(data.previousPeriod)}</th>
                      <th style={th}>Non facturé (plus ancien)</th>
                      <th style={th}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.organizations.map((o) => (
                      <Fragment key={o.organizationId}>
                        <tr>
                          <td style={td}>
                            <strong>{o.name}</strong>
                            {o.internal && <div style={{ fontSize: 12, color: C.muted }}>Interne : jamais facturée</div>}
                            <div>
                              <button
                                type="button"
                                aria-expanded={Boolean(open[o.organizationId])}
                                onClick={() => setOpen((v) => ({ ...v, [o.organizationId]: !v[o.organizationId] }))}
                                style={{ marginTop: 4, padding: 0, border: "none", background: "none", color: C.red, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
                              >
                                {open[o.organizationId] ? "Masquer le détail" : `Détail par bâtiment (${o.buildings.length})`}
                              </button>
                            </div>
                          </td>
                          {[o.current, o.previous].map((u, i) => (
                            <td key={i} style={td}>
                              {num(u.segments)} SMS · {num(u.credits)} crédits
                              <div style={{ fontSize: 12, color: C.muted }}>{o.internal ? "—" : `Estimation : ${money(u.estimatedMinor)} avant taxes`}</div>
                            </td>
                          ))}
                          <td style={td}>{o.unbilledOlderSegments ? `${num(o.unbilledOlderSegments)} SMS` : "—"}</td>
                          <td style={td}>
                            <Link href={`/admin/commercial/billing/${o.organizationId}`} style={{ color: C.red, fontSize: 13, fontWeight: 600 }}>Factures →</Link>
                          </td>
                        </tr>
                        {open[o.organizationId] &&
                          o.buildings.map((b) => (
                            <tr key={`${o.organizationId}-${b.buildingId ?? "none"}`} style={{ background: "#FBFCFD" }}>
                              <td style={{ ...td, paddingLeft: 28 }}>
                                {b.name}
                                {b.clientName && <div style={{ fontSize: 12, color: C.muted }}>{b.clientName}</div>}
                              </td>
                              {[b.current, b.previous].map((u, i) => (
                                <td key={i} style={td}>
                                  {num(u.segments)} SMS · {num(u.credits)} crédits
                                  <div style={{ fontSize: 12, color: C.muted }}>{o.internal ? "—" : money(u.estimatedMinor)}</div>
                                </td>
                              ))}
                              <td style={td}></td>
                              <td style={td}></td>
                            </tr>
                          ))}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {outcomes && outcomes.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <h3 style={{ margin: "0 0 6px", fontSize: 15, color: C.text }}>Résultat de la préparation</h3>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, color: C.text }}>
                  {outcomes.map((o) => (
                    <li key={`${o.organizationId}-${o.period}`}>
                      {o.organizationName}, {monthLabel(o.period)} : {num(o.segments)} SMS, {money(o.amountMinor)} —{" "}
                      <span style={{ color: (OUTCOME[o.status] ?? OUTCOME.ERROR).color, fontWeight: 600 }}>{(OUTCOME[o.status] ?? OUTCOME.ERROR).label}</span>
                    </li>
                  ))}
                </ul>
                <p style={{ margin: "6px 0 0", fontSize: 12, color: C.muted }}>Les SMS « à régulariser » restent comptés et seront facturés à la prochaine préparation, une fois l’abonnement ou les taxes en place.</p>
              </div>
            )}
          </section>

          <section style={card} aria-labelledby="sms-invoices">
            <h2 id="sms-invoices" style={{ margin: "0 0 12px", fontSize: 17, color: C.text }}>Dernières factures de SMS</h2>
            {data && data.invoices.length === 0 && <p style={{ margin: 0, fontSize: 14, color: C.muted }}>Aucune facture de SMS pour l’instant.</p>}
            {data && data.invoices.length > 0 && (
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {["Organisation", "Mois", "Total (taxes incluses)", "Statut", ""].map((h) => <th key={h} style={th}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {data.invoices.map((i) => (
                    <tr key={i.id}>
                      <td style={td}>{i.organizationName ?? "—"}</td>
                      <td style={td}>{monthLabel(i.periodStart.slice(0, 7))}</td>
                      <td style={td}>{money(i.totalMinor)}</td>
                      <td style={td}>{INVOICE_STATUS[i.status] ?? i.status}{i.number ? ` · ${i.number}` : ""}</td>
                      <td style={td}><Link href={`/admin/commercial/billing/${i.organizationId}`} style={{ color: C.red, fontSize: 13, fontWeight: 600 }}>Ouvrir →</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </main>
    </AppLayout>
  );
}
