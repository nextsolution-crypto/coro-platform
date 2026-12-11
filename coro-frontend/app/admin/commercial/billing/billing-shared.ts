import api from "@/lib/api";

export const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", redHover: "#A93226", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", green: "#1E7A46", greenSoft: "#E8F5EC", amber: "#B9770E", amberSoft: "#FEF5E7", redSoft: "#FDEDEC" };

export const INVOICE_STATUS: Record<string, { label: string; color: string; bg: string }> = {
  DRAFT: { label: "Brouillon", color: C.muted, bg: "#F1F3F5" },
  APPROVED: { label: "Approuvée", color: C.amber, bg: C.amberSoft },
  ISSUED: { label: "Émise · à payer", color: C.amber, bg: C.amberSoft },
  PARTIAL: { label: "Payée en partie", color: C.amber, bg: C.amberSoft },
  PAID: { label: "Payée", color: C.green, bg: C.greenSoft },
  PAST_DUE: { label: "En retard", color: C.red, bg: C.redSoft },
  CANCELLED: { label: "Annulée", color: C.muted, bg: "#F1F3F5" },
};

export const money = (minor: string | number) => (Number(minor) / 100).toLocaleString("fr-CA", { style: "currency", currency: "CAD" });
export const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

export const card: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18, minWidth: 0 };
export const input: React.CSSProperties = { padding: "7px 9px", borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14, color: C.text, background: C.card };
export function button(kind: "primary" | "secondary" | "danger", disabled = false): React.CSSProperties {
  return {
    padding: "7px 14px",
    borderRadius: 4,
    border: kind === "primary" ? "none" : `1px solid ${kind === "danger" ? "#F5B7B1" : C.border}`,
    background: kind === "primary" ? C.red : C.card,
    color: kind === "primary" ? "#FFFFFF" : kind === "danger" ? C.red : C.text,
    fontWeight: 600,
    fontSize: 13,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.6 : 1,
    whiteSpace: "nowrap",
  };
}

/** Ouvre le PDF d'une facture (aperçu si brouillon) dans un nouvel onglet. */
export async function openInvoicePdf(organizationId: string, invoiceId: string) {
  const win = window.open("", "_blank");
  try {
    const { data } = await api.get(`/admin/v1/organizations/${organizationId}/billing/invoices/${invoiceId}/pdf`, { responseType: "blob" });
    const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
    if (win) win.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    win?.close();
    throw error;
  }
}

/** Message lisible pour les codes d'erreur de facturation. */
export function billingError(error: unknown, fallback: string) {
  const code = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  const text = Array.isArray(code) ? code.join(" ") : typeof code === "string" ? code : "";
  const known: Record<string, string> = {
    LEGAL_ISSUER_REQUIRED: "L’émetteur légal CORO n’est pas vérifié : complétez-le dans Émetteur légal avant d’émettre une facture.",
    INVOICE_VERSION_CONFLICT: "La facture a changé entre-temps : la page a été rechargée, réessayez.",
    INVOICE_TRANSITION_INVALID: "Cette action n’est plus possible pour ce statut.",
    PAYMENT_EXCEEDS_BALANCE: "Le paiement dépasse le solde de la facture.",
    PAYABLE_INVOICE_REQUIRED: "Cette facture n’attend pas de paiement.",
    SUBSCRIPTION_BILLING_ACTOR_REQUIRED: "Activez d’abord la facturation automatique.",
  };
  for (const [key, label] of Object.entries(known)) if (text.includes(key)) return label;
  return fallback;
}
