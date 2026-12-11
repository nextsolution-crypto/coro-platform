"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import { confirmAction, promptAction } from "@/lib/confirm-dialog";
import { toast } from "@/lib/toast";
import { billingError, button, C, card, day, input, INVOICE_STATUS, money, openInvoicePdf } from "../billing-shared";

type Invoice = {
  id: string;
  number?: string | null;
  status: string;
  kind?: string | null;
  periodStart: string;
  periodEnd: string;
  dueDate?: string | null;
  issuedAt?: string | null;
  totalMinor: string;
  paidMinor: string;
  lockVersion: number;
  deliveredAt?: string | null;
  subscription: { reference: string };
  lines: { id: string; description: string; subtotalMinor: string }[];
  payments: { id: string; amountMinor: string; paidAt: string; evidenceReference: string; status: string }[];
  creditNotes: unknown[];
};
type Tax = { id: string; name: string; status: string; jurisdictionCode: string };

/** Montant saisi (« 1 234,56 ») en cents. */
function toMinor(value: string): string | null {
  const clean = value.replace(/\s| |\$/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [d, c = ""] = clean.split(".");
  return String(Number(d) * 100 + Number(c.padEnd(2, "0")));
}

export default function BillingOperationsPage() {
  const { organizationId } = useParams<{ organizationId: string }>();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [taxes, setTaxes] = useState<Tax[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [payment, setPayment] = useState({ amount: "", date: new Date().toISOString().slice(0, 10), evidence: "" });

  const base = `/admin/v1/organizations/${organizationId}/billing`;
  const load = useCallback(async () => {
    try {
      const [inv, tax] = await Promise.all([api.get(`${base}/invoices`), api.get(`${base}/tax-configurations`)]);
      setInvoices(inv.data);
      setTaxes(tax.data);
      setError("");
    } catch {
      setError("Impossible de charger la facturation.");
    }
  }, [base]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const act = async (key: string, fn: () => Promise<unknown>, success: string, failure: string) => {
    setBusy(key);
    try {
      await fn();
      toast(success);
    } catch (e) {
      toast(billingError(e, failure), "error");
    } finally {
      setBusy(null);
      await load();
    }
  };

  const approveAndIssue = async (invoice: Invoice) => {
    const ok = await confirmAction({
      title: "Approuver et émettre",
      message: `${money(invoice.totalMinor)} taxes comprises. La facture reçoit son numéro, est déposée dans l’espace de l’organisation et ses administrateurs sont avisés par courriel.`,
      confirmLabel: "Approuver et émettre",
    });
    if (!ok) return;
    await act(invoice.id, () => api.post(`${base}/invoices/${invoice.id}/approve-and-issue`, { lockVersion: invoice.lockVersion, reason: "Facture vérifiée, approuvée et émise par le fondateur." }), "Facture émise et déposée.", "La facture n’a pas pu être émise.");
  };

  const withReason = async (invoice: Invoice, action: "past-due" | "cancel") => {
    const reason = await promptAction({
      title: action === "cancel" ? "Annuler la facture" : "Marquer en retard",
      message: action === "cancel" ? "La facture annulée reste visible par l’organisation, marquée « Annulée ». Les crédits de recommandation appliqués redeviennent disponibles." : "Aucune suspension de service n’est faite.",
      label: "Raison (gardée au journal)",
      required: true,
      danger: action === "cancel",
      confirmLabel: action === "cancel" ? "Annuler la facture" : "Marquer en retard",
    });
    if (!reason) return;
    await act(invoice.id, () => api.post(`${base}/invoices/${invoice.id}/${action}`, { lockVersion: invoice.lockVersion, reason }), "Facture mise à jour.", "Opération refusée.");
  };

  const recordPayment = async (invoice: Invoice) => {
    const amountMinor = toMinor(payment.amount);
    if (!amountMinor || amountMinor === "0") return toast("Montant invalide.", "error");
    if (!payment.evidence.trim()) return toast("Indiquez une référence (numéro de virement, de chèque…).", "error");
    await act(
      invoice.id,
      () =>
        api.post(`${base}/invoices/${invoice.id}/payments`, {
          amountMinor,
          paidAt: new Date(`${payment.date}T12:00:00`).toISOString(),
          evidenceReference: payment.evidence.trim(),
          reason: "Paiement reçu, enregistré par le fondateur.",
          idempotencyKey: crypto.randomUUID(),
        }),
      "Paiement enregistré.",
      "Paiement refusé.",
    );
    setPaying(null);
  };

  const quebecTax = async () => {
    await act("tax", () => api.post(`${base}/tax-configurations/quebec`, { reason: "TPS 5 % et TVQ 9,975 % (Québec) appliquées par le fondateur." }), "Taxes appliquées.", "Taxes non appliquées.");
  };

  const redeliver = async (invoice: Invoice) => {
    await act(invoice.id, () => api.post(`${base}/invoices/${invoice.id}/deliver`, {}), "Avis renvoyé.", "Avis non renvoyé.");
  };

  const pdf = async (invoice: Invoice) => {
    try {
      await openInvoicePdf(organizationId, invoice.id);
    } catch {
      toast("Le PDF n’a pas pu être produit.", "error");
    }
  };

  const approvedTax = taxes.find((t) => t.status === "APPROVED");
  const balance = (i: Invoice) => Math.max(0, Number(i.totalMinor) - Number(i.paidMinor));

  return (
    <AppLayout>
      <div style={{ maxWidth: 1040 }}>
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
          <Link href="/admin/commercial/billing" style={{ fontSize: 13, color: C.red }}>← Facturation</Link>
          <Link href={`/admin/organizations/${organizationId}?tab=commercial`} style={{ fontSize: 13, color: C.muted }}>Fiche organisation</Link>
        </div>
        <h1 style={{ margin: "8px 0 4px", fontSize: 24, fontWeight: 600, color: C.text }}>Factures et paiements</h1>
        <p style={{ margin: 0, fontSize: 14, color: C.muted }}>$ CA · paiements enregistrés avec leur preuve · aucun recouvrement ni suspension automatique.</p>
        {error && <p role="alert" style={{ marginTop: 14, padding: 12, borderRadius: 6, background: C.redSoft, color: C.red, fontSize: 14 }}>{error}</p>}

        <section style={{ ...card, marginTop: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <div>
            <strong style={{ fontSize: 14, color: C.text }}>Taxes</strong>
            <p style={{ margin: "2px 0 0", fontSize: 13, color: approvedTax ? C.green : C.amber }}>{approvedTax ? approvedTax.name : "Aucune taxe approuvée : aucun brouillon ne peut être préparé."}</p>
          </div>
          {!approvedTax && (
            <button type="button" disabled={busy !== null} onClick={() => void quebecTax()} style={button("primary", busy !== null)}>Appliquer TPS + TVQ (Québec)</button>
          )}
        </section>

        <section style={{ display: "grid", gap: 12, marginTop: 14 }}>
          {invoices.map((invoice) => {
            const s = INVOICE_STATUS[invoice.status] ?? { label: invoice.status, color: C.text, bg: "#F1F3F5" };
            const payable = ["ISSUED", "PARTIAL", "PAST_DUE"].includes(invoice.status);
            return (
              <article key={invoice.id} style={card}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 15, color: C.text }}>{invoice.number ?? "Brouillon"}</strong>
                      <span style={{ fontSize: 12, fontWeight: 600, padding: "2px 8px", borderRadius: 4, color: s.color, background: s.bg }}>{s.label}</span>
                    </div>
                    <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted }}>
                      {invoice.subscription.reference} · {day(invoice.periodStart)} → {day(invoice.periodEnd)}
                      {invoice.issuedAt ? ` · émise le ${day(invoice.issuedAt)} · échéance ${day(invoice.dueDate)}` : ""}
                      {invoice.issuedAt ? (invoice.deliveredAt ? " · organisation avisée" : " · avis non envoyé") : ""}
                    </p>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 16, fontWeight: 700, color: C.text }}>{money(invoice.totalMinor)}</div>
                    {payable && <div style={{ fontSize: 12, color: C.muted }}>Solde {money(balance(invoice))}</div>}
                  </div>
                </div>
                <ul style={{ margin: "10px 0 0", paddingLeft: 18, fontSize: 13, color: C.text }}>
                  {invoice.lines.map((l) => (
                    <li key={l.id}>{l.description} — {money(l.subtotalMinor)}</li>
                  ))}
                </ul>
                {invoice.payments.filter((p) => p.status === "RECORDED").length > 0 && (
                  <p style={{ margin: "8px 0 0", fontSize: 13, color: C.green }}>
                    Paiements : {invoice.payments.filter((p) => p.status === "RECORDED").map((p) => `${money(p.amountMinor)} le ${day(p.paidAt)} (${p.evidenceReference})`).join(" · ")}
                  </p>
                )}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                  <button type="button" onClick={() => void pdf(invoice)} style={button("secondary")}>{invoice.issuedAt ? "PDF" : "Aperçu PDF"}</button>
                  {["DRAFT", "APPROVED"].includes(invoice.status) && (
                    <button type="button" disabled={busy !== null} onClick={() => void approveAndIssue(invoice)} style={button("primary", busy !== null)}>Approuver et émettre</button>
                  )}
                  {payable && (
                    <button type="button" disabled={busy !== null} onClick={() => { setPaying(paying === invoice.id ? null : invoice.id); setPayment({ amount: (balance(invoice) / 100).toFixed(2).replace(".", ","), date: new Date().toISOString().slice(0, 10), evidence: "" }); }} style={button("primary", busy !== null)}>
                      Enregistrer un paiement
                    </button>
                  )}
                  {invoice.issuedAt && payable && (
                    <button type="button" disabled={busy !== null} onClick={() => void redeliver(invoice)} style={button("secondary", busy !== null)}>Renvoyer l’avis</button>
                  )}
                  {["ISSUED", "PARTIAL"].includes(invoice.status) && (
                    <button type="button" disabled={busy !== null} onClick={() => void withReason(invoice, "past-due")} style={button("secondary", busy !== null)}>Marquer en retard</button>
                  )}
                  {["DRAFT", "APPROVED", "ISSUED"].includes(invoice.status) && (
                    <button type="button" disabled={busy !== null} onClick={() => void withReason(invoice, "cancel")} style={button("danger", busy !== null)}>Annuler</button>
                  )}
                </div>
                {paying === invoice.id && (
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginTop: 12, padding: 12, background: C.bg, borderRadius: 6 }}>
                    <label style={{ fontSize: 12, color: C.muted }}>Montant reçu ($)<br /><input value={payment.amount} onChange={(e) => setPayment({ ...payment, amount: e.target.value })} style={{ ...input, width: 130 }} inputMode="decimal" /></label>
                    <label style={{ fontSize: 12, color: C.muted }}>Date<br /><input type="date" value={payment.date} onChange={(e) => setPayment({ ...payment, date: e.target.value })} style={input} /></label>
                    <label style={{ fontSize: 12, color: C.muted, flex: 1, minWidth: 200 }}>Référence (virement, chèque…)<br /><input value={payment.evidence} onChange={(e) => setPayment({ ...payment, evidence: e.target.value })} style={{ ...input, width: "100%" }} maxLength={500} /></label>
                    <button type="button" disabled={busy !== null} onClick={() => void recordPayment(invoice)} style={button("primary", busy !== null)}>Enregistrer</button>
                  </div>
                )}
              </article>
            );
          })}
          {!invoices.length && !error && <div style={{ ...card, textAlign: "center", color: C.muted, fontSize: 14 }}>Aucune facture pour cette organisation.</div>}
        </section>
      </div>
    </AppLayout>
  );
}
