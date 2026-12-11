"use client";
import { sessionMarker } from '@/lib/session';

import { useState, useEffect, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import { useAuthStore } from "@/stores/auth.store";
import api from "@/lib/api";

// ── Composants éditeur ──────────────────────────────────────
import Module2Section from "@/components/editor/Module2Section";
import Module3Section from "@/components/editor/Module3Section";
import Module3ReadOnly from "@/components/editor/Module3ReadOnly";
import Module4RoleCoverage from "@/components/editor/Module4RoleCoverage";
import Module4Section from "@/components/editor/Module4Section";
import Module4PcaSection from "@/components/editor/Module4PcaSection";
import Module6PcaContacts from "@/components/editor/Module6PcaContacts";
import Module6Section from "@/components/editor/Module6Section";
import Module7Section from "@/components/editor/Module7Section";
import Module8Section from "@/components/editor/Module8Section";
import SpellCheckedTextarea from "@/components/editor/SpellCheckedTextarea";
import VersionHistory from "@/components/editor/VersionHistory";

// ── Types & constantes ──────────────────────────────────────
import {
  ROLES_INTERNES_BUREAU_FR,
  ROLES_INTERNES_BUREAU_EN,
  ROLES_INTERNES_INDUSTRIEL_FR,
  ROLES_INTERNES_INDUSTRIEL_EN,
  ALL_EQUIPEMENTS_FR,
  ALL_EQUIPEMENTS_EN,
} from "@/lib/module2.roles";

// ============================================================
// TYPES
// ============================================================

interface Section {
  id: string;
  title: string;
  content: string;
  isEditable?: boolean;
  type?: string;
  entries?: any[];
  orgRoles?: any[];
  members?: any[];
  activeShifts?: string[];
  internalEmergencyNumber?: string;
}

interface Module {
  moduleNumber: number;
  title: string;
  title_fr?: string;
  title_en?: string;
  language: string;
  sections: Section[];
  procedures?: any[];
  customProcedureIds?: string[];
  directivesGenerales?: any;
}

interface DocumentContent {
  modules_fr: Module[];
  modules_en: Module[];
  config: any;
  generatedAt: string;
}

interface Document {
  id: string;
  lockVersion: number;
  status: string;
  title: string;
  content: DocumentContent;
  project: {
    name: string;
    documentType: string;
    status: string;
    client: { name: string };
    building: { name: string; buildingType: string };
    year: number;
  };
}

// ============================================================
// MODULES SPÉCIAUX (sans sections dans la nav)
// ============================================================

const SPECIAL_MODULES = [4, 6, 7, 8];

function getSpecialModuleLabel(
  moduleNumber: number,
  lang: "fr" | "en",
  docType?: string,
): string {
  if (docType === "PCA") {
    const pcaLabels: Record<number, [string, string]> = {
      4: ["Procédures PCA", "BCP Procedures"],
      5: ["Stratégies de continuité", "Continuity strategies"],
      6: ["Communication de crise", "Crisis communication"],
      7: ["Activation et reprise", "Activation and recovery"],
      8: ["Exercices et maintien", "Drills and maintenance"],
    };
    return pcaLabels[moduleNumber]?.[lang === "fr" ? 0 : 1] ?? "";
  }
  const labels: Record<number, [string, string]> = {
    4: ["Voir les procédures", "View procedures"],
    6: ["Plans techniques", "Technical plans"],
    7: ["Description du site", "Site description"],
    8: ["Registres et annexes", "Records and appendices"],
  };
  return labels[moduleNumber]?.[lang === "fr" ? 0 : 1] ?? "";
}

// ============================================================
// PAGE PRINCIPALE
// ============================================================

export default function EditorPage() {
  const router = useRouter();
  const params = useParams();
  const projectId = params.projectId as string;
  const { isAuthenticated, initAuth } = useAuthStore();

  const [document, setDocument] = useState<Document | null>(null);
  const [loading, setLoading] = useState(true);
  const [language, setLanguage] = useState<"fr" | "en">("fr");
  const [activeModule, setActiveModule] = useState(0);
  const [activeSection, setActiveSection] = useState(0);
  const [editingContent, setEditingContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [validations, setValidations] = useState<any[]>([]);
  const [showVersionHistory, setShowVersionHistory] = useState(false);
  const [hasPlans, setHasPlans] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [module4Reload, setModule4Reload] = useState(0);
  // Section ouverte, retenue pour l'onglet : au retour d'une procédure (ou d'une
  // autre page), l'éditeur rouvre la même section au lieu de repartir à 1.1.
  const positionKey = `coro-editor-position:${projectId}`;
  const positionRestoredRef = useRef(false);
  const rememberPosition = (moduleIdx: number, sectionIdx: number) => {
    try {
      sessionStorage.setItem(positionKey, JSON.stringify({ moduleIdx, sectionIdx }));
    } catch {
      /* stockage indisponible : on garde le comportement par défaut */
    }
  };
  const [infoOpen, setInfoOpen] = useState(false);
  const [saveError, setSaveError] = useState("");
  const documentRequestRef = useRef(0);
  const saveRequestRef = useRef(0);

  // ── Init ────────────────────────────────────────────────

  useEffect(() => {
    initAuth();
  }, []);

  useEffect(() => {
    if (isAuthenticated) fetchDocument();
    else {
      const token = sessionMarker();
      if (!token) router.push("/login");
    }
  }, [isAuthenticated]);

  const fetchDocument = async () => {
    const requestId = ++documentRequestRef.current;
    try {
      const [docRes, plansRes] = await Promise.all([
        api.get(`/generator/document/${projectId}`),
        api
          .get(`/projects/${projectId}/building-plans`)
          .catch(() => ({ data: [] })),
      ]);
      if (requestId !== documentRequestRef.current) return;
      setDocument(docRes.data);
      if (!positionRestoredRef.current) {
        positionRestoredRef.current = true;
        try {
          const saved = JSON.parse(sessionStorage.getItem(positionKey) || 'null');
          const modules = docRes.data?.content?.modules_fr || [];
          const section = modules[saved?.moduleIdx]?.sections?.[saved?.sectionIdx];
          const moduleExists = !!modules[saved?.moduleIdx];
          if (moduleExists && Number.isInteger(saved.sectionIdx)) {
            setActiveModule(saved.moduleIdx);
            setActiveSection(saved.sectionIdx);
            setEditingContent(section?.content || "");
          } else if (docRes.data?.project?.documentType !== "PCA") {
            // Ouverture sur le premier module de l'ordre CORO : la liste téléphonique.
            const firstIdx = modules.findIndex((mod: any) => mod.moduleNumber === 2);
            if (firstIdx > 0) {
              setActiveModule(firstIdx);
              setActiveSection(0);
              setEditingContent(modules[firstIdx]?.sections?.[0]?.content || "");
            }
          }
        } catch {
          /* position illisible : début du document */
        }
      }
      setHasPlans((plansRes.data || []).length > 0);
      try {
        const valRes = await api.get(`/generator/validate/${projectId}`);
        if (requestId === documentRequestRef.current)
          setValidations(valRes.data || []);
      } catch {
        if (requestId === documentRequestRef.current) setValidations([]);
      }
    } catch (err) {
      if (requestId !== documentRequestRef.current) return;
      console.error(err);
      router.push(`/projects/${projectId}`);
    } finally {
      if (requestId === documentRequestRef.current) setLoading(false);
    }
  };

  const fetchCurrentDocument = async (): Promise<Document> => {
    const response = await api.get(`/generator/document/${projectId}`);
    return response.data;
  };

  const getSectionContent = (
    current: Document,
    moduleNumber: number,
    sectionId: string,
    lang: "fr" | "en",
  ) => {
    const modules =
      lang === "fr"
        ? current.content.modules_fr || []
        : current.content.modules_en || [];
    return modules
      .find((module) => module.moduleNumber === moduleNumber)
      ?.sections?.find((section) => section.id === sectionId)?.content;
  };

  // ── Helpers ─────────────────────────────────────────────

  const getModules = (): Module[] => {
    if (!document?.content) return [];
    return language === "fr"
      ? document.content.modules_fr || []
      : document.content.modules_en || [];
  };

  const hasUnsavedChanges = Boolean(
    document &&
    isEditing &&
    editingContent !==
      (getModules()[activeModule]?.sections?.[activeSection]?.content || ""),
  );

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedChanges]);

  const navigateFromEditor = (destination: string) => {
    if (
      hasUnsavedChanges &&
      !window.confirm(
        "Des modifications ne sont pas enregistrées. Quitter l’éditeur?",
      )
    )
      return;
    router.push(destination);
  };

  // Le module 4 range son titre dans title_fr / title_en.
  const moduleTitle = (mod?: Module) =>
    mod?.title || (language === "en" ? mod?.title_en : mod?.title_fr) || "";

  const handleSectionClick = (moduleIdx: number, sectionIdx: number) => {
    if (
      hasUnsavedChanges &&
      !window.confirm(
        "Des modifications ne sont pas enregistrées. Continuer sans les sauvegarder?",
      )
    )
      return;
    const modules = getModules();
    setActiveModule(moduleIdx);
    setActiveSection(sectionIdx);
    rememberPosition(moduleIdx, sectionIdx);
    setEditingContent(
      modules[moduleIdx]?.sections?.[sectionIdx]?.content || "",
    );
    setIsEditing(false);
  };

  // Navigation rapide : ouvre la première section visible du module.
  const handleModuleJump = (moduleIdx: number) => {
    const mod = getModules()[moduleIdx];
    if (!mod) return;
    const firstVisible = (mod.sections || []).findIndex((section) =>
      isNavSectionVisible(mod, section),
    );
    handleSectionClick(moduleIdx, firstVisible >= 0 ? firstVisible : 0);
  };

  const handleLanguageChange = (lang: "fr" | "en") => {
    if (
      hasUnsavedChanges &&
      !window.confirm(
        "Des modifications ne sont pas enregistrées. Changer de langue sans les sauvegarder?",
      )
    )
      return;
    setLanguage(lang);
    setActiveModule(0);
    setActiveSection(0);
    setIsEditing(false);
    const modules =
      lang === "fr"
        ? document?.content.modules_fr || []
        : document?.content.modules_en || [];
    setEditingContent(modules[0]?.sections[0]?.content || "");
  };

  const handleSaveSection = async () => {
    if (!document) return;
    const requestId = ++saveRequestRef.current;
    const attemptedContent = editingContent;
    const modules = getModules();
    const currentModule = modules[activeModule];
    const currentSection = currentModule.sections[activeSection];
    setSaving(true);
    setSaved(false);
    setSaveError("");
    try {
      const response = await api.put(
        `/generator/document/${document.id}/module/${currentModule.moduleNumber}/section/${currentSection.id}`,
        {
          content: attemptedContent,
          language,
          expectedLockVersion: document.lockVersion,
        },
      );
      if (requestId !== saveRequestRef.current) return;
      const updatedDoc = { ...document };
      const modulesKey = language === "fr" ? "modules_fr" : "modules_en";
      updatedDoc.content[modulesKey][activeModule].sections[
        activeSection
      ].content = attemptedContent;
      updatedDoc.lockVersion = response.data.lockVersion;
      setDocument(updatedDoc);
      setSaved(true);
      setLastSavedAt(new Date());
      setIsEditing(false);
      setTimeout(() => setSaved(false), 4000);
    } catch (err: any) {
      if (requestId !== saveRequestRef.current) return;
      console.error(err);
      const mayHaveReachedServer = !err?.response || err.response.status === 409;
      if (mayHaveReachedServer) {
        try {
          const current = await fetchCurrentDocument();
          if (requestId !== saveRequestRef.current) return;
          const persistedContent = getSectionContent(
            current,
            currentModule.moduleNumber,
            currentSection.id,
            language,
          );
          setDocument(current);
          if (persistedContent === attemptedContent) {
            setSaved(true);
            setLastSavedAt(new Date());
            setIsEditing(false);
            setTimeout(() => setSaved(false), 4000);
            return;
          }
          setSaveError(
            "Le document a changé dans une autre session. Votre brouillon est conservé; vérifiez-le avant de sauvegarder à nouveau.",
          );
          return;
        } catch (reconciliationError) {
          console.error(reconciliationError);
        }
      }
      setSaveError(
        err?.response?.status === 409
          ? "Le document a été modifié dans une autre session. Rechargez la page avant de reprendre."
          : err?.response?.data?.message ||
              "La sauvegarde a échoué. Aucune modification n’a été enregistrée.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSectionDirect = async (
    moduleNumber: number,
    sectionId: string,
    content: string,
  ) => {
    if (!document) return;
    const requestId = ++saveRequestRef.current;
    setSaving(true);
    setSaved(false);
    setSaveError("");
    try {
      const response = await api.put(
        `/generator/document/${document.id}/module/${moduleNumber}/section/${sectionId}`,
        { content, language, expectedLockVersion: document.lockVersion },
      );
      if (requestId !== saveRequestRef.current) return;
      setDocument((current) =>
        current
          ? { ...current, lockVersion: response.data.lockVersion }
          : current,
      );
      setSaved(true);
      setTimeout(() => setSaved(false), 4000);
    } catch (err: any) {
      if (requestId !== saveRequestRef.current) return;
      console.error(err);
      const mayHaveReachedServer = !err?.response || err.response.status === 409;
      if (mayHaveReachedServer) {
        try {
          const current = await fetchCurrentDocument();
          if (requestId !== saveRequestRef.current) return;
          setDocument(current);
          if (
            getSectionContent(current, moduleNumber, sectionId, language) ===
            content
          ) {
            setSaved(true);
            setLastSavedAt(new Date());
            setTimeout(() => setSaved(false), 4000);
            return;
          }
        } catch (reconciliationError) {
          console.error(reconciliationError);
        }
      }
      setSaveError(
        err?.response?.status === 409
          ? "Conflit de modification détecté. Rechargez le document."
          : err?.response?.data?.message || "La sauvegarde a échoué.",
      );
    } finally {
      setSaving(false);
    }
  };

  // ── Formatage texte (Module 1) ───────────────────────────

  const formatContent = (content: string) => {
    if (!content) return "";
    const lines = content.split("\n");
    let html = "";
    let inList = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith("**") && line.endsWith("**") && line.length > 4) {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        html += `<h3 style="color:#2C3E50;font-weight:700;margin:20px 0 8px;font-size:14px">${line.replace(/\*\*/g, "")}</h3>`;
      } else if (line.match(/^\*\*.*\*\*\s*:/)) {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        const parts = line.split(/\*\*(.*?)\*\*/);
        html += `<p style="color:#495057;margin:4px 0"><strong style="color:#2C3E50">${parts[1]}</strong>${parts[2] || ""}</p>`;
      } else if (line.startsWith("- ")) {
        if (!inList) {
          html += '<ul style="list-style:disc;margin-left:24px;margin:8px 0">';
          inList = true;
        }
        html += `<li style="color:#495057;margin:2px 0">${line.substring(2)}</li>`;
      } else if (line.startsWith("  - ")) {
        html += `<li style="color:#6C757D;margin-left:16px;font-size:13px">${line.substring(4)}</li>`;
      } else if (line.includes("|") && line.includes("---")) {
        // skip
      } else if (line.startsWith("|") && line.endsWith("|")) {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        const cells = line.split("|").filter((c) => c.trim());
        const isHeader = lines[i + 1]?.includes("---");
        if (isHeader) {
          html += `<table style="width:100%;border-collapse:collapse;margin:16px 0"><thead><tr>${cells
            .map(
              (c) =>
                `<th style="text-align:left;color:#2C3E50;font-size:13px;font-weight:600;border-bottom:2px solid #DEE2E6;padding:8px 12px;background:#F8F9FA">${c.trim()}</th>`,
            )
            .join("")}</tr></thead><tbody>`;
        } else {
          const prevLine = lines[i - 1];
          if (!prevLine?.includes("---")) {
            html += `<tr style="border-bottom:1px solid #E9ECEF">${cells
              .map(
                (c) =>
                  `<td style="color:#495057;font-size:13px;padding:8px 12px">${c.trim()}</td>`,
              )
              .join("")}</tr>`;
          }
        }
        const nextNonEmpty = lines.slice(i + 1).find((l) => l.trim() !== "");
        if (nextNonEmpty && !nextNonEmpty.startsWith("|"))
          html += "</tbody></table>";
      } else if (line.trim() === "") {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        html += "<br/>";
      } else {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        html += `<p style="color:#495057;line-height:1.6;margin:4px 0">${line}</p>`;
      }
    }
    if (inList) html += "</ul>";
    return html;
  };

  // ── États de chargement ─────────────────────────────────

  if (loading)
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ backgroundColor: "#F8F9FA" }}
      >
        <p className="text-sm animate-pulse" style={{ color: "#ADB5BD" }}>
          Chargement de l'éditeur...
        </p>
      </div>
    );

  if (!document)
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ backgroundColor: "#F8F9FA" }}
      >
        <p className="text-sm" style={{ color: "#ADB5BD" }}>
          Document introuvable
        </p>
      </div>
    );

  const modules = getModules();
  // Ordre opérationnel CORO (même ordre que le PDF) : liste téléphonique, plans, rôles,
  // procédures, description du site, introduction, registres. Les modules gardent leur
  // index de stockage ; seul l'affichage et la numérotation suivent cet ordre.
  const moduleRank = (mod: Module) => {
    if (document.project?.documentType === "PCA") return mod.moduleNumber;
    const rank = [2, 6, 3, 4, 7, 1, 8].indexOf(mod.moduleNumber);
    return rank === -1 ? 100 + mod.moduleNumber : rank;
  };
  const orderedModules = modules
    .map((mod, index) => ({ mod, index }))
    .sort((a, b) => moduleRank(a.mod) - moduleRank(b.mod));
  const positionOf = (index: number) => {
    const position = orderedModules.findIndex((entry) => entry.index === index);
    return position === -1 ? index + 1 : position + 1;
  };
  const currentModule = modules[activeModule];
  const currentSection = currentModule?.sections?.[activeSection];
  const isSpecialModule = SPECIAL_MODULES.includes(currentModule?.moduleNumber);
  const isBureau =
    document.project.building.buildingType?.toLowerCase() !== "industriel";

  // Sections listées dans le menu. 3.2 (liste des membres) : bâtiments industriels seulement.
  // 2.5 (ressources corporatives) s'active par la case à cocher de la page 2.1 et prend sa
  // place dans le PDF seulement si elle est incluse : on ne la liste pas séparément.
  const isNavSectionVisible = (mod: Module, section: { id: string }) => {
    if (mod.moduleNumber === 3 && section.id === "3.2" && isBureau) return false;
    if (mod.moduleNumber === 4 && document.project.documentType === "PCA") return false;
    if (mod.moduleNumber === 2 && section.id === "2.5") return false;
    return true;
  };
  const isReadOnly =
    ["REVIEW", "VALIDATED", "ARCHIVED"].includes(
      document.project.status || "",
    ) || ["VALIDATED", "ARCHIVED"].includes(document.status || "");

  const getModuleCompletion = (
    mod: Module,
  ): "complete" | "partial" | "empty" => {
    if (document?.project?.documentType === "PCA") {
      // Pour PCA, complétion basée sur la présence de contenu texte dans les sections
      const sections = mod.sections || [];
      const filled = sections.filter((s: any) => {
        const text = s.content || s.text || "";
        return typeof text === "string" && text.trim().length > 10;
      });
      if (filled.length === 0) return "empty";
      if (filled.length < sections.length) return "partial";
      return "complete";
    }
    const n = mod.moduleNumber;
    if (n === 1) return "complete";
    if (n === 2) {
      const entries = mod.sections.find((s) => s.id === "2.1")?.entries || [];
      const corps = mod.sections.find((s) => s.id === "2.2")?.entries || [];
      if (entries.length >= 3 && corps.length >= 1) return "complete";
      if (entries.length > 0) return "partial";
      return "empty";
    }
    if (n === 3) {
      const orgRoles = mod.sections.find((s) => s.id === "3.1")?.orgRoles || [];
      const active = orgRoles.filter((r: any) => r.isActive).length;
      if (active >= 3) return "complete";
      if (active > 0) return "partial";
      return "empty";
    }
    if (n === 4) {
      const procs = mod.procedures || [];
      if (procs.length >= 5) return "complete";
      if (procs.length > 0) return "partial";
      return "empty";
    }
    if (n === 6) return hasPlans ? "complete" : "empty";
    if (n === 7) return "partial"; // géré par Module7Section
    if (n === 8) return "partial"; // registres manuels
    return "partial";
  };

  const completionIcon: Record<string, string> = {
    complete: "✓",
    partial: "◐",
    empty: "○",
  };
  const completionColor: Record<string, string> = {
    complete: "#27AE60",
    partial: "#F39C12",
    empty: "#ADB5BD",
  };

  // ============================================================
  // RENDU DU CONTENU CENTRAL
  // ============================================================

  const renderModuleContent = () => {
    const n = currentModule.moduleNumber;

    if (isReadOnly && n !== 1) {
      return (
        <div className="space-y-4">
          <div
            role="status"
            className="rounded-md px-4 py-3 text-sm"
            style={{
              backgroundColor: "#FEF9E7",
              border: "1px solid #FAD7A0",
              color: "#7D6608",
            }}
          >
            Document en lecture seule : aucune modification n’est permise.
            Le contenu complet (listes, tableaux, procédures, plans) se
            consulte dans l’aperçu PDF du projet.
          </div>
          {n === 4 && Array.isArray(currentModule.procedures) && currentModule.procedures.length > 0 && (
            <section
              className="rounded-md p-5"
              style={{
                backgroundColor: "#FFFFFF",
                border: "1px solid #E9ECEF",
              }}
            >
              <h3 className="mb-3 font-semibold" style={{ color: "#2C3E50" }}>
                Procédures incluses ({currentModule.procedures.length})
              </h3>
              <ul className="space-y-1 text-sm" style={{ color: "#495057" }}>
                {currentModule.procedures.map((proc: any, index: number) => (
                  <li key={proc.id || proc.code || index}>
                    <span className="font-semibold" style={{ color: "#2C3E50" }}>
                      {proc.code}
                    </span>
                    {" — "}
                    {(language === "en" ? proc.titleEN : proc.titleFR) || proc.titleFR || proc.title || ""}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {n === 3 && (
            <Module3ReadOnly
              projectId={projectId}
              language={language}
              fallbackRoles={currentModule.sections?.find((x: any) => x.id === "3.1")?.orgRoles || []}
              fallbackMembers={currentModule.sections?.find((x: any) => x.id === "3.2")?.members || []}
            />
          )}
          {n !== 3 && (currentModule.sections || []).map((section: any) => (
            <section
              key={section.id}
              className="rounded-md p-5"
              style={{
                backgroundColor: "#FFFFFF",
                border: "1px solid #E9ECEF",
              }}
            >
              <h3 className="mb-3 font-semibold" style={{ color: "#2C3E50" }}>
                {section.title}
              </h3>
              {typeof section.content === "string" && section.content.trim() ? (
                <div
                  className="text-sm leading-7"
                  style={{ color: "#495057" }}
                  dangerouslySetInnerHTML={{
                    __html: formatContent(section.content),
                  }}
                />
              ) : (
                <p className="text-sm" style={{ color: "#6C757D" }}>
                  Contenu structuré : voir l’aperçu PDF.
                </p>
              )}
            </section>
          ))}
        </div>
      );
    }

    if (n === 8) {
      if (document.project.documentType === "PCA") {
        return (
          <div className="space-y-6">
            {currentModule.sections.map((section: any) => (
              <div
                key={section.id}
                className="rounded-md p-6"
                style={{
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #E9ECEF",
                }}
              >
                <h3 className="font-semibold mb-4" style={{ color: "#2C3E50" }}>
                  {section.title}
                </h3>
                <textarea
                  defaultValue={section.content}
                  rows={8}
                  className="w-full rounded px-4 py-2.5 text-sm focus:outline-none resize-y"
                  style={{
                    border: "1px solid #CED4DA",
                    color: "#2C3E50",
                    lineHeight: 1.7,
                  }}
                  onChange={(e) => {
                    section.content = e.target.value;
                  }}
                  onBlur={(e) =>
                    handleSaveSectionDirect(
                      currentModule.moduleNumber,
                      section.id,
                      e.target.value,
                    )
                  }
                />
              </div>
            ))}
          </div>
        );
      }
      return (
        <Module8Section
          displayNumber={positionOf(activeModule)}
          projectId={projectId}
          onLockVersionChange={(lockVersion) =>
            setDocument((current) =>
              current && current.lockVersion !== lockVersion
                ? { ...current, lockVersion }
                : current,
            )
          }
          language={language}
          certBOMA={document?.content?.config?.certBOMA === true}
          activeSectionFromParent={
            currentModule?.sections?.[activeSection]?.id || null
          }
          initialData={{
            sections:
              document?.content?.modules_fr?.find(
                (m: any) => m.moduleNumber === 8,
              )?.sections || [],
          }}
        />
      );
    }
    if (n === 7) {
      if (document.project.documentType === "PCA") {
        return (
          <div className="space-y-6">
            {currentModule.sections.map((section: any) => (
              <div
                key={section.id}
                className="rounded-md p-6"
                style={{
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #E9ECEF",
                }}
              >
                <h3 className="font-semibold mb-4" style={{ color: "#2C3E50" }}>
                  {section.title}
                </h3>
                <textarea
                  defaultValue={section.content}
                  rows={8}
                  className="w-full rounded px-4 py-2.5 text-sm focus:outline-none resize-y"
                  style={{
                    border: "1px solid #CED4DA",
                    color: "#2C3E50",
                    lineHeight: 1.7,
                  }}
                  onChange={(e) => {
                    section.content = e.target.value;
                  }}
                  onBlur={(e) =>
                    handleSaveSectionDirect(
                      currentModule.moduleNumber,
                      section.id,
                      e.target.value,
                    )
                  }
                />
              </div>
            ))}
          </div>
        );
      }
      return <Module7Section projectId={projectId} language={language} displayNumber={positionOf(activeModule)} />;
    }
    if (n === 6) {
      if (document.project.documentType === "PCA") {
        return (
          <div className="space-y-6">
            {currentModule.sections
              .filter((s: any) => s.id !== "m6_s5")
              .map((section: any) => (
                <div
                  key={section.id}
                  className="rounded-md p-6"
                  style={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E9ECEF",
                  }}
                >
                  <h3
                    className="font-semibold mb-4"
                    style={{ color: "#2C3E50" }}
                  >
                    {section.title}
                  </h3>
                  <textarea
                    defaultValue={section.content}
                    rows={8}
                    className="w-full rounded px-4 py-2.5 text-sm focus:outline-none resize-y"
                    style={{
                      border: "1px solid #CED4DA",
                      color: "#2C3E50",
                      lineHeight: 1.7,
                    }}
                    onChange={(e) => {
                      section.content = e.target.value;
                    }}
                    onBlur={(e) =>
                      handleSaveSectionDirect(
                        currentModule.moduleNumber,
                        section.id,
                        e.target.value,
                      )
                    }
                  />
                </div>
              ))}
            <Module6PcaContacts projectId={projectId} language={language} />
          </div>
        );
      }
      return <Module6Section projectId={projectId} language={language} displayNumber={positionOf(activeModule)} />;
    }
    if (n === 4) {
      if (document.project.documentType === "PCA") {
        return <Module4PcaSection projectId={projectId} language={language} />;
      }
      return (
        <>
        <Module4RoleCoverage
          projectId={projectId}
          language={language}
          onApplied={async () => {
            await fetchDocument();
            setModule4Reload((value) => value + 1);
          }}
        />
        <Module4Section
          displayNumber={positionOf(activeModule)}
          reloadToken={module4Reload}
          projectId={projectId}
          onLockVersionChange={(lockVersion) =>
            setDocument((current) =>
              current && current.lockVersion !== lockVersion
                ? { ...current, lockVersion }
                : current,
            )
          }
          language={language}
          initialData={{
            directivesGenerales: null,
            procedures: currentModule.procedures || [],
            customProcedureIds: currentModule.customProcedureIds || [],
          }}
        />
        </>
      );
    }
    if (n === 3) {
      if (document.project.documentType === "PCA") {
        return (
          <div className="space-y-6">
            {currentModule.sections.map((section: any) => (
              <div
                key={section.id}
                className="rounded-md p-6"
                style={{
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #E9ECEF",
                }}
              >
                <h3 className="font-semibold mb-4" style={{ color: "#2C3E50" }}>
                  {section.title}
                </h3>
                <textarea
                  defaultValue={section.content}
                  rows={8}
                  className="w-full rounded px-4 py-2.5 text-sm focus:outline-none resize-y"
                  style={{
                    border: "1px solid #CED4DA",
                    color: "#2C3E50",
                    lineHeight: 1.7,
                  }}
                  onChange={(e) => {
                    section.content = e.target.value;
                  }}
                  onBlur={(e) =>
                    handleSaveSectionDirect(
                      currentModule.moduleNumber,
                      section.id,
                      e.target.value,
                    )
                  }
                />
              </div>
            ))}
          </div>
        );
      }
      return (
        <Module3Section
          key={activeSection}
          projectId={projectId}
          onLockVersionChange={(lockVersion) =>
            setDocument((current) =>
              current && current.lockVersion !== lockVersion
                ? { ...current, lockVersion }
                : current,
            )
          }
          language={language}
          isIndustriel={!isBureau}
          initialActiveTab={activeSection === 1 ? "3.2" : "3.1"}
          quartsOccupation={document?.content?.config?.quartsOccupation || []}
          initialData={{
            orgRoles:
              currentModule.sections.find((s: any) => s.id === "3.1")
                ?.orgRoles || [],
            members:
              currentModule.sections.find((s: any) => s.id === "3.2")
                ?.members || [],
            activeShifts: currentModule.sections.find(
              (s: any) => s.id === "3.2",
            )?.activeShifts || ["jour"],
          }}
        />
      );
    }
    if (n === 2) {
      if (document.project.documentType === "PCA") {
        return (
          <div className="space-y-6">
            {currentModule.sections.map((section: any) => (
              <div
                key={section.id}
                className="rounded-md p-6"
                style={{
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #E9ECEF",
                }}
              >
                <h3 className="font-semibold mb-4" style={{ color: "#2C3E50" }}>
                  {section.title}
                </h3>
                <textarea
                  defaultValue={section.content}
                  rows={8}
                  className="w-full rounded px-4 py-2.5 text-sm focus:outline-none resize-y font-mono"
                  style={{
                    border: "1px solid #CED4DA",
                    color: "#2C3E50",
                    lineHeight: 1.7,
                  }}
                  onChange={(e) => {
                    section.content = e.target.value;
                  }}
                  onBlur={(e) =>
                    handleSaveSectionDirect(
                      currentModule.moduleNumber,
                      section.id,
                      e.target.value,
                    )
                  }
                />
              </div>
            ))}
          </div>
        );
      }
      return (
        <Module2Section
          displayNumber={positionOf(activeModule)}
          projectId={projectId}
          onLockVersionChange={(lockVersion) =>
            setDocument((current) =>
              current && current.lockVersion !== lockVersion
                ? { ...current, lockVersion }
                : current,
            )
          }
          language={language}
          initialData={{
            section2_1:
              currentModule.sections.find((s: any) => s.id === "2.1")
                ?.entries || [],
            section2_2:
              currentModule.sections.find((s: any) => s.id === "2.2")
                ?.entries || [],
            section2_3:
              currentModule.sections.find((s: any) => s.id === "2.3")
                ?.entries || [],
            section2_4:
              currentModule.sections.find((s: any) => s.id === "2.4")
                ?.entries || [],
            section2_5:
              currentModule.sections.find((s: any) => s.id === "2.5")
                ?.entries || [],
            section2_5Enabled: false,
            internalEmergencyNumber:
              currentModule.sections.find((s: any) => s.id === "2.1")
                ?.internalEmergencyNumber || "",
          }}
          availableRoles2_2={
            language === "fr"
              ? isBureau
                ? ROLES_INTERNES_BUREAU_FR
                : ROLES_INTERNES_INDUSTRIEL_FR
              : isBureau
                ? ROLES_INTERNES_BUREAU_EN
                : ROLES_INTERNES_INDUSTRIEL_EN
          }
          availableRoles2_3={
            language === "fr" ? ALL_EQUIPEMENTS_FR : ALL_EQUIPEMENTS_EN
          }
        />
      );
    }

    // Module 1 — texte éditable
    return (
      <>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <div>
            <p className="text-xs mb-1" style={{ color: "#ADB5BD" }}>
              Module {positionOf(activeModule)} — {moduleTitle(currentModule)}
            </p>
            <h2 className="text-xl font-bold" style={{ color: "#2C3E50" }}>
              {positionOf(activeModule)}.{activeSection + 1} — {currentSection?.title}
            </h2>
          </div>
          {!isEditing && !isReadOnly && (
            <button
              onClick={() => {
                setEditingContent(currentSection?.content || "");
                setIsEditing(true);
              }}
              className="w-full sm:w-auto justify-center text-sm px-4 py-2 rounded transition-colors flex items-center gap-2 font-medium"
              style={{ border: "1px solid #DEE2E6", color: "#6C757D" }}
              onMouseEnter={(e) =>
                (e.currentTarget.style.backgroundColor = "#F8F9FA")
              }
              onMouseLeave={(e) =>
                (e.currentTarget.style.backgroundColor = "transparent")
              }
            >
              ✏️ {language === "fr" ? "Modifier" : "Edit"}
            </button>
          )}
          {!isEditing && isReadOnly && (
            <span
              className="text-xs px-3 py-1.5 rounded"
              style={{
                backgroundColor: "#FEF9E7",
                color: "#F39C12",
                border: "1px solid #FAD7A0",
              }}
            >
              🔒{" "}
              {document.project.status === "VALIDATED"
                ? "Document approuvé"
                : "En attente d'approbation"}
            </span>
          )}
        </div>

        {isEditing ? (
          <div className="space-y-3">
            <p className="text-xs" style={{ color: "#ADB5BD" }}>
              {language === "fr"
                ? "Mode édition — Modifiez le texte directement"
                : "Edit mode — Modify the text directly"}
            </p>
            <SpellCheckedTextarea
              value={editingContent}
              onChange={(val) => setEditingContent(val)}
              language={language}
              className="w-full rounded-md p-3 sm:p-4 lg:p-6 text-sm leading-relaxed focus:outline-none font-mono resize-none"
              style={{
                minHeight: "420px",
                height: "clamp(420px, 62vh, 760px)",
                backgroundColor: "#FFFFFF",
                border: "1px solid #C0392B",
                color: "#2C3E50",
              }}
            />
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={() => {
                  setEditingContent(currentSection?.content || "");
                  setIsEditing(false);
                }}
                className="px-4 py-2 rounded text-sm font-medium"
                style={{ border: "1px solid #DEE2E6", color: "#6C757D" }}
                onMouseEnter={(e) =>
                  (e.currentTarget.style.backgroundColor = "#F8F9FA")
                }
                onMouseLeave={(e) =>
                  (e.currentTarget.style.backgroundColor = "transparent")
                }
              >
                {language === "fr" ? "Annuler" : "Cancel"}
              </button>
              <button
                onClick={handleSaveSection}
                disabled={saving}
                className="text-white font-medium px-6 py-2 rounded text-sm transition-colors disabled:opacity-50"
                style={{ backgroundColor: "#C0392B" }}
                onMouseEnter={(e) =>
                  (e.currentTarget.style.backgroundColor = "#A93226")
                }
                onMouseLeave={(e) =>
                  (e.currentTarget.style.backgroundColor = "#C0392B")
                }
              >
                {saving
                  ? "..."
                  : language === "fr"
                    ? "Sauvegarder les modifications"
                    : "Save changes"}
              </button>
            </div>
          </div>
        ) : (
          <div
            className="rounded-md p-4 sm:p-6 lg:p-8 overflow-x-auto"
            data-cg-paper=""
            style={{
              backgroundColor: "#FFFFFF",
              border: "1px solid #E9ECEF",
              boxShadow: "0 1px 4px rgba(0,0,0,0.05)",
            }}
          >
            <div
              dangerouslySetInnerHTML={{
                __html: formatContent(currentSection?.content || ""),
              }}
            />
          </div>
        )}
      </>
    );
  };

  // ============================================================
  // RENDU PRINCIPAL
  // ============================================================

  return (
    <div
      className="min-h-screen flex flex-col xl:h-screen"
      style={{ backgroundColor: "#F8F9FA" }}
    >
      {/* ── Topbar ── */}
      <div
        className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 px-3 sm:px-4 lg:px-6 py-3 flex-shrink-0 sticky top-0 z-40"
        style={{
          backgroundColor: "#FFFFFF",
          borderBottom: "1px solid #DEE2E6",
          boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
        }}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 w-full xl:w-auto">
          <h1
            className="text-xl font-bold cursor-pointer flex-shrink-0"
            style={{ color: "#2C3E50" }}
            onClick={() => navigateFromEditor("/dashboard")}
          >
            CO<span style={{ color: "#C0392B" }}>RO</span>
          </h1>
          <span className="hidden sm:inline" style={{ color: "#DEE2E6" }}>
            |
          </span>
          <span
            className="hidden sm:inline text-sm flex-shrink-0"
            style={{ color: "#6C757D" }}
          >
            Éditeur
          </span>
          <span className="hidden sm:inline" style={{ color: "#DEE2E6" }}>
            |
          </span>
          <span
            className="text-sm font-medium truncate min-w-0"
            style={{ color: "#C0392B" }}
          >
            {document.title}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full xl:w-auto">
          {/* Toggle FR / EN */}
          <div
            className="flex items-center rounded p-1 gap-1"
            style={{ backgroundColor: "#F8F9FA", border: "1px solid #DEE2E6" }}
          >
            {(["fr", "en"] as const).map((lang) => (
              <button
                key={lang}
                onClick={() => handleLanguageChange(lang)}
                className="px-3 py-1.5 rounded-md text-sm font-medium transition-colors"
                style={{
                  backgroundColor:
                    language === lang ? "#C0392B" : "transparent",
                  color: language === lang ? "#FFFFFF" : "#6C757D",
                }}
              >
                {lang.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Indicateur sauvegarde */}
          {saving && (
            <span
              className="text-xs flex items-center gap-1.5 px-3 py-1.5 rounded animate-pulse"
              style={{
                backgroundColor: "#EBF5FB",
                color: "#2980B9",
                border: "1px solid #AED6F1",
              }}
            >
              ⏳ Sauvegarde...
            </span>
          )}
          {!saving && saved && (
            <span
              className="text-xs flex items-center gap-1.5 px-3 py-1.5 rounded"
              style={{
                backgroundColor: "#EAFAF1",
                color: "#27AE60",
                border: "1px solid #A9DFBF",
              }}
            >
              ✓ Sauvegardé
            </span>
          )}
          {!saving && !saved && lastSavedAt && (
            <span
              className="hidden lg:flex text-xs items-center gap-1.5"
              style={{ color: "#ADB5BD" }}
            >
              ✓ Sauvegardé à{" "}
              {lastSavedAt.toLocaleTimeString("fr-CA", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}

          <button
            type="button"
            onClick={() => setNavOpen(true)}
            className="lg:hidden flex-1 sm:flex-none text-xs sm:text-sm px-3 py-1.5 rounded transition-colors"
            style={{ border: "1px solid #DEE2E6", color: "#495057" }}
          >
            ☰ Navigation
          </button>

          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="xl:hidden flex-1 sm:flex-none text-xs sm:text-sm px-3 py-1.5 rounded transition-colors"
            style={{ border: "1px solid #AED6F1", color: "#2980B9" }}
          >
            ⓘ Infos
          </button>

          <button
            type="button"
            onClick={() => navigateFromEditor(`/editor/${projectId}/sections`)}
            className="flex-1 sm:flex-none justify-center flex items-center gap-1.5 text-xs sm:text-sm px-3 py-1.5 rounded transition-colors font-medium"
            style={{ border: "1px solid #C0392B", color: "#C0392B", backgroundColor: "#FFFFFF" }}
            title="Insérer des sections personnalisées n’importe où dans le document"
          >
            + Sections personnalisées
          </button>

          <button
            onClick={() => setShowVersionHistory(true)}
            className="flex-1 sm:flex-none justify-center flex items-center gap-1.5 text-xs sm:text-sm px-3 py-1.5 rounded transition-colors"
            style={{ border: "1px solid #DEE2E6", color: "#6C757D" }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "#F8F9FA";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            🕐 Historique
          </button>

          <button
            onClick={() => navigateFromEditor(`/projects/${projectId}`)}
            className="flex-1 sm:flex-none text-xs sm:text-sm transition-colors whitespace-nowrap"
            style={{ color: "#6C757D" }}
            onMouseEnter={(e) => (e.currentTarget.style.color = "#2C3E50")}
            onMouseLeave={(e) => (e.currentTarget.style.color = "#6C757D")}
          >
            ← Retour au projet
          </button>

          {isEditing && (
            <>
              <button
                onClick={() => {
                  setEditingContent(currentSection?.content || "");
                  setIsEditing(false);
                }}
                className="text-sm px-3 py-1.5 rounded transition-colors"
                style={{ border: "1px solid #DEE2E6", color: "#6C757D" }}
                onMouseEnter={(e) =>
                  (e.currentTarget.style.backgroundColor = "#F8F9FA")
                }
                onMouseLeave={(e) =>
                  (e.currentTarget.style.backgroundColor = "transparent")
                }
              >
                Annuler
              </button>
              <button
                onClick={handleSaveSection}
                disabled={saving}
                className="text-white text-sm font-medium px-4 py-1.5 rounded transition-colors disabled:opacity-50"
                style={{ backgroundColor: saved ? "#27AE60" : "#C0392B" }}
                onMouseEnter={(e) => {
                  if (!saving)
                    e.currentTarget.style.backgroundColor = saved
                      ? "#1E8449"
                      : "#A93226";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = saved
                    ? "#27AE60"
                    : "#C0392B";
                }}
              >
                {saving
                  ? "Sauvegarde..."
                  : saved
                    ? "✓ Sauvegardé"
                    : "Sauvegarder"}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-1 min-w-0 min-h-0 xl:overflow-hidden">
        {/* ── Navigation gauche ── */}
        <div
          className="hidden lg:block w-60 overflow-y-auto flex-shrink-0"
          style={{
            backgroundColor: "#FFFFFF",
            borderRight: "1px solid #DEE2E6",
          }}
        >
          <div className="p-3">
            <div className="mb-3 px-2">
              <span
                className="text-xs font-bold px-2 py-0.5 rounded"
                style={{
                  backgroundColor: language === "fr" ? "#FDEDEC" : "#EBF5FB",
                  color: language === "fr" ? "#C0392B" : "#2980B9",
                }}
              >
                {language === "fr" ? "Version française" : "English version"}
              </span>
            </div>

            {orderedModules.map(({ mod, index: modIdx }) => {
              const modValidations = validations.filter(
                (v) => v.moduleNumber === mod.moduleNumber,
              );
              const hasCritique = modValidations.some(
                (v) => v.level === "CRITIQUE",
              );
              const hasErreur = modValidations.some(
                (v) => v.level === "ERREUR",
              );
              const hasAvert = modValidations.some(
                (v) => v.level === "AVERTISSEMENT",
              );
              const badgeColor = hasCritique
                ? "#C0392B"
                : hasErreur
                  ? "#E74C3C"
                  : hasAvert
                    ? "#F39C12"
                    : undefined;
              const badgeLabel = hasCritique
                ? "●"
                : hasErreur
                  ? "●"
                  : hasAvert
                    ? "●"
                    : undefined;

              return (
                <div key={mod.moduleNumber} className="mb-2">
                  {(() => {
                    const completion = getModuleCompletion(mod);
                    return (
                      <div
                        className="px-3 py-2 text-xs font-bold uppercase tracking-wider mb-1 flex items-center justify-between"
                        style={{
                          color:
                            activeModule === modIdx ? "#C0392B" : "#ADB5BD",
                        }}
                      >
                        <span>
                          M{positionOf(modIdx)} — {moduleTitle(mod)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {badgeLabel && (
                            <span
                              className="text-xs"
                              style={{ color: badgeColor }}
                              title={`${modValidations.length} validation(s)`}
                            >
                              {badgeLabel}
                            </span>
                          )}
                          <span
                            className="text-xs font-bold"
                            style={{ color: completionColor[completion] }}
                            title={
                              completion === "complete"
                                ? "Complet"
                                : completion === "partial"
                                  ? "Partiel"
                                  : "Vide"
                            }
                          >
                            {completionIcon[completion]}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Modules spéciaux — bouton unique */}
                  {((mod.sections || []).length === 0 ||
                    (mod.moduleNumber === 4 &&
                      document.project.documentType === "PCA")) && (
                    <button
                      onClick={() => handleSectionClick(modIdx, 0)}
                      className="w-full text-left px-3 py-2 rounded text-xs mb-0.5 transition-colors font-medium"
                      style={{
                        backgroundColor:
                          activeModule === modIdx ? "#FDEDEC" : "transparent",
                        color: activeModule === modIdx ? "#C0392B" : "#495057",
                        border:
                          activeModule === modIdx
                            ? "1px solid #F1948A"
                            : "1px solid transparent",
                      }}
                      onMouseEnter={(e) => {
                        if (activeModule !== modIdx)
                          e.currentTarget.style.backgroundColor = "#F8F9FA";
                      }}
                      onMouseLeave={(e) => {
                        if (activeModule !== modIdx)
                          e.currentTarget.style.backgroundColor = "transparent";
                      }}
                    >
                      {getSpecialModuleLabel(
                        mod.moduleNumber,
                        language,
                        document.project.documentType,
                      )}
                    </button>
                  )}

                  {/* Sections normales */}
                  {(mod.sections || []).map((section, secIdx) => {
                    if (!isNavSectionVisible(mod, section)) return null;
                    const isActive =
                      activeModule === modIdx && activeSection === secIdx;
                    return (
                      <button
                        key={section.id}
                        onClick={() => handleSectionClick(modIdx, secIdx)}
                        className="w-full text-left px-3 py-2 rounded text-xs mb-0.5 transition-colors"
                        style={{
                          backgroundColor: isActive ? "#FDEDEC" : "transparent",
                          color: isActive ? "#C0392B" : "#495057",
                          border: isActive
                            ? "1px solid #F1948A"
                            : "1px solid transparent",
                          fontWeight: isActive ? "600" : "400",
                        }}
                        onMouseEnter={(e) => {
                          if (!isActive)
                            e.currentTarget.style.backgroundColor = "#F8F9FA";
                        }}
                        onMouseLeave={(e) => {
                          if (!isActive)
                            e.currentTarget.style.backgroundColor =
                              "transparent";
                        }}
                      >
                        {positionOf(modIdx)}.
                        {(mod.sections || [])
                          .filter((candidate) => isNavSectionVisible(mod, candidate))
                          .findIndex((candidate) => candidate.id === section.id) + 1}{" "}
                        — {section.title}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Contenu central ── */}
        <div
          className="flex-1 min-w-0 xl:overflow-y-auto"
          style={{ backgroundColor: "#F8F9FA" }}
        >
          {(currentSection || isSpecialModule) && (
            <div className="max-w-5xl mx-auto p-3 sm:p-5 lg:p-8">
              {/* Bannière lecture seule */}
              {isReadOnly && (
                <div
                  className="rounded-md p-3 mb-4 flex items-start gap-2"
                  style={{
                    backgroundColor:
                      document.project.status === "VALIDATED"
                        ? "#EAFAF1"
                        : "#FEF9E7",
                    border: `1px solid ${document.project.status === "VALIDATED" ? "#A9DFBF" : "#FAD7A0"}`,
                  }}
                >
                  <span>
                    {document.project.status === "VALIDATED" ? "✓" : "🔒"}
                  </span>
                  <p
                    className="text-sm font-medium"
                    style={{
                      color:
                        document.project.status === "VALIDATED"
                          ? "#27AE60"
                          : "#F39C12",
                    }}
                  >
                    {document.project.status === "VALIDATED"
                      ? "Document approuvé et verrouillé — lecture seule"
                      : "Document en attente d'approbation — lecture seule"}
                  </p>
                </div>
              )}

              {/* Résumé validations */}
              {validations.length > 0 && (
                <div
                  className="rounded-md p-4 mb-6"
                  style={{
                    backgroundColor: validations.some(
                      (v) => v.level === "CRITIQUE",
                    )
                      ? "#FDEDEC"
                      : "#FEF9E7",
                    border: `1px solid ${validations.some((v) => v.level === "CRITIQUE") ? "#F1948A" : "#FAD7A0"}`,
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <p
                      className="text-sm font-semibold"
                      style={{
                        color: validations.some((v) => v.level === "CRITIQUE")
                          ? "#C0392B"
                          : "#F39C12",
                      }}
                    >
                      {validations.filter((v) => v.level === "CRITIQUE")
                        .length > 0 &&
                        `${validations.filter((v) => v.level === "CRITIQUE").length} critique(s) `}
                      {validations.filter((v) => v.level === "ERREUR").length >
                        0 &&
                        `${validations.filter((v) => v.level === "ERREUR").length} erreur(s) `}
                      {validations.filter((v) => v.level === "AVERTISSEMENT")
                        .length > 0 &&
                        `${validations.filter((v) => v.level === "AVERTISSEMENT").length} avertissement(s)`}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    {validations.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-start gap-2 text-xs"
                      >
                        <span
                          style={{
                            color:
                              v.level === "CRITIQUE"
                                ? "#C0392B"
                                : v.level === "ERREUR"
                                  ? "#E74C3C"
                                  : "#F39C12",
                            flexShrink: 0,
                          }}
                        >
                          {v.level === "CRITIQUE"
                            ? "🔴"
                            : v.level === "ERREUR"
                              ? "🟠"
                              : "🟡"}
                        </span>
                        <span style={{ color: "#495057" }}>
                          <strong>{v.level}</strong> — {v.message}
                          {v.action && (
                            <span style={{ color: "#6C757D" }}>
                              {" "}
                              → {v.action}
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {renderModuleContent()}
            </div>
          )}
        </div>

        {/* ── Panneau droite — Infos ── */}
        <div
          className="hidden xl:block w-64 overflow-y-auto flex-shrink-0"
          style={{
            backgroundColor: "#FFFFFF",
            borderLeft: "1px solid #DEE2E6",
          }}
        >
          <div className="p-4">
            <h3
              className="font-semibold text-sm mb-4"
              style={{ color: "#2C3E50" }}
            >
              {language === "fr" ? "Informations" : "Information"}
            </h3>

            <div
              className="rounded-md p-4 mb-4"
              style={{
                backgroundColor: "#F8F9FA",
                border: "1px solid #E9ECEF",
              }}
            >
              <p
                className="text-xs font-medium mb-3"
                style={{ color: "#ADB5BD" }}
              >
                Document
              </p>
              <div className="space-y-2">
                {[
                  {
                    label: language === "fr" ? "Type" : "Type",
                    value: document.project?.documentType,
                  },
                  {
                    label: language === "fr" ? "Client" : "Client",
                    value: document.project?.client?.name,
                  },
                  {
                    label: language === "fr" ? "Bâtiment" : "Building",
                    value: document.project?.building?.name,
                  },
                  {
                    label: language === "fr" ? "Année" : "Year",
                    value: document.project?.year?.toString(),
                  },
                ].map((info) => (
                  <div key={info.label}>
                    <p className="text-xs" style={{ color: "#ADB5BD" }}>
                      {info.label}
                    </p>
                    <p
                      className="text-sm font-medium"
                      style={{ color: "#2C3E50" }}
                    >
                      {info.value}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div
              className="rounded-md p-4 mb-4"
              style={{
                backgroundColor: language === "fr" ? "#FDEDEC" : "#EBF5FB",
                border: `1px solid ${language === "fr" ? "#F1948A" : "#AED6F1"}`,
              }}
            >
              <p
                className="text-xs font-medium mb-1"
                style={{ color: language === "fr" ? "#C0392B" : "#2980B9" }}
              >
                {language === "fr"
                  ? "🇫🇷 Version française active"
                  : "🇺🇸 English version active"}
              </p>
              <p className="text-xs" style={{ color: "#6C757D" }}>
                {language === "fr"
                  ? "Modifications en français uniquement."
                  : "Edits apply to English version only."}
              </p>
            </div>

            <div
              className="rounded-md p-4"
              style={{
                backgroundColor: "#F8F9FA",
                border: "1px solid #E9ECEF",
              }}
            >
              <p
                className="text-xs font-medium mb-3"
                style={{ color: "#ADB5BD" }}
              >
                {language === "fr" ? "Navigation rapide" : "Quick navigation"}
              </p>
              <div className="space-y-1">
                {orderedModules.map(({ mod, index: modPosition }) => (
                  <button
                    type="button"
                    key={mod.moduleNumber}
                    onClick={() => handleModuleJump(modPosition)}
                    className="block w-full text-left text-xs py-1 hover:underline"
                    style={{
                      borderBottom: "1px solid #E9ECEF",
                      color: modPosition === activeModule ? "#C0392B" : "#495057",
                    }}
                  >
                    <span
                      className="font-mono font-bold"
                      style={{ color: "#C0392B" }}
                    >
                      M{positionOf(modPosition)}
                    </span>{" "}
                    {moduleTitle(mod)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation modules — mobile/tablette */}
      {navOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <button
            type="button"
            aria-label="Fermer la navigation"
            onClick={() => setNavOpen(false)}
            className="absolute inset-0 bg-black/30"
          />
          <div
            className="absolute left-0 top-0 bottom-0 w-[min(88vw,340px)] overflow-y-auto"
            style={{
              backgroundColor: "#FFFFFF",
              boxShadow: "4px 0 18px rgba(0,0,0,0.15)",
            }}
          >
            <div
              className="sticky top-0 z-10 flex items-center justify-between px-4 py-3"
              style={{
                backgroundColor: "#FFFFFF",
                borderBottom: "1px solid #E9ECEF",
              }}
            >
              <div>
                <p
                  className="text-xs font-bold uppercase tracking-wide"
                  style={{ color: "#ADB5BD" }}
                >
                  Éditeur
                </p>
                <p
                  className="text-sm font-semibold"
                  style={{ color: "#2C3E50" }}
                >
                  Navigation du document
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNavOpen(false)}
                className="w-9 h-9 rounded flex items-center justify-center"
                style={{ border: "1px solid #DEE2E6", color: "#6C757D" }}
              >
                ✕
              </button>
            </div>

            <div className="p-3">
              <div className="mb-3 px-2">
                <span
                  className="text-xs font-bold px-2 py-0.5 rounded"
                  style={{
                    backgroundColor: language === "fr" ? "#FDEDEC" : "#EBF5FB",
                    color: language === "fr" ? "#C0392B" : "#2980B9",
                  }}
                >
                  {language === "fr" ? "Version française" : "English version"}
                </span>
              </div>

              {orderedModules.map(({ mod, index: modIdx }) => {
                const modValidations = validations.filter(
                  (v) => v.moduleNumber === mod.moduleNumber,
                );
                const hasCritique = modValidations.some(
                  (v) => v.level === "CRITIQUE",
                );
                const hasErreur = modValidations.some(
                  (v) => v.level === "ERREUR",
                );
                const hasAvert = modValidations.some(
                  (v) => v.level === "AVERTISSEMENT",
                );
                const badgeColor = hasCritique
                  ? "#C0392B"
                  : hasErreur
                    ? "#E74C3C"
                    : hasAvert
                      ? "#F39C12"
                      : undefined;
                const completion = getModuleCompletion(mod);

                return (
                  <div key={mod.moduleNumber} className="mb-2">
                    <div
                      className="px-3 py-2 text-xs font-bold uppercase tracking-wider mb-1 flex items-center justify-between gap-2"
                      style={{
                        color: activeModule === modIdx ? "#C0392B" : "#ADB5BD",
                      }}
                    >
                      <span className="break-words">
                        M{positionOf(modIdx)} — {moduleTitle(mod)}
                      </span>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {badgeColor && (
                          <span style={{ color: badgeColor }}>●</span>
                        )}
                        <span style={{ color: completionColor[completion] }}>
                          {completionIcon[completion]}
                        </span>
                      </div>
                    </div>

                    {((mod.sections || []).length === 0 ||
                      (mod.moduleNumber === 4 &&
                        document.project.documentType === "PCA")) && (
                      <button
                        type="button"
                        onClick={() => {
                          handleSectionClick(modIdx, 0);
                          setNavOpen(false);
                        }}
                        className="w-full text-left px-3 py-2.5 rounded text-xs mb-1 font-medium"
                        style={{
                          backgroundColor:
                            activeModule === modIdx ? "#FDEDEC" : "transparent",
                          color:
                            activeModule === modIdx ? "#C0392B" : "#495057",
                          border:
                            activeModule === modIdx
                              ? "1px solid #F1948A"
                              : "1px solid transparent",
                        }}
                      >
                        {getSpecialModuleLabel(
                          mod.moduleNumber,
                          language,
                          document.project.documentType,
                        )}
                      </button>
                    )}

                    {(mod.sections || []).map((section, secIdx) => {
                      if (!isNavSectionVisible(mod, section)) return null;
                      const isActive =
                        activeModule === modIdx && activeSection === secIdx;

                      return (
                        <button
                          key={section.id}
                          type="button"
                          onClick={() => {
                            handleSectionClick(modIdx, secIdx);
                            setNavOpen(false);
                          }}
                          className="w-full text-left px-3 py-2.5 rounded text-xs mb-1"
                          style={{
                            backgroundColor: isActive
                              ? "#FDEDEC"
                              : "transparent",
                            color: isActive ? "#C0392B" : "#495057",
                            border: isActive
                              ? "1px solid #F1948A"
                              : "1px solid transparent",
                            fontWeight: isActive ? "600" : "400",
                          }}
                        >
                          {positionOf(modIdx)}.
                          {(mod.sections || [])
                            .filter((candidate) => isNavSectionVisible(mod, candidate))
                            .findIndex((candidate) => candidate.id === section.id) + 1}{" "}
                          — {section.title}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Informations — mobile/tablette */}
      {infoOpen && (
        <div className="fixed inset-0 z-[60] xl:hidden">
          <button
            type="button"
            aria-label="Fermer les informations"
            onClick={() => setInfoOpen(false)}
            className="absolute inset-0 bg-black/30"
          />
          <div
            className="absolute right-0 top-0 bottom-0 w-[min(92vw,380px)] overflow-y-auto"
            style={{
              backgroundColor: "#FFFFFF",
              boxShadow: "-4px 0 18px rgba(0,0,0,0.15)",
            }}
          >
            <div
              className="sticky top-0 z-10 flex items-center justify-between px-4 py-3"
              style={{
                backgroundColor: "#FFFFFF",
                borderBottom: "1px solid #E9ECEF",
              }}
            >
              <p className="text-sm font-semibold" style={{ color: "#2C3E50" }}>
                {language === "fr" ? "Informations" : "Information"}
              </p>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                className="w-9 h-9 rounded flex items-center justify-center"
                style={{ border: "1px solid #DEE2E6", color: "#6C757D" }}
              >
                ✕
              </button>
            </div>

            <div className="p-4">
              <div
                className="rounded-md p-4 mb-4"
                style={{
                  backgroundColor: "#F8F9FA",
                  border: "1px solid #E9ECEF",
                }}
              >
                <p
                  className="text-xs font-medium mb-3"
                  style={{ color: "#ADB5BD" }}
                >
                  Document
                </p>
                <div className="space-y-2">
                  {[
                    {
                      label: language === "fr" ? "Type" : "Type",
                      value: document.project?.documentType,
                    },
                    {
                      label: language === "fr" ? "Client" : "Client",
                      value: document.project?.client?.name,
                    },
                    {
                      label: language === "fr" ? "Bâtiment" : "Building",
                      value: document.project?.building?.name,
                    },
                    {
                      label: language === "fr" ? "Année" : "Year",
                      value: document.project?.year?.toString(),
                    },
                  ].map((info) => (
                    <div key={info.label}>
                      <p className="text-xs" style={{ color: "#ADB5BD" }}>
                        {info.label}
                      </p>
                      <p
                        className="text-sm font-medium break-words"
                        style={{ color: "#2C3E50" }}
                      >
                        {info.value}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className="rounded-md p-4 mb-4"
                style={{
                  backgroundColor: language === "fr" ? "#FDEDEC" : "#EBF5FB",
                  border: `1px solid ${language === "fr" ? "#F1948A" : "#AED6F1"}`,
                }}
              >
                <p
                  className="text-xs font-medium mb-1"
                  style={{ color: language === "fr" ? "#C0392B" : "#2980B9" }}
                >
                  {language === "fr"
                    ? "🇫🇷 Version française active"
                    : "🇺🇸 English version active"}
                </p>
                <p className="text-xs" style={{ color: "#6C757D" }}>
                  {language === "fr"
                    ? "Modifications en français uniquement."
                    : "Edits apply to English version only."}
                </p>
              </div>

              <div
                className="rounded-md p-4"
                style={{
                  backgroundColor: "#F8F9FA",
                  border: "1px solid #E9ECEF",
                }}
              >
                <p
                  className="text-xs font-medium mb-3"
                  style={{ color: "#ADB5BD" }}
                >
                  {language === "fr" ? "Navigation rapide" : "Quick navigation"}
                </p>
                <div className="space-y-1">
                  {orderedModules.map(({ mod, index: modPosition }) => (
                    <button
                      type="button"
                      key={mod.moduleNumber}
                      onClick={() => {
                        handleModuleJump(modPosition);
                        setNavOpen(false);
                      }}
                      className="block w-full text-left text-xs py-1 break-words"
                      style={{
                        borderBottom: "1px solid #E9ECEF",
                        color: modPosition === activeModule ? "#C0392B" : "#495057",
                      }}
                    >
                      <span
                        className="font-mono font-bold"
                        style={{ color: "#C0392B" }}
                      >
                        M{positionOf(modPosition)}
                      </span>{" "}
                      {moduleTitle(mod)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 z-50 max-w-xl -translate-x-1/2 rounded-md px-4 py-3 text-sm text-white"
          style={{ backgroundColor: "#C0392B" }}
        >
          {saveError}
        </div>
      )}

      {showVersionHistory && (
        <VersionHistory
          projectId={projectId}
          lockVersion={document.lockVersion}
          onLockVersionChange={(lockVersion) =>
            setDocument((current) =>
              current && current.lockVersion !== lockVersion
                ? { ...current, lockVersion }
                : current,
            )
          }
          onRestore={() => {
            fetchDocument();
            setShowVersionHistory(false);
          }}
          onClose={() => setShowVersionHistory(false)}
        />
      )}
    </div>
  );
}
