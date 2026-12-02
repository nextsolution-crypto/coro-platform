"use client";
/* eslint-disable @next/next/no-img-element -- authenticated blob previews are not optimizable by next/image */

import { FormEvent, useCallback, useEffect, useState } from "react";
import api from "@/lib/api";

type Content = {
  id: string;
  source: "CORO" | "CLIENT";
  kind: "COMMUNICATION" | "SAFETY";
  sponsored: boolean;
  advertiserName: string | null;
  title: string;
  status: "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "RETIRED";
  validUntil: string | null;
  targetBuildingIds: string[];
  submittedByName: string;
  reviewNote: string | null;
};
type ClientRotation = {
  clientId: string;
  clientName: string;
  buildings: { id: string; name: string }[];
  rotation: {
    enabled: boolean;
    planSeconds: number;
    communicationSeconds: number;
    safetySeconds: number;
    includeCoroContent: boolean;
  };
  contents: Content[];
};

const STATUS: Record<Content["status"], { label: string; color: string; bg: string }> = {
  PENDING_REVIEW: { label: "En attente d’approbation CORO", color: "#8A6D1A", bg: "#FFF6DB" },
  APPROVED: { label: "Approuvé — diffusé", color: "#1E7B4F", bg: "#E6F6EE" },
  REJECTED: { label: "Refusé par CORO", color: "#C0392B", bg: "#FDECEA" },
  RETIRED: { label: "Retiré", color: "#6C757D", bg: "#F1F3F5" },
};
const KIND: Record<Content["kind"], string> = {
  COMMUNICATION: "Communication / publicité",
  SAFETY: "Sensibilisation",
};
const card: React.CSSProperties = { background: "#FFFFFF", border: "1px solid #E9ECEF", borderRadius: 6, padding: 20, marginTop: 20 };
const input: React.CSSProperties = { width: "100%", border: "1px solid #CED4DA", borderRadius: 4, padding: "7px 10px", fontSize: 14, color: "#2C3E50", background: "#FFFFFF" };
const label: React.CSSProperties = { display: "grid", gap: 4, fontSize: 13, color: "#6C757D" };
const ghost: React.CSSProperties = { background: "#FFFFFF", color: "#2C3E50", border: "1px solid #CED4DA", borderRadius: 4, padding: "5px 11px", cursor: "pointer", fontSize: 13 };
const primary: React.CSSProperties = { background: "#C0392B", color: "#FFFFFF", border: 0, borderRadius: 4, padding: "8px 14px", fontWeight: 600, cursor: "pointer" };

const errorText = (cause: unknown, fallback: string) => {
  const data = (cause as { response?: { data?: { message?: string | string[] } } })?.response?.data;
  const message = Array.isArray(data?.message) ? data?.message[0] : data?.message;
  return message || fallback;
};

function readAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
    reader.readAsDataURL(file);
  });
}

/** Contenus de rotation des clients : ce que le client propose dans son portail, ce que CORO a décidé. */
export default function RotationContents({ organizationId }: { organizationId: string }) {
  const [clients, setClients] = useState<ClientRotation[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [openForm, setOpenForm] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; url: string } | null>(null);
  const [confirmRetire, setConfirmRetire] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ kind: "SAFETY", title: "", sponsored: false, advertiser: "", validUntil: "", targets: [] as string[] });
  const [file, setFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<ClientRotation[]>(`/organizations/${organizationId}/display-content`);
      setClients(data);
    } catch (cause) {
      setError(errorText(cause, "Contenus d’affichage indisponibles."));
    }
  }, [organizationId]);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);

  const showPreview = async (id: string) => {
    try {
      const { data } = await api.get(`/organizations/${organizationId}/display-content/${id}/file`, { responseType: "blob" });
      setPreview({ id, url: URL.createObjectURL(data as Blob) });
    } catch {
      setError("Aperçu indisponible.");
    }
  };

  const retire = async (id: string) => {
    setConfirmRetire(null);
    try {
      await api.post(`/organizations/${organizationId}/display-content/${id}/retire`, {});
      await load();
    } catch (cause) {
      setError(errorText(cause, "Retrait impossible."));
    }
  };

  const submit = async (event: FormEvent, clientId: string) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!file) return setError("Choisissez une image (PNG, JPEG ou WebP).");
    setBusy(true);
    try {
      await api.post(`/organizations/${organizationId}/display-content/clients/${clientId}`, {
        kind: form.kind,
        title: form.title,
        sponsored: form.kind === "COMMUNICATION" && form.sponsored,
        advertiserName: form.kind === "COMMUNICATION" && form.sponsored ? form.advertiser : null,
        validUntil: form.validUntil ? new Date(`${form.validUntil}T23:59:59`).toISOString() : null,
        targetBuildingIds: form.targets,
        fileBase64: await readAsBase64(file),
      });
      setMessage("Contenu ajouté. Il sera diffusé après l’approbation de CORO ; le client le voit déjà dans son portail.");
      setOpenForm(null);
      setForm({ kind: "SAFETY", title: "", sponsored: false, advertiser: "", validUntil: "", targets: [] });
      setFile(null);
      await load();
    } catch (cause) {
      setError(errorText(cause, "Ajout impossible."));
    } finally {
      setBusy(false);
    }
  };

  if (!clients.length && !error) return null;

  return (
    <section style={card} data-testid="display-rotation-contents">
      <h2 style={{ margin: 0, fontSize: 18, color: "#2C3E50" }}>Rotation des écrans — communication et sensibilisation</h2>
      <p style={{ margin: "6px 0 0", fontSize: 14, color: "#6C757D" }}>
        Les contenus proposés par vos clients dans leur portail et ceux que vous ajoutez ici sont approuvés par CORO
        avant diffusion. Pendant un incident ou un exercice, seul le plan reste à l’écran.
      </p>
      {message && <p role="status" style={{ color: "#1E7B4F", fontSize: 14 }}>{message}</p>}
      {error && <p role="alert" style={{ color: "#C0392B", fontSize: 14 }}>{error}</p>}

      {clients.map((client) => (
        <div key={client.clientId} style={{ borderTop: "1px solid #E9ECEF", marginTop: 16, paddingTop: 14 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <strong style={{ color: "#2C3E50" }}>{client.clientName}</strong>
              <div style={{ fontSize: 13, color: client.rotation.enabled ? "#1E7B4F" : "#8A6D1A" }}>
                {client.rotation.enabled
                  ? `Rotation active : plan ${client.rotation.planSeconds} s · communication ${client.rotation.communicationSeconds} s · sensibilisation ${client.rotation.safetySeconds} s`
                  : "Rotation non activée par CORO : les écrans affichent le plan seul."}
              </div>
            </div>
            <button type="button" style={ghost} onClick={() => setOpenForm(openForm === client.clientId ? null : client.clientId)}>
              {openForm === client.clientId ? "Fermer" : "Ajouter un contenu"}
            </button>
          </div>

          {openForm === client.clientId && (
            <form onSubmit={(e) => void submit(e, client.clientId)} style={{ display: "grid", gap: 10, marginTop: 12, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
              <label style={label}>
                Type
                <select style={input} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                  <option value="SAFETY">Sensibilisation</option>
                  <option value="COMMUNICATION">Communication / publicité</option>
                </select>
              </label>
              <label style={label}>
                Titre
                <input style={input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} minLength={3} maxLength={120} required />
              </label>
              {form.kind === "COMMUNICATION" && (
                <label style={{ ...label, alignContent: "end" }}>
                  <span style={{ display: "flex", gap: 6, color: "#2C3E50" }}>
                    <input type="checkbox" checked={form.sponsored} onChange={(e) => setForm({ ...form, sponsored: e.target.checked })} />
                    Publicité d’un annonceur
                  </span>
                </label>
              )}
              {form.kind === "COMMUNICATION" && form.sponsored && (
                <label style={label}>
                  Annonceur
                  <input style={input} value={form.advertiser} onChange={(e) => setForm({ ...form, advertiser: e.target.value })} required />
                </label>
              )}
              <label style={label}>
                Fin de diffusion (facultatif)
                <input style={input} type="date" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} />
              </label>
              <label style={label}>
                Image (PNG, JPEG ou WebP)
                <input style={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
              </label>
              {client.buildings.length > 1 && (
                <fieldset style={{ border: "1px solid #E9ECEF", borderRadius: 4, padding: 8, gridColumn: "1 / -1" }}>
                  <legend style={{ fontSize: 13, color: "#6C757D" }}>Bâtiments (aucun coché = tous)</legend>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                    {client.buildings.map((b) => (
                      <label key={b.id} style={{ display: "flex", gap: 6, fontSize: 14, color: "#2C3E50" }}>
                        <input
                          type="checkbox"
                          checked={form.targets.includes(b.id)}
                          onChange={(e) => setForm({ ...form, targets: e.target.checked ? [...form.targets, b.id] : form.targets.filter((x) => x !== b.id) })}
                        />
                        {b.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <div style={{ gridColumn: "1 / -1" }}>
                <button type="submit" style={{ ...primary, opacity: busy ? 0.6 : 1 }} disabled={busy}>
                  {busy ? "Envoi…" : "Ajouter pour approbation CORO"}
                </button>
              </div>
            </form>
          )}

          {client.contents.length === 0 ? (
            <p style={{ fontSize: 14, color: "#6C757D", margin: "10px 0 0" }}>Aucun contenu pour ce client.</p>
          ) : (
            <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
              {client.contents.map((c) => {
                const status = STATUS[c.status];
                return (
                  <li key={c.id} style={{ padding: "10px 0", borderTop: "1px solid #F1F3F5", display: "grid", gap: 5 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between" }}>
                      <span style={{ color: "#2C3E50", fontWeight: 600 }}>{c.title}</span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: status.color, background: status.bg, borderRadius: 4, padding: "3px 8px" }}>{status.label}</span>
                    </div>
                    <span style={{ fontSize: 13, color: "#6C757D" }}>
                      {c.source === "CORO" ? "Bibliothèque CORO" : `Proposé par ${c.submittedByName}`} · {KIND[c.kind]}
                      {c.sponsored ? ` · Publicité — ${c.advertiserName ?? "annonceur"}` : ""}
                      {c.validUntil ? ` · jusqu’au ${new Date(c.validUntil).toLocaleDateString("fr-CA")}` : ""}
                    </span>
                    {c.status === "REJECTED" && c.reviewNote && <span style={{ fontSize: 13, color: "#C0392B" }}>Raison de CORO : {c.reviewNote}</span>}
                    <div style={{ display: "flex", gap: 8 }}>
                      <button type="button" style={ghost} onClick={() => void showPreview(c.id)}>Aperçu</button>
                      {c.source === "CLIENT" && c.status !== "RETIRED" && (confirmRetire === c.id ? (
                        <>
                          <button type="button" style={{ ...ghost, color: "#C0392B", borderColor: "#C0392B" }} onClick={() => void retire(c.id)}>Confirmer le retrait</button>
                          <button type="button" style={ghost} onClick={() => setConfirmRetire(null)}>Annuler</button>
                        </>
                      ) : (
                        <button type="button" style={ghost} onClick={() => setConfirmRetire(c.id)}>Retirer</button>
                      ))}
                    </div>
                    {preview?.id === c.id && (
                      <div style={{ display: "grid", gap: 6 }}>
                        <img src={preview.url} alt={`Aperçu de ${c.title}`} style={{ width: "100%", maxWidth: 560, border: "1px solid #E9ECEF", borderRadius: 4 }} />
                        <button type="button" style={{ ...ghost, justifySelf: "start" }} onClick={() => setPreview(null)}>Fermer l’aperçu</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}
