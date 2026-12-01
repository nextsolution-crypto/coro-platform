"use client";

/**
 * Bascule du contrôle des options : observation (rien n’est bloqué) ou
 * strict (une option sans droit est masquée au client). Avant de passer en
 * strict, la liste des clients qui perdraient une option est affichée.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import api from "@/lib/api";

type Row = { organizationId: string; organizationName: string; clientId: string; clientName: string; missing: string[]; usesSentinelle: boolean };
type Status = { mode: "OFF" | "AUDIT" | "ENFORCE"; source: "ENVIRONMENT" | "APPLICATION" | "DEFAULT"; families: string[]; preflight: Row[] };

const C = { card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", green: "#1E7A46", greenSoft: "#E8F5EC", amber: "#B9770E", amberSoft: "#FEF5E7" };
const FAMILY_LABELS: Record<string, string> = { SENTINELLE: "Sentinelle", SENTINELLE_POPULATION: "Population", DISPLAY: "Display" };

export default function EnforcementPanel({ onChanged }: { onChanged?: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api
      .get("/admin/v1/capability-coverage/enforcement")
      .then((r) => setStatus(r.data))
      .catch(() => setError("Impossible de lire le mode de contrôle."));
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const byOrg = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const r of status?.preflight ?? []) map.set(r.organizationName, [...(map.get(r.organizationName) ?? []), r]);
    return Array.from(map.entries());
  }, [status]);

  if (!status) return error ? <p role="alert" style={{ color: C.red }}>{error}</p> : null;
  const strict = status.mode === "ENFORCE";
  const target = strict ? "AUDIT" : "ENFORCE";
  const atRisk = status.preflight.filter((r) => r.usesSentinelle).length;

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await api.post("/admin/v1/capability-coverage/enforcement", { mode: target, reason: reason.trim() });
      setStatus(r.data);
      setOpen(false);
      setReason("");
      onChanged?.();
    } catch (e) {
      const m = (e as { response?: { data?: { message?: string } } }).response?.data?.message;
      setError(m ?? "Le changement n’a pas abouti.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ background: C.card, border: `1px solid ${strict ? "#A9DFBF" : "#F5CBA7"}`, borderRadius: 6, marginBottom: 16, padding: 14 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>
            Contrôle des options : <span style={{ color: strict ? C.green : C.amber }}>{strict ? "strict" : status.mode === "OFF" ? "désactivé" : "observation"}</span>
          </div>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted, maxWidth: 900 }}>
            {strict
              ? "Une option (Sentinelle, Population, Display) sans droit actif est masquée au client dans son portail. Les actions de sécurité des personnes (panique, évacuation, incident) ne sont jamais bloquées."
              : "Rien n’est bloqué : les interrupteurs enregistrent les décisions, mais un client sans droit voit encore les options. Passez en strict quand les accès de vos clients sont à jour."}
            {status.source === "ENVIRONMENT" && " Mode imposé par le serveur : il ne se change pas ici."}
          </p>
        </div>
        {status.source !== "ENVIRONMENT" && !open && (
          <button type="button" onClick={() => setOpen(true)} style={{ padding: "8px 14px", borderRadius: 4, border: strict ? `1px solid ${C.border}` : 0, background: strict ? C.card : C.red, color: strict ? C.text : "#FFF", fontWeight: 700, fontSize: 14, cursor: "pointer" }}>
            {strict ? "Revenir en observation" : "Passer en contrôle strict"}
          </button>
        )}
      </div>

      {open && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
          {!strict && (
            <>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: C.text }}>
                {status.preflight.length === 0
                  ? "Aucun client ne perdra d’option : tous les accès sont à jour."
                  : `${status.preflight.length} client(s) n’ont pas certaines options et ne les verront plus dans leur portail${atRisk ? `, dont ${atRisk} qui utilisent déjà Sentinelle (borne active)` : ""} :`}
              </p>
              {byOrg.length > 0 && (
                <div style={{ maxHeight: 280, overflowY: "auto", marginTop: 8, border: `1px solid ${C.border}`, borderRadius: 6 }}>
                  {byOrg.map(([org, rows]) => (
                    <div key={org} style={{ padding: "8px 12px", borderBottom: "1px solid #F1F3F5" }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{org}</div>
                      <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13, color: C.text }}>
                        {rows.map((r) => (
                          <li key={r.clientId}>
                            {r.clientName} : perd {r.missing.map((m) => FAMILY_LABELS[m] ?? m).join(", ")}
                            {r.usesSentinelle && <strong style={{ color: C.red }}> · borne Sentinelle active</strong>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
              <p style={{ margin: "8px 0 0", fontSize: 12, color: C.muted }}>Pour éviter une coupure, activez d’abord l’option voulue (essai ou offert) dans le tableau des options ci-dessous.</p>
            </>
          )}
          <label style={{ display: "block", marginTop: 10, fontSize: 13, fontWeight: 600, color: C.text }}>
            Raison (journal d’audit)
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={strict ? "Ex. : vérification d’un accès client" : "Ex. : lancement commercial, accès vérifiés"} style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, padding: "8px 10px", borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14 }} />
          </label>
          {error && <p role="alert" style={{ margin: "8px 0 0", color: C.red, fontSize: 13 }}>{error}</p>}
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button type="button" disabled={busy || reason.trim().length < 3} onClick={submit} style={{ padding: "8px 14px", borderRadius: 4, border: 0, background: C.red, color: "#FFF", fontWeight: 700, fontSize: 14, cursor: "pointer", opacity: busy || reason.trim().length < 3 ? 0.6 : 1 }}>
              {strict ? "Confirmer : revenir en observation" : "Confirmer : passer en strict"}
            </button>
            <button type="button" onClick={() => setOpen(false)} style={{ padding: "8px 14px", borderRadius: 4, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontWeight: 600, fontSize: 14, cursor: "pointer" }}>
              Annuler
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
