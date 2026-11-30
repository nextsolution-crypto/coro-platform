/** Libellés français des statuts techniques affichés dans le configurateur. */
const STATUS_LABELS: Record<string, string> = {
  READY: "Prêt",
  AVAILABLE: "Disponible",
  LIMITED: "Limité",
  FUTURE: "À venir",
  NOT_CONFIGURED: "Non configuré",
  SETUP_REQUIRED: "À configurer",
  NOT_APPLICABLE: "Sans objet",
  POLICY_INCOMPLETE: "Politique incomplète",
  BLOCKED: "Bloqué",
  ACTIVE: "Actif",
  ARCHIVED: "Archivé",
  DRAFT: "Brouillon",
  CONVERTED: "Converti",
  COMPLETE: "Complet",
  PARTIAL: "Partiel",
  UNAVAILABLE: "Indisponible",
  REQUIRED: "Requis",
  OPTIONAL: "Facultatif",
  INTERNAL_ONLY: "Interne",
  CUSTOMER_VISIBLE: "Visible par le client",
  INTEGER: "Nombre entier",
  DECIMAL: "Nombre décimal",
  MONEY: "Montant",
  BOOLEAN: "Oui / non",
  TEXT: "Texte",
};

export const statusLabel = (value: string | null | undefined) =>
  value ? (STATUS_LABELS[value] ?? value.replaceAll("_", " ")) : "—";
