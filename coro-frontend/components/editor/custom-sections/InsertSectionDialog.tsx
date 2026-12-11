"use client";

import { useEffect, useRef, useState } from "react";
import api from "@/lib/api";

const C = { text: "#2C3E50", muted: "#6C757D", border: "#DEE2E6", red: "#C0392B", soft: "#F8F9FA" };

export type InsertDraft = {
  titleFr: string;
  titleEn: string;
  htmlFr: string;
  htmlEn: string;
  scope: "DOCUMENT" | "CLIENT";
  origin: { type: "TEMPLATE" | "COPY"; id: string } | null;
};

type Template = { id: string; documentType: string | null; titleFr: string; titleEn: string; htmlFr: string; htmlEn: string };
type Source = {
  projectId: string;
  projectName: string;
  year: number;
  documentType: string;
  buildingName: string;
  sections: Array<{ id: string; titleFr: string; titleEn: string; htmlFr: string; htmlEn: string }>;
};

const STARTER_TABLE =
  "<h3>Intertitre</h3><p></p><table><tbody>" +
  "<tr><th><p>Colonne 1</p></th><th><p>Colonne 2</p></th><th><p>Colonne 3</p></th></tr>" +
  "<tr><td><p></p></td><td><p></p></td><td><p></p></td></tr>" +
  "<tr><td><p></p></td><td><p></p></td><td><p></p></td></tr>" +
  "<tr><td><p></p></td><td><p></p></td><td><p></p></td></tr>" +
  "</tbody></table>";

type Choice = "blank" | "table" | "library" | "copy";

const CHOICES: Array<{ id: Choice; title: string; desc: string }> = [
  { id: "blank", title: "Section vide", desc: "Une page blanche avec la barre d’outils." },
  { id: "table", title: "Texte et tableau", desc: "Intertitre, paragraphe et un tableau 3 × 4 prêt à remplir." },
  { id: "library", title: "Depuis la bibliothèque", desc: "Une section modèle de votre organisation (FR et EN déjà rédigés)." },
  { id: "copy", title: "Copier d’un autre document", desc: "Reprendre une section personnalisée d’un autre document de ce client." },
];

const excerpt = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);

export default function InsertSectionDialog({
  projectId,
  documentType,
  positionLabel,
  nextNumber,
  onCancel,
  onCreate,
}: {
  projectId: string;
  documentType: string;
  positionLabel: string;
  nextNumber: string | null;
  onCancel: () => void;
  onCreate: (draft: InsertDraft) => Promise<void>;
}) {
  const [choice, setChoice] = useState<Choice>("blank");
  const [titleFr, setTitleFr] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [enTouched, setEnTouched] = useState(false);
  const [scope, setScope] = useState<"DOCUMENT" | "CLIENT">("DOCUMENT");
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [sources, setSources] = useState<Source[] | null>(null);
  const [picked, setPicked] = useState<{ type: "TEMPLATE" | "COPY"; id: string; htmlFr: string; htmlEn: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [translating, setTranslating] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstFieldRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  useEffect(() => {
    if (choice === "library" && templates === null)
      api
        .get(`/generator/custom-section-templates`, { params: { documentType } })
        .then((r) => setTemplates(r.data || []))
        .catch(() => setTemplates([]));
    if (choice === "copy" && sources === null)
      api
        .get(`/generator/custom-sections/sources/${projectId}`)
        .then((r) => setSources(r.data || []))
        .catch(() => setSources([]));
  }, [choice, templates, sources, documentType, projectId]);

  const proposeTitle = async () => {
    if (enTouched || !titleFr.trim() || picked) return;
    setTranslating(true);
    try {
      const r = await api.post(`/generator/custom-sections/translate/${projectId}`, { titleFr, htmlFr: "" });
      if (!enTouched && r.data?.titleEn) setTitleEn(r.data.titleEn);
    } catch {
      /* proposition facultative */
    } finally {
      setTranslating(false);
    }
  };

  const pick = (type: "TEMPLATE" | "COPY", item: { id: string; titleFr: string; titleEn: string; htmlFr: string; htmlEn: string }) => {
    setPicked({ type, id: item.id, htmlFr: item.htmlFr, htmlEn: item.htmlEn });
    setTitleFr(item.titleFr);
    setTitleEn(item.titleEn);
    setEnTouched(true);
  };

  const submit = async () => {
    if (!titleFr.trim()) {
      setError("Le titre en français est requis.");
      firstFieldRef.current?.focus();
      return;
    }
    if ((choice === "library" || choice === "copy") && !picked) {
      setError(choice === "library" ? "Choisissez un modèle." : "Choisissez une section à copier.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onCreate({
        titleFr: titleFr.trim(),
        titleEn: titleEn.trim(),
        htmlFr: picked ? picked.htmlFr : choice === "table" ? STARTER_TABLE : "",
        htmlEn: picked ? picked.htmlEn : "",
        scope,
        origin: picked ? { type: picked.type, id: picked.id } : null,
      });
    } catch (e) {
      const message = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(message || "La section n’a pas pu être créée.");
      setBusy(false);
    }
  };

  const field = { width: "100%", boxSizing: "border-box" as const, height: 38, border: `1px solid ${C.border}`, borderRadius: 4, padding: "0 10px", fontSize: 14, color: C.text };
  const kicker = { fontSize: 12, fontWeight: 700, letterSpacing: ".06em", color: C.muted, margin: "18px 0 8px" };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(44,62,80,.45)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cs-insert-title"
        style={{ width: "100%", maxWidth: 660, maxHeight: "90vh", overflowY: "auto", background: "#FFFFFF", borderRadius: 6, boxShadow: "0 20px 48px rgba(0,0,0,.25)" }}
      >
        <div style={{ padding: "20px 24px 12px", borderBottom: "1px solid #E9ECEF" }}>
          <h2 id="cs-insert-title" style={{ margin: 0, fontSize: 18, color: C.text }}>Insérer une section</h2>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted }}>
            {positionLabel}
            {nextNumber && (
              <>
                {" "}Elle deviendra la section <strong style={{ color: C.red }}>{nextNumber}</strong>.
              </>
            )}
          </p>
        </div>

        <div style={{ padding: "18px 24px" }}>
          <div style={{ ...kicker, marginTop: 0 }} id="cs-start-label">POINT DE DÉPART</div>
          <div role="radiogroup" aria-labelledby="cs-start-label" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
            {CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={choice === c.id}
                onClick={() => {
                  setChoice(c.id);
                  setPicked(null);
                  setError("");
                }}
                style={{ textAlign: "left", padding: 14, borderRadius: 6, background: "#FFFFFF", border: choice === c.id ? `2px solid ${C.red}` : `1px solid ${C.border}`, minHeight: 80, cursor: "pointer" }}
              >
                <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{c.title}</div>
                <div style={{ fontSize: 12, color: C.muted, marginTop: 4, lineHeight: 1.45 }}>{c.desc}</div>
              </button>
            ))}
          </div>

          {choice === "library" && (
            <div style={{ marginTop: 12, border: `1px solid ${C.border}`, borderRadius: 6, maxHeight: 220, overflowY: "auto" }}>
              {templates === null && <p style={{ margin: 12, fontSize: 13, color: C.muted }}>Chargement…</p>}
              {templates?.length === 0 && (
                <p style={{ margin: 12, fontSize: 13, color: C.muted }}>
                  La bibliothèque est vide. Dans une section, « Enregistrer comme modèle » l’ajoute ici pour toute l’organisation.
                </p>
              )}
              {templates?.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => pick("TEMPLATE", t)}
                  aria-pressed={picked?.id === t.id}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 12px", border: 0, borderBottom: "1px solid #F1F3F5", background: picked?.id === t.id ? "#FDEDEC" : "#FFFFFF", cursor: "pointer" }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>
                    {t.titleFr} {t.documentType && <span style={{ fontSize: 11, color: C.muted, fontWeight: 600 }}>· {t.documentType}</span>}
                    {!t.htmlEn && <span style={{ fontSize: 11, color: "#B9770E", fontWeight: 600 }}> · sans version anglaise</span>}
                  </div>
                  <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{excerpt(t.htmlFr) || "Aucun contenu"}</div>
                </button>
              ))}
            </div>
          )}

          {choice === "copy" && (
            <div style={{ marginTop: 12, border: `1px solid ${C.border}`, borderRadius: 6, maxHeight: 240, overflowY: "auto" }}>
              {sources === null && <p style={{ margin: 12, fontSize: 13, color: C.muted }}>Chargement…</p>}
              {sources?.length === 0 && (
                <p style={{ margin: 12, fontSize: 13, color: C.muted }}>Aucun autre document de ce client n’a de section personnalisée.</p>
              )}
              {sources?.map((doc) => (
                <div key={doc.projectId}>
                  <div style={{ padding: "8px 12px", background: C.soft, fontSize: 12, fontWeight: 700, color: C.muted }}>
                    {doc.documentType} {doc.year} — {doc.projectName}
                    {doc.buildingName ? ` · ${doc.buildingName}` : ""}
                  </div>
                  {doc.sections.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => pick("COPY", s)}
                      aria-pressed={picked?.id === s.id}
                      style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 12px", border: 0, borderBottom: "1px solid #F1F3F5", background: picked?.id === s.id ? "#FDEDEC" : "#FFFFFF", cursor: "pointer" }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{s.titleFr}</div>
                      <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{excerpt(s.htmlFr) || "Aucun contenu"}</div>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          <div style={kicker}>TITRE</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
            <div>
              <label htmlFor="cs-title-fr" style={{ display: "block", fontSize: 12, color: C.muted, marginBottom: 4 }}>
                Français <span style={{ color: C.red }}>*</span>
              </label>
              <input id="cs-title-fr" ref={firstFieldRef} value={titleFr} maxLength={200} onChange={(e) => setTitleFr(e.target.value)} onBlur={proposeTitle} style={field} />
            </div>
            <div>
              <label htmlFor="cs-title-en" style={{ display: "block", fontSize: 12, color: C.muted, marginBottom: 4 }}>
                Anglais {translating ? "(traduction…)" : "(proposé d’office, à relire)"}
              </label>
              <input
                id="cs-title-en"
                value={titleEn}
                maxLength={200}
                onChange={(e) => {
                  setTitleEn(e.target.value);
                  setEnTouched(true);
                }}
                style={field}
              />
            </div>
          </div>

          <div style={kicker} id="cs-scope-label">OÙ L’APPLIQUER</div>
          <div role="radiogroup" aria-labelledby="cs-scope-label">
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, padding: "4px 0", color: C.text }}>
              <input type="radio" name="cs-scope" checked={scope === "DOCUMENT"} onChange={() => setScope("DOCUMENT")} /> Ce document seulement
            </label>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, padding: "4px 0", color: C.text }}>
              <input type="radio" name="cs-scope" checked={scope === "CLIENT"} onChange={() => setScope("CLIENT")} /> Aussi les autres documents de ce client (même type, en cours de rédaction, même emplacement)
            </label>
          </div>

          {error && (
            <p role="alert" style={{ margin: "14px 0 0", fontSize: 13, color: C.red }}>
              {error}
            </p>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, padding: "14px 24px", background: C.soft, borderTop: "1px solid #E9ECEF", flexWrap: "wrap" }}>
          <button type="button" onClick={onCancel} style={{ height: 38, padding: "0 16px", border: `1px solid ${C.border}`, borderRadius: 4, background: "#FFFFFF", color: C.muted, fontSize: 13 }}>
            Annuler
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            style={{ height: 38, padding: "0 18px", border: 0, borderRadius: 4, background: C.red, color: "#FFFFFF", fontSize: 13, fontWeight: 600, opacity: busy ? 0.6 : 1 }}
          >
            {busy ? "Création…" : "Créer et modifier"}
          </button>
        </div>
      </div>
    </div>
  );
}
