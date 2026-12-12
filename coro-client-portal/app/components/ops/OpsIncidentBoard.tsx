"use client";
/**
 * CORO Ops — « Qui fait quoi » pendant un incident (lot 1e) : le déroulement
 * du protocole, rôle par rôle, avec l'état de chaque étape, la personne
 * assignée, l'accusé de réception et l'escalade. Rien ne s'affiche si
 * l'incident suit le déroulement habituel (pas de protocole Ops).
 */
import { useCallback, useEffect, useState } from "react";
import { apiGet, apiPut } from "../../store/auth";

type BoardStep = {
  id: string;
  stepId: string;
  kind: string;
  lane: string;
  title: string;
  status: string;
  outcome: string | null;
  activatedAt: string | null;
  finishedAt: string | null;
  dueAt: string | null;
  doneByLabel?: string | null;
  task: { id: string; viaRadio?: boolean; handedOver?: number; status: string; acknowledgedAt: string | null; completedAt: string | null; escalationStatus: string; escalationLevel: number; ackDeadlineAt: string | null; atConsole: boolean; assignee: string | null } | null;
};
type Board = {
  status: string;
  versionNumber: number;
  definition: { lanes: Array<{ roleCode: string; label: string }>; steps: Array<{ id: string }> } | null;
  steps: BoardStep[];
};

const STATE: Record<string, [string, string, string]> = {
  WAITING: ["À venir", "#F1F3F5", "#6C757D"],
  ACTIVE: ["En cours", "#FDEDEC", "#A93226"],
  DONE: ["Fait", "#E8F5E9", "#1E6B34"],
  SKIPPED: ["Non requis", "#F8F9FA", "#868E96"],
  CANCELLED: ["Arrêté", "#F8F9FA", "#868E96"],
};
const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit" }) : "");

function detailOf(step: BoardStep): string {
  if (step.kind === "CONDITION") return step.outcome ? `Réponse : ${step.outcome === "YES" ? "oui" : "non"}` : "";
  if (step.kind === "WAIT" && step.status === "ACTIVE" && !step.task) return step.dueAt ? `Jusqu’à ${hhmm(step.dueAt)}` : "";
  const t = step.task;
  if (!t) return "";
  const who = `${t.assignee ?? (t.atConsole ? "Console du poste" : "")}${t.viaRadio ? " · par radio" : ""}`;
  if (step.status === "DONE") return `${step.doneByLabel ?? who}${t.completedAt ? ` · fait à ${hhmm(t.completedAt)}` : ""}`;
  if (t.viaRadio && step.status === "ACTIVE") return `${who} · à confirmer à la console`;
  if (t.escalationStatus === "OPERATOR_QUEUE") return `${who} · sans réponse — file de l’opérateur`;
  if (t.escalationLevel > 0 && t.status === "PENDING") return `${who} · sans réponse — suppléant avisé (niveau ${t.escalationLevel})`;
  if (t.acknowledgedAt) return `${who} · pris en charge à ${hhmm(t.acknowledgedAt)}`;
  if (t.handedOver && step.status === "ACTIVE") return `${who} · reprise après un refus ou un silence`;
  if (t.ackDeadlineAt && step.status === "ACTIVE") return `${who} · accusé attendu avant ${hhmm(t.ackDeadlineAt)}`;
  return who;
}

export default function OpsIncidentBoard({ buildingId, incidentId }: { buildingId: string; incidentId: string }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [reopening, setReopening] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const load = useCallback(async () => {
    try {
      setBoard((await apiGet(`/client-portal/buildings/${buildingId}/ops/incidents/${incidentId}/run`)) as Board | null);
    } catch {
      setBoard(null);
    }
  }, [buildingId, incidentId]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const every = setInterval(() => void load(), 10000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, [load]);

  // Un geste : le membre a confirmé par radio ou de vive voix (ou la console l'a fait).
  const confirm = async (taskId: string) => {
    setBusy(taskId);
    setError("");
    try {
      await apiPut(`/client-portal/incidents/tasks/${taskId}/confirm`, {});
      await load();
    } catch (e) {
      setError((e as Error)?.message || "L’étape n’a pas pu être confirmée.");
    } finally {
      setBusy(null);
    }
  };

  // Rouvrir une étape faite (superviseur, avec motif) : la suite non commencée repasse en attente.
  const reopen = async (taskId: string) => {
    setBusy(taskId);
    setError("");
    try {
      await apiPut(`/client-portal/incidents/tasks/${taskId}/uncomplete`, { reason: reason.trim() });
      setReopening(null);
      setReason("");
      await load();
    } catch (e) {
      setError((e as Error)?.message || "L’étape n’a pas pu être rouverte.");
    } finally {
      setBusy(null);
    }
  };

  if (!board || !board.definition) return null;
  const lanes = [...board.definition.lanes];
  if (board.steps.some((s) => s.lane === "SYSTEM")) lanes.unshift({ roleCode: "SYSTEM", label: "Conditions et attentes" });
  const order = board.definition.steps.map((s) => s.id);
  const done = board.steps.filter((s) => s.status === "DONE" || s.status === "SKIPPED").length;

  return (
    <section aria-label="Déroulement du protocole" style={{ borderTop: "1px solid #F1F3F5", padding: "14px 20px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "baseline", marginBottom: 10 }}>
        <h2 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#2C3E50" }}>Qui fait quoi — protocole CORO Ops v{board.versionNumber}</h2>
        <span style={{ fontSize: 12, color: "#6C757D" }}>{done}/{board.steps.length} étapes terminées{board.status === "COMPLETED" ? " · protocole terminé" : ""}</span>
      </div>
      {error && <p role="alert" style={{ margin: "0 0 8px", fontSize: 12, color: "#A93226" }}>{error}</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {lanes.map((lane) => {
          const steps = board.steps.filter((s) => s.lane === lane.roleCode).sort((a, b) => order.indexOf(a.stepId) - order.indexOf(b.stepId));
          if (steps.length === 0) return null;
          return (
            <div key={lane.roleCode}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#2C3E50", marginBottom: 4 }}>{lane.label}</div>
              <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 3 }}>
                {steps.map((step) => {
                  const tone = STATE[step.status] ?? STATE.WAITING;
                  const detail = detailOf(step);
                  return (
                    <li key={step.id} style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap", fontSize: 13 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 4, background: tone[1], color: tone[2], minWidth: 64, textAlign: "center" }}>{tone[0]}</span>
                      <span style={{ flex: "1 1 220px", color: step.status === "SKIPPED" || step.status === "CANCELLED" ? "#868E96" : "#2C3E50" }}>{step.title}</span>
                      {detail && <span style={{ fontSize: 12, color: step.task?.escalationStatus === "OPERATOR_QUEUE" ? "#A93226" : "#6C757D" }}>{detail}</span>}
                      {step.status === "ACTIVE" && step.task && board.status === "RUNNING" && (
                        <button type="button" disabled={busy === step.task.id} onClick={() => void confirm(step.task!.id)}
                          aria-label={`Confirmer l’étape : ${step.title}`}
                          style={{ minHeight: 32, padding: "4px 10px", borderRadius: 4, border: "1px solid #27AE60", background: step.task.viaRadio ? "#27AE60" : "#FFFFFF", color: step.task.viaRadio ? "#FFFFFF" : "#1E6B34", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                          {step.task.viaRadio ? "Confirmé par radio" : "Confirmer"}
                        </button>
                      )}
                      {step.status === "DONE" && step.task && board.status !== "CANCELLED" && reopening !== step.task.id && (
                        <button type="button" onClick={() => { setReopening(step.task!.id); setReason(""); }} aria-label={`Rouvrir l’étape : ${step.title}`}
                          style={{ minHeight: 28, padding: "2px 8px", borderRadius: 4, border: "1px solid #CED4DA", background: "#FFFFFF", color: "#6C757D", fontSize: 11, cursor: "pointer" }}>
                          Rouvrir
                        </button>
                      )}
                      {step.task && reopening === step.task.id && (
                        <form onSubmit={(e) => { e.preventDefault(); void reopen(step.task!.id); }} style={{ flexBasis: "100%", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", padding: "6px 0 4px 72px" }}>
                          <label htmlFor={`reopen-${step.task.id}`} style={{ fontSize: 12, color: "#6C757D" }}>Motif (superviseur)</label>
                          <input id={`reopen-${step.task.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Ex. : cochée par erreur"
                            style={{ flex: "1 1 200px", minHeight: 32, padding: "4px 8px", borderRadius: 4, border: "1px solid #CED4DA", fontSize: 13 }} />
                          <button type="submit" disabled={busy === step.task.id || reason.trim().length < 3}
                            style={{ minHeight: 32, padding: "4px 10px", borderRadius: 4, border: 0, background: "#C0392B", color: "#FFFFFF", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Rouvrir l’étape</button>
                          <button type="button" onClick={() => setReopening(null)} style={{ minHeight: 32, padding: "4px 10px", borderRadius: 4, border: "1px solid #CED4DA", background: "#FFFFFF", fontSize: 12, cursor: "pointer" }}>Annuler</button>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
