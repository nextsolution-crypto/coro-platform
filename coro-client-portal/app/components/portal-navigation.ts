/**
 * Navigation du portail client, organisée par usage :
 *  - Opérations : ce qu'utilise l'équipe de sécurité à la console
 *    (console du poste, registre d'occupation, incidents, poste de sécurité,
 *    CORO AI) ;
 *  - Gestion : ce qu'utilisent le gestionnaire et le responsable corporatif
 *    (tableau de bord, bâtiments, conformité, intelligence, carte, Network,
 *    Display, équipe de sécurité) ;
 *  - Plus : profil, aide, manuel, nouveautés, hors ligne, mandats partenaires.
 *
 * Un compte sécurité (agent, superviseur, responsable) ne voit que
 * « Opérations » et « Plus » ; l'API applique la même règle côté serveur.
 */

export type PortalNavigationGroup = "operations" | "management" | "more";

export type PortalNavigationIcon =
  | "console"
  | "registry"
  | "incidents"
  | "workstation"
  | "ai"
  | "dashboard"
  | "buildings"
  | "compliance"
  | "activities"
  | "intelligence"
  | "map"
  | "network"
  | "display"
  | "team"
  | "notifications"
  | "offline"
  | "partners"
  | "manual"
  | "support"
  | "news"
  | "profile";

export interface PortalNavigationItem {
  label: string;
  path: string;
  icon: PortalNavigationIcon;
  group: PortalNavigationGroup;
  /** Visible seulement dans le menu ☰ (pas dans la barre). */
  secondary?: boolean;
}

export interface PortalNavigationFlags {
  securityRole?: string | null;
  sentinelleHidden?: boolean;
  displayAvailable?: boolean;
  operationsEnabled?: boolean;
  networkEnabled?: boolean;
  offlineVaultMode?: boolean;
}

export const PORTAL_NAVIGATION_GROUP_LABELS: Record<PortalNavigationGroup, string> = {
  operations: "Opérations",
  management: "Gestion",
  more: "Plus",
};

export function isSecurityAccount(user: { securityRole?: string | null } | null | undefined) {
  return Boolean(user?.securityRole);
}

/** Page d'accueil selon le profil : la console pour l'équipe de sécurité. */
export function portalHomePath(user: { securityRole?: string | null } | null | undefined) {
  return isSecurityAccount(user) ? "/console" : "/dashboard";
}

export function buildPortalNavigation(flags: PortalNavigationFlags): PortalNavigationItem[] {
  const security = Boolean(flags.securityRole);
  const registry = !flags.sentinelleHidden;

  const operations: PortalNavigationItem[] = [
    { label: "Console du poste", path: "/console", icon: "console", group: "operations" },
    ...(registry
      ? [{ label: "Registre d’occupation", path: "/sentinelle", icon: "registry", group: "operations" } as const]
      : []),
    { label: "Incidents", path: "/incidents", icon: "incidents", group: "operations" },
    ...(flags.operationsEnabled
      ? [{ label: "Poste de sécurité", path: "/security-workstation", icon: "workstation", group: "operations" } as const]
      : []),
    { label: "CORO AI", path: "/knowledge", icon: "ai", group: "operations" },
  ];

  const management: PortalNavigationItem[] = security
    ? []
    : [
        { label: "Tableau de bord", path: "/dashboard", icon: "dashboard", group: "management" },
        { label: "Bâtiments", path: "/buildings", icon: "buildings", group: "management" },
        { label: "Conformité", path: "/documents", icon: "compliance", group: "management" },
        { label: "Activités", path: "/activities", icon: "activities", group: "management" },
        ...(registry
          ? [{ label: "Intelligence", path: "/intelligence", icon: "intelligence", group: "management" } as const]
          : []),
        { label: "Carte", path: "/map", icon: "map", group: "management" },
        ...(flags.networkEnabled
          ? [{ label: "CORO Network", path: "/network", icon: "network", group: "management" } as const]
          : []),
        ...(flags.displayAvailable
          ? [{ label: "CORO Display", path: "/display", icon: "display", group: "management" } as const]
          : []),
        { label: "Équipe de sécurité", path: "/equipe", icon: "team", group: "management", secondary: true },
      ];

  const more: PortalNavigationItem[] = [
    { label: "Notifications", path: "/notifications", icon: "notifications", group: "more" },
    { label: "Hors ligne", path: "/offline-documents", icon: "offline", group: "more", secondary: true },
    ...(security
      ? []
      : [{ label: "Mandats partenaires", path: "/partner-mandates", icon: "partners", group: "more", secondary: true } as const]),
    { label: "Manuel d’utilisation", path: "/manual", icon: "manual", group: "more", secondary: true },
    { label: "Aide et support", path: "/support", icon: "support", group: "more", secondary: true },
    { label: "Nouveautés", path: "/nouveautes", icon: "news", group: "more", secondary: true },
    { label: "Mon profil", path: "/profile", icon: "profile", group: "more", secondary: true },
  ];

  const items = [...operations, ...management, ...more];
  return flags.offlineVaultMode
    ? items.filter((item) => item.path === "/offline-documents")
    : items;
}

/** Pages de gestion : un compte sécurité est ramené à sa console. */
const MANAGEMENT_ONLY_PREFIXES = [
  "/dashboard",
  "/buildings",
  "/documents",
  "/activities",
  "/intelligence",
  "/map",
  "/network",
  "/display",
  "/equipe",
  "/partner-mandates",
  "/bilan",
  "/bookings",
  "/files",
];

export function isManagementOnlyPath(pathname: string) {
  const path = (pathname.split(/[?#]/, 1)[0] || "/").replace(/\/+$/, "") || "/";
  return MANAGEMENT_ONLY_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}
