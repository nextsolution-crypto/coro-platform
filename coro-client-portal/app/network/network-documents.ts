/**
 * État documentaire d'un bâtiment pour la carte CORO Network (repris de
 * l'ancienne page Carte, fusionnée dans Network le 5 déc. 2026).
 *  - Mise à jour à vérifier : un plan validé n'a pas bougé depuis plus d'un an
 *    (repère de vérification, pas une échéance réglementaire) ;
 *  - En cours : un plan est en brouillon, en rédaction ou en révision ;
 *  - À jour : tous les plans sont validés ou exportés ;
 *  - Aucun document / Partiel sinon.
 */

export type DocumentStateKey = "CHECK" | "IN_PROGRESS" | "UP_TO_DATE" | "PARTIAL" | "NONE";

export type BuildingProject = {
  id: string;
  name?: string | null;
  documentType?: string | null;
  status: string;
  year?: number | null;
  updatedAt?: string | null;
};

export const DOCUMENT_STATES: Record<DocumentStateKey, { label: string; color: string; glow: string }> = {
  CHECK: { label: "Mise à jour à vérifier", color: "#E74C3C", glow: "rgba(231,76,60,0.55)" },
  IN_PROGRESS: { label: "En cours", color: "#F39C12", glow: "rgba(243,156,18,0.5)" },
  UP_TO_DATE: { label: "À jour", color: "#27AE60", glow: "rgba(39,174,96,0.5)" },
  PARTIAL: { label: "Partiel", color: "#95A5A6", glow: "rgba(149,165,166,0.45)" },
  NONE: { label: "Aucun document", color: "#5D6D7E", glow: "rgba(93,109,126,0.45)" },
};

export const PROJECT_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  IN_PROGRESS: "En cours",
  REVIEW: "En révision",
  VALIDATED: "Validé",
  EXPORTED: "Exporté",
  ARCHIVED: "Archivé",
};

const VALID = ["VALIDATED", "EXPORTED"];
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export function documentStateFor(projects: BuildingProject[] | null | undefined, now = Date.now()): DocumentStateKey {
  const list = (projects ?? []).filter((project) => project.status !== "ARCHIVED");
  if (list.length === 0) return "NONE";
  const stale = list.some((project) => {
    if (!VALID.includes(project.status) || !project.updatedAt) return false;
    const updated = new Date(project.updatedAt).getTime();
    return Number.isFinite(updated) && now - updated > ONE_YEAR_MS;
  });
  if (stale) return "CHECK";
  if (list.some((project) => ["DRAFT", "IN_PROGRESS", "REVIEW"].includes(project.status))) return "IN_PROGRESS";
  if (list.every((project) => VALID.includes(project.status))) return "UP_TO_DATE";
  return "PARTIAL";
}
