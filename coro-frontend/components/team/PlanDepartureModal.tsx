"use client";

import { useEffect, useState } from "react";
import axios from "axios";
import api from "@/lib/api";
import { toast } from "@/lib/toast";

export interface DepartureMember {
  id: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
}

/** Planifier (ou modifier) le départ d'un conseiller : dernier jour, remplaçant par défaut, motif. */
export default function PlanDepartureModal({
  advisor,
  members,
  initial,
  onClose,
  onSaved,
}: {
  advisor: DepartureMember;
  members: DepartureMember[];
  initial?: { lastDay: string; defaultReplacementUserId: string | null; reason: string } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [lastDay, setLastDay] = useState(initial?.lastDay ?? "");
  const [replacement, setReplacement] = useState(initial?.defaultReplacementUserId ?? "");
  const [reason, setReason] = useState(initial?.reason ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const others = members
    .filter((m) => m.isActive && m.id !== advisor.id)
    .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "fr"));

  const save = async () => {
    setError("");
    if (!lastDay) return setError("Indiquez le dernier jour de travail.");
    if (reason.trim().length < 3) return setError("Indiquez le motif du départ.");
    setSaving(true);
    try {
      await api.post(`/advisor-departures/users/${advisor.id}/plan`, {
        lastDay,
        defaultReplacementUserId: replacement || null,
        reason: reason.trim(),
      });
      toast(initial ? "Départ mis à jour." : "Départ planifié.", "success");
      onSaved();
    } catch (err) {
      setError(
        axios.isAxiosError(err) && typeof err.response?.data?.message === "string"
          ? err.response.data.message
          : "Le départ n’a pas pu être enregistré.",
      );
    } finally {
      setSaving(false);
    }
  };

  const field: React.CSSProperties = {
    display: "block", width: "100%", marginTop: 6, border: "1px solid #DEE2E6", borderRadius: 4,
    padding: "10px 12px", fontSize: 14, color: "#2C3E50", backgroundColor: "#FFFFFF", minHeight: 42,
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3" style={{ backgroundColor: "rgba(44,62,80,0.45)" }}
      role="dialog" aria-modal="true" aria-label="Planifier un départ">
      <div className="w-full max-w-lg rounded-md p-6" style={{ backgroundColor: "#FFFFFF" }}>
        <h3 className="text-lg font-semibold" style={{ color: "#2C3E50" }}>
          {initial ? "Modifier le départ" : "Planifier un départ"} — {advisor.firstName} {advisor.lastName}
        </h3>
        <p className="text-sm mt-1" style={{ color: "#6C757D" }}>
          CORO liste tout ce qui lui est rattaché et rappelle aux administrateurs ce qui reste à réattribuer (14, 7 et 1 jour avant).
          Après son dernier jour, il ne peut plus être affecté à une activité. Son compte reste actif jusqu’à ce qu’un administrateur le désactive.
        </p>
        <label className="block mt-5 text-sm font-medium" style={{ color: "#2C3E50" }}>
          Dernier jour de travail
          <input type="date" style={field} value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
        </label>
        <label className="block mt-4 text-sm font-medium" style={{ color: "#2C3E50" }}>
          Remplaçant par défaut <span style={{ color: "#ADB5BD", fontWeight: 400 }}>(facultatif)</span>
          <select style={field} value={replacement} onChange={(e) => setReplacement(e.target.value)}>
            <option value="">Aucun — je choisirai élément par élément</option>
            {others.map((m) => <option key={m.id} value={m.id}>{m.firstName} {m.lastName}</option>)}
          </select>
        </label>
        <label className="block mt-4 text-sm font-medium" style={{ color: "#2C3E50" }}>
          Motif <span style={{ color: "#ADB5BD", fontWeight: 400 }}>(conservé au journal d’audit)</span>
          <textarea style={{ ...field, minHeight: 80 }} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="Ex. Départ volontaire, mutation, fin de contrat" />
        </label>
        {error && <p role="alert" className="mt-3 text-sm" style={{ color: "#C0392B" }}>{error}</p>}
        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="text-sm font-medium px-4 rounded"
            style={{ minHeight: 42, border: "1px solid #DEE2E6", color: "#6C757D", backgroundColor: "#FFFFFF" }}>
            Annuler
          </button>
          <button type="button" onClick={() => void save()} disabled={saving} className="text-sm font-medium px-4 rounded text-white disabled:opacity-50"
            style={{ minHeight: 42, backgroundColor: "#C0392B" }}>
            {saving ? "Enregistrement…" : initial ? "Enregistrer" : "Planifier le départ"}
          </button>
        </div>
      </div>
    </div>
  );
}
