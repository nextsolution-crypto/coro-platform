/**
 * Ce qui demande de l'attention dans le parc CORO Network, calculé à partir
 * de la supervision (aucune donnée supplémentaire) :
 *  - CRITIQUE : incident en cours ;
 *  - ATTENTION : action corrective en retard, document exigé manquant ;
 *  - OK : rien à signaler.
 */

export type NetworkAttentionLevel = "CRITICAL" | "ATTENTION" | "OK";

export type NetworkSummaryInput = {
  id: string;
  name: string;
  incidentSummary: { active?: number };
  occupancySummary: { present?: number | null; freshness: string };
  documentSummary: { required?: number; evidence?: number };
  actionSummary: { open?: number; overdue?: number };
};

export type NetworkAttentionItem = {
  buildingId: string;
  buildingName: string;
  level: Exclude<NetworkAttentionLevel, "OK">;
  message: string;
};

export function attentionFor(building: NetworkSummaryInput): NetworkAttentionItem[] {
  const items: NetworkAttentionItem[] = [];
  const push = (level: NetworkAttentionItem["level"], message: string) =>
    items.push({ buildingId: building.id, buildingName: building.name, level, message });
  const incidents = building.incidentSummary.active ?? 0;
  if (incidents > 0)
    push("CRITICAL", incidents > 1 ? `${incidents} incidents en cours` : "Incident en cours");
  const overdue = building.actionSummary.overdue ?? 0;
  if (overdue > 0)
    push("ATTENTION", overdue > 1 ? `${overdue} actions correctives en retard` : "1 action corrective en retard");
  const required = building.documentSummary.required ?? 0;
  const evidence = building.documentSummary.evidence ?? 0;
  if (required > evidence)
    push("ATTENTION", `${required - evidence} document(s) exigé(s) sans preuve`);
  return items;
}

export function levelFor(building: NetworkSummaryInput): NetworkAttentionLevel {
  const items = attentionFor(building);
  if (items.some((item) => item.level === "CRITICAL")) return "CRITICAL";
  return items.length ? "ATTENTION" : "OK";
}

export function attentionList(buildings: NetworkSummaryInput[]) {
  return buildings
    .flatMap(attentionFor)
    .sort((a, b) =>
      a.level === b.level ? a.buildingName.localeCompare(b.buildingName, "fr") : a.level === "CRITICAL" ? -1 : 1,
    );
}
