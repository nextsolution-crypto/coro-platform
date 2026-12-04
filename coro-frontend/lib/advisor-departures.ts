/** Plan de départ d'un conseiller : types et libellés partagés. */

export type DepartureSection =
  | 'eligibilities'
  | 'projects'
  | 'clientTeams'
  | 'bookings'
  | 'activities'
  | 'tasks'
  | 'correctiveActions';

/** Ordre de réattribution : les habilitations d'abord, sinon le remplaçant ne peut pas reprendre les rendez-vous. */
export const SECTION_ORDER: DepartureSection[] = [
  'eligibilities',
  'projects',
  'clientTeams',
  'bookings',
  'activities',
  'tasks',
  'correctiveActions',
];

export const SECTION_INFO: Record<DepartureSection, { title: string; help: string }> = {
  eligibilities: {
    title: 'Habilitations de projet',
    help: 'Projets où seuls certains conseillers peuvent être affectés. À transférer en premier : sans habilitation, le remplaçant ne pourra pas reprendre les rendez-vous de ces projets.',
  },
  projects: {
    title: 'Projets dont il est propriétaire',
    help: 'Le nouveau propriétaire peut modifier, soumettre et déverrouiller le projet. Le mandat et les tâches ouvertes du projet suivent.',
  },
  clientTeams: {
    title: 'Équipes clients',
    help: 'Clients dont il fait partie de l’équipe attitrée.',
  },
  bookings: {
    title: 'Rendez-vous planifiés',
    help: 'Même règle que dans le Planner : on vérifie la disponibilité du remplaçant, qui doit accepter. Le client voit le changement de conseiller sur son portail.',
  },
  activities: {
    title: 'Activités affectées',
    help: 'Activités non terminées dont il est le responsable désigné.',
  },
  tasks: {
    title: 'Tâches ouvertes',
    help: 'Tâches non terminées sur d’autres projets que les siens (celles de ses projets suivent le projet).',
  },
  correctiveActions: {
    title: 'Actions correctives',
    help: 'Actions correctives ouvertes dont il est responsable.',
  },
};

export interface InventoryItem {
  id: string;
  label: string;
  detail: string;
  date?: string | null;
  status?: string;
  role?: 'LEAD' | 'SUPPORT';
}

export interface DepartureInventory {
  advisor: { id: string; name: string; email: string; isActive: boolean };
  departure: {
    id: string;
    lastDay: string;
    daysLeft: number;
    reason: string;
    defaultReplacementUserId: string | null;
    defaultReplacementName: string;
  } | null;
  sections: Record<DepartureSection, InventoryItem[]>;
  total: number;
  elsewhere: {
    securityShifts: number;
    securityFollowUps: number;
    securityBuildingAccess: number;
    displayPermissions: number;
    planningCoordinator: boolean;
  };
}

export interface PlannedDeparture {
  userId: string;
  name: string;
  lastDay: string;
  daysLeft: number;
  defaultReplacementName: string;
  remaining: number;
}

export function formatDay(day: string) {
  return new Date(`${day}T12:00:00`).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function daysLeftLabel(days: number) {
  if (days < 0) return `dépassé de ${-days} jour${days < -1 ? 's' : ''}`;
  if (days === 0) return 'aujourd’hui';
  if (days === 1) return 'demain';
  return `dans ${days} jours`;
}

export const departurePath = (userId: string) => `/settings/users/${userId}/departure`;
