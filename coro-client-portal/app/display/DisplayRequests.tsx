"use client";
/* eslint-disable @next/next/no-img-element -- authenticated blob previews are not optimizable by next/image */

import { FormEvent, useCallback, useEffect, useState } from "react";
import { apiDownload, apiGet, apiPost } from "../store/auth";

type Message = { id: string; authorType: "CLIENT" | "CORO"; authorName: string; body: string; createdAt: string };
type Request = {
  id: string;
  reference: string;
  type: string;
  status: "RECEIVED" | "PLANNED" | "IN_PROGRESS" | "DONE" | "REFUSED" | "CANCELLED";
  buildingId: string;
  locationId: string | null;
  floorLabel: string | null;
  desiredPlace: string | null;
  description: string;
  plannedFor: string | null;
  refusalReason: string | null;
  requestedByName: string;
  hasPhoto: boolean;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
};
export type ScreenOption = { id: string; label: string; buildingId: string; floor: string };

const TYPES: Array<[string, string]> = [
  ["NEW_SCREEN", "Nouvel écran"],
  ["PLAN_CHANGE", "Modification du plan"],
  ["MOVE_SCREEN", "Déplacement d’un écran"],
  ["REMOVE_SCREEN", "Retrait d’un écran"],
  ["SCREEN_DOWN", "Écran en panne"],
  ["OTHER", "Autre demande"],
];
const TYPE_LABEL = Object.fromEntries(TYPES);
const NEEDS_SCREEN = ["PLAN_CHANGE", "MOVE_SCREEN", "REMOVE_SCREEN", "SCREEN_DOWN"];
const STATUS: Record<Request["status"], { label: string; color: string; bg: string }> = {
  RECEIVED: { label: "Reçue", color: "#2471A3", bg: "#EAF2F8" },
  PLANNED: { label: "Planifiée", color: "#8A6D1A", bg: "#FFF6DB" },
  IN_PROGRESS: { label: "En cours", color: "#8A6D1A", bg: "#FFF6DB" },
  DONE: { label: "Terminée", color: "#1E7B4F", bg: "#E6F6EE" },
  REFUSED: { label: "Refusée", color: "#C0392B", bg: "#FDECEA" },
  CANCELLED: { label: "Annulée", color: "#6C757D", bg: "#F1F3F5" },
};
const card: React.CSSProperties = { background: "#FFFFFF", border: "1px solid #E9ECEF", borderRadius: 6, padding: 20, marginTop: 16 };
const input: React.CSSProperties = { width: "100%", border: "1px solid #CED4DA", borderRadius: 4, padding: "8px 10px", fontSize: 14, color: "#2C3E50", background: "#FFFFFF" };
const label: React.CSSProperties = { display: "grid", gap: 4, fontSize: 13, color: "#6C757D" };
const ghost: React.CSSProperties = { background: "#FFFFFF", color: "#2C3E50", border: "1px solid #CED4DA", borderRadius: 4, padding: "6px 12px", cursor: "pointer", fontSize: 13 };
const primary: React.CSSProperties = { background: "#C0392B", color: "#FFFFFF", border: 0, borderRadius: 4, padding: "9px 16px", fontWeight: 600, cursor: "pointer" };
const fmt = (v: string) => new Date(v).toLocaleDateString("fr-CA", { day: "numeric", month: "long", year: "numeric" });

function readAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
    reader.readAsDataURL(file);
  });
}

/** Demandes de mise en service : le client demande, CORO réalise. */
export default function DisplayRequests({
  buildings,
  screens,
  refreshKey,
}: {
  buildings: { id: string; name: string }[];
  screens: ScreenOption[];
  refreshKey: number;
}) {
  const [requests, setRequests] = useState<Request[]>([]);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("NEW_SCREEN");
  const [buildingId, setBuildingId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [floorLabel, setFloorLabel] = useState("");
  const [desiredPlace, setDesiredPlace] = useState("");
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [photoUrl, setPhotoUrl] = useState<{ id: string; url: string } | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRequests(await apiGet("/client-portal/display/requests"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chargement impossible.");
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load, refreshKey]);
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl.url); }, [photoUrl]);

  const buildingScreens = screens.filter((s) => s.buildingId === buildingId);
  const buildingName = (id: string) => buildings.find((b) => b.id === id)?.name ?? "Bâtiment";
  const screenLabel = (id: string | null) => screens.find((s) => s.id === id)?.label ?? null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage("");
    setError("");
    if (photo && photo.size > 8 * 1024 * 1024) return setError("Photo trop lourde (8 Mo maximum).");
    setBusy(true);
    try {
      const created: Request = await apiPost("/client-portal/display/requests", {
        type,
        buildingId,
        locationId: NEEDS_SCREEN.includes(type) ? locationId : null,
        floorLabel: type === "NEW_SCREEN" ? floorLabel : null,
        desiredPlace: ["NEW_SCREEN", "MOVE_SCREEN"].includes(type) ? desiredPlace : null,
        description,
        photoBase64: photo ? await readAsBase64(photo) : null,
      });
      setMessage(`Demande ${created.reference} envoyée à CORO. Vous serez avisé à chaque étape.`);
      setOpen(false);
      setDescription("");
      setFloorLabel("");
      setDesiredPlace("");
      setPhoto(null);
      setLocationId("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Envoi impossible.");
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async (id: string) => {
    if (!reply.trim()) return;
    try {
      await apiPost(`/client-portal/display/requests/${id}/messages`, { body: reply });
      setReply("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Message impossible.");
    }
  };

  const cancel = async (id: string) => {
    setConfirmCancel(null);
    try {
      await apiPost(`/client-portal/display/requests/${id}/cancel`, {});
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Annulation impossible.");
    }
  };

  const showPhoto = async (id: string) => {
    try {
      const file = await apiDownload(`/client-portal/display/requests/${id}/photo`);
      setPhotoUrl({ id, url: URL.createObjectURL(file.blob) });
    } catch {
      setError("Photo indisponible.");
    }
  };

  return (
    <section style={card} data-testid="display-service-requests">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, color: "#2C3E50" }}>Demandes de mise en service</h2>
          <p style={{ margin: "4px 0 0", fontSize: 14, color: "#6C757D" }}>
            Nouvel écran, modification de plan, déplacement, retrait ou panne : CORO s’en occupe et vous tient au courant.
          </p>
        </div>
        <button type="button" style={primary} onClick={() => setOpen(!open)}>{open ? "Fermer" : "Nouvelle demande"}</button>
      </div>
      {message && <p role="status" style={{ color: "#1E7B4F", fontSize: 14 }}>{message}</p>}
      {error && <p role="alert" style={{ color: "#C0392B", fontSize: 14 }}>{error}</p>}

      {open && (
        <form onSubmit={submit} style={{ display: "grid", gap: 12, marginTop: 14, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <label style={label}>Type de demande
            <select style={input} value={type} onChange={(e) => { setType(e.target.value); setLocationId(""); }}>
              {TYPES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
          <label style={label}>Bâtiment
            <select style={input} value={buildingId} onChange={(e) => { setBuildingId(e.target.value); setLocationId(""); }} required>
              <option value="">Choisir…</option>
              {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          {NEEDS_SCREEN.includes(type) && (
            <label style={label}>Écran concerné
              <select style={input} value={locationId} onChange={(e) => setLocationId(e.target.value)} required disabled={!buildingId}>
                <option value="">{buildingId && !buildingScreens.length ? "Aucun écran dans ce bâtiment" : "Choisir…"}</option>
                {buildingScreens.map((s) => <option key={s.id} value={s.id}>{s.label} — {s.floor}</option>)}
              </select>
            </label>
          )}
          {type === "NEW_SCREEN" && (
            <label style={label}>Étage
              <input style={input} value={floorLabel} onChange={(e) => setFloorLabel(e.target.value)} placeholder="Rez-de-chaussée, Étage 3…" maxLength={120} />
            </label>
          )}
          {["NEW_SCREEN", "MOVE_SCREEN"].includes(type) && (
            <label style={label}>{type === "NEW_SCREEN" ? "Endroit souhaité" : "Nouvel endroit"}
              <input style={input} value={desiredPlace} onChange={(e) => setDesiredPlace(e.target.value)} placeholder="Hall, près des ascenseurs" maxLength={300} />
            </label>
          )}
          <label style={{ ...label, gridColumn: "1 / -1" }}>Description
            <textarea style={{ ...input, minHeight: 90 }} value={description} onChange={(e) => setDescription(e.target.value)} minLength={5} maxLength={3000} required
              placeholder={type === "SCREEN_DOWN" ? "Depuis quand, ce que l’écran affiche…" : "Décrivez votre demande."} />
          </label>
          <label style={label}>Photo (facultative)
            <input style={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </label>
          <div style={{ gridColumn: "1 / -1" }}>
            <button type="submit" style={{ ...primary, opacity: busy ? 0.6 : 1 }} disabled={busy}>{busy ? "Envoi…" : "Envoyer la demande à CORO"}</button>
          </div>
        </form>
      )}

      {requests.length === 0 ? (
        <p style={{ fontSize: 14, color: "#6C757D", margin: "14px 0 0" }}>Aucune demande pour le moment.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0 }}>
          {requests.map((r) => {
            const status = STATUS[r.status];
            const isOpen = expanded === r.id;
            return (
              <li key={r.id} style={{ borderTop: "1px solid #F1F3F5", padding: "12px 0", display: "grid", gap: 6 }}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", alignItems: "center" }}>
                  <button type="button" onClick={() => setExpanded(isOpen ? null : r.id)} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", textAlign: "left", color: "#2C3E50", fontSize: 15 }}>
                    <strong>{r.reference}</strong> — {TYPE_LABEL[r.type] ?? r.type}
                  </button>
                  <span style={{ fontSize: 12, fontWeight: 600, color: status.color, background: status.bg, borderRadius: 4, padding: "3px 8px" }}>
                    {status.label}{r.status === "PLANNED" && r.plannedFor ? ` — ${fmt(r.plannedFor)}` : ""}
                  </span>
                </div>
                <span style={{ fontSize: 13, color: "#6C757D" }}>
                  {buildingName(r.buildingId)}{screenLabel(r.locationId) ? ` · ${screenLabel(r.locationId)}` : ""} · envoyée le {fmt(r.createdAt)} par {r.requestedByName}
                  {r.messages.length ? ` · ${r.messages.length} message${r.messages.length > 1 ? "s" : ""}` : ""}
                </span>
                {r.status === "REFUSED" && r.refusalReason && <span style={{ fontSize: 13, color: "#C0392B" }}>Raison : {r.refusalReason}</span>}
                {isOpen && (
                  <div style={{ display: "grid", gap: 8, background: "#F8F9FA", borderRadius: 6, padding: 12 }}>
                    <p style={{ margin: 0, fontSize: 14, color: "#2C3E50", whiteSpace: "pre-wrap" }}>{r.description}</p>
                    {(r.floorLabel || r.desiredPlace) && (
                      <p style={{ margin: 0, fontSize: 13, color: "#6C757D" }}>{[r.floorLabel, r.desiredPlace].filter(Boolean).join(" · ")}</p>
                    )}
                    {r.hasPhoto && (photoUrl?.id === r.id ? (
                      <img src={photoUrl.url} alt={`Photo jointe à ${r.reference}`} style={{ maxWidth: 420, width: "100%", borderRadius: 4 }} />
                    ) : (
                      <button type="button" style={{ ...ghost, justifySelf: "start" }} onClick={() => void showPhoto(r.id)}>Voir la photo</button>
                    ))}
                    {r.messages.map((m) => (
                      <div key={m.id} style={{ fontSize: 14, color: "#2C3E50", borderLeft: `3px solid ${m.authorType === "CORO" ? "#C0392B" : "#ADB5BD"}`, paddingLeft: 8 }}>
                        <span style={{ fontSize: 12, color: "#6C757D" }}>{m.authorType === "CORO" ? "CORO" : m.authorName} · {fmt(m.createdAt)}</span>
                        <div style={{ whiteSpace: "pre-wrap" }}>{m.body}</div>
                      </div>
                    ))}
                    {!["DONE", "REFUSED", "CANCELLED"].includes(r.status) && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        <input style={{ ...input, flex: 1, minWidth: 200 }} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Écrire à CORO…" maxLength={2000} />
                        <button type="button" style={ghost} onClick={() => void sendReply(r.id)}>Envoyer</button>
                        {r.status === "RECEIVED" && (confirmCancel === r.id ? (
                          <>
                            <button type="button" style={{ ...ghost, color: "#C0392B", borderColor: "#C0392B" }} onClick={() => void cancel(r.id)}>Confirmer l’annulation</button>
                            <button type="button" style={ghost} onClick={() => setConfirmCancel(null)}>Garder</button>
                          </>
                        ) : (
                          <button type="button" style={ghost} onClick={() => setConfirmCancel(r.id)}>Annuler la demande</button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
