import type { ClientSecurityRole } from '@prisma/client';

/**
 * Comptes « sécurité » du portail client (agent, superviseur, responsable).
 *
 * Principe : refus par défaut. Un compte sécurité n'atteint que les routes
 * opérationnelles listées ici (registre d'occupation, évacuation, incidents,
 * poste de sécurité, rapports, CORO AI, consultation des plans). Les fonctions
 * de gestion (signature, approbation, revues, mandats, Display, Network,
 * actions correctives, équipe…) restent réservées aux comptes de gestion.
 *
 * La portée par bâtiment est assurée en amont : un compte sécurité est
 * toujours un CLIENT_MANAGER limité à ses bâtiments (contrainte en base).
 */

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface SecurityRoute {
  pattern: RegExp;
  methods: readonly Method[] | 'ANY';
  /** Rôles minimum : par défaut tous les profils sécurité. */
  roles?: readonly ClientSecurityRole[];
}

const ALL: readonly ClientSecurityRole[] = [
  'SECURITY_AGENT',
  'SECURITY_SUPERVISOR',
  'SECURITY_MANAGER',
];
const SUPERVISION: readonly ClientSecurityRole[] = [
  'SECURITY_SUPERVISOR',
  'SECURITY_MANAGER',
];

const ID = '[^/]+';

export const CLIENT_SECURITY_ROUTES: readonly SecurityRoute[] = [
  // Session et profil
  { pattern: /^\/client-auth\/(me|logout|change-password)$/, methods: 'ANY' },
  { pattern: /^\/client-portal\/(entitlements|whats-new)$/, methods: ['GET'] },
  { pattern: /^\/client-portal\/notifications(\/.*)?$/, methods: 'ANY' },
  { pattern: /^\/client-portal\/network\/access$/, methods: ['GET'] },
  { pattern: /^\/client-portal\/buildings$/, methods: ['GET'] },
  { pattern: /^\/client-portal\/pilot-policy$/, methods: ['GET'] },

  // CORO Ops : déroulement d'un incident et routines (rondes, vérifications)
  {
    pattern: new RegExp(`^/client-portal/buildings/${ID}/ops/(routines(/available)?|incidents/${ID}/run)$`),
    methods: ['GET'],
  },
  {
    pattern: new RegExp(`^/client-portal/buildings/${ID}/ops/routines/(launch/${ID}|${ID}/steps/${ID}/complete)$`),
    methods: ['POST'],
  },
  {
    pattern: new RegExp(`^/client-portal/buildings/${ID}/ops/routines/${ID}/cancel$`),
    methods: ['POST'],
    roles: SUPERVISION,
  },

  // Registre d'occupation, évacuation, alarme incendie, urgence
  {
    pattern: new RegExp(
      `^/client-portal/buildings/${ID}/sentinelle/employees(/${ID})?(/resend-pin)?$`,
    ),
    methods: ['POST', 'PUT', 'DELETE'],
    roles: SUPERVISION,
  },
  {
    pattern: /^\/client-portal\/employees\/import-csv$/,
    methods: ['POST'],
    roles: SUPERVISION,
  },
  {
    pattern: new RegExp(
      `^/client-portal/buildings/${ID}/sentinelle/alarm-token/(regenerate|stop-supervision)$`,
    ),
    methods: ['POST'],
    roles: SUPERVISION,
  },
  // Points de rassemblement : réglés par la supervision ; tout agent peut
  // les consulter, confirmer et scanner pendant une évacuation.
  {
    pattern: new RegExp(
      `^/client-portal/buildings/${ID}/sentinelle/assembly-points(/${ID})?(/regenerate)?$`,
    ),
    methods: ['POST', 'PUT', 'DELETE'],
    roles: SUPERVISION,
  },
  {
    pattern: new RegExp(`^/client-portal/buildings/${ID}/sentinelle/.+$`),
    methods: 'ANY',
  },
  {
    pattern: new RegExp(
      `^/client-portal/buildings/${ID}/(trainings|fire-alarm|resilience-history|resilience-snapshot)$`,
    ),
    methods: ['GET'],
  },
  {
    pattern: new RegExp(`^/client-portal/buildings/${ID}/panic(/${ID})?$`),
    methods: 'ANY',
  },
  {
    pattern: new RegExp(
      `^/client-portal/buildings/${ID}/population/(status|operational-events/active)$`,
    ),
    methods: ['GET'],
  },
  { pattern: /^\/client-portal\/incidents\/.+$/, methods: 'ANY' },

  // Poste de sécurité : rapports d'incident, journal, quarts, consignes
  {
    pattern: new RegExp(
      `^/client-portal/organizations/${ID}/(operational-capabilities|incident-reports|operational-log|operational-shifts|operations)(/.*)?$`,
    ),
    methods: 'ANY',
  },

  // Consultation des plans et documents approuvés (lecture seule)
  { pattern: /^\/client-portal\/projects$/, methods: ['GET'] },
  {
    pattern: new RegExp(
      `^/client-portal/projects/${ID}(/(official|flipchart)/${ID})?$`,
    ),
    methods: ['GET'],
  },
  {
    pattern: new RegExp(`^/client-portal/buildings/${ID}/documents(/.*)?$`),
    methods: ['GET'],
  },

  // Plans hors ligne sur l'appareil du poste (coffre PWA)
  { pattern: /^\/project-files\/client\/offline(\/.*)?$/, methods: 'ANY' },

  // CORO AI, manuel et soutien
  { pattern: /^\/client-portal\/knowledge(\/.*)?$/, methods: 'ANY' },
  { pattern: /^\/client-portal\/user-manual\/ask$/, methods: ['POST'] },
  { pattern: /^\/client-portal\/user-manual(\/.*)?$/, methods: ['GET'] },
  { pattern: /^\/client-portal\/support(\/.*)?$/, methods: 'ANY' },
];

/** Chemin de la requête sans le préfixe /api ni les paramètres. */
export function normalizedRequestPath(request: {
  originalUrl?: string;
  url?: string;
}): string {
  const raw = String(request.originalUrl ?? request.url ?? '').split('?')[0];
  const withoutPrefix = raw.replace(/^\/api(?=\/)/, '');
  return withoutPrefix.length > 1 ? withoutPrefix.replace(/\/+$/, '') : withoutPrefix;
}

export function isSecurityRouteAllowed(
  role: ClientSecurityRole,
  method: string,
  path: string,
): boolean {
  const verb = String(method || '').toUpperCase();
  if (verb === 'OPTIONS' || verb === 'HEAD') return true;
  for (const route of CLIENT_SECURITY_ROUTES) {
    if (!route.pattern.test(path)) continue;
    if (route.methods !== 'ANY' && !route.methods.includes(verb as Method)) {
      continue;
    }
    // Première règle applicable : elle décide.
    return (route.roles ?? ALL).includes(role);
  }
  return false;
}

export const CLIENT_SECURITY_ROLE_LABELS: Record<ClientSecurityRole, string> = {
  SECURITY_AGENT: 'Agent de sécurité',
  SECURITY_SUPERVISOR: 'Superviseur (sergent, lieutenant)',
  SECURITY_MANAGER: 'Responsable de la sécurité',
};
