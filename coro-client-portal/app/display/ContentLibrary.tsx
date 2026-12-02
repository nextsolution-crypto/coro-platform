"use client";
/* eslint-disable @next/next/no-img-element -- authenticated blob previews are not optimizable by next/image */

import { FormEvent, useCallback, useEffect, useState } from "react";
import { apiDownload, apiGet, apiPost } from "../store/auth";

type Content = {
  id: string;
  source: "CORO" | "CLIENT";
  kind: "COMMUNICATION" | "SAFETY";
  sponsored: boolean;
  advertiserName: string | null;
  title: string;
  status: "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "RETIRED";
  validFrom: string | null;
  validUntil: string | null;
  targetBuildingIds: string[];
  submittedByName: string;
  reviewNote: string | null;
  createdAt: string;
};
type Library = {
  rotation: { enabled: boolean; planSeconds: number; communicationSeconds: number; safetySeconds: number };
  contents: Content[];
  coroContents: Content[];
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

const card: React.CSSProperties = {
  background: "#FFFFFF",
  border: "1px solid #E9ECEF",
  borderRadius: 6,
  padding: 20,
  marginTop: 16,
};
const input: React.CSSProperties = {
  width: "100%",
  border: "1px solid #CED4DA",
  borderRadius: 4,
  padding: "8px 10px",
  fontSize: 14,
  color: "#2C3E50",
  background: "#FFFFFF",
};
const label: React.CSSProperties = { display: "grid", gap: 4, fontSize: 13, color: "#6C757D" };
const button: React.CSSProperties = {
  background: "#C0392B",
  color: "#FFFFFF",
  border: 0,
  borderRadius: 4,
  padding: "9px 16px",
  fontWeight: 600,
  cursor: "pointer",
};
const ghost: React.CSSProperties = {
  background: "#FFFFFF",
  color: "#2C3E50",
  border: "1px solid #CED4DA",
  borderRadius: 4,
  padding: "6px 12px",
  cursor: "pointer",
  fontSize: 13,
};

function readAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
    reader.readAsDataURL(file);
  });
}

export default function ContentLibrary({ buildings }: { buildings: { id: string; name: string }[] }) {
  const [library, setLibrary] = useState<Library | null>(null);
  const [kind, setKind] = useState<Content["kind"]>("SAFETY");
  const [title, setTitle] = useState("");
  const [sponsored, setSponsored] = useState(false);
  const [advertiser, setAdvertiser] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [targets, setTargets] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ id: string; url: string } | null>(null);
  const [confirmRetire, setConfirmRetire] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLibrary(await apiGet("/client-portal/display/content"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chargement impossible.");
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage("");
    setError("");
    if (!file) return setError("Choisissez une image (PNG, JPEG ou WebP).");
    if (file.size > 8 * 1024 * 1024) return setError("Image trop lourde (8 Mo maximum).");
    setBusy(true);
    try {
      await apiPost("/client-portal/display/content", {
        kind,
        title,
        sponsored: kind === "COMMUNICATION" && sponsored,
        advertiserName: kind === "COMMUNICATION" && sponsored ? advertiser : null,
        validFrom: validFrom ? new Date(`${validFrom}T00:00:00`).toISOString() : null,
        validUntil: validUntil ? new Date(`${validUntil}T23:59:59`).toISOString() : null,
        targetBuildingIds: targets,
        fileBase64: await readAsBase64(file),
      });
      setMessage("Contenu envoyé. CORO doit l’approuver avant toute diffusion sur vos écrans.");
      setTitle("");
      setSponsored(false);
      setAdvertiser("");
      setValidFrom("");
      setValidUntil("");
      setTargets([]);
      setFile(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Envoi impossible.");
    } finally {
      setBusy(false);
    }
  };

  const showPreview = async (id: string) => {
    try {
      const downloaded = await apiDownload(`/client-portal/display/content/${id}/file`);
      setPreview({ id, url: URL.createObjectURL(downloaded.blob) });
    } catch {
      setError("Aperçu indisponible.");
    }
  };

  const retire = async (id: string) => {
    setConfirmRetire(null);
    try {
      await apiPost(`/client-portal/display/content/${id}/retire`, {});
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Retrait impossible.");
    }
  };

  const rotation = library?.rotation;
  const buildingName = (id: string) => buildings.find((b) => b.id === id)?.name ?? "Bâtiment";

  const row = (c: Content, removable: boolean) => {
    const status = STATUS[c.status];
    return (
      <li key={c.id} style={{ borderTop: "1px solid #F1F3F5", padding: "12px 0", display: "grid", gap: 6 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
          <strong style={{ color: "#2C3E50" }}>{c.title}</strong>
          <span style={{ fontSize: 12, fontWeight: 600, color: status.color, background: status.bg, borderRadius: 4, padding: "3px 8px" }}>
            {status.label}
          </span>
        </div>
        <span style={{ fontSize: 13, color: "#6C757D" }}>
          {KIND[c.kind]}
          {c.sponsored ? ` · Publicité — ${c.advertiserName ?? "annonceur"}` : ""}
          {" · "}
          {c.targetBuildingIds.length ? c.targetBuildingIds.map(buildingName).join(", ") : "Tous vos bâtiments"}
          {c.validUntil ? ` · jusqu’au ${new Date(c.validUntil).toLocaleDateString("fr-CA")}` : ""}
          {c.source === "CLIENT" ? ` · proposé par ${c.submittedByName}` : ""}
        </span>
        {c.status === "REJECTED" && c.reviewNote && (
          <span style={{ fontSize: 13, color: "#C0392B" }}>Raison de CORO : {c.reviewNote}</span>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" style={ghost} onClick={() => void showPreview(c.id)}>Aperçu</button>
          {removable && c.status !== "RETIRED" && (confirmRetire === c.id ? (
            <>
              <button type="button" style={{ ...ghost, color: "#C0392B", borderColor: "#C0392B" }} onClick={() => void retire(c.id)}>
                Confirmer le retrait
              </button>
              <button type="button" style={ghost} onClick={() => setConfirmRetire(null)}>Annuler</button>
            </>
          ) : (
            <button type="button" style={ghost} onClick={() => setConfirmRetire(c.id)}>Retirer</button>
          ))}
        </div>
        {preview?.id === c.id && (
          <div style={{ display: "grid", gap: 6 }}>
            <img src={preview.url} alt={`Aperçu de ${c.title}`} style={{ width: "100%", maxWidth: 640, borderRadius: 4, border: "1px solid #E9ECEF" }} />
            <button type="button" style={{ ...ghost, justifySelf: "start" }} onClick={() => setPreview(null)}>Fermer l’aperçu</button>
          </div>
        )}
      </li>
    );
  };

  return (
    <section style={card} data-testid="display-content-library">
      <h2 style={{ margin: 0, fontSize: 18, color: "#2C3E50" }}>Contenus d’affichage</h2>
      <p style={{ margin: "6px 0 0", fontSize: 14, color: "#6C757D" }}>
        Entre deux passages du plan, vos écrans peuvent diffuser de la communication, de la publicité et de la
        sensibilisation. Chaque contenu est approuvé par CORO avant d’être diffusé. En cas d’urgence ou d’exercice,
        seul le plan reste affiché.
      </p>
      {rotation && (
        <p style={{ margin: "10px 0 0", fontSize: 14, color: rotation.enabled ? "#1E7B4F" : "#8A6D1A" }}>
          {rotation.enabled
            ? `Rotation active : plan ${rotation.planSeconds} s · communication ${rotation.communicationSeconds} s · sensibilisation ${rotation.safetySeconds} s.`
            : "Rotation pas encore activée pour vos écrans : vos contenus approuvés seront diffusés dès son activation par CORO."}
        </p>
      )}

      <form onSubmit={submit} style={{ display: "grid", gap: 12, marginTop: 16, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <label style={label}>
          Type
          <select style={input} value={kind} onChange={(e) => setKind(e.target.value as Content["kind"])}>
            <option value="SAFETY">Sensibilisation</option>
            <option value="COMMUNICATION">Communication / publicité</option>
          </select>
        </label>
        <label style={label}>
          Titre
          <input style={input} value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={120} required />
        </label>
        {kind === "COMMUNICATION" && (
          <label style={{ ...label, alignContent: "end" }}>
            <span style={{ display: "flex", gap: 8, alignItems: "center", color: "#2C3E50" }}>
              <input type="checkbox" checked={sponsored} onChange={(e) => setSponsored(e.target.checked)} />
              Publicité d’un annonceur
            </span>
          </label>
        )}
        {kind === "COMMUNICATION" && sponsored && (
          <label style={label}>
            Annonceur
            <input style={input} value={advertiser} onChange={(e) => setAdvertiser(e.target.value)} maxLength={120} required />
          </label>
        )}
        <label style={label}>
          Début de diffusion (facultatif)
          <input style={input} type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
        </label>
        <label style={label}>
          Fin de diffusion (facultatif)
          <input style={input} type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </label>
        <label style={label}>
          Image (PNG, JPEG ou WebP, format écran 16:9 conseillé)
          <input style={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
        </label>
        {buildings.length > 1 && (
          <fieldset style={{ border: "1px solid #E9ECEF", borderRadius: 4, padding: 10, gridColumn: "1 / -1" }}>
            <legend style={{ fontSize: 13, color: "#6C757D" }}>Bâtiments (aucun coché = tous)</legend>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
              {buildings.map((b) => (
                <label key={b.id} style={{ display: "flex", gap: 6, fontSize: 14, color: "#2C3E50" }}>
                  <input
                    type="checkbox"
                    checked={targets.includes(b.id)}
                    onChange={(e) => setTargets((t) => (e.target.checked ? [...t, b.id] : t.filter((x) => x !== b.id)))}
                  />
                  {b.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div style={{ gridColumn: "1 / -1" }}>
          <button type="submit" style={{ ...button, opacity: busy ? 0.6 : 1 }} disabled={busy}>
            {busy ? "Envoi…" : "Envoyer à CORO pour approbation"}
          </button>
        </div>
      </form>
      {message && <p role="status" style={{ color: "#1E7B4F", fontSize: 14 }}>{message}</p>}
      {error && <p role="alert" style={{ color: "#C0392B", fontSize: 14 }}>{error}</p>}

      <h3 style={{ margin: "20px 0 4px", fontSize: 15, color: "#2C3E50" }}>Vos contenus</h3>
      {library && library.contents.length === 0 ? (
        <p style={{ fontSize: 14, color: "#6C757D" }}>Aucun contenu proposé pour le moment.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{library?.contents.map((c) => row(c, true))}</ul>
      )}

      {library && library.coroContents.length > 0 && (
        <>
          <h3 style={{ margin: "20px 0 4px", fontSize: 15, color: "#2C3E50" }}>Contenus CORO diffusés sur vos écrans</h3>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{library.coroContents.map((c) => row(c, false))}</ul>
        </>
      )}
    </section>
  );
}
