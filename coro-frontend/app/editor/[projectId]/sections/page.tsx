"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import api from "@/lib/api";
import { sessionMarker } from "@/lib/session";
import RichTextEditor from "@/components/editor/custom-sections/RichTextEditor";
import InsertSectionDialog, { type InsertDraft } from "@/components/editor/custom-sections/InsertSectionDialog";

// ============================================================
// Sections personnalisées : insérer n'importe où dans le PMU, le PSI ou
// le PCA une section rédigée dans un éditeur visuel. Le plan affiché est
// celui du PDF (numéros réels, sommaire), recalculé après chaque changement.
// ============================================================

const C = {
  bg: "#F8F9FA",
  card: "#FFFFFF",
  text: "#2C3E50",
  muted: "#6C757D",
  faint: "#ADB5BD",
  border: "#DEE2E6",
  line: "#E9ECEF",
  red: "#C0392B",
  redHover: "#A93226",
  redSoft: "#FDEDEC",
  green: "#27AE60",
  amber: "#B9770E",
};

type EnStatus = "MISSING" | "TO_REVIEW" | "REVIEWED";
type CustomSection = {
  id: string;
  module: number;
  after: string | null;
  titleFr: string;
  titleEn: string;
  htmlFr: string;
  htmlEn: string;
  enStatus: EnStatus;
  updatedAt: string;
};
type OutlineItem = { id: string; kind: "base" | "custom"; number: string | null; originalNumber?: string | null; title: string };
type OutlineModule = { seq: number; module: number; title: string; items: OutlineItem[] };
type Outline = { documentType: string; modules: OutlineModule[] };
type Draft = { titleFr: string; titleEn: string; htmlFr: string; htmlEn: string; enStatus: EnStatus };
type InsertPoint = { module: number; after: string | null; label: string; nextNumber: string | null };

const EDITABLE = ["DRAFT", "IN_PROGRESS"];
type ApiError = { response?: { status?: number; data?: { message?: string } } };
const errorStatus = (e: unknown) => (e as ApiError)?.response?.status;
const errorMessage = (e: unknown) => (e as ApiError)?.response?.data?.message;

const textOf = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const EN_LABEL: Record<EnStatus, { text: string; color: string }> = {
  MISSING: { text: "traduite à l’export", color: C.muted },
  TO_REVIEW: { text: "à relire", color: C.amber },
  REVIEWED: { text: "relue", color: C.green },
};

export default function CustomSectionsPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params?.projectId as string;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- charge utile du document (contenu libre)
  const [doc, setDoc] = useState<any>(null);
  const [outline, setOutline] = useState<Outline | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [insertAt, setInsertAt] = useState<InsertPoint | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<"fr" | "en">("fr");
  const [busy, setBusy] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [previewing, setPreviewing] = useState<"fr" | "en" | null>(null);

  const load = useCallback(async () => {
    const [docRes, outlineRes] = await Promise.all([
      api.get(`/generator/document/${projectId}`),
      api.get(`/projects/${projectId}/export/outline`),
    ]);
    setDoc(docRes.data);
    setOutline(outlineRes.data);
    return docRes.data;
  }, [projectId]);

  useEffect(() => {
    if (!sessionMarker()) {
      router.push("/login");
      return;
    }
    let cancelled = false;
    const start = async () => {
      try {
        await load();
      } catch (e) {
        if (!cancelled) setError(errorStatus(e) === 404 ? "Ce document n’a pas encore été généré." : "Le document n’a pas pu être chargé.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void start();
    return () => {
      cancelled = true;
    };
  }, [load, router]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const customs: CustomSection[] = useMemo(() => (Array.isArray(doc?.content?.customSections) ? doc.content.customSections : []), [doc]);
  const customById = useMemo(() => new Map(customs.map((c) => [c.id, c])), [customs]);
  const editable = !!doc && EDITABLE.includes(doc.project?.status) && EDITABLE.includes(doc.status);
  const documentType: string = doc?.project?.documentType || outline?.documentType || "";

  const renumbered = useMemo(
    () =>
      (outline?.modules || []).flatMap((m) =>
        m.items.filter((i) => i.kind === "base" && i.number && i.originalNumber && i.number !== i.originalNumber),
      ),
    [outline],
  );

  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 5000);
  };

  const apiError = (e: unknown, fallback: string) => {
    if (errorStatus(e) === 409) return "Le document a été modifié dans une autre session. La page a été rechargée : vérifiez avant de reprendre.";
    if (errorStatus(e) === 403) return "Ce document est en lecture seule (en approbation ou approuvé).";
    return errorMessage(e) || fallback;
  };

  const confirmLeaveEditing = () => !dirty || window.confirm("Des modifications ne sont pas enregistrées. Les abandonner ?");

  const openEditor = (section: CustomSection) => {
    if (editingId !== section.id && !confirmLeaveEditing()) return;
    setEditingId(section.id);
    setDraft({ titleFr: section.titleFr, titleEn: section.titleEn, htmlFr: section.htmlFr, htmlEn: section.htmlEn, enStatus: section.enStatus });
    setTab("fr");
    setDirty(false);
  };

  const closeEditor = () => {
    if (!confirmLeaveEditing()) return;
    setEditingId(null);
    setDraft(null);
    setDirty(false);
  };

  const update = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
  };

  // ── Actions ────────────────────────────────────────────────

  const run = async (fn: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(apiError(e, fallback));
      if (errorStatus(e) === 409) await load().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  const createSection = async (d: InsertDraft) => {
    if (!insertAt || !doc) return;
    const res = await api.post(`/generator/document/${doc.id}/custom-sections`, {
      module: insertAt.module,
      after: insertAt.after,
      titleFr: d.titleFr,
      titleEn: d.titleEn,
      htmlFr: d.htmlFr,
      htmlEn: d.htmlEn,
      enStatus: d.htmlEn || d.titleEn ? "TO_REVIEW" : "MISSING",
      scope: d.scope,
      origin: d.origin,
      expectedLockVersion: doc.lockVersion,
    });
    setInsertAt(null);
    await load();
    const created: CustomSection = res.data.section;
    setEditingId(created.id);
    setDraft({ titleFr: created.titleFr, titleEn: created.titleEn, htmlFr: created.htmlFr, htmlEn: created.htmlEn, enStatus: created.enStatus });
    setTab("fr");
    setDirty(false);
    const p = res.data.propagated;
    flash(
      p
        ? `Section ajoutée. Autres documents du client : ${p.applied} mis à jour${p.skipped ? `, ${p.skipped} non modifiables (approuvés ou en approbation)` : ""}.`
        : "Section ajoutée.",
    );
    window.setTimeout(() => document.getElementById(`item-${created.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  };

  const save = () =>
    run(async () => {
      if (!editingId || !draft || !doc) return;
      await api.put(`/generator/document/${doc.id}/custom-sections/${editingId}`, { ...draft, expectedLockVersion: doc.lockVersion });
      await load();
      setDirty(false);
      flash("Section enregistrée.");
    }, "La section n’a pas pu être enregistrée.");

  const move = (section: CustomSection, after: string | null, module: number) =>
    run(async () => {
      if (!doc) return;
      await api.put(`/generator/document/${doc.id}/custom-sections/${section.id}/position`, { module, after, expectedLockVersion: doc.lockVersion });
      await load();
      window.setTimeout(() => document.getElementById(`item-${section.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
    }, "La section n’a pas pu être déplacée.");

  const remove = (section: CustomSection) => {
    if (!window.confirm(`Retirer la section « ${section.titleFr} » du document ? Elle reste dans l’historique des versions.`)) return;
    run(async () => {
      if (!doc) return;
      await api.delete(`/generator/document/${doc.id}/custom-sections/${section.id}`, { data: { expectedLockVersion: doc.lockVersion } });
      if (editingId === section.id) {
        setEditingId(null);
        setDraft(null);
        setDirty(false);
      }
      await load();
      flash("Section retirée. La numérotation a été mise à jour.");
    }, "La section n’a pas pu être retirée.");
  };

  const saveAsTemplate = () =>
    run(async () => {
      if (!draft) return;
      await api.post(`/generator/custom-section-templates`, { ...draft, documentType });
      flash("Modèle ajouté à la bibliothèque de l’organisation.");
    }, "Le modèle n’a pas pu être enregistré.");

  const proposeEnglish = async (force = false) => {
    if (!draft) return;
    if (!force && (draft.htmlEn || !textOf(draft.htmlFr))) return;
    setTranslating(true);
    setError("");
    try {
      const r = await api.post(`/generator/custom-sections/translate/${projectId}`, { titleFr: draft.titleFr, htmlFr: draft.htmlFr });
      update({ titleEn: r.data.titleEn || draft.titleEn, htmlEn: r.data.htmlEn || "", enStatus: "TO_REVIEW" });
    } catch (e) {
      setError(apiError(e, "La traduction n’a pas pu être proposée. La section sera traduite à l’export anglais."));
    } finally {
      setTranslating(false);
    }
  };

  const preview = async (lang: "fr" | "en") => {
    setPreviewing(lang);
    try {
      const order = documentType === "PCA" ? [1, 2, 3, 4, 5, 6, 7, 8] : (outline?.modules || []).map((m) => m.module);
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/projects/${projectId}/export`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sessionMarker()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ selectedModules: order, moduleOrder: order, language: lang, isPreview: true }),
      });
      if (!res.ok) throw new Error("preview");
      const url = URL.createObjectURL(await res.blob());
      window.open(url, "_blank");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError("L’aperçu PDF n’a pas pu être produit.");
    } finally {
      setPreviewing(null);
    }
  };

  // ── Positions ──────────────────────────────────────────────

  const nextNumberAt = (mod: OutlineModule, after: string | null) => {
    if (after === null) return `${mod.seq}.1`;
    const idx = mod.items.findIndex((i) => i.id === after);
    for (let k = idx; k >= 0; k--) {
      const n = mod.items[k].number;
      if (n) return `${mod.seq}.${Number(n.split(".")[1]) + 1}`;
    }
    return `${mod.seq}.1`;
  };

  const openInsert = (mod: OutlineModule, after: string | null) => {
    if (!confirmLeaveEditing()) return;
    const prev = after ? mod.items.find((i) => i.id === after) : null;
    const idx = after ? mod.items.findIndex((i) => i.id === after) : -1;
    const next = mod.items[idx + 1];
    const label = prev
      ? next
        ? `Entre « ${prev.number ? `${prev.number} ` : ""}${prev.title} » et « ${next.number ? `${next.number} ` : ""}${next.title} ».`
        : `Après « ${prev.number ? `${prev.number} ` : ""}${prev.title} », en fin du module ${mod.seq}.`
      : `Au début du module ${mod.seq} — ${mod.title}.`;
    setInsertAt({ module: mod.module, after, label, nextNumber: nextNumberAt(mod, after) });
  };

  const moveUp = (mod: OutlineModule, modIdx: number, section: CustomSection) => {
    const idx = mod.items.findIndex((i) => i.id === section.id);
    if (idx > 0) {
      const target = mod.items[idx - 2];
      return move(section, target ? target.id : null, mod.module);
    }
    const prevMod = outline?.modules[modIdx - 1];
    if (!prevMod) return;
    const last = [...prevMod.items].reverse().find((i) => i.id !== section.id);
    return move(section, last ? last.id : null, prevMod.module);
  };

  const moveDown = (mod: OutlineModule, modIdx: number, section: CustomSection) => {
    const idx = mod.items.findIndex((i) => i.id === section.id);
    const next = mod.items[idx + 1];
    if (next) return move(section, next.id, mod.module);
    const nextMod = outline?.modules[modIdx + 1];
    if (!nextMod) return;
    return move(section, null, nextMod.module);
  };

  // ── Rendu ──────────────────────────────────────────────────

  if (loading)
    return (
      <main style={{ minHeight: "100vh", background: C.bg, padding: 32, color: C.muted, fontSize: 14 }}>Chargement du plan du document…</main>
    );

  if (!doc || !outline)
    return (
      <main style={{ minHeight: "100vh", background: C.bg, padding: 32 }}>
        <p role="alert" style={{ color: C.red, fontSize: 14 }}>{error || "Document introuvable."}</p>
        <button type="button" onClick={() => router.push(`/projects/${projectId}`)} style={{ marginTop: 12, height: 36, padding: "0 14px", border: `1px solid ${C.border}`, borderRadius: 4, background: C.card, color: C.text }}>
          ← Retour au projet
        </button>
      </main>
    );

  const editing = editingId ? customById.get(editingId) : null;
  const editingNumber = editingId ? outline.modules.flatMap((m) => m.items).find((i) => i.id === editingId)?.number ?? null : null;

  const insertLine = (mod: OutlineModule, after: string | null) =>
    editable ? (
      <div className="cs-insert" style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 0" }}>
        <div aria-hidden="true" style={{ flex: 1, borderTop: `1px dashed ${C.border}` }} />
        <button
          type="button"
          onClick={() => openInsert(mod, after)}
          disabled={busy}
          style={{ height: 28, padding: "0 12px", border: `1px solid ${C.red}`, borderRadius: 14, background: C.card, color: C.red, fontSize: 12, fontWeight: 700, cursor: "pointer" }}
        >
          + Insérer une section ici
        </button>
        <div aria-hidden="true" style={{ flex: 1, borderTop: `1px dashed ${C.border}` }} />
      </div>
    ) : (
      <div style={{ height: 6 }} />
    );

  const btn = (variant: "plain" | "danger" | "primary" = "plain") => ({
    height: 34,
    padding: "0 12px",
    borderRadius: 4,
    fontSize: 13,
    fontWeight: variant === "primary" ? 600 : 500,
    cursor: "pointer",
    border: variant === "primary" ? 0 : `1px solid ${variant === "danger" ? "#F5B7B1" : C.border}`,
    background: variant === "primary" ? C.red : C.card,
    color: variant === "primary" ? "#FFFFFF" : variant === "danger" ? C.red : C.muted,
  });

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text }}>
      <style>{`
        .cs-grid { display: flex; flex-wrap: wrap; gap: 20px; padding: 20px 24px; align-items: flex-start; }
        .cs-nav { flex: 0 0 270px; position: sticky; top: 72px; max-height: calc(100vh - 96px); overflow-y: auto; }
        .cs-main { flex: 999 1 560px; min-width: 0; }
        .cs-side { flex: 0 0 290px; position: sticky; top: 72px; }
        @media (max-width: 1100px) { .cs-nav, .cs-side { position: static; flex: 1 1 100%; max-height: none; } }
      `}</style>

      <header style={{ position: "sticky", top: 0, zIndex: 20, minHeight: 56, background: C.card, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 12, padding: "8px 24px", flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => confirmLeaveEditing() && router.push(`/editor/${projectId}`)}
          style={{ border: 0, background: "transparent", color: C.muted, fontSize: 13, cursor: "pointer" }}
        >
          ← Retour à l’éditeur
        </button>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Sections personnalisées</h1>
          <div style={{ fontSize: 12, color: C.muted }}>
            {documentType} · {doc.project?.name}
            {doc.project?.building?.name ? ` · ${doc.project.building.name}` : ""}
          </div>
        </div>
        <span style={{ marginLeft: "auto", fontSize: 12, color: C.muted }} aria-live="polite">
          {busy ? "Enregistrement…" : dirty ? "Modifications non enregistrées" : notice}
        </span>
        <button type="button" onClick={() => preview("fr")} disabled={!!previewing} style={btn()}>
          {previewing === "fr" ? "Aperçu…" : "Aperçu PDF FR"}
        </button>
        <button type="button" onClick={() => preview("en")} disabled={!!previewing} style={btn()}>
          {previewing === "en" ? "Preview…" : "Aperçu PDF EN"}
        </button>
      </header>

      {!editable && (
        <div role="status" style={{ margin: "16px 24px 0", padding: "10px 14px", borderRadius: 6, background: "#FEF9E7", border: "1px solid #FAD7A0", color: "#7D6608", fontSize: 13 }}>
          Document en lecture seule (en approbation ou approuvé). Pour ajouter ou modifier une section, demandez une révision depuis la page du projet.
        </div>
      )}
      {error && (
        <div role="alert" style={{ margin: "16px 24px 0", padding: "10px 14px", borderRadius: 6, background: C.redSoft, border: "1px solid #F5B7B1", color: C.redHover, fontSize: 13 }}>
          {error}
        </div>
      )}

      <div className="cs-grid">
        {/* ── Plan du document ── */}
        <nav aria-label="Plan du document" className="cs-nav" style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 6, padding: "14px 10px" }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", color: C.muted, padding: "0 8px 8px" }}>PLAN DU DOCUMENT (PDF)</div>
          {outline.modules.map((mod) => (
            <div key={mod.seq} style={{ marginBottom: 6 }}>
              <a href={`#module-${mod.seq}`} style={{ display: "block", fontSize: 13, fontWeight: 700, padding: "6px 8px", color: C.text, textDecoration: "none" }}>
                {mod.seq} · {mod.title}
              </a>
              {mod.items.map((item) => (
                <a
                  key={item.id}
                  href={`#item-${item.id}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 12.5,
                    padding: "4px 8px 4px 18px",
                    borderRadius: 4,
                    textDecoration: "none",
                    color: item.kind === "custom" ? C.redHover : "#495057",
                    fontWeight: item.kind === "custom" ? 600 : 400,
                    background: item.id === editingId ? C.redSoft : "transparent",
                  }}
                >
                  <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {item.number ? `${item.number} ` : ""}
                    {item.title}
                  </span>
                  {item.kind === "custom" && (
                    <span style={{ marginLeft: "auto", flexShrink: 0, fontSize: 10, fontWeight: 700, border: "1px solid #F5B7B1", borderRadius: 4, padding: "0 5px", color: C.redHover }}>PERSO</span>
                  )}
                  {item.kind === "base" && item.originalNumber && item.number !== item.originalNumber && (
                    <span style={{ marginLeft: "auto", flexShrink: 0, fontSize: 10, color: C.faint }}>ex-{item.originalNumber}</span>
                  )}
                </a>
              ))}
            </div>
          ))}
          <p style={{ fontSize: 12, color: C.muted, padding: "8px 8px 0", lineHeight: 1.5, margin: 0 }}>
            Numéros du PDF dans l’ordre CORO des modules. La numérotation et le sommaire suivent d’office.
          </p>
        </nav>

        {/* ── Document ── */}
        <main className="cs-main">
          {outline.modules.map((mod, modIdx) => (
            <section key={mod.seq} id={`module-${mod.seq}`} aria-labelledby={`module-title-${mod.seq}`} style={{ marginBottom: 22, scrollMarginTop: 80 }}>
              <h2 id={`module-title-${mod.seq}`} style={{ margin: "0 0 6px", fontSize: 13, fontWeight: 800, letterSpacing: ".06em", color: C.red, textTransform: "uppercase" }}>
                Module {mod.seq} — {mod.title}
              </h2>
              {insertLine(mod, null)}
              {mod.items.length === 0 && (
                <p style={{ fontSize: 13, color: C.muted, margin: "4px 0 8px" }}>Ce module n’a pas de sections numérotées : une section ajoutée ici se place en tête du module.</p>
              )}
              {mod.items.map((item) => {
                const custom = item.kind === "custom" ? customById.get(item.id) : null;
                const isEditing = !!custom && custom.id === editingId && !!draft;
                return (
                  <div key={item.id} id={`item-${item.id}`} style={{ scrollMarginTop: 80 }}>
                    {!custom && (
                      <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 6, padding: "10px 16px", display: "flex", alignItems: "baseline", gap: 10 }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: C.muted, minWidth: 40 }}>{item.number || "—"}</span>
                        <span style={{ fontSize: 14, color: C.text }}>{item.title}</span>
                        {item.originalNumber && item.number !== item.originalNumber && (
                          <span style={{ marginLeft: "auto", fontSize: 12, color: C.green, whiteSpace: "nowrap" }}>renumérotée (était {item.originalNumber})</span>
                        )}
                      </div>
                    )}

                    {custom && !isEditing && (
                      <div style={{ background: C.card, border: "1px solid #F5B7B1", borderRadius: 6, padding: "12px 16px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", color: C.redHover, background: C.redSoft, borderRadius: 4, padding: "2px 8px" }}>PERSONNALISÉE</span>
                          <span style={{ fontSize: 14, fontWeight: 700 }}>
                            {item.number} — {custom.titleFr}
                          </span>
                          <span style={{ fontSize: 12, color: EN_LABEL[custom.enStatus].color }}>EN : {EN_LABEL[custom.enStatus].text}</span>
                        </div>
                        <p style={{ margin: "6px 0 10px", fontSize: 13, color: C.muted, lineHeight: 1.5 }}>
                          {textOf(custom.htmlFr).slice(0, 220) || "Section vide."}
                        </p>
                        {editable && (
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button type="button" style={btn("primary")} onClick={() => openEditor(custom)} disabled={busy}>
                              Modifier
                            </button>
                            <button type="button" style={btn()} onClick={() => moveUp(mod, modIdx, custom)} disabled={busy} aria-label={`Monter la section ${custom.titleFr}`}>
                              Monter ▲
                            </button>
                            <button type="button" style={btn()} onClick={() => moveDown(mod, modIdx, custom)} disabled={busy} aria-label={`Descendre la section ${custom.titleFr}`}>
                              Descendre ▼
                            </button>
                            <button type="button" style={btn("danger")} onClick={() => remove(custom)} disabled={busy}>
                              Retirer
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {custom && isEditing && draft && (
                      <div style={{ background: C.card, border: `2px solid ${C.red}`, borderRadius: 6, boxShadow: "0 8px 24px rgba(44,62,80,.08)" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 20px 10px", flexWrap: "wrap" }}>
                          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", color: C.redHover, background: C.redSoft, borderRadius: 4, padding: "3px 8px" }}>SECTION PERSONNALISÉE</span>
                          <span style={{ fontSize: 12, color: C.muted }}>
                            Numéro dans le PDF : <strong style={{ color: C.text }}>{item.number}</strong>
                          </span>
                          <div role="tablist" aria-label="Langue" style={{ marginLeft: "auto", display: "flex", border: `1px solid ${C.border}`, borderRadius: 4, overflow: "hidden" }}>
                            {(["fr", "en"] as const).map((l) => (
                              <button
                                key={l}
                                type="button"
                                role="tab"
                                aria-selected={tab === l}
                                onClick={() => {
                                  setTab(l);
                                  if (l === "en") void proposeEnglish(false);
                                }}
                                style={{ height: 30, padding: "0 12px", border: 0, fontSize: 12, fontWeight: 700, background: tab === l ? C.text : C.card, color: tab === l ? "#FFFFFF" : C.text, cursor: "pointer" }}
                              >
                                {l.toUpperCase()}
                                {l === "en" && draft.enStatus !== "REVIEWED" ? ` · ${draft.enStatus === "TO_REVIEW" ? "à relire" : "à faire"}` : ""}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div style={{ padding: "0 20px" }}>
                          <label htmlFor="cs-edit-title" style={{ display: "block", fontSize: 12, color: C.muted, marginBottom: 4 }}>
                            {tab === "fr" ? "Titre de la section" : "Section title (English)"}
                          </label>
                          <input
                            id="cs-edit-title"
                            value={tab === "fr" ? draft.titleFr : draft.titleEn}
                            maxLength={200}
                            onChange={(e) => update(tab === "fr" ? { titleFr: e.target.value } : { titleEn: e.target.value })}
                            lang={tab === "fr" ? "fr-CA" : "en-CA"}
                            style={{ width: "100%", boxSizing: "border-box", height: 42, border: `1px solid ${C.border}`, borderRadius: 4, padding: "0 12px", fontSize: 18, fontWeight: 700, color: C.text }}
                          />
                        </div>

                        {tab === "en" && (
                          <div style={{ margin: "12px 20px 0", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", background: "#FEF9E7", border: "1px solid #FAD7A0", borderRadius: 4, padding: "8px 12px", fontSize: 13, color: "#7D6608" }}>
                            {translating
                              ? "Traduction en cours…"
                              : draft.enStatus === "REVIEWED"
                                ? "Version anglaise relue."
                                : draft.htmlEn || draft.titleEn
                                  ? "Version anglaise proposée à partir du français — à relire."
                                  : "Pas encore de version anglaise : elle sera traduite d’office à l’export anglais."}
                            <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                              <button type="button" onClick={() => proposeEnglish(true)} disabled={translating} style={{ ...btn(), height: 28, color: "#7D6608", borderColor: "#F39C12" }}>
                                Retraduire depuis le FR
                              </button>
                              {draft.enStatus !== "REVIEWED" && (draft.htmlEn || draft.titleEn) && (
                                <button type="button" onClick={() => update({ enStatus: "REVIEWED" })} style={{ ...btn(), height: 28, color: C.green, borderColor: "#A9DFBF" }}>
                                  Marquer comme relue
                                </button>
                              )}
                            </span>
                          </div>
                        )}

                        <div style={{ margin: "12px 20px 0" }}>
                          {tab === "fr" ? (
                            <RichTextEditor key={`fr-${custom.id}`} language="fr" ariaLabel="Contenu de la section en français" value={draft.htmlFr} onChange={(html) => update({ htmlFr: html })} />
                          ) : (
                            <RichTextEditor key={`en-${custom.id}`} language="en" ariaLabel="Section content in English" value={draft.htmlEn} onChange={(html) => update({ htmlEn: html, enStatus: draft.enStatus === "MISSING" ? "TO_REVIEW" : draft.enStatus })} />
                          )}
                        </div>

                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "14px 20px 18px" }}>
                          <button type="button" style={btn()} onClick={saveAsTemplate} disabled={busy}>
                            Enregistrer comme modèle
                          </button>
                          <button type="button" style={btn("danger")} onClick={() => remove(custom)} disabled={busy}>
                            Retirer la section
                          </button>
                          <span style={{ flex: 1 }} />
                          <button type="button" style={btn()} onClick={closeEditor} disabled={busy}>
                            Fermer
                          </button>
                          <button type="button" style={{ ...btn("primary"), height: 36, padding: "0 18px" }} onClick={save} disabled={busy || !dirty || !draft.titleFr.trim()}>
                            {busy ? "Enregistrement…" : "Enregistrer la section"}
                          </button>
                        </div>
                      </div>
                    )}

                    {insertLine(mod, item.id)}
                  </div>
                );
              })}
            </section>
          ))}
        </main>

        {/* ── Panneau PDF ── */}
        <aside className="cs-side" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <section style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 6, padding: 16 }}>
            <h2 style={{ margin: "0 0 10px", fontSize: 14 }}>Dans le PDF</h2>
            {editing && draft ? (
              <>
                {[
                  ["Section", editing.titleFr],
                  ["Numéro", editingNumber || "—"],
                  ["Sommaire", "incluse"],
                  ["Version FR", textOf(draft.htmlFr) ? "prête" : "vide"],
                  ["Version EN", EN_LABEL[draft.enStatus].text],
                  ["Page", "nouvelle page, style CORO"],
                ].map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13, padding: "6px 0", borderBottom: "1px solid #F1F3F5" }}>
                    <span style={{ color: C.muted }}>{k}</span>
                    <strong style={{ textAlign: "right", color: k === "Version EN" ? EN_LABEL[draft.enStatus].color : C.text }}>{v}</strong>
                  </div>
                ))}
              </>
            ) : (
              <p style={{ margin: 0, fontSize: 13, color: C.muted, lineHeight: 1.5 }}>
                {customs.length
                  ? `${customs.length} section(s) personnalisée(s) dans ce document. Ouvrez-en une pour la modifier.`
                  : "Aucune section personnalisée. Utilisez « + Insérer une section ici » à l’endroit voulu."}
              </p>
            )}
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button type="button" onClick={() => preview("fr")} disabled={!!previewing} style={{ ...btn(), flex: 1 }}>PDF FR</button>
              <button type="button" onClick={() => preview("en")} disabled={!!previewing} style={{ ...btn(), flex: 1 }}>PDF EN</button>
            </div>
          </section>

          <section style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 6, padding: 16 }}>
            <h2 style={{ margin: "0 0 10px", fontSize: 14 }}>Renumérotation</h2>
            {renumbered.length ? (
              <>
                <p style={{ margin: "0 0 8px", fontSize: 12, color: C.muted, lineHeight: 1.5 }}>Ces sections changent de numéro dans le PDF :</p>
                <ul style={{ margin: 0, padding: 0, listStyle: "none", fontSize: 13, lineHeight: 1.9, maxHeight: 220, overflowY: "auto" }}>
                  {renumbered.map((i) => (
                    <li key={i.id}>
                      {i.originalNumber} → <strong>{i.number}</strong> {i.title}
                    </li>
                  ))}
                </ul>
                <p style={{ margin: "10px 0 0", fontSize: 12, color: C.muted, lineHeight: 1.5 }}>Le sommaire et les renvois « voir section » du texte d’origine suivent d’office.</p>
              </>
            ) : (
              <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Aucune section ne change de numéro.</p>
            )}
          </section>

          <section style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 6, padding: 16, fontSize: 12, color: C.muted, lineHeight: 1.6 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 14, color: C.text }}>Traçabilité</h2>
            Chaque ajout, modification, déplacement ou retrait est noté au journal du projet et suit l’historique des versions du document.
            {editing && <div style={{ marginTop: 6 }}>Dernière modification : {new Date(editing.updatedAt).toLocaleString("fr-CA", { dateStyle: "medium", timeStyle: "short" })}</div>}
            <div style={{ marginTop: 6 }}>Une section ajoutée ou modifiée fait partie du contenu approuvé : le document doit être de nouveau soumis pour approbation.</div>
          </section>
        </aside>
      </div>

      {insertAt && (
        <InsertSectionDialog
          projectId={projectId}
          documentType={documentType}
          positionLabel={insertAt.label}
          nextNumber={insertAt.nextNumber}
          onCancel={() => setInsertAt(null)}
          onCreate={createSection}
        />
      )}
    </div>
  );
}
