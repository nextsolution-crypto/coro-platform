"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import api from "@/lib/api";
import { confirmAction } from "@/lib/confirm-dialog";
import { toast } from "@/lib/toast";
import InfoTip from "@/components/ui/InfoTip";

export interface TransferMember {
  id: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
}

interface OwnedProject {
  id: string;
  name: string;
  documentType: string;
  year: number;
  status: string;
  clientName: string | null;
  buildingName: string | null;
  mandateOwnedByAdvisor: boolean;
  openTasks: number;
}

const statusLabels: Record<string, string> = {
  DRAFT: "Brouillon",
  IN_PROGRESS: "En cours",
  REVIEW: "En révision",
  VALIDATED: "Approuvé",
  EXPORTED: "Exporté",
  ARCHIVED: "Archivé",
};

const fullName = (m: TransferMember) => `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim();

function errorMessage(err: unknown, fallback: string) {
  return axios.isAxiosError(err) && typeof err.response?.data?.message === "string"
    ? err.response.data.message
    : fallback;
}

/**
 * Répartir les projets d'un conseiller entre plusieurs collègues, en une seule opération.
 * Chaque projet reçoit son propre nouveau propriétaire; la sélection permet d'en attribuer plusieurs d'un coup.
 */
export default function ProjectTransferModal({
  members,
  initialFromUserId,
  onClose,
}: {
  members: TransferMember[];
  initialFromUserId?: string;
  onClose: () => void;
}) {
  const [fromUserId, setFromUserId] = useState(initialFromUserId ?? "");
  const [projects, setProjects] = useState<OwnedProject[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkTarget, setBulkTarget] = useState("");
  const [includeTasks, setIncludeTasks] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [saving, setSaving] = useState(false);

  const recipients = useMemo(
    () => members.filter((m) => m.isActive && m.id !== fromUserId).sort((a, b) => fullName(a).localeCompare(fullName(b), "fr")),
    [members, fromUserId],
  );
  const nameOf = useCallback((id: string) => {
    const m = members.find((x) => x.id === id);
    return m ? fullName(m) : "";
  }, [members]);

  const load = useCallback(async (userId: string) => {
    setTargets({});
    setSelected(new Set());
    setProjects([]);
    setLoadError("");
    if (!userId) return;
    setLoading(true);
    try {
      const res = await api.get(`/projects/ownership/${userId}`);
      setProjects(res.data?.projects ?? []);
    } catch (err) {
      setLoadError(errorMessage(err, "Impossible de charger les projets de ce conseiller."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Le conseiller choisi est la source externe qui déclenche le chargement.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(fromUserId);
  }, [fromUserId, load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const visible = projects.filter((p) => showArchived || p.status !== "ARCHIVED");
  const archivedCount = projects.length - projects.filter((p) => p.status !== "ARCHIVED").length;
  const planned = visible.filter((p) => targets[p.id]);
  const summary = recipients
    .map((r) => ({ id: r.id, name: fullName(r), count: planned.filter((p) => targets[p.id] === r.id).length }))
    .filter((r) => r.count > 0);
  const allSelected = visible.length > 0 && visible.every((p) => selected.has(p.id));

  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const applyBulk = () => {
    if (!bulkTarget || selected.size === 0) return;
    setTargets((cur) => {
      const next = { ...cur };
      selected.forEach((id) => { next[id] = bulkTarget; });
      return next;
    });
    setSelected(new Set());
  };

  const submit = async () => {
    if (planned.length === 0) return;
    const lines = summary.map((s) => `${s.count} → ${s.name}`).join(" · ");
    const ok = await confirmAction({
      title: `Transférer ${planned.length} projet${planned.length > 1 ? "s" : ""}`,
      message: `${lines}. ${includeTasks ? "Les tâches non terminées de " + nameOf(fromUserId) + " suivent leur projet. " : ""}Chaque nouveau propriétaire est avisé et le changement est noté au journal d’audit.`,
      confirmLabel: "Transférer",
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await api.post("/projects/ownership/transfer", {
        fromUserId,
        includeTasks,
        transfers: planned.map((p) => ({ projectId: p.id, toUserId: targets[p.id] })),
      });
      toast(`${res.data?.transferred ?? planned.length} projet(s) transféré(s).`, "success");
      await load(fromUserId);
    } catch (err) {
      toast(errorMessage(err, "Le transfert n’a pas pu être fait. Aucun projet n’a été modifié."), "error");
      if (axios.isAxiosError(err) && err.response?.status === 409) await load(fromUserId);
    } finally {
      setSaving(false);
    }
  };

  const cell: React.CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #E9ECEF", verticalAlign: "middle" };
  const select: React.CSSProperties = { border: "1px solid #DEE2E6", borderRadius: 4, padding: "8px 10px", fontSize: 13, color: "#2C3E50", backgroundColor: "#FFFFFF", minHeight: 40 };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3"
      style={{ backgroundColor: "rgba(44,62,80,0.45)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Répartir les projets"
    >
      <div className="w-full max-w-5xl rounded-md flex flex-col" style={{ backgroundColor: "#FFFFFF", maxHeight: "92vh" }}>
        <div className="p-5" style={{ borderBottom: "1px solid #E9ECEF" }}>
          <h3 className="text-lg font-semibold" style={{ color: "#2C3E50" }}>Répartir les projets <InfoTip text="Confier plusieurs projets d’un conseiller à un ou plusieurs collègues en une seule opération." manual="transfert-projets" /></h3>
          <p className="text-sm mt-1" style={{ color: "#6C757D" }}>
            Choisissez le nouveau propriétaire de chaque projet, ou cochez-en plusieurs pour les attribuer d’un coup. Tout est transféré en une seule fois.
          </p>
          <div className="mt-4 flex flex-col sm:flex-row sm:items-end gap-3">
            <label className="text-sm font-medium" style={{ color: "#2C3E50" }}>
              Conseiller actuel
              <select
                aria-label="Conseiller actuel"
                className="block mt-1 w-full sm:w-72"
                style={select}
                value={fromUserId}
                disabled={saving}
                onChange={(e) => setFromUserId(e.target.value)}
              >
                <option value="">Choisir un membre</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {fullName(m)}{m.isActive ? "" : " (désactivé)"}
                  </option>
                ))}
              </select>
            </label>
            {archivedCount > 0 && (
              <label className="flex items-center gap-2 text-sm min-h-10" style={{ color: "#495057" }}>
                <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                Afficher les projets archivés ({archivedCount})
              </label>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {!fromUserId && (
            <p className="p-6 text-sm" style={{ color: "#6C757D" }}>Choisissez d’abord le conseiller dont vous voulez répartir les projets.</p>
          )}
          {loading && <p className="p-6 text-sm animate-pulse" style={{ color: "#ADB5BD" }}>Chargement des projets…</p>}
          {loadError && (
            <div role="alert" className="m-5 rounded-md p-3 text-sm" style={{ backgroundColor: "#FDEDEC", color: "#922B21" }}>{loadError}</div>
          )}
          {fromUserId && !loading && !loadError && visible.length === 0 && (
            <p className="p-6 text-sm" style={{ color: "#6C757D" }}>{nameOf(fromUserId)} n’est propriétaire d’aucun projet{archivedCount ? " actif" : ""}.</p>
          )}
          {visible.length > 0 && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 px-5 py-3" style={{ backgroundColor: "#F8F9FA", borderBottom: "1px solid #E9ECEF" }}>
                <span className="text-sm" style={{ color: "#495057" }}>
                  {selected.size} sélectionné{selected.size > 1 ? "s" : ""} — attribuer à
                </span>
                <select aria-label="Attribuer la sélection à" style={select} value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value)}>
                  <option value="">Choisir un conseiller</option>
                  {recipients.map((r) => <option key={r.id} value={r.id}>{fullName(r)}</option>)}
                </select>
                <button
                  type="button"
                  onClick={applyBulk}
                  disabled={!bulkTarget || selected.size === 0}
                  className="text-sm font-medium px-4 rounded disabled:opacity-50"
                  style={{ minHeight: 40, border: "1px solid #C0392B", color: "#C0392B", backgroundColor: "#FFFFFF" }}
                >
                  Appliquer à la sélection
                </button>
              </div>
              <table className="w-full text-sm" style={{ minWidth: 720 }}>
                <thead>
                  <tr style={{ backgroundColor: "#FFFFFF" }}>
                    <th style={{ ...cell, width: 44 }}>
                      <input
                        type="checkbox"
                        aria-label="Tout sélectionner"
                        checked={allSelected}
                        onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map((p) => p.id)))}
                      />
                    </th>
                    {["Projet", "Statut", "Tâches ouvertes", "Nouveau propriétaire"].map((h) => (
                      <th key={h} className="text-left text-xs font-semibold uppercase tracking-wide" style={{ ...cell, color: "#6C757D" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((p) => (
                    <tr key={p.id} style={{ backgroundColor: targets[p.id] ? "#FDF2F1" : "#FFFFFF" }}>
                      <td style={cell}>
                        <input type="checkbox" aria-label={`Sélectionner ${p.name}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                      </td>
                      <td style={cell}>
                        <p className="font-semibold" style={{ color: "#2C3E50" }}>{p.name}</p>
                        <p className="text-xs mt-0.5" style={{ color: "#6C757D" }}>
                          {[p.documentType, p.year, p.clientName, p.buildingName].filter(Boolean).join(" · ")}
                        </p>
                      </td>
                      <td style={{ ...cell, color: "#495057", whiteSpace: "nowrap" }}>{statusLabels[p.status] ?? p.status}</td>
                      <td style={{ ...cell, color: "#495057" }}>{p.openTasks}</td>
                      <td style={cell}>
                        <select
                          aria-label={`Nouveau propriétaire de ${p.name}`}
                          style={{ ...select, width: "100%" }}
                          value={targets[p.id] ?? ""}
                          onChange={(e) => setTargets((cur) => ({ ...cur, [p.id]: e.target.value }))}
                        >
                          <option value="">Ne pas transférer</option>
                          {recipients.map((r) => <option key={r.id} value={r.id}>{fullName(r)}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>

        <div className="p-5 flex flex-col gap-3" style={{ borderTop: "1px solid #E9ECEF" }}>
          {fromUserId && visible.length > 0 && (
            <label className="flex items-center gap-2 text-sm" style={{ color: "#495057" }}>
              <input type="checkbox" checked={includeTasks} onChange={(e) => setIncludeTasks(e.target.checked)} />
              Transférer aussi les tâches non terminées de {nameOf(fromUserId)} (et son rôle de responsable du mandat)
            </label>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-sm" style={{ color: "#6C757D" }}>
              {summary.length
                ? summary.map((s) => `${s.count} → ${s.name}`).join(" · ")
                : "Aucun projet à transférer pour l’instant."}
            </p>
            <div className="flex flex-col-reverse sm:flex-row gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="text-sm font-medium px-4 rounded"
                style={{ minHeight: 40, border: "1px solid #DEE2E6", color: "#6C757D", backgroundColor: "#FFFFFF" }}
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={saving || planned.length === 0}
                className="text-sm font-medium px-4 rounded text-white disabled:opacity-50"
                style={{ minHeight: 40, backgroundColor: "#C0392B" }}
              >
                {saving ? "Transfert…" : `Transférer ${planned.length || ""} projet${planned.length > 1 ? "s" : ""}`.replace("  ", " ")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
