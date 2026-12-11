"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/auth.store";

type Invoice = {
  id: string;
  number: string | null;
  status: "ISSUED" | "PARTIAL" | "PAID" | "PAST_DUE" | "CANCELLED";
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  dueDate: string | null;
  totalMinor: string;
  paidMinor: string;
  contract: string | null;
  lines: { description: string; subtotalMinor: string }[];
};

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", green: "#1E7A46", greenSoft: "#E8F5EC", amber: "#B9770E", amberSoft: "#FEF5E7", redSoft: "#FDEDEC" };
const STATUS: Record<Invoice["status"], { label: string; color: string; bg: string }> = {
  ISSUED: { label: "À payer", color: C.amber, bg: C.amberSoft },
  PARTIAL: { label: "Payée en partie", color: C.amber, bg: C.amberSoft },
  PAID: { label: "Payée", color: C.green, bg: C.greenSoft },
  PAST_DUE: { label: "En retard", color: C.red, bg: C.redSoft },
  CANCELLED: { label: "Annulée", color: C.muted, bg: "#F1F3F5" },
};
const money = (minor: string | number) => (Number(minor) / 100).toLocaleString("fr-CA", { style: "currency", currency: "CAD" });
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("fr-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "—");
const balance = (i: Invoice) => (i.status === "CANCELLED" ? 0 : Math.max(0, Number(i.totalMinor) - Number(i.paidMinor)));

export default function OrganizationBillingPage() {
  const { user, initAuth } = useAuthStore();
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  const load = useCallback(async () => {
    try {
      setInvoices((await api.get("/organizations/me/invoices")).data);
      setError("");
    } catch {
      setError("Impossible de charger vos factures. Réessayez dans un instant.");
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const openPdf = async (invoice: Invoice) => {
    setOpening(invoice.id);
    const win = window.open("", "_blank");
    try {
      const { data } = await api.get(`/organizations/me/invoices/${invoice.id}/pdf`, { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
      if (win) win.location.href = url;
      else {
        const a = document.createElement("a");
        a.href = url;
        a.download = `facture-${invoice.number ?? invoice.id}.pdf`;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      win?.close();
      setError("Le PDF n’a pas pu être produit. Réessayez dans un instant.");
    } finally {
      setOpening(null);
    }
  };

  const isAdmin = user ? ["ADMIN", "SUPER_ADMIN"].includes(user.role) : true;
  const due = (invoices ?? []).reduce((sum, i) => sum + balance(i), 0);
  const late = (invoices ?? []).filter((i) => i.status === "PAST_DUE");

  return (
    <AppLayout>
      <div style={{ maxWidth: 960 }}>
        <Link href="/settings" style={{ fontSize: 13, color: C.muted, textDecoration: "none" }}>← Paramètres</Link>
        <h2 style={{ margin: "8px 0 4px", fontSize: 24, fontWeight: 600, color: C.text }}>Facturation</h2>
        <p style={{ margin: 0, fontSize: 14, color: C.muted }}>Les factures de CORO pour votre organisation. Chaque nouvelle facture vous est aussi signalée par courriel.</p>

        {!isAdmin && (
          <p role="alert" style={{ marginTop: 20, padding: 14, borderRadius: 6, background: C.amberSoft, color: C.amber, fontSize: 14 }}>Cette page est réservée aux administrateurs de votre organisation.</p>
        )}
        {error && (
          <p role="alert" style={{ marginTop: 20, padding: 14, borderRadius: 6, background: C.redSoft, color: C.red, fontSize: 14 }}>{error}</p>
        )}

        {isAdmin && invoices && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginTop: 20 }}>
              <Stat label="Solde à payer" value={money(due)} tone={due > 0 ? C.text : C.green} />
              <Stat label="Factures en retard" value={String(late.length)} tone={late.length ? C.red : C.text} />
              <Stat label="Factures reçues" value={String(invoices.length)} tone={C.text} />
            </div>

            <div style={{ marginTop: 20, background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, overflow: "hidden" }}>
              {invoices.length === 0 && <p style={{ margin: 0, padding: 28, textAlign: "center", fontSize: 14, color: C.muted }}>Aucune facture pour le moment.</p>}
              {invoices.map((invoice) => {
                const s = STATUS[invoice.status];
                return (
                  <div key={invoice.id} style={{ padding: "14px 18px", borderTop: `1px solid ${C.border}` }}>
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, justifyContent: "space-between" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 15, color: C.text }}>{invoice.number}</strong>
                          <span style={{ fontSize: 12, fontWeight: 600, padding: "2px 8px", borderRadius: 4, color: s.color, background: s.bg }}>{s.label}</span>
                        </div>
                        <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted }}>
                          Émise le {day(invoice.issuedAt)} · échéance {day(invoice.dueDate)} · période du {day(invoice.periodStart)} au {day(invoice.periodEnd)}
                        </p>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{money(invoice.totalMinor)}</div>
                          {balance(invoice) > 0 && balance(invoice) !== Number(invoice.totalMinor) && (
                            <div style={{ fontSize: 12, color: C.muted }}>Solde {money(balance(invoice))}</div>
                          )}
                        </div>
                        <button type="button" onClick={() => setOpen((o) => ({ ...o, [invoice.id]: !o[invoice.id] }))} style={btn(false)} aria-expanded={!!open[invoice.id]}>
                          Détail
                        </button>
                        <button type="button" onClick={() => void openPdf(invoice)} disabled={opening === invoice.id} style={btn(true, opening === invoice.id)}>
                          {opening === invoice.id ? "Préparation…" : "PDF"}
                        </button>
                      </div>
                    </div>
                    {open[invoice.id] && (
                      <table style={{ width: "100%", marginTop: 12, borderCollapse: "collapse", fontSize: 13 }}>
                        <tbody>
                          {invoice.lines.map((line, index) => (
                            <tr key={index}>
                              <td style={{ padding: "6px 0", color: C.text, borderTop: `1px solid #F1F3F5` }}>{line.description}</td>
                              <td style={{ padding: "6px 0", color: C.text, textAlign: "right", whiteSpace: "nowrap", borderTop: `1px solid #F1F3F5` }}>{money(line.subtotalMinor)}</td>
                            </tr>
                          ))}
                          <tr>
                            <td style={{ padding: "6px 0", color: C.muted }}>Total avec taxes</td>
                            <td style={{ padding: "6px 0", textAlign: "right", fontWeight: 700, color: C.text }}>{money(invoice.totalMinor)}</td>
                          </tr>
                        </tbody>
                      </table>
                    )}
                  </div>
                );
              })}
            </div>
            <p style={{ marginTop: 14, fontSize: 13, color: C.muted }}>Une question sur une facture ? Écrivez-nous depuis Paramètres → Nous écrire, en indiquant le numéro de facture.</p>
          </>
        )}
      </div>
    </AppLayout>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 16 }}>
      <div style={{ fontSize: 12, color: C.muted }}>{label}</div>
      <div style={{ marginTop: 4, fontSize: 22, fontWeight: 700, color: tone }}>{value}</div>
    </div>
  );
}

function btn(primary: boolean, disabled = false): React.CSSProperties {
  return {
    padding: "7px 14px",
    borderRadius: 4,
    border: primary ? "none" : `1px solid ${C.border}`,
    background: primary ? C.red : C.card,
    color: primary ? "#FFFFFF" : C.text,
    fontWeight: 600,
    fontSize: 13,
    cursor: disabled ? "wait" : "pointer",
    opacity: disabled ? 0.7 : 1,
  };
}
