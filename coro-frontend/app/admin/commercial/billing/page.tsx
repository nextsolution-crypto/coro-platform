"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import { confirmAction } from "@/lib/confirm-dialog";
import { toast } from "@/lib/toast";
import { billingError, button, C, card, day, input, INVOICE_STATUS, money, openInvoicePdf } from "./billing-shared";

type Draft = {
  id: string;
  organizationId: string;
  organizationName: string;
  status: "DRAFT" | "APPROVED";
  kind: string | null;
  lockVersion: number;
  subscription: string | null;
  periodStart: string;
  periodEnd: string;
  subtotalMinor: string;
  totalMinor: string;
  lines: { description: string; subtotalMinor: string }[];
};
type Recent = {
  id: string;
  organizationId: string;
  organizationName: string;
  number: string | null;
  status: string;
  issuedAt: string;
  dueDate: string | null;
  totalMinor: string;
  paidMinor: string;
  deliveredAt: string | null;
  deliveryRecipients: { sent?: string[]; failed?: string[] } | null;
};
type Overview = {
  settings: { subscriptionBillingEnabled: boolean; subscriptionBillingEnabledAt: string | null; invoicePaymentInstructions: string };
  issuer: { ready: boolean; legalName?: string; federalTaxNumber?: string | null; provincialTaxNumber?: string | null; versionNumber?: number };
  organizationsWithoutTax: { organizationId: string; organizationName: string }[];
  drafts: Draft[];
  recent: Recent[];
};
type Outcome = { organizationName: string; subscriptionReference: string; period: string; status: string; totalMinor?: string; detail?: string };

const KIND: Record<string, string> = { SUBSCRIPTION: "Abonnement", SMS_USAGE: "SMS", MANUAL: "Manuelle" };
const OUTCOME: Record<string, { label: string; color: string }> = {
  INVOICE_DRAFTED: { label: "Brouillon préparé", color: C.green },
  ALREADY_INVOICED: { label: "Déjà facturée", color: C.muted },
  NO_TAX_CONFIGURATION: { label: "Taxes à configurer", color: C.amber },
  NOTHING_TO_BILL: { label: "Rien à facturer", color: C.muted },
  ERROR: { label: "Erreur", color: C.red },
};
const APPROVE_REASON = "Facture vérifiée, approuvée et émise par le fondateur.";

export default function BillingOverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [instructions, setInstructions] = useState("");
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);

  const load = useCallback(async () => {
    try {
      const d: Overview = (await api.get("/admin/v1/billing")).data;
      setData(d);
      setInstructions(d.settings.invoicePaymentInstructions ?? "");
      setError("");
    } catch {
      setError("Impossible de charger la facturation.");
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const saveSettings = async (enabled: boolean) => {
    if (enabled && !data?.settings.subscriptionBillingEnabled) {
      const ok = await confirmAction({
        title: "Activer la facturation automatique",
        message:
          "Chaque jour, CORO préparera un brouillon de facture pour chaque période d’abonnement commencée (la période en cours comprise). Aucune facture ne part sans votre approbation.",
        confirmLabel: "Activer",
      });
      if (!ok) return;
    }
    setBusy("settings");
    try {
      await api.put("/admin/v1/billing/settings", {
        subscriptionBillingEnabled: enabled,
        invoicePaymentInstructions: instructions,
        reason: enabled ? "Réglages de la facturation automatique des abonnements." : "Facturation automatique des abonnements désactivée.",
      });
      toast("Réglages enregistrés.");
      await load();
    } catch {
      toast("Réglages non enregistrés.", "error");
    } finally {
      setBusy(null);
    }
  };

  const run = async () => {
    setBusy("run");
    try {
      const out: Outcome[] = (await api.post("/admin/v1/billing/run", {})).data;
      setOutcomes(out);
      await load();
    } catch (e) {
      toast(billingError(e, "La préparation des brouillons a échoué."), "error");
    } finally {
      setBusy(null);
    }
  };

  const quebecTax = async (organizationId: string, name: string) => {
    const ok = await confirmAction({
      title: "Taxes du Québec",
      message: `Appliquer la TPS (5 %) et la TVQ (9,975 %) aux factures de ${name} ?`,
      confirmLabel: "Appliquer",
    });
    if (!ok) return;
    setBusy(`tax-${organizationId}`);
    try {
      await api.post(`/admin/v1/organizations/${organizationId}/billing/tax-configurations/quebec`, { reason: "TPS 5 % et TVQ 9,975 % (Québec) appliquées par le fondateur." });
      toast("Taxes appliquées.");
      await load();
    } catch {
      toast("Taxes non appliquées.", "error");
    } finally {
      setBusy(null);
    }
  };

  const issue = async (draft: Draft) => {
    const result = await api.post(`/admin/v1/organizations/${draft.organizationId}/billing/invoices/${draft.id}/approve-and-issue`, {
      lockVersion: draft.lockVersion,
      reason: APPROVE_REASON,
    });
    return result.data as { delivery?: { recipients?: string[] } };
  };

  const issueOne = async (draft: Draft) => {
    const ok = await confirmAction({
      title: "Approuver et émettre",
      message: `${draft.organizationName} — ${money(draft.totalMinor)} taxes comprises. La facture reçoit son numéro, est déposée dans l’espace de l’organisation et ses administrateurs sont avisés par courriel.`,
      confirmLabel: "Approuver et émettre",
    });
    if (!ok) return;
    setBusy(draft.id);
    try {
      const out = await issue(draft);
      const n = out.delivery?.recipients?.length ?? 0;
      toast(n ? `Facture émise, avis envoyé à ${n} destinataire(s).` : "Facture émise et déposée.");
    } catch (e) {
      toast(billingError(e, "La facture n’a pas pu être émise."), "error");
    } finally {
      setBusy(null);
      await load();
    }
  };

  const issueAll = async () => {
    if (!data?.drafts.length) return;
    const total = data.drafts.reduce((s, d) => s + Number(d.totalMinor), 0);
    const ok = await confirmAction({
      title: "Tout approuver et émettre",
      message: `${data.drafts.length} facture(s), ${money(total)} au total. Chacune est numérotée, déposée dans l’espace de son organisation et signalée par courriel.`,
      confirmLabel: "Tout émettre",
    });
    if (!ok) return;
    setBusy("all");
    let issued = 0;
    const failed: string[] = [];
    for (const draft of data.drafts) {
      try {
        await issue(draft);
        issued++;
      } catch (e) {
        failed.push(`${draft.organizationName} : ${billingError(e, "erreur")}`);
      }
    }
    setBusy(null);
    toast(failed.length ? `${issued} émise(s), ${failed.length} en échec.` : `${issued} facture(s) émise(s).`, failed.length ? "error" : "success");
    if (failed.length) setError(failed.join(" · "));
    await load();
  };

  const redeliver = async (invoice: Recent) => {
    setBusy(`deliver-${invoice.id}`);
    try {
      await api.post(`/admin/v1/organizations/${invoice.organizationId}/billing/invoices/${invoice.id}/deliver`, {});
      toast("Avis renvoyé.");
      await load();
    } catch {
      toast("Avis non renvoyé.", "error");
    } finally {
      setBusy(null);
    }
  };

  const pdf = async (organizationId: string, id: string) => {
    try {
      await openInvoicePdf(organizationId, id);
    } catch {
      toast("Le PDF n’a pas pu être produit.", "error");
    }
  };

  const draftsTotal = (data?.drafts ?? []).reduce((s, d) => s + Number(d.totalMinor), 0);

  return (
    <AppLayout>
      <div style={{ maxWidth: 1120 }}>
        <p style={{ margin: 0, fontSize: 12, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", color: C.red }}>Commercial</p>
        <h1 style={{ margin: "6px 0 4px", fontSize: 26, fontWeight: 600, color: C.text }}>Facturation</h1>
        <p style={{ margin: 0, fontSize: 14, color: C.muted }}>
          CORO prépare les brouillons, vous approuvez. À l’émission, la facture reçoit son numéro, son PDF bilingue est déposé dans l’espace de l’organisation et ses administrateurs sont avisés.
        </p>
        {error && <p role="alert" style={{ marginTop: 16, padding: 12, borderRadius: 6, background: C.redSoft, color: C.red, fontSize: 14 }}>{error}</p>}

        {data && (
          <>
            {!data.issuer.ready && (
              <div style={{ ...card, marginTop: 18, borderColor: "#F5B7B1", background: C.redSoft }}>
                <strong style={{ color: C.red }}>Émetteur légal à vérifier</strong>
                <p style={{ margin: "6px 0 0", fontSize: 14, color: C.text }}>
                  Aucune facture ne peut être émise tant que la fiche de CORO (raison sociale, adresse, numéros de TPS et de TVQ) n’est pas vérifiée.{" "}
                  <Link href="/admin/commercial/legal-issuer" style={{ color: C.red, fontWeight: 600 }}>Compléter l’émetteur légal →</Link>
                </p>
              </div>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 14, marginTop: 18 }}>
              <section style={card}>
                <h2 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: C.text }}>Facturation automatique des abonnements</h2>
                <p style={{ margin: 0, fontSize: 14, color: data.settings.subscriptionBillingEnabled ? C.green : C.muted, fontWeight: 600 }}>
                  {data.settings.subscriptionBillingEnabled ? `Active depuis le ${day(data.settings.subscriptionBillingEnabledAt)}` : "Désactivée"}
                </p>
                <p style={{ margin: "6px 0 12px", fontSize: 13, color: C.muted }}>Un brouillon par période (mois, trimestre ou année selon le contrat), préparé chaque matin. Les factures dont l’échéance est passée sont marquées en retard, sans suspension.</p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" disabled={busy !== null} onClick={() => void saveSettings(!data.settings.subscriptionBillingEnabled)} style={button(data.settings.subscriptionBillingEnabled ? "secondary" : "primary", busy !== null)}>
                    {data.settings.subscriptionBillingEnabled ? "Désactiver" : "Activer"}
                  </button>
                  <button type="button" disabled={busy !== null || !data.settings.subscriptionBillingEnabled} onClick={() => void run()} style={button("secondary", busy !== null || !data.settings.subscriptionBillingEnabled)}>
                    {busy === "run" ? "Préparation…" : "Préparer les brouillons maintenant"}
                  </button>
                </div>
              </section>

              <section style={card}>
                <h2 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: C.text }}>Modalités de paiement</h2>
                <p style={{ margin: "0 0 8px", fontSize: 13, color: C.muted }}>Imprimées au bas de chaque nouvelle facture (virement, dépôt direct, chèque…).</p>
                <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={3} maxLength={1000} style={{ ...input, width: "100%", resize: "vertical" }} placeholder="Ex. : Virement bancaire — institution 815, transit 12345, compte 1234567. Indiquez le numéro de facture." />
                <button type="button" disabled={busy !== null} onClick={() => void saveSettings(data.settings.subscriptionBillingEnabled)} style={{ ...button("secondary", busy !== null), marginTop: 8 }}>Enregistrer</button>
              </section>

              <section style={card}>
                <h2 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: C.text }}>Émetteur</h2>
                {data.issuer.ready ? (
                  <>
                    <p style={{ margin: 0, fontSize: 14, color: C.text, fontWeight: 600 }}>{data.issuer.legalName}</p>
                    <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted }}>TPS {data.issuer.federalTaxNumber || "—"} · TVQ {data.issuer.provincialTaxNumber || "—"}</p>
                    <p style={{ margin: "4px 0 0", fontSize: 12, color: C.faint }}>Version vérifiée {data.issuer.versionNumber}</p>
                  </>
                ) : (
                  <p style={{ margin: 0, fontSize: 14, color: C.red }}>Non vérifié</p>
                )}
                <Link href="/admin/commercial/legal-issuer" style={{ display: "inline-block", marginTop: 8, fontSize: 13, color: C.red }}>Émetteur légal →</Link>
                <br />
                <Link href="/admin/commercial/quickbooks" style={{ display: "inline-block", marginTop: 6, fontSize: 13, color: C.red }}>Comptabilité QuickBooks →</Link>
              </section>
            </div>

            {data.organizationsWithoutTax.length > 0 && (
              <section style={{ ...card, marginTop: 14, borderColor: "#F8C471", background: C.amberSoft }}>
                <h2 style={{ margin: "0 0 6px", fontSize: 15, fontWeight: 700, color: C.amber }}>Taxes à configurer</h2>
                <p style={{ margin: "0 0 10px", fontSize: 13, color: C.text }}>Ces organisations ont un abonnement actif, mais aucune taxe approuvée : leurs brouillons ne peuvent pas être préparés.</p>
                {data.organizationsWithoutTax.map((o) => (
                  <div key={o.organizationId} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "6px 0", borderTop: "1px solid #F8C471" }}>
                    <span style={{ fontSize: 14, color: C.text }}>{o.organizationName}</span>
                    <button type="button" disabled={busy !== null} onClick={() => void quebecTax(o.organizationId, o.organizationName)} style={button("secondary", busy !== null)}>Appliquer TPS + TVQ (Québec)</button>
                  </div>
                ))}
              </section>
            )}

            {outcomes && (
              <section style={{ ...card, marginTop: 14 }}>
                <h2 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: C.text }}>Résultat de la préparation</h2>
                {outcomes.length === 0 && <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Aucun abonnement actif à facturer.</p>}
                {outcomes.map((o, i) => (
                  <p key={i} style={{ margin: "4px 0", fontSize: 13, color: C.text }}>
                    <strong>{o.organizationName}</strong> · {o.subscriptionReference} · {o.period} —{" "}
                    <span style={{ color: OUTCOME[o.status]?.color ?? C.text, fontWeight: 600 }}>{OUTCOME[o.status]?.label ?? o.status}</span>
                    {o.totalMinor ? ` (${money(o.totalMinor)})` : ""}
                    {o.detail ? ` — ${o.detail}` : ""}
                  </p>
                ))}
              </section>
            )}

            <section style={{ ...card, marginTop: 14 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: C.text }}>
                  À approuver {data.drafts.length > 0 && <span style={{ color: C.muted, fontWeight: 500 }}>· {data.drafts.length} · {money(draftsTotal)}</span>}
                </h2>
                {data.drafts.length > 1 && (
                  <button type="button" disabled={busy !== null || !data.issuer.ready} onClick={() => void issueAll()} style={button("primary", busy !== null || !data.issuer.ready)}>
                    {busy === "all" ? "Émission…" : "Tout approuver et émettre"}
                  </button>
                )}
              </div>
              {data.drafts.length === 0 && <p style={{ margin: "10px 0 0", fontSize: 13, color: C.muted }}>Aucun brouillon en attente.</p>}
              {data.drafts.map((d) => (
                <div key={d.id} style={{ borderTop: `1px solid ${C.border}`, marginTop: 10, paddingTop: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 14, color: C.text }}>{d.organizationName}</strong>
                      <span style={{ marginLeft: 8, fontSize: 12, color: C.muted }}>{KIND[d.kind ?? ""] ?? "Facture"}{d.subscription ? ` · ${d.subscription}` : ""} · {day(d.periodStart)} → {day(d.periodEnd)}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <strong style={{ fontSize: 14, color: C.text }}>{money(d.totalMinor)}</strong>
                      <button type="button" onClick={() => setOpen((o) => ({ ...o, [d.id]: !o[d.id] }))} style={button("secondary")} aria-expanded={!!open[d.id]}>Lignes</button>
                      <button type="button" onClick={() => void pdf(d.organizationId, d.id)} style={button("secondary")}>Aperçu PDF</button>
                      <Link href={`/admin/commercial/billing/${d.organizationId}`} style={{ ...button("secondary"), textDecoration: "none" }}>Organisation</Link>
                      <button type="button" disabled={busy !== null || !data.issuer.ready} onClick={() => void issueOne(d)} style={button("primary", busy !== null || !data.issuer.ready)}>
                        {busy === d.id ? "Émission…" : "Approuver et émettre"}
                      </button>
                    </div>
                  </div>
                  {open[d.id] && (
                    <table style={{ width: "100%", marginTop: 8, borderCollapse: "collapse", fontSize: 13 }}>
                      <tbody>
                        {d.lines.map((l, i) => (
                          <tr key={i}>
                            <td style={{ padding: "4px 0", color: C.text }}>{l.description}</td>
                            <td style={{ padding: "4px 0", color: C.text, textAlign: "right", whiteSpace: "nowrap" }}>{money(l.subtotalMinor)}</td>
                          </tr>
                        ))}
                        <tr>
                          <td style={{ padding: "4px 0", color: C.muted }}>Sous-total avant taxes</td>
                          <td style={{ padding: "4px 0", textAlign: "right", color: C.muted }}>{money(d.subtotalMinor)}</td>
                        </tr>
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </section>

            <section style={{ ...card, marginTop: 14 }}>
              <h2 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: C.text }}>Factures émises récentes</h2>
              {data.recent.length === 0 && <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Aucune facture émise.</p>}
              <div style={{ overflowX: "auto" }}>
                {data.recent.length > 0 && (
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr>
                        {["Numéro", "Organisation", "Émise", "Échéance", "Total", "Payé", "Statut", "Avis", ""].map((h) => (
                          <th key={h} style={{ textAlign: "left", padding: "6px 8px", color: C.muted, fontWeight: 600, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent.map((r) => {
                        const s = INVOICE_STATUS[r.status] ?? { label: r.status, color: C.text, bg: "#F1F3F5" };
                        const failed = r.deliveryRecipients?.failed?.length ?? 0;
                        const sent = r.deliveryRecipients?.sent?.length ?? 0;
                        return (
                          <tr key={r.id}>
                            <td style={{ padding: "6px 8px", fontWeight: 600, color: C.text, whiteSpace: "nowrap" }}>{r.number}</td>
                            <td style={{ padding: "6px 8px" }}><Link href={`/admin/commercial/billing/${r.organizationId}`} style={{ color: C.text }}>{r.organizationName}</Link></td>
                            <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>{day(r.issuedAt)}</td>
                            <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>{day(r.dueDate)}</td>
                            <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>{money(r.totalMinor)}</td>
                            <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>{money(r.paidMinor)}</td>
                            <td style={{ padding: "6px 8px" }}><span style={{ fontSize: 12, fontWeight: 600, padding: "2px 8px", borderRadius: 4, color: s.color, background: s.bg, whiteSpace: "nowrap" }}>{s.label}</span></td>
                            <td style={{ padding: "6px 8px", fontSize: 12, color: failed ? C.red : sent ? C.green : C.muted, whiteSpace: "nowrap" }}>
                              {failed ? `${failed} en échec` : sent ? `${sent} avisé(s)` : r.deliveredAt ? "Aucun destinataire" : "—"}
                            </td>
                            <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>
                              <button type="button" onClick={() => void pdf(r.organizationId, r.id)} style={button("secondary")}>PDF</button>{" "}
                              {(failed > 0 || (r.deliveredAt && !sent)) && (
                                <button type="button" disabled={busy !== null} onClick={() => void redeliver(r)} style={button("secondary", busy !== null)}>Renvoyer l’avis</button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </AppLayout>
  );
}
