"use client";

import { useEffect, useState } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";

/**
 * Éditeur visuel (WYSIWYG) des sections personnalisées : ce qui est à
 * l'écran est ce qui sort dans le PDF. Produit un HTML simple (intertitres,
 * listes, tableaux, encadrés, liens) que le serveur assainit.
 */

const C = {
  text: "#2C3E50",
  muted: "#6C757D",
  border: "#DEE2E6",
  red: "#C0392B",
  soft: "#F8F9FA",
};

type Props = {
  value: string;
  onChange: (html: string) => void;
  language: "fr" | "en";
  readOnly?: boolean;
  ariaLabel: string;
};

function Icon({ d, label }: { d: string; label?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden={label ? undefined : true} role={label ? "img" : undefined} aria-label={label}>
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children,
  wide,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      style={{
        height: 32,
        minWidth: 32,
        padding: wide ? "0 10px" : "0 6px",
        borderRadius: 4,
        border: `1px solid ${active ? C.red : "transparent"}`,
        background: active ? "#FDEDEC" : "transparent",
        color: disabled ? "#ADB5BD" : active ? C.red : C.text,
        fontSize: 13,
        fontWeight: 600,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        cursor: disabled ? "default" : "pointer",
      }}
    >
      {children}
    </button>
  );
}

const Divider = () => <span aria-hidden="true" style={{ width: 1, height: 20, background: C.border, margin: "0 4px" }} />;

export default function RichTextEditor({ value, onChange, language, readOnly, ariaLabel }: Props) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");

  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        heading: { levels: [3, 4] },
        codeBlock: false,
        code: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true, protocols: ["mailto", "tel"] },
      }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: value || "",
    editorProps: {
      attributes: {
        class: "cs-editor",
        "aria-label": ariaLabel,
        "aria-multiline": "true",
        role: "textbox",
        spellcheck: "true",
        lang: language === "fr" ? "fr-CA" : "en-CA",
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? "" : e.getHTML()),
  });

  // Contenu remplacé de l'extérieur (traduction proposée, modèle choisi).
  useEffect(() => {
    if (!editor) return;
    const current = editor.isEmpty ? "" : editor.getHTML();
    if ((value || "") !== current) editor.commands.setContent(value || "", { emitUpdate: false });
  }, [value, editor]);

  useEffect(() => {
    editor?.setEditable(!readOnly);
  }, [readOnly, editor]);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            block: e.isActive("heading", { level: 3 }) ? "h3" : e.isActive("heading", { level: 4 }) ? "h4" : "p",
            bold: e.isActive("bold"),
            italic: e.isActive("italic"),
            underline: e.isActive("underline"),
            bullet: e.isActive("bulletList"),
            ordered: e.isActive("orderedList"),
            quote: e.isActive("blockquote"),
            link: e.isActive("link"),
            inTable: e.isActive("table"),
            canUndo: e.can().undo(),
            canRedo: e.can().redo(),
            canMerge: e.can().mergeCells(),
            canSplit: e.can().splitCell(),
          }
        : null,
  });

  if (!editor || !state) {
    return <div style={{ minHeight: 320, border: `1px solid ${C.border}`, borderRadius: 4, background: "#FFFFFF" }} />;
  }

  const fr = language === "fr";
  const chain = () => editor.chain().focus();

  const applyLink = () => {
    const url = linkUrl.trim();
    if (!url) chain().extendMarkRange("link").unsetLink().run();
    else {
      const safe = /^(https?:|mailto:|tel:)/i.test(url) ? url : `https://${url}`;
      chain().extendMarkRange("link").setLink({ href: safe }).run();
    }
    setLinkOpen(false);
  };

  return (
    <div>
      <style>{`
        .cs-editor { min-height: 320px; padding: 20px 24px; outline: none; font-size: 14px; line-height: 1.65; color: ${C.text}; }
        .cs-editor:focus-visible { box-shadow: inset 0 0 0 2px #AED6F1; }
        .cs-editor p { margin: 0 0 10px; }
        .cs-editor h3 { font-size: 16px; font-weight: 700; margin: 18px 0 8px; }
        .cs-editor h4 { font-size: 14px; font-weight: 700; margin: 14px 0 6px; color: #495057; }
        .cs-editor ul, .cs-editor ol { padding-left: 22px; margin: 0 0 12px; }
        .cs-editor ul { list-style: disc; } .cs-editor ol { list-style: decimal; }
        .cs-editor li p { margin: 0; }
        .cs-editor blockquote { margin: 12px 0; padding: 10px 14px; border: 1px solid #F5B7B1; background: #FDEDEC; border-radius: 4px; }
        .cs-editor a { color: ${C.red}; text-decoration: underline; }
        .cs-editor table { width: 100%; border-collapse: collapse; margin: 12px 0; table-layout: fixed; }
        .cs-editor th, .cs-editor td { border: 1px solid ${C.border}; padding: 6px 10px; vertical-align: top; position: relative; }
        .cs-editor th { background: ${C.soft}; text-align: left; font-weight: 700; }
        .cs-editor td p, .cs-editor th p { margin: 0; }
        .cs-editor .selectedCell::after { content: ""; position: absolute; inset: 0; background: rgba(46,134,193,.15); pointer-events: none; }
        .cs-editor p.is-editor-empty:first-child::before { content: attr(data-placeholder); color: #ADB5BD; float: left; height: 0; pointer-events: none; }
      `}</style>

      {!readOnly && (
        <div
          role="toolbar"
          aria-label={fr ? "Mise en forme" : "Formatting"}
          style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, padding: 4, border: `1px solid ${C.border}`, borderBottom: 0, borderRadius: "4px 4px 0 0", background: C.soft, position: "sticky", top: 0, zIndex: 2 }}
        >
          <label className="sr-only" htmlFor={`cs-block-${language}`}>{fr ? "Style du paragraphe" : "Paragraph style"}</label>
          <select
            id={`cs-block-${language}`}
            value={state.block}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "p") chain().setParagraph().run();
              else chain().setHeading({ level: v === "h3" ? 3 : 4 }).run();
            }}
            style={{ height: 32, border: `1px solid ${C.border}`, borderRadius: 4, background: "#FFFFFF", color: C.text, fontSize: 13, padding: "0 8px", minWidth: 132 }}
          >
            <option value="p">{fr ? "Paragraphe" : "Paragraph"}</option>
            <option value="h3">{fr ? "Intertitre" : "Heading"}</option>
            <option value="h4">{fr ? "Sous-intertitre" : "Subheading"}</option>
          </select>
          <Divider />
          <ToolButton label={fr ? "Gras" : "Bold"} active={state.bold} onClick={() => chain().toggleBold().run()}>
            <span style={{ fontWeight: 800 }}>B</span>
          </ToolButton>
          <ToolButton label={fr ? "Italique" : "Italic"} active={state.italic} onClick={() => chain().toggleItalic().run()}>
            <span style={{ fontStyle: "italic", fontFamily: "Georgia, serif" }}>I</span>
          </ToolButton>
          <ToolButton label={fr ? "Souligné" : "Underline"} active={state.underline} onClick={() => chain().toggleUnderline().run()}>
            <span style={{ textDecoration: "underline" }}>U</span>
          </ToolButton>
          <Divider />
          <ToolButton label={fr ? "Liste à puces" : "Bulleted list"} active={state.bullet} onClick={() => chain().toggleBulletList().run()}>
            <Icon d="M7 5h8M7 9h8M7 13h8M3.5 5h.01M3.5 9h.01M3.5 13h.01" />
          </ToolButton>
          <ToolButton label={fr ? "Liste numérotée" : "Numbered list"} active={state.ordered} onClick={() => chain().toggleOrderedList().run()}>
            <Icon d="M7 5h8M7 9h8M7 13h8M2.5 3.8h1v2.6M2.3 8h1.6l-1.6 2h1.6" />
          </ToolButton>
          <Divider />
          <ToolButton
            label={fr ? "Insérer un tableau" : "Insert table"}
            wide
            disabled={state.inTable}
            onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          >
            <Icon d="M2 3h14v12H2zM2 7h14M2 11h14M7 3v12M12 3v12" />
            {fr ? "Tableau" : "Table"}
          </ToolButton>
          <ToolButton label={fr ? "Encadré d’avertissement" : "Warning box"} wide active={state.quote} onClick={() => chain().toggleBlockquote().run()}>
            <Icon d="M9 2.5l7 12.5H2zM9 7v4M9 12.8v.4" />
            {fr ? "Encadré" : "Box"}
          </ToolButton>
          <ToolButton
            label={fr ? "Lien" : "Link"}
            active={state.link}
            onClick={() => {
              setLinkUrl((editor.getAttributes("link").href as string) || "");
              setLinkOpen((v) => !v);
            }}
          >
            <Icon d="M7.5 10.5l3-3M6 8.5l-1.5 1.5a2.5 2.5 0 003.5 3.5L9.5 12M12 9.5l1.5-1.5A2.5 2.5 0 0010 4.5L8.5 6" />
          </ToolButton>
          <Divider />
          <ToolButton label={fr ? "Annuler" : "Undo"} disabled={!state.canUndo} onClick={() => chain().undo().run()}>
            <Icon d="M6 5L3 8l3 3M3 8h7a4 4 0 010 8H8" />
          </ToolButton>
          <ToolButton label={fr ? "Rétablir" : "Redo"} disabled={!state.canRedo} onClick={() => chain().redo().run()}>
            <Icon d="M12 5l3 3-3 3M15 8H8a4 4 0 000 8h2" />
          </ToolButton>
          <span style={{ marginLeft: "auto", fontSize: 11, color: C.muted, padding: "0 6px" }}>
            {fr ? "Correcteur du navigateur : français" : "Browser spell check: English"}
          </span>
        </div>
      )}

      {!readOnly && linkOpen && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", padding: 8, border: `1px solid ${C.border}`, borderBottom: 0, background: "#FFFFFF" }}>
          <label htmlFor={`cs-link-${language}`} style={{ fontSize: 12, color: C.muted }}>
            {fr ? "Adresse du lien" : "Link address"}
          </label>
          <input
            id={`cs-link-${language}`}
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              }
            }}
            placeholder="https://…"
            style={{ flex: 1, height: 32, border: `1px solid ${C.border}`, borderRadius: 4, padding: "0 8px", fontSize: 13 }}
          />
          <button type="button" onClick={applyLink} style={{ height: 32, padding: "0 12px", borderRadius: 4, border: 0, background: C.red, color: "#FFFFFF", fontSize: 13, fontWeight: 600 }}>
            {linkUrl.trim() ? (fr ? "Appliquer" : "Apply") : fr ? "Retirer le lien" : "Remove link"}
          </button>
        </div>
      )}

      {!readOnly && state.inTable && (
        <div
          role="toolbar"
          aria-label={fr ? "Tableau" : "Table"}
          style={{ display: "flex", flexWrap: "wrap", gap: 2, padding: 4, border: `1px solid ${C.border}`, borderBottom: 0, background: "#EBF5FB" }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: "#1F618D", padding: "0 8px", alignSelf: "center" }}>{fr ? "Tableau" : "Table"}</span>
          <ToolButton label={fr ? "Ligne au-dessus" : "Row above"} wide onClick={() => chain().addRowBefore().run()}>{fr ? "+ Ligne ↑" : "+ Row ↑"}</ToolButton>
          <ToolButton label={fr ? "Ligne en dessous" : "Row below"} wide onClick={() => chain().addRowAfter().run()}>{fr ? "+ Ligne ↓" : "+ Row ↓"}</ToolButton>
          <ToolButton label={fr ? "Colonne à gauche" : "Column left"} wide onClick={() => chain().addColumnBefore().run()}>{fr ? "+ Colonne ←" : "+ Column ←"}</ToolButton>
          <ToolButton label={fr ? "Colonne à droite" : "Column right"} wide onClick={() => chain().addColumnAfter().run()}>{fr ? "+ Colonne →" : "+ Column →"}</ToolButton>
          <ToolButton label={fr ? "Supprimer la ligne" : "Delete row"} wide onClick={() => chain().deleteRow().run()}>{fr ? "− Ligne" : "− Row"}</ToolButton>
          <ToolButton label={fr ? "Supprimer la colonne" : "Delete column"} wide onClick={() => chain().deleteColumn().run()}>{fr ? "− Colonne" : "− Column"}</ToolButton>
          <ToolButton label={fr ? "Fusionner les cellules" : "Merge cells"} wide disabled={!state.canMerge} onClick={() => chain().mergeCells().run()}>{fr ? "Fusionner" : "Merge"}</ToolButton>
          <ToolButton label={fr ? "Séparer la cellule" : "Split cell"} wide disabled={!state.canSplit} onClick={() => chain().splitCell().run()}>{fr ? "Séparer" : "Split"}</ToolButton>
          <ToolButton label={fr ? "Ligne d’en-tête" : "Header row"} wide onClick={() => chain().toggleHeaderRow().run()}>{fr ? "En-tête" : "Header"}</ToolButton>
          <ToolButton label={fr ? "Supprimer le tableau" : "Delete table"} wide onClick={() => chain().deleteTable().run()}>
            <span style={{ color: C.red }}>{fr ? "Supprimer le tableau" : "Delete table"}</span>
          </ToolButton>
        </div>
      )}

      <div
        style={{
          border: `1px solid ${C.border}`,
          borderRadius: readOnly ? 4 : "0 0 4px 4px",
          background: "#FFFFFF",
          maxHeight: "70vh",
          overflowY: "auto",
        }}
      >
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
