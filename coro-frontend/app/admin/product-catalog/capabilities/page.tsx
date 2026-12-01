"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";

type Policy = { scope: string; status: string };
type Capability = {
  code: string;
  nameFr: string;
  nameEn: string;
  descriptionFr: string;
  descriptionEn: string;
  lifecycle: string;
  isAvailable: boolean;
  displayOrder: number;
  scopePolicies: Policy[];
};

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", green: "#1E7A46", greenSoft: "#E8F5EC", amber: "#B9770E", amberSoft: "#FEF5E7" };
const SCOPE_LABELS: Record<string, string> = { ORGANIZATION: "Organisation", CLIENT: "Client", SITE: "Bâtiment" };
const LIFECYCLE_LABELS: Record<string, string> = { CURRENT: "Actuelle", FUTURE: "À venir", RETIRED: "Retirée" };
/** Périmètre validé le 1er déc. 2026 (docs/CORO_PERIMETRE_MODULES.md). */
const ROLE: Record<string, "SOCLE" | "OPTION" | "FUTURE"> = {
  COMPLIANCE_OPERATIONS: "SOCLE",
  PERFORMANCE: "SOCLE",
  INCIDENT: "SOCLE",
  KNOWLEDGE: "SOCLE",
  AI: "SOCLE",
  INCIDENT_REPORTS: "SOCLE",
  OPERATIONAL_LOG: "SOCLE",
  OPERATIONAL_SHIFTS: "SOCLE",
  OPERATIONAL_DIRECTIVES: "SOCLE",
  OPERATIONAL_FOLLOWUPS: "SOCLE",
  SECURITY_WORKSTATION: "SOCLE",
  SENTINELLE: "OPTION",
  SENTINELLE_POPULATION: "OPTION",
  DISPLAY: "OPTION",
  NETWORK: "OPTION",
  CAMPUS: "FUTURE",
};
const ROLE_STYLE = {
  SOCLE: { label: "Socle (inclus)", color: C.green, bg: C.greenSoft },
  OPTION: { label: "Option vendue à part", color: C.red, bg: "#FDEDEC" },
  FUTURE: { label: "Pas encore vendue", color: C.muted, bg: "#F1F3F5" },
};

export default function CapabilitiesPage() {
  const [items, setItems] = useState<Capability[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const load = useCallback(
    () =>
      api
        .get("/admin/v1/commercial/capabilities")
        .then((r) => setItems(r.data))
        .catch(() => setError("Chargement impossible.")),
    [],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function update(item: Capability) {
    const reason =
      item.lifecycle === "RETIRED" || !item.isAvailable
        ? window.prompt("Raison obligatoire : retirer ou rendre indisponible une fonction touche les offres et les droits d’accès.") || ""
        : "";
    if ((item.lifecycle === "RETIRED" || !item.isAvailable) && !reason) return;
    try {
      await api.patch(`/admin/v1/commercial/capabilities/${item.code}`, {
        nameFr: item.nameFr,
        nameEn: item.nameEn,
        descriptionFr: item.descriptionFr,
        descriptionEn: item.descriptionEn,
        lifecycle: item.lifecycle,
        isAvailable: item.isAvailable,
        displayOrder: item.displayOrder,
        reason,
      });
      setMessage(`${item.nameFr} enregistrée.`);
      void load();
    } catch {
      setMessage(`${item.nameFr} : l’enregistrement a échoué.`);
    }
  }
  const change = (index: number, patch: Partial<Capability>) => setItems((v) => v.map((x, i) => (i === index ? { ...x, ...patch } : x)));

  return (
    <AppLayout>
      <main style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 1600, margin: "0 auto", display: "grid", gap: 14 }}>
          <header>
            <Link href="/admin/product-catalog" style={{ fontSize: 13, color: C.muted }}>
              ← Catalogue et tarifs
            </Link>
            <h1 style={{ margin: "6px 0 0", fontSize: 26, fontWeight: 700, color: C.text }}>Fonctions du catalogue</h1>
            <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted, maxWidth: 960 }}>
              La liste des fonctions que CORO peut vendre, leur disponibilité et les niveaux où elles s’accordent (organisation, client, bâtiment). Catalogue plateforme uniquement — aucune ligne ne constitue un entitlement organisationnel : les accès réels se gèrent dans « Fonctions actives par client ».
            </p>
          </header>
          {error && <p role="alert" style={{ margin: 0, color: C.red }}>{error}</p>}
          {message && <p role="status" style={{ margin: 0, padding: 10, borderRadius: 6, background: C.card, border: `1px solid ${C.border}`, fontSize: 14 }}>{message}</p>}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  {["Fonction", "Place dans l’offre", "Niveaux autorisés", "Statut", "Disponible", ""].map((h) => (
                    <th key={h} style={{ textAlign: "left", fontSize: 12, fontWeight: 600, color: C.muted, padding: "10px 12px", borderBottom: `1px solid ${C.border}`, background: "#F8F9FA" }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((item, index) => {
                  const role = ROLE_STYLE[ROLE[item.code] ?? "FUTURE"];
                  const cell: React.CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #F1F3F5", fontSize: 14, color: C.text, verticalAlign: "top" };
                  return (
                    <tr key={item.code}>
                      <td style={cell}>
                        <strong>{item.nameFr}</strong>
                        <div style={{ fontSize: 12, color: C.muted }}>{item.descriptionFr}</div>
                        <div style={{ fontSize: 11, color: C.faint }}>{item.code}</div>
                      </td>
                      <td style={cell}>
                        <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 4, color: role.color, background: role.bg, whiteSpace: "nowrap" }}>{role.label}</span>
                      </td>
                      <td style={cell}>
                        {item.scopePolicies.filter((p) => p.status === "ALLOWED").map((p) => SCOPE_LABELS[p.scope] ?? p.scope).join(", ") || "—"}
                      </td>
                      <td style={cell}>
                        <select aria-label={`Statut de ${item.nameFr}`} value={item.lifecycle} onChange={(e) => change(index, { lifecycle: e.target.value })} style={{ padding: "6px 8px", borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 13 }}>
                          {Object.entries(LIFECYCLE_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td style={cell}>
                        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                          <input type="checkbox" checked={item.isAvailable} onChange={(e) => change(index, { isAvailable: e.target.checked })} />
                          {item.isAvailable ? "Oui" : "Non"}
                        </label>
                      </td>
                      <td style={cell}>
                        <button type="button" onClick={() => void update(item)} style={{ padding: "6px 12px", borderRadius: 4, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
                          Enregistrer
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: C.muted }}>
            « Place dans l’offre » reprend le périmètre validé (docs/CORO_PERIMETRE_MODULES.md). Retirer une fonction ou la rendre indisponible demande une raison et l’empêche d’être accordée ou vendue.
          </p>
        </div>
      </main>
    </AppLayout>
  );
}
