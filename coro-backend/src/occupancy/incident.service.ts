import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { createHash, randomBytes, randomUUID } from 'crypto';
import {
  CoroActorType,
  IncidentPermission,
  IncidentStatus,
  IncidentType,
  Prisma,
} from '@prisma/client';
import { IncidentNotificationDispatcherService } from './incident-notification-dispatcher.service';
import { openEvacuationWithSnapshot, summarizeAccountability } from './occupancy.service';
import { Cron } from '@nestjs/schedule';
import {
  IncidentHistoryExerciseFilter,
  IncidentHistoryQueryDto,
  IncidentHistoryStatusFilter,
} from './incident-history.dto';
import { AddIncidentLogDto, ContainIncidentDto, ResolveIncidentDto, UpdateIncidentRexDto } from './incident-detail.dto';
import { DemoCommunicationPolicyService } from '../demo-environment/demo-communication-policy.service';
import { DemoCommunicationChannel } from '@prisma/client';
import { TriggerIncidentDto } from './incident-trigger.dto';
import { TriggerIncidentPanicDto } from './incident-command.dto';
import {
  PANIC_TYPES,
  PANIC_TYPE_LABELS,
  buildPanicMessage,
  effectiveScope,
  panicResponsesFor,
  type PanicAudience,
  type PanicResponse,
  type PanicScope,
  type PanicType,
  PANIC_INCIDENT_TYPES,
} from './panic-messages';

type IncidentAuditContext = {
  actorType: CoroActorType;
  actorId: string;
  assignmentId?: string;
  permission?: IncidentPermission;
  reason: string;
  requestId?: string;
};
/** Autorités Incident des comptes de gestion (corporatif, gestionnaire), accordées d'office (5 déc. 2026). */
export const CORPORATE_INCIDENT_PERMISSIONS: readonly IncidentPermission[] = [
  'INCIDENT_READ',
  'INCIDENT_TASK_PARTICIPATE',
  'INCIDENT_SUPERVISE',
  'INCIDENT_COMMAND',
  'PCA_ACTIVATE',
];
import { P001_DIRECTIVES_GENERALES } from '../generator/procedures/p001_directives_generales';
import { P002_DECOUVERTE_FUMEE } from '../generator/procedures/p002_decouverte_fumee';
import { P003_ALERTE_INCENDIE } from '../generator/procedures/p003_alerte_incendie';
import { P004_ALARME_INCENDIE } from '../generator/procedures/p004_alarme_incendie';
import { P005_FUITE_GAZ } from '../generator/procedures/p005_fuite_gaz';
import { P011_MENACE_ACTIVE } from '../generator/procedures/p011_menace_active';
import { P013_URGENCE_MEDICALE } from '../generator/procedures/p013_urgence_medicale';
import { P014_GAZ_TOXIQUE } from '../generator/procedures/p014_gaz_toxique';
import { P015_COLIS_SUSPECT } from '../generator/procedures/p015_colis_suspect';
import { P016_COUPURE_COURANT } from '../generator/procedures/p016_coupure_courant';
import { P018_MATIERES_DANGEREUSES } from '../generator/procedures/p018_matieres_dangereuses';
import { P019_ALERTE_BOMBE } from '../generator/procedures/p019_alerte_bombe';
import { P022_VENTS_VIOLENTS } from '../generator/procedures/p022_vents_violents';
import { P024_INONDATIONS } from '../generator/procedures/p024_inondations';
import { P026_BATTERIE_LITHIUM } from '../generator/procedures/p026_batterie_lithium';
import { P012_ASCENSEUR } from '../generator/procedures/p012_ascenseur';
import { P017_BRIS_GICLEURS } from '../generator/procedures/p017_bris_gicleurs';
import { P025_VERGLAS } from '../generator/procedures/p025_verglas';
import { P029_ATMOSPHERE_DANGEREUSE } from '../generator/procedures/p029_atmosphere_dangereuse';
import { P030_PERTE_ALIMENTATION_URGENCE } from '../generator/procedures/p030_perte_alimentation_urgence';
import { P031_PERTE_SYSTEME_SECURITE } from '../generator/procedures/p031_perte_systeme_securite';
import { P032_INDISPONIBILITE_PROTECTION_INCENDIE } from '../generator/procedures/p032_indisponibilite_protection_incendie';
import { ProcedureTemplate } from '../generator/procedures/types';
import { CoroEventsService } from '../coro-events/coro-events.service';
import { OpsEngineService } from '../ops/ops-engine.service';

export const INCIDENT_PROCEDURE_MAP: Record<string, string> = {
  SMOKE_DISCOVERY: 'P002', FIRE_ALERT: 'P003', FIRE_ALARM: 'P004',
  GAS_LEAK: 'P005', ACTIVE_THREAT: 'P011', MEDICAL: 'P013',
  TOXIC_GAS: 'P014', SUSPICIOUS_PACKAGE: 'P015', POWER_OUTAGE: 'P016',
  HAZMAT: 'P018', BOMB_THREAT: 'P019', LITHIUM_BATTERY: 'P026',
  FLOODING: 'P024', VIOLENT_WINDS: 'P022', OTHER: 'P001',
  ELEVATOR_ENTRAPMENT: 'P012', FIRE_PROTECTION_IMPAIRMENT: 'P032',
  HAZARDOUS_ATMOSPHERE: 'P029', EMERGENCY_POWER_FAILURE: 'P030',
  SEVERE_ICE_CONDITIONS: 'P025', CRITICAL_SAFETY_SYSTEM_LOSS: 'P031',
};

const INCIDENT_SEARCH_LABELS: Record<IncidentType, string> = {
  SMOKE_DISCOVERY: 'decouverte fumee',
  FIRE_ALERT: 'alerte incendie',
  FIRE_ALARM: 'alarme incendie',
  GAS_LEAK: 'fuite gaz',
  ACTIVE_THREAT: 'menace active',
  MEDICAL: 'urgence medicale',
  TOXIC_GAS: 'gaz toxique',
  SUSPICIOUS_PACKAGE: 'colis suspect',
  POWER_OUTAGE: 'coupure courant',
  HAZMAT: 'matieres dangereuses',
  BOMB_THREAT: 'alerte bombe',
  LITHIUM_BATTERY: 'batterie lithium',
  FLOODING: 'inondations',
  VIOLENT_WINDS: 'vents violents',
  ELEVATOR_ENTRAPMENT: 'personne coincee ascenseur',
  FIRE_PROTECTION_IMPAIRMENT: 'protection incendie compromise',
  HAZARDOUS_ATMOSPHERE: 'atmosphere dangereuse ventilation securite',
  EMERGENCY_POWER_FAILURE: 'alimentation electrique urgence',
  SEVERE_ICE_CONDITIONS: 'conditions dangereuses verglas',
  CRITICAL_SAFETY_SYSTEM_LOSS: 'perte systeme essentiel securite',
  OTHER: 'autre',
};

const OPEN_INCIDENT_STATUSES: IncidentStatus[] = [
  IncidentStatus.PRE_ALERT,
  IncidentStatus.ACTIVE,
  IncidentStatus.CONTAINED,
];

function normalizeIncidentSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export const PROCEDURE_MAP: Record<string, ProcedureTemplate> = {
  P001: P001_DIRECTIVES_GENERALES, P002: P002_DECOUVERTE_FUMEE,
  P003: P003_ALERTE_INCENDIE,      P004: P004_ALARME_INCENDIE,
  P005: P005_FUITE_GAZ,            P011: P011_MENACE_ACTIVE,
  P013: P013_URGENCE_MEDICALE,     P014: P014_GAZ_TOXIQUE,
  P015: P015_COLIS_SUSPECT,        P016: P016_COUPURE_COURANT,
  P018: P018_MATIERES_DANGEREUSES, P019: P019_ALERTE_BOMBE,
  P022: P022_VENTS_VIOLENTS,       P024: P024_INONDATIONS,
  P026: P026_BATTERIE_LITHIUM,
  P012: P012_ASCENSEUR,            P017: P017_BRIS_GICLEURS,
  P025: P025_VERGLAS,              P029: P029_ATMOSPHERE_DANGEREUSE,
  P030: P030_PERTE_ALIMENTATION_URGENCE,
  P031: P031_PERTE_SYSTEME_SECURITE,
  P032: P032_INDISPONIBILITE_PROTECTION_INCENDIE,
};

import { INCIDENT_LABELS, INCIDENT_LABELS_EN } from './incident-labels';
import { computeAlertFloors, isInAlertZone, isTwoStage } from './fire-alarm-zones';
import { PlatformMonitor } from '../platform-monitor/platform-monitor';
import { SmsUsageLedger } from '../sms-billing/sms-usage-ledger';
import { AssemblyPointService } from './assembly-point.service';
export { INCIDENT_LABELS };

// Fenêtre de confirmation avant qu'une pré-alerte (panneau d'alarme incendie)
// n'escalade automatiquement en incident actif avec notifications envoyées.
const ALARM_ESCALATION_WINDOW_MS = 45_000;
type PanelSignal = 'ALERT' | 'ALARM' | 'RESET' | 'TEST' | 'HEARTBEAT';
const PANEL_SIGNALS = new Set<string>(['ALERT', 'ALARM', 'RESET', 'TEST', 'HEARTBEAT']);
const PUBLIC_CAPABILITY_TTL_MS = 15 * 60 * 1000;
/**
 * Fiche d'intervention (QR pompiers) : valide tant que l'incident est actif,
 * avec un plafond de 72 h depuis l'émission du lien. Un superviseur peut la
 * révoquer ou la régénérer à tout moment (décision du 5 déc. 2026 : le lien
 * de 15 minutes expirait avant l'arrivée des premiers répondants).
 */
export const INTERVENTION_ACCESS_TTL_MS = 72 * 60 * 60 * 1000;
/** Une consultation est journalisée au plus une fois par intervalle. */
const INTERVENTION_ACCESS_LOG_INTERVAL_MS = 10 * 60 * 1000;

export function interventionAccessValidUntil(incident: {
  triggeredAt: Date;
  publicAccessExpiresAt: Date | null;
}) {
  const floor = incident.triggeredAt.getTime() + INTERVENTION_ACCESS_TTL_MS;
  const issued = incident.publicAccessExpiresAt?.getTime() ?? 0;
  return new Date(Math.max(floor, issued));
}

export function isInterventionAccessUsable(
  incident: {
    isActive: boolean;
    publicAccessToken: string | null;
    publicAccessRevokedAt: Date | null;
    triggeredAt: Date;
    publicAccessExpiresAt: Date | null;
  },
  now = new Date(),
) {
  return Boolean(
    incident.publicAccessToken &&
      incident.isActive &&
      !incident.publicAccessRevokedAt &&
      interventionAccessValidUntil(incident) > now,
  );
}
const TASK_ACK_DEADLINE_MS = {
  CRITICAL: 2 * 60 * 1000,
  HIGH: 5 * 60 * 1000,
  NORMAL: 15 * 60 * 1000,
  LOW: 30 * 60 * 1000,
} as const;

type IncidentTaskSeverityName = keyof typeof TASK_ACK_DEADLINE_MS;

function taskAckPolicy(severity: IncidentTaskSeverityName, configuredAt: Date) {
  const acknowledgmentWindowMs = TASK_ACK_DEADLINE_MS[severity];
  return {
    version: 1,
    severity,
    acknowledgmentWindowMs,
    alternateWindowMs: acknowledgmentWindowMs,
    maximumAutomaticAlternateLevels: 2,
    configuredAt: configuredAt.toISOString(),
    source: 'FOUNDER_APPROVED_DEFAULTS',
    regulatoryClaim: false,
  };
}

function escapeIncidentNotificationHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

/**
 * Le jeton d'une tâche est le lien personnel du membre (« Mon étape », accusé
 * par lien) : il ne sort jamais vers la console, l'app ou le portail, sinon un
 * gestionnaire pourrait confirmer une étape à la place du membre.
 */
export function withoutTaskSecret<T extends { ackToken?: unknown }>(task: T): Omit<T, 'ackToken'> {
  if (!task || typeof task !== 'object') return task;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { ackToken, ...rest } = task;
  return rest;
}

const THREAT_INCIDENT_TYPES = new Set(['ACTIVE_THREAT']);
const THREAT_MEMBER_INSTRUCTION =
  'Protégez-vous d’abord : FUYEZ si vous pouvez le faire en sécurité, sinon CACHEZ-VOUS et verrouillez. N’allez pas au point de rassemblement. Composez le 911 une fois en sécurité.';

const OCCUPANT_MESSAGES: Record<string, { alert: string; alarm: string }> = {
  FIRE_ALERT:      { alert: 'Une investigation est en cours. Restez en place, préparez-vous à évacuer.', alarm: 'Évacuez immédiatement le bâtiment.' },
  FIRE_ALARM:      { alert: 'Évacuez immédiatement le bâtiment.', alarm: 'Évacuez immédiatement le bâtiment.' },
  SMOKE_DISCOVERY: { alert: 'Investigation en cours. Restez en place et soyez prêt à évacuer.', alarm: 'Évacuez immédiatement le bâtiment.' },
  GAS_LEAK:        { alert: 'Fuite de gaz possible. Évitez d\'utiliser des appareils électriques.', alarm: 'Évacuez immédiatement par les sorties désignées.' },
  // Aligné sur le bouton panique (décision du 21 nov. 2026) : fuir si possible,
  // sinon se cacher ; jamais de point de rassemblement pour une menace.
  ACTIVE_THREAT:   { alert: 'Menace en cours. FUYEZ si vous pouvez le faire en sécurité, sinon CACHEZ-VOUS et verrouillez. N\'allez pas au point de rassemblement. Composez le 911 une fois en sécurité.', alarm: 'Menace en cours. FUYEZ si vous pouvez le faire en sécurité, sinon CACHEZ-VOUS et verrouillez. N\'allez pas au point de rassemblement. Composez le 911 une fois en sécurité.' },
  MEDICAL:         { alert: 'Urgence médicale en cours. Dégagez les allées.', alarm: 'Gardez les allées dégagées pour les secours.' },
  HAZMAT:          { alert: 'Incident matières dangereuses. Restez à l\'écart de la zone identifiée.', alarm: 'Évacuez par les sorties éloignées de la zone à risque.' },
  POWER_OUTAGE:    { alert: 'Panne de courant. L\'éclairage d\'urgence est actif.', alarm: 'Suivez l\'éclairage d\'urgence pour sortir.' },
  ELEVATOR_ENTRAPMENT: { alert: 'Intervention en cours à un ascenseur. N\'utilisez pas l\'ascenseur touché.', alarm: 'Éloignez-vous de l\'ascenseur touché et suivez les directives du personnel.' },
  FIRE_PROTECTION_IMPAIRMENT: { alert: 'Une fonction de protection incendie est compromise. Suivez les mesures compensatoires communiquées.', alarm: 'Suivez immédiatement les directives d\'évacuation du personnel autorisé.' },
  HAZARDOUS_ATMOSPHERE: { alert: 'Une zone est sous restriction. Évitez la zone et attendez les directives.', alarm: 'Évacuez ou confinez-vous selon les directives du personnel autorisé.' },
  EMERGENCY_POWER_FAILURE: { alert: 'Une fonction d\'alimentation d\'urgence est indisponible. Limitez vos déplacements.', alarm: 'Suivez les directives du personnel et l\'éclairage disponible pour sortir.' },
  SEVERE_ICE_CONDITIONS: { alert: 'Des accès sont dangereux en raison du verglas. Utilisez uniquement les parcours indiqués.', alarm: 'Évitez les zones fermées et suivez les directives du personnel.' },
  CRITICAL_SAFETY_SYSTEM_LOSS: { alert: 'Une fonction essentielle à la sécurité est indisponible. Attendez les directives.', alarm: 'Suivez immédiatement les directives du personnel autorisé.' },
  OTHER:           { alert: 'Incident en cours. Restez en place et attendez les instructions.', alarm: 'Suivez les instructions de l\'équipe d\'urgence.' },
};

// Normalise un numéro de téléphone en format E.164 canadien (+1XXXXXXXXXX)
const PANIC_ROLE_ORDER = ['COORDINATOR', 'FIRST_AIDER'];

export function sortPanicMembers<T extends { emergencyRoles?: Array<{ role: string; priority?: number | null }> }>(
  members: T[],
): T[] {
  const rank = (member: T) => {
    let best = Number.MAX_SAFE_INTEGER;
    for (const role of member.emergencyRoles || []) {
      const index = PANIC_ROLE_ORDER.indexOf(role.role);
      const value = (index === -1 ? PANIC_ROLE_ORDER.length : index) * 1000 + (role.priority ?? 999);
      best = Math.min(best, value);
    }
    return best;
  };
  return [...members].sort((a, b) => rank(a) - rank(b));
}

function maskEmail(email: string) {
  const [local, domain] = email.split('@');
  return `${(local || '').slice(0, 2)}***@${domain || ''}`;
}

function maskPhone(phone: string) {
  return `***${phone.slice(-4)}`;
}

function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (digits.length > 10) return `+${digits}`;
  return null;
}

/** Incidents qui imposent d'évacuer (pas la menace active : confinement). */
export const EVACUATION_INCIDENT_TYPES = new Set<string>([
  'SMOKE_DISCOVERY',
  'FIRE_ALERT',
  'FIRE_ALARM',
  'GAS_LEAK',
  'TOXIC_GAS',
  'HAZMAT',
  'BOMB_THREAT',
  'SUSPICIOUS_PACKAGE',
  'LITHIUM_BATTERY',
  'HAZARDOUS_ATMOSPHERE',
]);

const PORTAL_URL = process.env.CLIENT_PORTAL_URL || 'https://client.getcoro.io';
const API_URL    = process.env.API_URL            || 'https://api.getcoro.io/api';

// ── Fiche d'intervention — construction du snapshot au déclenchement ────────
function buildInterventionSheet(
  building: any,
  configData: any,
  contactsModule2: any,
  source: {
    projectId: string;
    documentType: string;
    projectStatus: string;
    projectUpdatedAt: Date;
    documentId: string | null;
    documentVersion: number | null;
    documentUpdatedAt: Date | null;
    approvedVersionNumber?: number | null;
  } | null,
) {
  const cfg = configData || {};
  return {
    building: {
      name: building.name,
      address: building.address,
      city: building.city,
      province: building.province,
      buildingType: cfg.buildingType || null,
      responsable: {
        name: `${building.responsableFirstName || ''} ${building.responsableLastName || ''}`.trim() || null,
        phone: building.responsablePhone || null,
        email: building.responsableEmail || null,
      },
    },
    acces: {
      posteCommandement: cfg.posteCommandement || null,
      boiteClePompier: cfg.boiteClePompier || null,
      trousseClesPompierLieu: cfg.trousseClesPompier ? cfg.trousseClesPompierLieu || null : null,
      raccordPompierLieu: cfg.raccordPompier ? cfg.raccordPompierLieu || null : null,
      bornesFontaineLieu: cfg.bornesFontaine ? cfg.bornesFontaineLieu || null : null,
      vannesIsolementLieu: cfg.vannesIsolement ? cfg.vannesIsolementLieu || null : null,
      ascenseurPompier: cfg.ascenseurPompier ? cfg.ascenseurPompierLequel || null : null,
    },
    protectionIncendie: {
      panneauAlarme: !!cfg.panneauAlarme,
      panneauLocalisation: cfg.panneauLocalisation || null,
      gicleurs: !!cfg.gicleurs,
      salleGicleurs: cfg.salleGicleurs || null,
      pompeIncendie: !!cfg.pompeIncendie,
      pompeIncendieLieu: cfg.pompeIncendieLieu || null,
      extincteurPortatif: !!cfg.extincteurPortatif,
    },
    matieresDangereuses: {
      presentes: !!cfg.matieresDangereuses,
      liste: Array.isArray(cfg.matieresList) ? cfg.matieresList : [],
      ammoniac: !!cfg.ammoniac,
      batteriesLithium: !!cfg.batteriesLithium,
    },
    utilites: {
      vanneGazNaturel: cfg.vannesArretGazNaturel || null,
      vanneEauDomestique: cfg.vannesArretEauDomestique || null,
      vanneSalleElectrique: cfg.vannesArretSalleElectrique || null,
    },
    rassemblement: {
      principal: cfg.pointRassemblement || null,
      secondaire: cfg.pointRassemblement2 || null,
      lieuAccueilTemporaire: cfg.lieuAccueilTemporaire || null,
    },
    personnesAssistance: cfg.personnelHandicap ? {
      present: true,
      typesLimitations: Array.isArray(cfg.ppnaeTypesLimitations) ? cfg.ppnaeTypesLimitations : [],
      mesuresPrevues: Array.isArray(cfg.ppnaeMesures) ? cfg.ppnaeMesures : [],
      avertissement: 'Donnée déclarative issue du PMU — peut être incomplète. Vérifier sur place.',
    } : { present: false },
    contacts: contactsModule2 || null,
    provenance: source ? {
      authority: 'APPROVED_PROJECT_DOCUMENT',
      projectId: source.projectId,
      documentType: source.documentType,
      projectStatus: source.projectStatus,
      projectUpdatedAt: source.projectUpdatedAt.toISOString(),
      documentId: source.documentId,
      documentVersion: source.documentVersion,
      documentUpdatedAt: source.documentUpdatedAt?.toISOString() || null,
      // Version approuvée lue (M2-08) ; null : plan courant (approbation ancienne).
      approvedVersionNumber: source.approvedVersionNumber ?? null,
      capturedAt: new Date().toISOString(),
    } : {
      authority: 'NO_APPROVED_PROJECT_DOCUMENT',
      capturedAt: new Date().toISOString(),
    },
  };
}

@Injectable()
export class IncidentService {
  constructor(
    private prisma: PrismaService,
    @Optional() private readonly dispatcher?: IncidentNotificationDispatcherService,
    @Optional() private readonly demoCommunicationPolicy?: DemoCommunicationPolicyService,
    @Optional() private readonly assemblyPoints?: AssemblyPointService,
    @Optional() private readonly coroEvents?: CoroEventsService,
    @Optional() private readonly opsEngine?: OpsEngineService,
  ) {}

  /**
   * Décision du 5 déc. 2026 : les comptes de gestion travaillent de façon
   * autonome, sans dépendre d'une firme ni de CORO pour leurs droits de base.
   * Le responsable corporatif reçoit d'office toutes les autorités CORO
   * Incident sur chaque bâtiment actif de sa fiche client ; le gestionnaire,
   * sur chaque bâtiment de son portefeuille (bâtiments où son courriel figure).
   * Les autorités sont matérialisées (permissions du compte + une affectation
   * « tout le bâtiment » accordée par SYSTEM) pour garder une piste d'audit
   * réelle. Les comptes de l'équipe de sécurité suivent leur profil.
   */
  async ensureManagementIncidentAuthority(organizationId: string, clientUserId: string, buildingId?: string) {
    const user = await this.prisma.clientUser.findFirst({
      where: { id: clientUserId, organizationId, isActive: true, securityRole: null },
      select: { id: true, clientId: true, role: true, securityRole: true, buildingIds: true, incidentPermissions: true },
    });
    if (!user || user.securityRole) return false;
    const corporate = user.role === 'CLIENT_CORPORATE';
    if (!corporate && user.role !== 'CLIENT_MANAGER') return false;
    const current = user.incidentPermissions ?? [];
    const missing = CORPORATE_INCIDENT_PERMISSIONS.filter((permission) => !current.includes(permission));
    if (missing.length) {
      await this.prisma.clientUser.update({
        where: { id: user.id },
        data: { incidentPermissions: [...new Set([...current, ...CORPORATE_INCIDENT_PERMISSIONS])] },
      });
    }
    if (!buildingId) return true;
    if (!corporate && !(user.buildingIds ?? []).includes(buildingId)) return false;
    const building = await this.prisma.building.findFirst({
      where: { id: buildingId, organizationId, clientId: user.clientId, isActive: true },
      select: { id: true },
    });
    if (!building) return false;
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`corporate-incident:${user.id}:${building.id}`}))`;
      const existing = await tx.incidentAuthorityAssignment.findFirst({
        where: {
          organizationId,
          buildingId: building.id,
          incidentEventId: null,
          subjectType: 'CLIENT_USER',
          subjectId: user.id,
          status: 'ACTIVE',
        },
        select: { id: true, permissions: true },
      });
      if (existing) {
        const merged = [...new Set([...existing.permissions, ...CORPORATE_INCIDENT_PERMISSIONS])];
        if (merged.length !== existing.permissions.length) {
          await tx.incidentAuthorityAssignment.update({
            where: { id: existing.id },
            data: { permissions: merged, lockVersion: { increment: 1 } },
          });
        }
        return;
      }
      await tx.incidentAuthorityAssignment.create({
        data: {
          organizationId,
          buildingId: building.id,
          incidentEventId: null,
          subjectType: 'CLIENT_USER',
          subjectId: user.id,
          operationalRole: corporate ? 'Responsable corporatif' : 'Gestionnaire',
          permissions: [...CORPORATE_INCIDENT_PERMISSIONS],
          grantedByType: 'SYSTEM',
          grantedById: 'CORO',
          grantReason: corporate
            ? 'Responsable corporatif : autorités CORO Incident accordées d’office sur son parc.'
            : 'Gestionnaire : autorités CORO Incident accordées d’office sur son portefeuille.',
        },
      });
    });
    return true;
  }

  async requireIncidentAuthority(input: {
    actorType: 'USER' | 'CLIENT_USER';
    actorId: string;
    organizationId: string;
    buildingId?: string;
    incidentEventId?: string;
    permission: IncidentPermission;
    allowResolvedReplay?: boolean;
  }) {
    if (!input.actorId) throw new NotFoundException('Identite operationnelle introuvable.');
    let buildingId = input.buildingId;
    if (input.incidentEventId) {
      const incident = await this.prisma.incidentEvent.findFirst({
        where: { id: input.incidentEventId, organizationId: input.organizationId },
        select: { buildingId: true, status: true, isActive: true },
      });
      const resolvedReplay = input.allowResolvedReplay && incident?.status === IncidentStatus.RESOLVED;
      // Consultation (historique, rapport, REX) : un incident terminé ou annulé reste lisible
      // par les personnes qui ont l'autorité sur le bâtiment. Les commandes restent refusées.
      const closedRead = (input.permission as string) === 'INCIDENT_READ'
        && ['RESOLVED', 'CANCELLED'].includes(incident?.status as string);
      if (!incident || (!resolvedReplay && !closedRead && (!incident.isActive || !['PRE_ALERT', 'ACTIVE', 'CONTAINED'].includes(incident.status)))) {
        throw new NotFoundException('Incident actif introuvable.');
      }
      buildingId = incident.buildingId;
    }
    if (!buildingId) throw new NotFoundException('Portee batiment requise.');
    if (input.actorType === 'CLIENT_USER') {
      await this.ensureManagementIncidentAuthority(input.organizationId, input.actorId, buildingId);
      const identity = await this.prisma.clientUser.findFirst({
        where: { id: input.actorId, organizationId: input.organizationId, isActive: true, incidentPermissions: { has: input.permission } },
        select: { id: true },
      });
      if (!identity) throw new NotFoundException('Autorite incident introuvable.');
    } else {
      const identity = await this.prisma.user.findFirst({ where: { id: input.actorId, organizationId: input.organizationId, isActive: true }, select: { id: true } });
      if (!identity) throw new NotFoundException('Identite operatrice inactive ou introuvable.');
    }
    // Une affectation « Tout le bâtiment » (incidentEventId nul) couvre les
    // incidents de ce bâtiment ; une affectation propre à l'incident, si elle
    // existe, est retenue en premier pour la piste d'audit.
    const assignment = await this.prisma.incidentAuthorityAssignment.findFirst({
      where: {
        organizationId: input.organizationId,
        buildingId,
        ...(input.incidentEventId
          ? { OR: [{ incidentEventId: input.incidentEventId }, { incidentEventId: null }] }
          : { incidentEventId: null }),
        subjectType: input.actorType,
        subjectId: input.actorId,
        status: 'ACTIVE',
        permissions: { has: input.permission },
      },
      orderBy: { incidentEventId: { sort: 'asc', nulls: 'last' } },
    });
    if (!assignment) throw new NotFoundException('Affectation operationnelle explicite requise.');
    return assignment;
  }

  async getIncidentCapabilities(input: {
    actorId: string;
    organizationId: string;
    incidentEventId: string;
  }) {
    const incident = await this.prisma.incidentEvent.findFirst({
      where: { id: input.incidentEventId, organizationId: input.organizationId },
      select: { buildingId: true },
    });
    if (incident) {
      await this.ensureManagementIncidentAuthority(input.organizationId, input.actorId, incident.buildingId);
    }
    const [identity, assignments] = await Promise.all([
      this.prisma.clientUser.findFirst({
        where: {
          id: input.actorId,
          organizationId: input.organizationId,
          isActive: true,
        },
        select: { incidentPermissions: true },
      }),
      this.prisma.incidentAuthorityAssignment.findMany({
        where: {
          organizationId: input.organizationId,
          OR: [
            { incidentEventId: input.incidentEventId },
            ...(incident ? [{ incidentEventId: null, buildingId: incident.buildingId }] : []),
          ],
          subjectType: 'CLIENT_USER',
          subjectId: input.actorId,
          status: 'ACTIVE',
        },
        select: { permissions: true },
      }),
    ]);
    const individual = new Set(identity?.incidentPermissions ?? []);
    const assigned = new Set(assignments.flatMap((assignment) => assignment.permissions));
    const has = (permission: IncidentPermission) =>
      individual.has(permission) && assigned.has(permission);

    return {
      canRead: has(IncidentPermission.INCIDENT_READ),
      canParticipate: has(IncidentPermission.INCIDENT_TASK_PARTICIPATE),
      canSupervise: has(IncidentPermission.INCIDENT_SUPERVISE),
      canCommand: has(IncidentPermission.INCIDENT_COMMAND),
      canActivatePca: has(IncidentPermission.PCA_ACTIVATE),
    };
  }

  async requireTaskAuthority(taskId: string, actorType: 'USER' | 'CLIENT_USER', actorId: string, organizationId: string, permission: IncidentPermission) {
    const task = await this.prisma.incidentTask.findFirst({ where: { id: taskId, incidentEvent: { organizationId } }, select: { incidentEventId: true } });
    if (!task) throw new NotFoundException('Tache introuvable.');
    return this.requireIncidentAuthority({ actorType, actorId, organizationId, incidentEventId: task.incidentEventId, permission });
  }

  async grantIncidentAuthority(input: {
    organizationId: string; buildingId: string; incidentEventId?: string; subjectType: 'USER' | 'CLIENT_USER';
    subjectId: string; operationalRole: string; permissions: IncidentPermission[]; reason: string;
    grantedByType: 'USER' | 'CLIENT_USER'; grantedById: string; authorizationAssignmentId?: string; requestId?: string;
  }) {
    if (!input.reason?.trim() || !input.operationalRole?.trim() || input.permissions.length === 0) {
      throw new ConflictException('Role, permissions et justification sont obligatoires.');
    }
    if (input.incidentEventId) {
      const incident = await this.prisma.incidentEvent.findFirst({ where: { id: input.incidentEventId, organizationId: input.organizationId, buildingId: input.buildingId, isActive: true }, select: { id: true } });
      if (!incident) throw new NotFoundException('Incident actif introuvable.');
    }
    const subject = input.subjectType === 'USER'
      ? await this.prisma.user.findFirst({ where: { id: input.subjectId, organizationId: input.organizationId, isActive: true }, select: { id: true } })
      : await this.prisma.clientUser.findFirst({ where: { id: input.subjectId, organizationId: input.organizationId, isActive: true }, select: { id: true } });
    if (!subject) throw new NotFoundException('Identite cible active introuvable dans cette organisation.');
    return this.prisma.$transaction(async (tx) => {
    const assignment = await tx.incidentAuthorityAssignment.create({ data: {
      organizationId: input.organizationId,
      buildingId: input.buildingId,
      incidentEventId: input.incidentEventId ?? null,
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      operationalRole: input.operationalRole.trim(),
      permissions: input.permissions,
      grantedByType: input.grantedByType,
      grantedById: input.grantedById,
      grantReason: input.reason.trim(),
    } });
    if (input.incidentEventId) await this.appendCriticalAudit(tx, {
      organizationId: input.organizationId, buildingId: input.buildingId, incidentEventId: input.incidentEventId,
      operation: 'INCIDENT_AUTHORITY_ASSIGNED', actorType: input.grantedByType, actorId: input.grantedById,
      assignmentId: input.authorizationAssignmentId, permission: 'INCIDENT_SUPERVISE', reason: input.reason.trim(), requestId: input.requestId,
      previousState: null, resultingState: { id: assignment.id, subjectType: assignment.subjectType, subjectId: assignment.subjectId, permissions: assignment.permissions, status: assignment.status },
    });
    return assignment;
    });
  }

  async revokeIncidentAuthority(assignmentId: string, organizationId: string, actorType: 'USER' | 'CLIENT_USER', actorId: string, reason: string, expectedLockVersion: number, authorizationAssignmentId?: string, requestId?: string) {
    if (!reason?.trim()) throw new ConflictException('Une justification est obligatoire.');
    const assignment = await this.prisma.incidentAuthorityAssignment.findFirst({ where: { id: assignmentId, organizationId, status: 'ACTIVE' } });
    if (!assignment) throw new ConflictException('Affectation absente ou deja revoquee.');
    return this.prisma.$transaction(async (tx) => {
    const claimed = await tx.incidentAuthorityAssignment.updateMany({
      where: { id: assignmentId, organizationId, status: 'ACTIVE', lockVersion: expectedLockVersion },
      data: { status: 'REVOKED', revokedByType: actorType, revokedById: actorId, revokedAt: new Date(), revocationReason: reason.trim(), lockVersion: { increment: 1 } },
    });
    if (claimed.count !== 1) throw new ConflictException('Affectation absente, deja revoquee ou modifiee.');
    const updated = await tx.incidentAuthorityAssignment.findUniqueOrThrow({ where: { id: assignmentId } });
    if (assignment.incidentEventId) await this.appendCriticalAudit(tx, {
      organizationId, buildingId: assignment.buildingId, incidentEventId: assignment.incidentEventId,
      operation: 'INCIDENT_AUTHORITY_REVOKED', actorType, actorId, assignmentId: authorizationAssignmentId,
      permission: 'INCIDENT_SUPERVISE', reason: reason.trim(), requestId,
      previousState: { id: assignment.id, status: assignment.status, lockVersion: assignment.lockVersion },
      resultingState: { id: updated.id, status: updated.status, lockVersion: updated.lockVersion },
    });
    return { revoked: true };
    });
  }

  private async appendCriticalAudit(tx: any, input: { organizationId: string; buildingId: string; incidentEventId: string; operation: string; actorType: CoroActorType; actorId: string; assignmentId?: string; permission?: IncidentPermission; reason?: string; requestId?: string; previousState?: unknown; resultingState?: unknown }) {
    // Serialize one chain per tenant/incident. Without this transaction-scoped
    // lock, concurrent mutations could both select the same predecessor and
    // silently fork the append-only chain.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${input.organizationId}:${input.incidentEventId}`}))`;
    const previous = await tx.incidentAuditEvent.findFirst({ where: { organizationId: input.organizationId, incidentEventId: input.incidentEventId }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], select: { eventHash: true } });
    const occurredAt = new Date();
    const canonical = JSON.stringify({ ...input, occurredAt: occurredAt.toISOString(), previousEventHash: previous?.eventHash ?? null });
    const eventHash = createHash('sha256').update(canonical).digest('hex');
    return tx.incidentAuditEvent.create({ data: { organizationId: input.organizationId, buildingId: input.buildingId, incidentEventId: input.incidentEventId, operation: input.operation, actorType: input.actorType, actorId: input.actorId, authorizationAssignmentId: input.assignmentId, authorizationPermission: input.permission, reason: input.reason, requestId: input.requestId, previousState: input.previousState as any, resultingState: input.resultingState as any, occurredAt, previousEventHash: previous?.eventHash ?? null, eventHash } });
  }

  // ── Coordonnateur : extraire les étapes ──────────────────────────────────
  private async getCoordinatorSteps(
    procedureCode: string,
    building?: { address?: string | null; city?: string | null; province?: string | null; postalCode?: string | null } | null,
  ): Promise<Array<{ stepId: string; stepText: string; stepOrder: number }>> {
    try {
      const procedure = PROCEDURE_MAP[procedureCode];
      if (!procedure) return [];
      const coordSection = procedure.roleSections?.find(s => s.roleCode === 'ROLE-CU' || s.roleCode === 'ROLE-AS');
      if (!coordSection?.steps) return [];
      const address = [building?.address, building?.city, building?.province, building?.postalCode]
        .filter(Boolean).join(', ');
      const clean = (text: string) => {
        const plain = text.replace(/\*\*/g, '').trim();
        return address ? plain.replace(/\[ADRESSE COMPLÈTE DU SITE\]/g, address) : plain;
      };
      return coordSection.steps.map((step, index) => {
        // Les sous-étapes (« fournissez : l'adresse… ; le secteur… ») faisaient
        // partie de l'étape mais n'étaient pas reprises : l'étape finissait par « : ».
        const subSteps = ((step as any).subSteps ?? []) as Array<{ textFR?: string; textEN?: string }>;
        const details = subSteps.map((sub) => clean(sub.textFR || sub.textEN || '')).filter(Boolean);
        const main = clean(step.textFR || step.textEN || '');
        return {
          stepId:    step.id || `${procedureCode}-step-${index}`,
          stepText:  details.length ? `${main} ${details.join(' ')}` : main,
          stepOrder: index,
        };
      });
    } catch { return []; }
  }

  // ── SMS via Brevo ────────────────────────────────────────────────────────
  // Retourne true seulement si Brevo a accepté l'envoi (ou s'il est simulé
  // pour une organisation de démonstration). Aucun expéditeur de repli :
  // sans BREVO_SMS_SENDER, l'envoi est refusé et journalisé (audit T8).
  private async sendSms(to: string, content: string, organizationId: string, buildingId?: string): Promise<boolean> {
    const phone = normalizePhone(to);
    if (!phone) return false;
    if (!this.demoCommunicationPolicy) {
      if (process.env.NODE_ENV === 'production') throw new Error('DEMO_COMMUNICATION_POLICY_REQUIRED');
    } else {
      const decision = await this.demoCommunicationPolicy.evaluate({
        organizationId,
        channel: DemoCommunicationChannel.SMS,
        operation: 'INCIDENT_NOTIFICATION',
        recipient: phone,
        payload: { content },
      });
      if (decision.disposition === 'SIMULATED') return true;
      if (decision.disposition !== 'LIVE') return false;
    }
    const sender = process.env.BREVO_SMS_SENDER?.trim();
    const apiKey = process.env.BREVO_API_KEY?.trim();
    if (!sender || !apiKey) {
      console.error('[IncidentService] SMS non envoyé : BREVO_SMS_SENDER ou BREVO_API_KEY manquant.');
      return false;
    }
    try {
      const res = await fetch('https://api.brevo.com/v3/transactionalSMS/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          sender,
          recipient: phone,
          content,
          type: 'transactional',
        }),
      });
      if (!res.ok) {
        console.error(`[IncidentService] SMS refusé par Brevo (HTTP ${res.status}).`);
        return false;
      }
      let providerBody: unknown = null;
      try { providerBody = await res.json(); } catch { providerBody = null; }
      SmsUsageLedger.record({ organizationId, operation: 'INCIDENT_NOTIFICATION', content, providerBody, context: { buildingId } });
      return true;
    } catch (e) {
      console.error('[IncidentService] Erreur SMS:', e);
      return false;
    }
  }

  // ── Courriel générique ────────────────────────────────────────────────────
  private async sendEmail(data: { to: string; toName: string; subject: string; html: string }, organizationId: string): Promise<boolean> {
    if (!this.demoCommunicationPolicy) {
      if (process.env.NODE_ENV === 'production') throw new Error('DEMO_COMMUNICATION_POLICY_REQUIRED');
    } else {
      const decision = await this.demoCommunicationPolicy.evaluate({
        organizationId,
        channel: DemoCommunicationChannel.EMAIL,
        operation: 'INCIDENT_NOTIFICATION',
        recipient: data.to,
        payload: { subject: data.subject },
      });
      if (decision.disposition === 'SIMULATED') return true;
      if (decision.disposition !== 'LIVE') return false;
    }
    const apiKey = process.env.BREVO_API_KEY?.trim();
    if (!apiKey) {
      console.error('[IncidentService] Courriel non envoyé : BREVO_API_KEY manquant.');
      return false;
    }
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          sender: { name: 'CORO Sentinelle', email: 'info@getcoro.io' },
          to: [{ email: data.to, name: data.toName }],
          subject: data.subject,
          htmlContent: data.html,
        }),
      });
      if (!res.ok) {
        console.error(`[IncidentService] Courriel refusé par Brevo (HTTP ${res.status}).`);
        return false;
      }
      return true;
    } catch (e) {
      console.error('[IncidentService] Erreur courriel:', e);
      return false;
    }
  }

  // ── Courriel + SMS coordonnateur ─────────────────────────────────────────
  private async notifyCoordinator(
    member: any, incident: any, label: string, building: any,
    assemblyPoint: string | null, coordSteps: any[], isExercise: boolean, tx: any = this.prisma,
  ) {
    const exercisePrefix = isExercise ? '[EXERCICE] ' : '';
    const stepsHtml = coordSteps.map((s, i) =>
      `<tr><td style="padding:8px 12px;border-bottom:1px solid #F1F3F5;vertical-align:top;">
        <span style="display:inline-block;width:22px;height:22px;border-radius:50%;border:2px solid #DEE2E6;text-align:center;line-height:18px;font-size:11px;color:#ADB5BD;margin-right:10px;">${i + 1}</span>
        <span style="font-size:14px;color:#2C3E50;">${s.stepText}</span>
      </td></tr>`
    ).join('');

    const subject = `${exercisePrefix}🚨 ${label} · ${building.name}`;
    const html = `
      <div style="font-family:-apple-system,sans-serif;max-width:640px;margin:0 auto;">
        <div style="background:${isExercise ? '#E67E22' : '#C0392B'};padding:24px;border-radius:8px 8px 0 0;">
          <span style="color:#FFFFFF;font-size:28px;font-weight:900;">CO<span style="color:#FFF">RO</span></span>
          ${isExercise ? '<span style="background:#FFFFFF;color:#E67E22;font-size:12px;font-weight:800;padding:4px 10px;border-radius:4px;margin-left:12px;">MODE EXERCICE</span>' : ''}
        </div>
        <div style="background:#FFFFFF;padding:32px;border:1px solid #E9ECEF;border-radius:0 0 8px 8px;">
          <div style="background:${isExercise ? '#FEF9E7' : '#FDEDEC'};border-left:4px solid ${isExercise ? '#E67E22' : '#C0392B'};padding:12px 16px;margin:0 0 24px;border-radius:4px;">
            <p style="margin:0;font-size:18px;font-weight:800;color:${isExercise ? '#E67E22' : '#C0392B'};">${exercisePrefix}🚨 ${label.toUpperCase()}</p>
            <p style="margin:4px 0 0;font-size:14px;color:#6C757D;">${building.name} · ${building.address || ''}, ${building.city || ''}</p>
          </div>
          <p style="color:#2C3E50;margin:0 0 8px;">Bonjour <strong>${member.firstName}</strong>, vous êtes le coordonnateur d'urgence actif.</p>
          ${assemblyPoint ? `<p style="background:#EAFAF1;padding:10px 14px;border-radius:6px;font-size:14px;color:#27AE60;margin:0 0 20px;"><strong>🏁 Point de rassemblement : ${assemblyPoint}</strong></p>` : ''}
          <p style="font-size:13px;font-weight:700;color:#2C3E50;margin:0 0 8px;">Votre procédure (${incident.procedureCode}) :</p>
          <table style="width:100%;border-collapse:collapse;border:1px solid #E9ECEF;border-radius:8px;overflow:hidden;margin-bottom:24px;">${stepsHtml}</table>
          <p style="color:#ADB5BD;font-size:12px;margin:0;">Déclenché le ${new Date().toLocaleString('fr-CA')} par ${incident.triggeredBy}</p>
        </div>
      </div>`;

    if (!this.dispatcher) throw new Error('Incident notification dispatcher unavailable');
    await this.dispatcher.enqueue({ organizationId: incident.organizationId, incidentEventId: incident.id, channel: 'EMAIL', purpose: 'COORDINATOR_ALERT', idempotencyKey: `${incident.id}:coordinator:${member.id}:email`, envelope: { destination: member.email, subject, html } }, tx);

    // SMS coordonnateur
    if (member.phone) {
      const sms = `${exercisePrefix}CORO SENTINELLE\n${label} - ${building.name}\nVous êtes coordonnateur actif.\n${assemblyPoint ? `Rassemblement: ${assemblyPoint}\n` : ''}Consultez votre courriel pour la procédure ${incident.procedureCode}.`;
      await this.dispatcher.enqueue({ organizationId: incident.organizationId, incidentEventId: incident.id, channel: 'SMS', purpose: 'COORDINATOR_ALERT', idempotencyKey: `${incident.id}:coordinator:${member.id}:sms`, envelope: { destination: member.phone, message: sms } }, tx);
    }
  }

  // ── Courriel + SMS membres équipe ────────────────────────────────────────
  private async notifyMember(member: any, incident: any, label: string, building: any, assemblyPoint: string | null, ackToken: string, isExercise: boolean, tx: any = this.prisma) {
    const exercisePrefix = isExercise ? '[EXERCICE] ' : '';
    const ackUrl = `${API_URL}/incidents/tasks/ack/${ackToken}`;
    const roles  = (member.roles || []).map((r: any) => r.role).join(', ');

    const isThreat = THREAT_INCIDENT_TYPES.has(incident.type);
    const subject = isThreat
      ? `${exercisePrefix}🚨 ${label} — Protégez-vous · ${building.name}`
      : `${exercisePrefix}🚨 ${label} — Rapport à votre poste · ${building.name}`;
    const html = `
      <div style="font-family:-apple-system,sans-serif;max-width:540px;margin:0 auto;">
        <div style="background:#2C3E50;padding:24px;border-radius:8px 8px 0 0;">
          <span style="color:#FFFFFF;font-size:28px;font-weight:900;">CO<span style="color:#C0392B;">RO</span></span>
          ${isExercise ? '<span style="background:#E67E22;color:#FFFFFF;font-size:12px;font-weight:800;padding:4px 10px;border-radius:4px;margin-left:12px;">MODE EXERCICE</span>' : ''}
        </div>
        <div style="background:#FFFFFF;padding:32px;border:1px solid #E9ECEF;border-radius:0 0 8px 8px;">
          <div style="background:#FEF9E7;border-left:4px solid #E67E22;padding:16px;margin:0 0 20px;border-radius:4px;">
            <p style="margin:0;font-size:18px;font-weight:800;color:#E67E22;">${exercisePrefix}⚠️ ${label}</p>
            <p style="margin:4px 0 0;font-size:14px;color:#6C757D;">${building.name}</p>
          </div>
          <p style="font-size:20px;font-weight:800;color:#C0392B;margin:0 0 12px;">${isThreat ? THREAT_MEMBER_INSTRUCTION : 'Rapport à votre poste immédiatement.'}</p>
          ${assemblyPoint ? `<p style="font-size:14px;color:#27AE60;margin:0 0 16px;"><strong>🏁 Point de rassemblement : ${assemblyPoint}</strong></p>` : ''}
          <p style="font-size:13px;color:#ADB5BD;margin:0 0 24px;">Rôle(s) : ${roles}</p>
          <a href="${ackUrl}" style="display:inline-block;background:#27AE60;color:#FFFFFF;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:700;font-size:15px;">✅ Confirmer ma présence au poste</a>
          <p style="margin:16px 0 0;font-size:11px;color:#ADB5BD;">Cliquez ce bouton pour confirmer que vous avez reçu l'alerte et que vous êtes en route vers votre poste.</p>
        </div>
      </div>`;

    if (!this.dispatcher) throw new Error('Incident notification dispatcher unavailable');
    await this.dispatcher.enqueue({ organizationId: incident.organizationId, incidentEventId: incident.id, channel: 'EMAIL', purpose: 'MEMBER_ALERT', idempotencyKey: `${incident.id}:member:${member.id}:email`, envelope: { destination: member.email, subject, html } }, tx);

    // SMS membre
    if (member.phone) {
      const sms = isThreat
        ? `${exercisePrefix}CORO SENTINELLE\n${label} - ${building.name}\n${THREAT_MEMBER_INSTRUCTION}\nConfirmez une fois en sécurité: ${ackUrl}`
        : `${exercisePrefix}CORO SENTINELLE\n${label} - ${building.name}\nRapport à votre poste (${roles}).\n${assemblyPoint ? `Rassemblement: ${assemblyPoint}\n` : ''}Confirmez: ${ackUrl}`;
      await this.dispatcher.enqueue({ organizationId: incident.organizationId, incidentEventId: incident.id, channel: 'SMS', purpose: 'MEMBER_ALERT', idempotencyKey: `${incident.id}:member:${member.id}:sms`, envelope: { destination: member.phone, message: sms } }, tx);
    }
  }

  // ── Courriel occupants ────────────────────────────────────────────────────
  private async notifyOccupant(email: string, incident: any, label: string, building: any, message: string, assemblyPoint: string | null, tx: any = this.prisma) {
    const html = `
      <div style="font-family:-apple-system,sans-serif;max-width:540px;margin:0 auto;">
        <div style="background:#2C3E50;padding:24px;border-radius:8px 8px 0 0;">
          <span style="color:#FFFFFF;font-size:28px;font-weight:900;">CO<span style="color:#C0392B;">RO</span></span>
        </div>
        <div style="background:#FFFFFF;padding:32px;border:1px solid #E9ECEF;border-radius:0 0 8px 8px;">
          <p style="font-size:16px;font-weight:700;color:#2C3E50;margin:0 0 12px;">${label} — ${building.name}</p>
          <p style="font-size:15px;color:#495057;margin:0 0 20px;">${message}</p>
          ${assemblyPoint ? `<div style="background:#EAFAF1;border-left:4px solid #27AE60;padding:12px 16px;border-radius:4px;"><p style="margin:0;font-size:14px;color:#27AE60;font-weight:700;">🏁 Point de rassemblement : ${assemblyPoint}</p></div>` : ''}
        </div>
      </div>`;
    if (!this.dispatcher) throw new Error('Incident notification dispatcher unavailable');
    const recipientHash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
    await this.dispatcher.enqueue({ organizationId: incident.organizationId, incidentEventId: incident.id, channel: 'EMAIL', purpose: 'OCCUPANT_ALERT', idempotencyKey: `${incident.id}:occupant:${recipientHash}:email`, envelope: { destination: email, subject: `Avis - ${building.name}`, html } }, tx);
  }

  // ── Accusé de réception public (sans auth) ───────────────────────────────
  async acknowledgeByToken(ackToken: string) {
    const task = await this.prisma.incidentTask.findUnique({ where: { ackToken }, include: { incidentEvent: { select: { organizationId: true, buildingId: true } } } });
    if (!task) throw new NotFoundException('Lien invalide ou expiré');
    const now = new Date();
    if (task.ackRevokedAt || task.ackUsedAt || !task.ackExpiresAt || task.ackExpiresAt <= now) {
      throw new NotFoundException('Lien invalide ou expire');
    }
    return this.prisma.$transaction(async (tx) => {
    const claimed = await tx.incidentTask.updateMany({
      where: { id: task.id, ackUsedAt: null, ackRevokedAt: null, ackExpiresAt: { gt: now } },
      data: { status: 'ACKNOWLEDGED', acknowledgedAt: now, ackUsedAt: now, escalationStatus: 'ACKNOWLEDGED', nextEscalationAt: null, escalationCancelledAt: now, escalationCancellationReason: 'ACKNOWLEDGED_BY_CAPABILITY', lockVersion: { increment: 1 } },
    });
    if (claimed.count !== 1) throw new ConflictException('Ce lien a deja ete utilise.');

    await tx.incidentLog.create({
      data: {
        incidentEventId: task.incidentEventId,
        action:  'Accusé de réception — membre confirmé au poste',
        details: `Tâche : ${task.title}`,
        isAutomatic: false,
      },
    });

    await this.appendCriticalAudit(tx, {
      organizationId: task.incidentEvent.organizationId, buildingId: task.incidentEvent.buildingId,
      incidentEventId: task.incidentEventId, operation: 'TASK_ACKNOWLEDGED_BY_CAPABILITY',
      actorType: 'SYSTEM', actorId: `public-task-capability:${task.id}`, reason: 'Single-use public acknowledgment capability',
      previousState: { id: task.id, status: task.status, lockVersion: task.lockVersion },
      resultingState: { id: task.id, status: 'ACKNOWLEDGED', lockVersion: task.lockVersion + 1 },
    });

    return { acknowledged: true, acknowledgedAt: now };
    });
  }

  // ── Bouton panique ────────────────────────────────────────────────────────
  // ── CORO Ops : étape reçue par lien (page publique /etape/:token du portail) ──
  // Le lien n'est pas consommé à l'ouverture (les antivirus de courriel ouvrent
  // les liens) : « Je m'en occupe » et « C'est fait » sont des actions explicites.
  private async opsStepTask(token: string) {
    const task = await this.prisma.incidentTask.findUnique({
      where: { ackToken: token },
      include: { incidentEvent: { select: { id: true, organizationId: true, buildingId: true, type: true, isExercise: true, isActive: true, status: true, building: { select: { name: true } } } } },
    });
    const now = new Date();
    if (!task || !task.opsRunStepId || task.ackRevokedAt || !task.ackExpiresAt || task.ackExpiresAt <= now) throw new NotFoundException('Lien invalide ou expiré');
    return task;
  }

  async getOpsStepByToken(token: string) {
    const task = await this.opsStepTask(token);
    return {
      title: task.title,
      text: task.stepText,
      titleEN: task.titleEN ?? null,
      textEN: task.stepTextEN ?? null,
      buildingName: task.incidentEvent.building?.name ?? '',
      incidentLabel: INCIDENT_LABELS[task.incidentEvent.type] || 'Incident',
      incidentLabelEN: INCIDENT_LABELS_EN[task.incidentEvent.type] || 'Incident',
      isExercise: task.incidentEvent.isExercise,
      incidentActive: task.incidentEvent.isActive && ['ACTIVE', 'CONTAINED'].includes(task.incidentEvent.status),
      status: task.status,
      ackDeadlineAt: task.ackDeadlineAt,
      acknowledgedAt: task.acknowledgedAt,
      completedAt: task.completedAt,
    };
  }

  async acknowledgeOpsStepByToken(token: string) {
    const task = await this.opsStepTask(token);
    if (task.status !== 'PENDING') return this.getOpsStepByToken(token);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.incidentTask.updateMany({
        where: { id: task.id, status: 'PENDING', lockVersion: task.lockVersion },
        data: { status: 'ACKNOWLEDGED', acknowledgedAt: now, escalationStatus: 'ACKNOWLEDGED', nextEscalationAt: null, escalationCancelledAt: now, escalationCancellationReason: 'ACKNOWLEDGED_BY_CAPABILITY', lockVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) return;
      await tx.incidentLog.create({ data: { incidentEventId: task.incidentEventId, action: 'Étape prise en charge', details: task.title, isAutomatic: false } });
      await this.appendCriticalAudit(tx, {
        organizationId: task.incidentEvent.organizationId, buildingId: task.incidentEvent.buildingId, incidentEventId: task.incidentEventId,
        operation: 'TASK_ACKNOWLEDGED_BY_CAPABILITY', actorType: 'SYSTEM', actorId: `public-task-capability:${task.id}`, reason: 'Ops step taken in charge by link',
        previousState: { id: task.id, status: task.status, lockVersion: task.lockVersion }, resultingState: { id: task.id, status: 'ACKNOWLEDGED', lockVersion: task.lockVersion + 1 },
      });
    });
    return this.getOpsStepByToken(token);
  }

  async completeOpsStepByToken(token: string) {
    const task = await this.opsStepTask(token);
    if (task.status === 'COMPLETED') return this.getOpsStepByToken(token);
    if (!['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(task.status)) throw new ConflictException('Cette étape ne peut plus être confirmée.');
    if (!task.incidentEvent.isActive) throw new ConflictException('L’incident est terminé.');
    const now = new Date();
    const done = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.incidentTask.updateMany({
        where: { id: task.id, status: { in: ['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'] }, lockVersion: task.lockVersion },
        data: { status: 'COMPLETED', acknowledgedAt: task.acknowledgedAt ?? now, completedAt: now, escalationStatus: 'CANCELLED', nextEscalationAt: null, escalationCancelledAt: now, escalationCancellationReason: 'TASK_COMPLETED', lockVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) return false;
      await tx.incidentLog.create({ data: { incidentEventId: task.incidentEventId, action: 'Étape complétée', details: task.title, isAutomatic: false } });
      await this.appendCriticalAudit(tx, {
        organizationId: task.incidentEvent.organizationId, buildingId: task.incidentEvent.buildingId, incidentEventId: task.incidentEventId,
        operation: 'TASK_COMPLETED', actorType: 'SYSTEM', actorId: `public-task-capability:${task.id}`, reason: 'Ops step completed by link',
        previousState: { id: task.id, status: task.status, lockVersion: task.lockVersion }, resultingState: { id: task.id, status: 'COMPLETED', lockVersion: task.lockVersion + 1 },
      });
      return true;
    });
    if (done && this.opsEngine) {
      try {
        const member = task.employeeId ? await this.prisma.buildingEmployee.findUnique({ where: { id: task.employeeId }, select: { firstName: true, lastName: true } }) : null;
        const result = await this.opsEngine.onTaskCompleted(task.id, member ? { type: 'SYSTEM', id: task.employeeId!, label: `${member.firstName} ${member.lastName}`.trim() } : null);
        if (result.advanced) this.kickIncidentDispatch(task.incidentEventId);
      } catch (error) {
        console.error('[IncidentService] Protocole Ops : suite non démarrée', error);
      }
    }
    return this.getOpsStepByToken(token);
  }

  /**
   * « Je ne peux pas » : l'étape passe tout de suite au membre présent suivant
   * du même rôle, sinon à la console (à déléguer). Le lien du membre cesse de
   * fonctionner : l'étape n'est plus la sienne.
   */
  async declineOpsStepByToken(token: string, note?: string | null) {
    const task = await this.opsStepTask(token);
    if (!['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(task.status)) throw new ConflictException('Cette étape ne peut plus être refusée.');
    if (!task.incidentEvent.isActive) throw new ConflictException('L’incident est terminé.');
    if (!this.opsEngine) throw new ConflictException('Cette étape ne peut pas être refusée pour le moment.');
    const result = await this.opsEngine.handOverTask(task.id, 'DECLINED', note?.toString().slice(0, 300) ?? null);
    if (!result.ok) throw new ConflictException('L’étape a changé entre-temps. Rechargez la page.');
    this.kickIncidentDispatch(task.incidentEventId);
    return { declined: true, handedTo: result.outcome === 'CONSOLE' ? 'CONSOLE' : 'MEMBER', title: task.title, buildingName: task.incidentEvent.building?.name ?? '' };
  }

  async triggerPanic(
    buildingId: string,
    body: TriggerIncidentPanicDto,
    organizationId: string,
    actor?: { clientUserId: string },
  ) {
    const building = await this.prisma.building.findFirst({
      where: { id: buildingId, organizationId },
    });
    if (!building) throw new NotFoundException('Bâtiment introuvable');

    // Identité tirée de la session authentifiée, jamais du navigateur (M2-06).
    const actorUser = actor?.clientUserId
      ? await this.prisma.clientUser.findFirst({
          where: { id: actor.clientUserId, organizationId },
          select: { firstName: true, lastName: true, email: true },
        })
      : null;
    const actorName = actorUser
      ? `${actorUser.firstName || ''} ${actorUser.lastName || ''}`.trim() || actorUser.email
      : null;
    const triggeredBy = actorName || body.triggeredBy || 'Inconnu';

    // Type et portée choisis en un toucher (décision du 21 nov. 2026). Sans
    // type, l'ancien comportement « menace » est conservé, en silencieux.
    const panicType: PanicType = (PANIC_TYPES as readonly string[]).includes(body.panicType as string)
      ? (body.panicType as PanicType)
      : 'THREAT';
    const scope = effectiveScope(panicType, body.scope as PanicScope | undefined);
    const time = new Date().toLocaleTimeString('fr-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit' });
    const address = `${building.address || ''}, ${building.city || ''}, ${building.province || ''}`.trim().replace(/^,\s*|,\s*$/g, '');

    type Contact = { email?: string; phone?: string; name: string; category: string; role?: string; audience: PanicAudience };
    const contacts: Contact[] = [];

    // 1. Responsable du bâtiment
    if (building.responsableEmail || building.responsablePhone) {
      contacts.push({
        email: building.responsableEmail || undefined,
        phone: building.responsablePhone || undefined,
        name: `${building.responsableFirstName || ''} ${building.responsableLastName || ''}`.trim() || 'Responsable',
        category: 'BUILDING_MANAGER',
        audience: 'TEAM',
      });
    }

    // 2. Contact corporatif — fiche client du bâtiment
    const buildingWithClient = await this.prisma.building.findFirst({
      where: { id: buildingId, organizationId },
      include: {
        client: {
          select: { name: true, contactEmail: true, contactPhone: true, contactFirstName: true, contactLastName: true, email: true, phone: true },
        },
      },
    });
    const client = buildingWithClient?.client;
    if (client && (client.contactEmail || client.email)) {
      contacts.push({
        email: client.contactEmail || client.email || undefined,
        phone: client.contactPhone || client.phone || undefined,
        name: `${client.contactFirstName || ''} ${client.contactLastName || ''}`.trim() || client.name || 'Contact corpo',
        category: 'CORPORATE',
        audience: 'TEAM',
      });
    }

    // 3. Membres d'urgence présents : coordonnateur d'abord (M2-07), 5 au plus
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const presentEmployees = await this.prisma.occupancyRecord.findMany({
      where: { buildingId, status: 'IN', type: 'EMPLOYE', checkedInAt: { gte: startOfDay } },
      select: { employeeId: true },
    });
    const presentIds = new Set(presentEmployees.map((r) => r.employeeId).filter(Boolean) as string[]);
    const presentMembers = await this.prisma.buildingEmployee.findMany({
      where: { buildingId, isActive: true, isEmergencyMember: true, id: { in: [...presentIds] } },
      include: { emergencyRoles: true },
    });
    const emergencyMembers = sortPanicMembers(presentMembers).slice(0, 5);
    const coordinator = emergencyMembers.find((m: any) => (m.emergencyRoles || []).some((r: any) => r.role === 'COORDINATOR'));
    const coordinatorName = coordinator ? `${(coordinator as any).firstName} ${(coordinator as any).lastName}` : null;
    for (const m of emergencyMembers as any[]) {
      if (m.email || m.phone) {
        contacts.push({
          email: m.email || undefined,
          phone: m.smsConsent && m.phone ? m.phone : undefined,
          name: `${m.firstName} ${m.lastName}`,
          category: 'EMERGENCY_MEMBER',
          role: (m.emergencyRoles || []).map((r: any) => r.role).join(', ') || undefined,
          audience: 'TEAM',
        });
      }
    }

    // 4. « Alerter tout le bâtiment » (menace seulement) : employés présents
    //    qui ont consenti aux SMS, avec la seule consigne de protection.
    if (scope === 'BUILDING' && presentIds.size > 0) {
      const memberIds = new Set(emergencyMembers.map((m: any) => m.id));
      const occupants = await this.prisma.buildingEmployee.findMany({
        where: { buildingId, isActive: true, id: { in: [...presentIds].filter((id) => !memberIds.has(id)) } },
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, smsConsent: true },
      });
      for (const o of occupants) {
        const phone = o.smsConsent && o.phone ? o.phone : undefined;
        if (phone || o.email) {
          contacts.push({ email: o.email || undefined, phone, name: `${o.firstName} ${o.lastName}`, category: 'OCCUPANT', audience: 'OCCUPANT' });
        }
      }
    }

    const alert = await this.prisma.panicAlert.create({
      data: {
        buildingId,
        organizationId,
        panicType,
        scope,
        triggeredBy,
        clientUserId: actorUser ? actor!.clientUserId : null,
        coordinatorName,
      },
    });

    // Envoi en parallèle, dédupliqué par courriel et par téléphone (M2-04).
    // notifiedCount = personnes de l'équipe jointes par au moins un canal
    // ACCEPTÉ par le fournisseur : le portail n'affiche « alerte envoyée »
    // que si ce compte est ≥ 1, sinon il demande le 911.
    const sentEmails = new Set<string>();
    const sentPhones = new Set<string>();
    const portalUrl = (process.env.CLIENT_PORTAL_PUBLIC_URL?.trim() || 'https://client.getcoro.io').replace(/\/$/, '');
    const responseExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const deliveries = await Promise.all(
      contacts.map(async (contact) => {
        const email = contact.email && !sentEmails.has(contact.email.toLowerCase()) ? contact.email : null;
        if (email) sentEmails.add(email.toLowerCase());
        const normalized = contact.phone ? normalizePhone(contact.phone) : null;
        const phone = normalized && !sentPhones.has(normalized) ? normalized : null;
        if (phone) sentPhones.add(phone);
        if (!email && !phone) return null;

        const responseToken = randomBytes(24).toString('base64url');
        const recipient = await this.prisma.panicRecipient.create({
          data: {
            panicAlertId: alert.id,
            name: contact.name,
            category: contact.category,
            role: contact.role ?? null,
            audience: contact.audience,
            emailMasked: email ? maskEmail(email) : null,
            phoneMasked: phone ? maskPhone(phone) : null,
            responseTokenHash: createHash('sha256').update(responseToken).digest('hex'),
            responseExpiresAt,
          },
        });
        const message = buildPanicMessage({
          type: panicType,
          scope,
          audience: contact.audience,
          buildingName: building.name,
          address,
          triggeredBy,
          time,
          coordinatorName,
          responseUrl: `${portalUrl}/alerte/${responseToken}`,
          isExercise: body.isExercise === true,
        });
        const [emailAccepted, smsAccepted] = await Promise.all([
          email
            ? this.sendEmail({ to: email, toName: contact.name, subject: message.subject, html: message.html }, organizationId)
            : Promise.resolve(null),
          phone ? this.sendSms(phone, message.sms, organizationId, building.id) : Promise.resolve(null),
        ]);
        await this.prisma.panicRecipient
          .update({ where: { id: recipient.id }, data: { emailAccepted, smsAccepted } })
          .catch(() => undefined);
        return {
          name: contact.name,
          category: contact.category,
          audience: contact.audience,
          email: email ? maskEmail(email) : null,
          emailAccepted,
          phone: phone ? maskPhone(phone) : null,
          smsAccepted,
          reached: emailAccepted === true || smsAccepted === true,
        };
      }),
    );
    const sent = deliveries.filter((d): d is NonNullable<typeof d> => d !== null);
    const notifiedCount = sent.filter((d) => d.reached && d.audience === 'TEAM').length;
    const occupantCount = sent.filter((d) => d.reached && d.audience === 'OCCUPANT').length;
    await this.prisma.panicAlert
      .update({ where: { id: alert.id }, data: { notifiedCount, occupantCount } })
      .catch(() => undefined);

    // Trace permanente (coordonnées masquées) : preuve pour le REX,
    // l'assureur ou une enquête.
    try {
      await this.prisma.auditLog.create({
        data: {
          action: 'PANIC_TRIGGERED',
          entityType: 'Building',
          entityId: buildingId,
          description: `Bouton panique ${panicType} (${scope}) — ${notifiedCount} membre(s) de l'équipe et ${occupantCount} occupant(s) joints`,
          organizationId,
          clientUserId: actorUser ? actor!.clientUserId : null,
          metadata: { panicAlertId: alert.id, triggeredBy, panicType, scope, isExercise: body.isExercise === true, coordinatorName, notifiedCount, occupantCount, contacts: sent },
        },
      });
    } catch (error) {
      console.error('[IncidentService] Trace panique non enregistrée:', error);
    }

    // Incident (audit M2-02) : la panique rejoint l'incident actif, sinon en
    // ouvre un du type correspondant. Les alertes sont déjà parties
    // ci-dessus : l'incident n'envoie rien de plus, il porte le suivi
    // (checklist du coordonnateur, journal, REX).
    const panicLine = `${body.isExercise ? '[EXERCICE] ' : ''}🚨 BOUTON PANIQUE (${PANIC_TYPE_LABELS[panicType].fr}) activé par ${triggeredBy} — ${notifiedCount} membre(s) de l'équipe et ${occupantCount} occupant(s) joints`;
    let incidentEventId: string | null = null;
    const activeIncident = await this.prisma.incidentEvent.findFirst({
      where: { buildingId, organizationId, isActive: true },
      orderBy: { createdAt: 'desc' },
    });
    if (activeIncident) {
      incidentEventId = activeIncident.id;
      await this.prisma.incidentLog.create({
        data: { incidentEventId: activeIncident.id, action: panicLine, isAutomatic: false },
      });
    } else {
      try {
        const opened = await this.triggerIncident(
          {
            buildingId,
            type: PANIC_INCIDENT_TYPES[panicType] as any,
            triggeredBy,
            isExercise: body.isExercise === true,
            description: panicLine,
          } as any,
          organizationId,
          { status: 'ACTIVE', deferNotifications: true, source: 'PANIC' },
        );
        incidentEventId = opened.incident.id;
      } catch (error) {
        console.error('[IncidentService] Incident de panique non ouvert (alertes déjà envoyées):', error instanceof Error ? error.message : error);
      }
    }
    if (incidentEventId) {
      await this.prisma.panicAlert
        .update({ where: { id: alert.id }, data: { incidentEventId } })
        .catch(() => undefined);
    }

    return {
      success: true,
      panicAlertId: alert.id,
      panicType,
      scope,
      notifiedCount,
      occupantCount,
      coordinatorName,
      address,
      contacts: sent.length,
      incidentEventId,
    };
  }

  /** Suivi en direct d'une alerte panique pour le déclencheur (portail). */
  async getPanicStatus(panicAlertId: string, buildingId: string, organizationId: string) {
    const alert = await this.prisma.panicAlert.findFirst({
      where: { id: panicAlertId, buildingId, organizationId },
      include: {
        recipients: {
          select: { id: true, name: true, category: true, role: true, audience: true, emailAccepted: true, smsAccepted: true, response: true, respondedAt: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!alert) throw new NotFoundException('Alerte introuvable');
    const counts = { TAKING_CHARGE: 0, SAFE: 0, NEED_HELP: 0, NO_RESPONSE: 0 };
    for (const r of alert.recipients) counts[(r.response as keyof typeof counts) || 'NO_RESPONSE'] += 1;
    return { ...alert, counts };
  }

  /** Page publique de réponse : contexte minimal, sans coordonnées. */
  async getPanicResponseContext(token: string) {
    const recipient = await this.findPanicRecipient(token);
    const alert = await this.prisma.panicAlert.findUnique({ where: { id: recipient.panicAlertId } });
    const building = alert
      ? await this.prisma.building.findUnique({ where: { id: alert.buildingId }, select: { name: true } })
      : null;
    return {
      buildingName: building?.name ?? '',
      panicType: alert?.panicType ?? 'OTHER',
      createdAt: alert?.createdAt ?? null,
      name: recipient.name.split(' ')[0] || '',
      options: panicResponsesFor(recipient.audience === 'OCCUPANT' ? 'OCCUPANT' : 'TEAM'),
      response: recipient.response,
      respondedAt: recipient.respondedAt,
    };
  }

  async respondToPanic(token: string, response: string) {
    const recipient = await this.findPanicRecipient(token);
    const allowed = panicResponsesFor(recipient.audience === 'OCCUPANT' ? 'OCCUPANT' : 'TEAM');
    if (!allowed.includes(response as PanicResponse)) throw new BadRequestException('Réponse invalide');
    const respondedAt = new Date();
    await this.prisma.panicRecipient.update({ where: { id: recipient.id }, data: { response, respondedAt } });
    return { response, respondedAt };
  }

  private async findPanicRecipient(token: string) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) throw new NotFoundException('Lien invalide ou expiré');
    const recipient = await this.prisma.panicRecipient.findUnique({
      where: { responseTokenHash: createHash('sha256').update(token).digest('hex') },
    });
    if (!recipient || !recipient.responseExpiresAt || recipient.responseExpiresAt <= new Date()) {
      throw new NotFoundException('Lien invalide ou expiré');
    }
    return recipient;
  }

  /**
   * Version approuvée du plan d'urgence du bâtiment (audit M2-08).
   * 1. Dernière version d'approbation dont le snapshot contient le plan
   *    soumis (configuration + contenu) : source opposable.
   * 2. À défaut (approbations anciennes sans snapshot complet), le plan
   *    validé courant, verrouillé en lecture seule depuis l'audit M1.
   */
  async loadApprovedPlanForIncident(buildingId: string, organizationId: string): Promise<{
    project: { id: string; documentType: string; status: string; updatedAt: Date };
    configData: any;
    content: any;
    document: { id: string; version: number; updatedAt: Date } | null;
    approvedVersionNumber: number | null;
  } | null> {
    const version = await this.prisma.projectVersion.findFirst({
      where: {
        project: { buildingId, organizationId, documentType: { in: ['PMU', 'PSI'] }, isActive: true },
        snapshot: { path: ['type'], equals: 'APPROVAL' },
      },
      orderBy: [{ createdAt: 'desc' }, { versionNumber: 'desc' }],
      select: {
        versionNumber: true,
        createdAt: true,
        snapshot: true,
        project: { select: { id: true, documentType: true, status: true, updatedAt: true } },
      },
    });
    const submitted = (version?.snapshot as any)?.submittedSnapshot;
    if (version && submitted?.project && submitted?.document) {
      return {
        project: version.project,
        configData: submitted.project.configData ?? {},
        content: submitted.document.content ?? {},
        document: submitted.document.id
          ? { id: submitted.document.id, version: Number(submitted.document.version) || 0, updatedAt: version.createdAt }
          : null,
        approvedVersionNumber: version.versionNumber,
      };
    }

    const activePmu = await this.prisma.project.findFirst({
      where: { buildingId, organizationId, documentType: { in: ['PMU', 'PSI'] }, status: { in: ['VALIDATED', 'EXPORTED'] }, isActive: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      select: { id: true, documentType: true, status: true, updatedAt: true, configData: true },
    });
    if (!activePmu) return null;
    const pmuDocument = await this.prisma.document.findFirst({
      where: { projectId: activePmu.id, status: { in: ['VALIDATED', 'EXPORTED'] } },
      orderBy: [{ version: 'desc' }, { updatedAt: 'desc' }, { id: 'desc' }],
      select: { id: true, version: true, updatedAt: true, content: true },
    });
    const { configData, ...project } = activePmu;
    return {
      project,
      configData: configData ?? {},
      content: pmuDocument?.content ?? {},
      document: pmuDocument ? { id: pmuDocument.id, version: pmuDocument.version, updatedAt: pmuDocument.updatedAt } : null,
      approvedVersionNumber: version?.versionNumber ?? null,
    };
  }

  // ── Déclencher un incident ────────────────────────────────────────────────
  // opts.status/'PRE_ALERT' + deferNotifications=true : utilisé par le pont
  // panneau d'alarme (triggerFromAlarmPanel) — l'incident et ses tâches sont
  // créés tout de suite (snapshot fidèle au moment du signal) mais les
  // notifications de masse attendent la confirmation ou l'escalade automatique.
  async triggerIncident(
    body: TriggerIncidentDto & { triggeredBy: string },
    organizationId: string,
    opts?: { status?: 'ACTIVE' | 'PRE_ALERT'; deferNotifications?: boolean; source?: 'PANIC' },
    audit?: IncidentAuditContext,
  ) {
    const building = await this.prisma.building.findFirst({ where: { id: body.buildingId, organizationId } });
    if (!building) throw new NotFoundException('Bâtiment introuvable');

    const status = opts?.status || 'ACTIVE';
    const deferNotifications = opts?.deferNotifications ?? false;
    const isExercise = body.isExercise === true;

    // Plan de référence (audit M2-08) : la dernière version APPROUVÉE du PMU
    // ou du PSI du bâtiment — point de rassemblement et contacts tels
    // qu'approuvés, même si le plan est revenu en révision depuis.
    const approvedPlan = await this.loadApprovedPlanForIncident(body.buildingId, organizationId);
    const activePmu = approvedPlan?.project ?? null;
    const configData    = approvedPlan?.configData ?? null;
    const assemblyPoint = configData?.pointRassemblement || null;
    const contactsModule2: any = approvedPlan?.content?.module2 || null;
    const sourceDocument = approvedPlan?.document ?? null;

    const interventionSheet = buildInterventionSheet(
      building,
      configData,
      contactsModule2,
      activePmu ? {
        projectId: activePmu.id,
        documentType: activePmu.documentType,
        projectStatus: activePmu.status,
        projectUpdatedAt: activePmu.updatedAt,
        documentId: sourceDocument?.id || null,
        documentVersion: sourceDocument?.version || null,
        documentUpdatedAt: sourceDocument?.updatedAt || null,
        approvedVersionNumber: approvedPlan?.approvedVersionNumber ?? null,
      } : null,
    );
    const publicAccessToken = randomUUID();
    const publicAccessExpiresAt = new Date(Date.now() + INTERVENTION_ACCESS_TTL_MS);

    // Snapshots
    const presentRecords = await this.prisma.occupancyRecord.findMany({
      where: { buildingId: body.buildingId, status: 'IN' },
    });
    const presentIds = new Set(
      (await this.prisma.occupancyRecord.findMany({
        where: { buildingId: body.buildingId, status: 'IN', type: 'EMPLOYE' },
        select: { employeeId: true },
      })).map(r => r.employeeId).filter(Boolean)
    );
    const allMembers = await this.prisma.buildingEmployee.findMany({
      where: { buildingId: body.buildingId, isActive: true, isEmergencyMember: true },
      include: { emergencyRoles: { orderBy: { priority: 'asc' } } },
      // smsConsent inclus automatiquement via Prisma
    });
    const mobilizableTeam = allMembers
      .filter(m => presentIds.has(m.id))
      .map(m => ({
        id: m.id, firstName: m.firstName, lastName: m.lastName,
        email: m.email,
        phone: m.smsConsent ? m.phone : null,  // SMS seulement si consentement
        smsConsent: (m as any).smsConsent ?? false,
        roles: m.emergencyRoles.map(r => ({ role: r.role, assignType: r.assignType, zone: r.zone })),
      }));

    const procedureCode = INCIDENT_PROCEDURE_MAP[body.type] || 'P001';
    // CORO Ops : protocole approuvé + bascule du client ouverte → les étapes
    // viennent du protocole ; sinon l'ancien mode, inchangé.
    // Bouton panique : le déclenchement reste en un geste et ses alertes partent
    // par leur circuit dédié ; le protocole approuvé structure ensuite la réponse.
    const opsVersion = !this.opsEngine
      ? null
      : await this.opsEngine.activeVersionFor(organizationId, body.buildingId, body.type).catch(() => null);
    const coordSteps    = opsVersion ? this.opsEngine!.coordinatorPreview(opsVersion) : await this.getCoordinatorSteps(procedureCode, building);
    const opsCoveredRoles = this.opsEngine?.coveredRoles(opsVersion) ?? new Set<string>();

    // Alarme à double étape (configurée par le conseiller) : une alerte
    // incendie ne vise que la zone d'alerte et n'ouvre pas l'évacuation ; une
    // alarme incendie est l'alarme générale.
    const fireAlarmConfig = await this.prisma.buildingFireAlarmConfig.findUnique({ where: { buildingId: body.buildingId } });
    const twoStage = isTwoStage(fireAlarmConfig);
    const originFloor = body.originFloor?.trim() || null;
    const alarmStage = twoStage && body.type === 'FIRE_ALERT' ? 'ALERT' : twoStage && body.type === 'FIRE_ALARM' ? 'GENERAL' : null;
    const alertFloors = alarmStage === 'ALERT' && fireAlarmConfig ? computeAlertFloors(fireAlarmConfig, originFloor) : [];

    // Créer l'incident
    const created = await this.prisma.$transaction(async (tx) => {
    const incident = await tx.incidentEvent.create({
      data: {
        buildingId:        body.buildingId,
        organizationId,
        type:              body.type,
        status:            status as any,
        triggeredBy:       body.triggeredBy,
        description:       body.description || null,
        occupantsSnapshot: presentRecords   as any,
        teamSnapshot:      mobilizableTeam  as any,
        procedureCode,
        procedureSnapshot: coordSteps       as any,
        assemblyPoint,
        interventionSheet: interventionSheet as any,
        publicAccessToken,
        publicAccessExpiresAt,
        isExercise,
        isActive: true,
        originFloor,
        alertFloors,
        alarmStage,
        generalAlarmAt: alarmStage === 'GENERAL' ? new Date() : null,
      },
    });

    // Tâches checklist coordonnateur (ancien mode ; en mode Ops, le protocole les crée)
    if (coordSteps.length > 0 && !opsVersion) {
      await tx.incidentTask.createMany({
        data: coordSteps.map(step => ({
          incidentEventId:   incident.id,
          employeeId:        null,
          role:              'COORDINATOR' as any,
          title:             step.stepText.substring(0, 100),
          stepId:            step.stepId,
          stepText:          step.stepText,
          stepOrder:         step.stepOrder,
          isCoordinatorStep: true,
          status:            'PENDING' as any,
          notifiedAt:        new Date(),
        })),
      });
    }

    const incidentLabel = INCIDENT_LABELS[body.type] || 'Incident';

    if (!deferNotifications) {
      await this.dispatchIncidentNotifications(incident, building, mobilizableTeam, coordSteps, assemblyPoint, isExercise, body.type, presentIds, tx, opsCoveredRoles);

      await tx.incidentLog.create({
        data: {
          incidentEventId: incident.id,
          action:  `${isExercise ? '[EXERCICE] ' : ''}Incident déclenché — ${incidentLabel}`,
          details: `${presentRecords.length} occupants · ${mobilizableTeam.length} membres mobilisés · Procédure ${procedureCode}${alarmStage === 'ALERT' ? ` · Alerte (double étape)${originFloor ? ` — origine : ${originFloor}` : ''} — étages en alerte : ${alertFloors.join(', ') || 'tous'}` : ''}${isExercise ? ' · MODE EXERCICE' : ''}`,
          isAutomatic: true,
        },
      });
    } else if (opts?.source === 'PANIC') {
      await tx.incidentLog.create({
        data: {
          incidentEventId: incident.id,
          action:  `${isExercise ? '[EXERCICE] ' : ''}Incident ouvert par le bouton panique — ${incidentLabel}`,
          details: `Alertes déjà envoyées par la panique (suivi dans l'alerte panique) · ${presentRecords.length} occupants · Procédure ${procedureCode}`,
          isAutomatic: true,
        },
      });
    } else {
      await tx.incidentLog.create({
        data: {
          incidentEventId: incident.id,
          action:  `Pré-alerte — ${incidentLabel} détectée par le panneau d'alarme`,
          details: `En attente de confirmation (${Math.round(ALARM_ESCALATION_WINDOW_MS / 1000)}s) — ${presentRecords.length} occupants · ${mobilizableTeam.length} membres mobilisables · Procédure ${procedureCode}`,
          isAutomatic: true,
        },
      });
    }

    if (opsVersion) await this.opsEngine!.createRun(tx, incident, opsVersion, !deferNotifications || opts?.source === 'PANIC');

    if (audit) await this.appendCriticalAudit(tx, {
      organizationId, buildingId: body.buildingId, incidentEventId: incident.id,
      operation: status === 'PRE_ALERT' ? 'INCIDENT_PRE_ALERT_CREATED' : 'INCIDENT_CREATED',
      ...audit, previousState: null,
      resultingState: { id: incident.id, status: incident.status, type: incident.type, isExercise },
    });
    return { incident, coordinatorStepsCount: coordSteps.length, notifiedCount: mobilizableTeam.length, isExercise };
    // Délai élargi : des milliers d'occupants mis en file dans la transaction.
    }, { maxWait: 10_000, timeout: 60_000 });
    // Envoi immédiat après validation (M2-04) ; la tâche planifiée reprend
    // les échecs.
    if (!deferNotifications) this.kickIncidentDispatch(created.incident.id);
    // Un seul circuit (M5-07) : un incident qui impose d'évacuer ouvre
    // l'évacuation et son dénombrement. Une pré-alerte attend confirmation.
    // En phase d'alerte (double étape), l'évacuation attend l'alarme générale.
    if (status === 'ACTIVE' && alarmStage !== 'ALERT') await this.openEvacuationForIncident(created.incident);
    // Événement CORO normalisé (fondation Ops) : jamais bloquant.
    void this.coroEvents?.recordSafely({
      organizationId,
      buildingId: body.buildingId,
      source: 'INCIDENT',
      type: 'incident.triggered',
      severity: isExercise ? 'INFO' : 'CRITICAL',
      floor: originFloor,
      incidentEventId: created.incident.id,
      payload: { incidentType: body.type, status, isExercise, alarmStage, origin: opts?.source ?? (deferNotifications ? 'ALARM_PANEL' : 'MANUAL') },
      dedupeKey: `incident:${created.incident.id}:triggered`,
    });
    return created;
  }

  /**
   * Alarme à double étape : passage de l'alerte à l'alarme générale. Tous les
   * occupants pointés reçoivent l'ordre d'évacuer, l'équipe est avisée et le
   * dénombrement s'ouvre.
   */
  async getFireAlarmConfig(buildingId: string, organizationId: string) {
    return this.prisma.buildingFireAlarmConfig.findFirst({ where: { buildingId, organizationId } });
  }

  async escalateToGeneralAlarm(incidentId: string, organizationId: string, escalatedBy: string, audit?: IncidentAuditContext) {
    const result = await this.prisma.$transaction(async (tx) => {
      const incident = await tx.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
      if (!incident) throw new NotFoundException('Incident introuvable');
      if (audit?.assignmentId) {
        const assignment = await tx.incidentAuthorityAssignment.findFirst({ where: { id: audit.assignmentId, organizationId, buildingId: incident.buildingId, OR: [{ incidentEventId: incidentId }, { incidentEventId: null }], status: 'ACTIVE', permissions: { has: IncidentPermission.INCIDENT_COMMAND } }, select: { id: true } });
        if (!assignment) throw new NotFoundException('Autorite incident introuvable.');
      }
      if (incident.alarmStage === 'GENERAL') return { incident, escalated: false };
      if (incident.alarmStage !== 'ALERT' || !incident.isActive || !['ACTIVE', 'CONTAINED'].includes(incident.status))
        throw new ConflictException('Seule une alerte active peut passer en alarme générale.');
      const now = new Date();
      const updated = await tx.incidentEvent.updateMany({ where: { id: incidentId, organizationId, alarmStage: 'ALERT', lockVersion: incident.lockVersion }, data: { alarmStage: 'GENERAL', generalAlarmAt: now, lockVersion: { increment: 1 } } });
      if (updated.count !== 1) throw new ConflictException('Transition concurrente detectee.');
      const current = await tx.incidentEvent.findUniqueOrThrow({ where: { id: incidentId } });
      const building = await tx.building.findUnique({ where: { id: incident.buildingId } });
      const label = INCIDENT_LABELS.FIRE_ALARM || 'Alarme incendie';
      const exercisePrefix = incident.isExercise ? '[EXERCICE] ' : '';
      if (building && this.dispatcher) {
        // Équipe : avis court du passage en alarme générale.
        for (const member of ((incident.teamSnapshot as any[]) || [])) {
          if (member?.phone) await this.dispatcher.enqueue({ organizationId, incidentEventId: incidentId, channel: 'SMS', purpose: 'MEMBER_ALERT', idempotencyKey: `${incidentId}:general:${member.id}:sms`, envelope: { destination: member.phone, message: `${exercisePrefix}CORO - ALARME GENERALE - ${building.name}\nEvacuation complete du batiment. Appliquez la procedure P004.` } }, tx);
          if (member?.email) await this.dispatcher.enqueue({ organizationId, incidentEventId: incidentId, channel: 'EMAIL', purpose: 'MEMBER_ALERT', idempotencyKey: `${incidentId}:general:${member.id}:email`, envelope: { destination: member.email, subject: `${exercisePrefix}🚨 Alarme générale · ${building.name}`, html: `<p style="font-family:-apple-system,sans-serif;font-size:15px;color:#2C3E50;"><strong>Alarme générale — ${escapeIncidentNotificationHtml(building.name)}</strong><br>Évacuation complète du bâtiment. Appliquez la procédure de déclenchement de l'alarme incendie (P004).</p>` } }, tx);
        }
        if (!incident.isExercise) {
          const presentIds = new Set((await tx.occupancyRecord.findMany({ where: { buildingId: incident.buildingId, status: 'IN', type: 'EMPLOYE' }, select: { employeeId: true } })).map((r: any) => r.employeeId).filter(Boolean));
          await this.notifyOccupants(current, building, label, {
            kind: 'general',
            message: "Alarme générale : évacuez immédiatement le bâtiment par l'escalier le plus proche. N'utilisez pas les ascenseurs.",
            floors: null,
            assemblyPoint: incident.assemblyPoint,
            presentIds,
          }, tx);
        }
      }
      await tx.incidentLog.create({ data: { incidentEventId: incidentId, action: `${exercisePrefix}Passage en alarme générale`, details: `Par ${escalatedBy} — évacuation complète du bâtiment`, isAutomatic: false } });
      if (audit) await this.appendCriticalAudit(tx, { organizationId, buildingId: incident.buildingId, incidentEventId: incidentId, operation: 'INCIDENT_GENERAL_ALARM', ...audit, previousState: { alarmStage: 'ALERT' }, resultingState: { alarmStage: 'GENERAL', generalAlarmAt: now } });
      return { incident: current, escalated: true };
    }, { maxWait: 10_000, timeout: 60_000 });
    if (result.escalated) {
      this.kickIncidentDispatch(incidentId);
      await this.openEvacuationForIncident({ ...result.incident, type: 'FIRE_ALARM' });
    }
    return result.incident;
  }

  private async openEvacuationForIncident(incident: { id: string; buildingId: string; organizationId: string; type: string; triggeredBy?: string | null; isExercise?: boolean }) {
    if (!EVACUATION_INCIDENT_TYPES.has(incident.type)) return;
    try {
      const label = INCIDENT_LABELS[incident.type] || 'Incident';
      const result = await openEvacuationWithSnapshot(this.prisma, {
        buildingId: incident.buildingId,
        organizationId: incident.organizationId,
        triggeredBy: incident.triggeredBy ?? null,
        notes: `${incident.isExercise ? '[EXERCICE] ' : ''}Ouverte par l'incident « ${label} »`,
        incidentEventId: incident.id,
      });
      await this.prisma.incidentLog.create({
        data: {
          incidentEventId: incident.id,
          action: result.created
            ? `Évacuation ouverte — dénombrement de ${result.event.totalPresent} personne(s) pointée(s)`
            : 'Évacuation déjà en cours dans le bâtiment — dénombrement existant conservé',
          isAutomatic: true,
        },
      });
      // Lot 2 : chaque employé de la liste figée reçoit un lien personnel
      // « Je suis en sécurité / J'ai besoin d'aide ». Aussi en exercice, pour
      // entraîner les gens à confirmer (décision du 9 déc. 2026), avec la
      // mention [EXERCICE] ; c'est le seul message d'occupant envoyé en exercice.
      if (result.created) {
        await this.sendSelfConfirmationLinks(incident, result.event.id).catch((error) =>
          console.error('[IncidentService] Liens personnels non envoyés :', error instanceof Error ? error.message : error),
        );
      }
    } catch (error) {
      console.error("[IncidentService] Évacuation non ouverte par l'incident :", error instanceof Error ? error.message : error);
    }
  }

  private async sendSelfConfirmationLinks(
    incident: { id: string; buildingId: string; organizationId: string; isExercise?: boolean | null },
    evacuationEventId: string,
  ) {
    if (!this.assemblyPoints || !this.dispatcher) return 0;
    const links = await this.assemblyPoints.issueSelfLinks(evacuationEventId);
    if (!links.length) return 0;
    const [building, employees] = await Promise.all([
      this.prisma.building.findUnique({ where: { id: incident.buildingId }, select: { name: true } }),
      this.prisma.buildingEmployee.findMany({
        where: { id: { in: links.map((link) => link.employeeId) }, isActive: true },
        select: { id: true, firstName: true, email: true, phone: true, smsConsent: true },
      }),
    ]);
    const portalUrl = (process.env.CLIENT_PORTAL_PUBLIC_URL?.trim() || PORTAL_URL).replace(/\/$/, '');
    const byId = new Map(employees.map((employee: any) => [employee.id, employee]));
    const buildingName = building?.name ?? 'Bâtiment';
    const exercise = incident.isExercise === true;
    const queue: Parameters<IncidentNotificationDispatcherService['enqueueMany']>[0] = [];
    for (const link of links) {
      const employee: any = byId.get(link.employeeId);
      if (!employee) continue;
      const url = `${portalUrl}/securite/${link.token}`;
      if (employee.smsConsent && employee.phone) {
        queue.push({
          organizationId: incident.organizationId,
          incidentEventId: incident.id,
          channel: 'SMS',
          purpose: 'OCCUPANT_ALERT',
          idempotencyKey: `${incident.id}:selflink:${employee.id}:sms`,
          envelope: {
            destination: employee.phone,
            message: `${exercise ? '[EXERCICE / DRILL] ' : ''}CORO - Evacuation - ${buildingName}\nUne fois dehors, confirmez que vous etes en securite : ${url}\nOnce outside, confirm you are safe.`,
          },
        });
      } else if (employee.email) {
        const safeName = escapeIncidentNotificationHtml(employee.firstName || '');
        queue.push({
          organizationId: incident.organizationId,
          incidentEventId: incident.id,
          channel: 'EMAIL',
          purpose: 'OCCUPANT_ALERT',
          idempotencyKey: `${incident.id}:selflink:${employee.id}:email`,
          envelope: {
            destination: employee.email,
            subject: `${exercise ? '[EXERCICE / DRILL] ' : ''}Évacuation — confirmez que vous êtes en sécurité / Evacuation — confirm you are safe · ${buildingName}`,
            html: `<div style="font-family:-apple-system,sans-serif;max-width:540px;margin:0 auto;">${exercise ? '<p style="font-size:14px;font-weight:800;color:#B9770E;">EXERCICE — ceci est un exercice / DRILL — this is a drill</p>' : ''}<p style="font-size:16px;font-weight:700;color:#C0392B;">Évacuation — ${escapeIncidentNotificationHtml(buildingName)}</p><p style="font-size:15px;color:#2C3E50;">Bonjour ${safeName}, une fois sorti(e), confirmez en un geste que vous êtes en sécurité, ou demandez de l’aide :</p><p><a href="${url}" style="display:inline-block;background:#27AE60;color:#FFFFFF;padding:14px 22px;border-radius:4px;font-weight:700;text-decoration:none;">Je suis en sécurité / I am safe</a></p><p lang="en" style="font-size:14px;color:#6C757D;">Once outside, confirm in one tap that you are safe, or ask for help.</p></div>`,
          },
        });
      }
    }
    if (queue.length) {
      await this.dispatcher.enqueueMany(queue);
      this.kickIncidentDispatch(incident.id);
    }
    return queue.length;
  }

  private kickIncidentDispatch(incidentEventId: string) {
    if (!this.dispatcher) return;
    void this.dispatcher.dispatchIncidentNow(incidentEventId).catch((error) =>
      console.error('[IncidentService] Envoi immédiat différé à la tâche planifiée :', error instanceof Error ? error.message : error),
    );
  }

  // ── Envoi des notifications (coordonnateur, équipe, occupants) ────────────
  // Extrait de triggerIncident pour être réutilisé par la résolution d'une
  // pré-alerte (confirmation humaine ou escalade automatique après délai).
  private async dispatchIncidentNotifications(
    incident: any,
    building: any,
    mobilizableTeam: any[],
    coordSteps: any[],
    assemblyPoint: string | null,
    isExercise: boolean,
    incidentType: string,
    presentIds: Set<string | null>,
    tx: any = this.prisma,
    opsCoveredRoles: Set<string> = new Set(),
  ) {
    const incidentLabel  = INCIDENT_LABELS[incidentType] || 'Incident';
    const occupantMsgCfg = OCCUPANT_MESSAGES[incidentType] || OCCUPANT_MESSAGES.OTHER;
    // Menace : personne n'est envoyé au point de rassemblement ni « à son
    // poste » ; l'équipe reçoit la consigne de protection (21 nov. 2026).
    if (THREAT_INCIDENT_TYPES.has(incidentType)) assemblyPoint = null;

    const coordinator = mobilizableTeam.find(m => m.roles.some((r: any) => r.role === 'COORDINATOR'));
    if (coordinator?.email) {
      await this.notifyCoordinator(coordinator, incident, incidentLabel, building, assemblyPoint, coordSteps, isExercise, tx);
    }

    // Mode Ops : un membre dont le rôle a un couloir reçoit ses étapes du protocole, pas l'avis générique.
    const otherMembers = mobilizableTeam.filter(m => !m.roles.some((r: any) => r.role === 'COORDINATOR') && m.email && !m.roles.some((r: any) => opsCoveredRoles.has(r.role)));
    for (const member of otherMembers) {
      const escalationConfiguredAt = new Date();
      const escalationPolicy = taskAckPolicy('NORMAL', escalationConfiguredAt);
      // Créer tâche membre avec ackToken unique
      const memberTask = await tx.incidentTask.create({
        data: {
          incidentEventId:   incident.id,
          employeeId:        member.id,
          role:              (member.roles[0]?.role || 'COORDINATOR') as any,
          title:             `Rapport au poste — ${member.firstName} ${member.lastName}`,
          isCoordinatorStep: false,
          status:            'PENDING' as any,
          ackToken:          randomUUID(),
          ackExpiresAt:      new Date(Date.now() + PUBLIC_CAPABILITY_TTL_MS),
          severity:          'NORMAL' as any,
          ackDeadlineAt:     new Date(escalationConfiguredAt.getTime() + escalationPolicy.acknowledgmentWindowMs),
          ackPolicySnapshot: escalationPolicy as any,
          nextEscalationAt:  new Date(escalationConfiguredAt.getTime() + escalationPolicy.acknowledgmentWindowMs),
          notifiedAt:        new Date(),
        },
      });
      await this.notifyMember(member, incident, incidentLabel, building, assemblyPoint, memberTask.ackToken!, isExercise, tx);
    }

    // Occupants — pas notifiés en mode exercice. Alarme à double étape :
    // en phase d'alerte, seulement la zone d'alerte (étages configurés).
    if (!isExercise) {
      const alertStage = incident.alarmStage === 'ALERT';
      await this.notifyOccupants(incident, building, incidentLabel, {
        kind: 'standard',
        message: alertStage && incident.alertFloors?.length
          ? `${occupantMsgCfg.alert} Étages en alerte : ${incident.alertFloors.join(', ')}.`
          : occupantMsgCfg.alert,
        floors: alertStage ? (incident.alertFloors ?? []) : null,
        assemblyPoint: alertStage ? null : assemblyPoint,
        presentIds,
      }, tx);
    }
  }

  /**
   * Avis aux occupants pointés (employés hors équipe d'urgence) : courriel,
   * et SMS si la personne a consenti. `floors` restreint aux étages visés ;
   * un occupant sans étage connu est avisé par prudence.
   */
  private async notifyOccupants(
    incident: any,
    building: any,
    label: string,
    input: { kind: 'standard' | 'general' | 'allclear'; message: string; floors: string[] | null; assemblyPoint: string | null; presentIds: Set<string | null> },
    tx: any = this.prisma,
  ) {
    if (!this.dispatcher) throw new Error('Incident notification dispatcher unavailable');
    const ids = [...input.presentIds].filter(Boolean) as string[];
    if (!ids.length) return 0;
    const [employees, records] = await Promise.all([
      tx.buildingEmployee.findMany({
        where: { id: { in: ids }, isActive: true, isEmergencyMember: false },
        select: { id: true, email: true, phone: true, smsConsent: true, floor: true },
      }),
      tx.occupancyRecord.findMany({
        where: { buildingId: building.id, employeeId: { in: ids } },
        orderBy: { checkedInAt: 'desc' },
        select: { employeeId: true, floor: true },
      }),
    ]);
    const recordFloor = new Map<string, string | null>();
    for (const record of records) if (record.employeeId && !recordFloor.has(record.employeeId)) recordFloor.set(record.employeeId, record.floor);
    const subject = input.kind === 'allclear' ? `Fin de l'alerte - ${building.name}` : `Avis - ${building.name}`;
    const html = `
      <div style="font-family:-apple-system,sans-serif;max-width:540px;margin:0 auto;">
        <div style="background:#2C3E50;padding:24px;border-radius:8px 8px 0 0;">
          <span style="color:#FFFFFF;font-size:28px;font-weight:900;">CO<span style="color:#C0392B;">RO</span></span>
        </div>
        <div style="background:#FFFFFF;padding:32px;border:1px solid #E9ECEF;border-radius:0 0 8px 8px;">
          <p style="font-size:16px;font-weight:700;color:#2C3E50;margin:0 0 12px;">${escapeIncidentNotificationHtml(label)} — ${escapeIncidentNotificationHtml(building.name)}</p>
          <p style="font-size:15px;color:#495057;margin:0 0 20px;">${escapeIncidentNotificationHtml(input.message)}</p>
          ${input.assemblyPoint ? `<div style="background:#EAFAF1;border-left:4px solid #27AE60;padding:12px 16px;border-radius:4px;"><p style="margin:0;font-size:14px;color:#27AE60;font-weight:700;">🏁 Point de rassemblement : ${escapeIncidentNotificationHtml(input.assemblyPoint)}</p></div>` : ''}
        </div>
      </div>`;
    const sms = `CORO - ${label} - ${building.name}\n${input.message}${input.assemblyPoint ? `\nRassemblement : ${input.assemblyPoint}` : ''}`;
    let count = 0;
    const seen = new Set<string>();
    const queue: Parameters<IncidentNotificationDispatcherService['enqueueMany']>[0] = [];
    for (const employee of employees) {
      const floor = recordFloor.get(employee.id) ?? employee.floor;
      if (input.floors && !isInAlertZone(floor, input.floors)) continue;
      count += 1;
      const email = employee.email?.trim().toLowerCase();
      if (email && !seen.has(email)) {
        seen.add(email);
        const recipientHash = createHash('sha256').update(email).digest('hex');
        queue.push({ organizationId: incident.organizationId, incidentEventId: incident.id, channel: 'EMAIL', purpose: 'OCCUPANT_ALERT', idempotencyKey: `${incident.id}:occupant:${input.kind}:${recipientHash}:email`, envelope: { destination: employee.email!, subject, html } });
      }
      if (employee.smsConsent && employee.phone) {
        queue.push({ organizationId: incident.organizationId, incidentEventId: incident.id, channel: 'SMS', purpose: 'OCCUPANT_ALERT', idempotencyKey: `${incident.id}:occupant:${input.kind}:${employee.id}:sms`, envelope: { destination: employee.phone, message: sms } });
      }
    }
    if (queue.length) await this.dispatcher.enqueueMany(queue, tx);
    return count;
  }

  // ── Pont panneau d'alarme incendie (PAI) — déclenchement sans authentification,
  // sécurisé par le jeton dédié au bâtiment ─────────────────────────────────
  /** Ancien appel (sans type de signal) : alarme générale. */
  async triggerFromAlarmPanel(token: string) {
    return this.receivePanelSignal(token, 'ALARM');
  }

  /**
   * Signal du panneau d'alarme incendie, reçu par le boîtier relié à ses
   * relais (un relais « Alerte », un relais « Alarme générale »).
   *  - ALERT : 1re étape d'un panneau à double étape → pré-alerte « alerte
   *    incendie » (zone d'alerte seulement, pas d'évacuation générale) ;
   *    sur un panneau à une étape, traité comme une alarme.
   *  - ALARM : alarme générale → pré-alerte « alarme incendie », ou passage
   *    immédiat en alarme générale d'une alerte déjà en cours.
   *  - RESET : panneau réinitialisé → noté au journal (la clôture reste humaine).
   *  - TEST  : essai du branchement → aucun incident, seulement la preuve de réception.
   * La pré-alerte laisse 45 s pour annuler une fausse alarme, puis l'escalade
   * est automatique (personne n'a besoin d'agir pour que tout se déclenche).
   */
  async receivePanelSignal(token: string, rawSignal: unknown, rawFloor?: unknown) {
    const signal = PANEL_SIGNALS.has(String(rawSignal ?? '').toUpperCase())
      ? (String(rawSignal).toUpperCase() as PanelSignal)
      : null;
    if (!signal) throw new BadRequestException('Signal inconnu : ALERT, ALARM, RESET, TEST ou HEARTBEAT');
    const floor = typeof rawFloor === 'string' && /^[\p{L}\p{N} ._-]{1,20}$/u.test(rawFloor.trim()) ? rawFloor.trim() : undefined;

    const alarmToken = await this.prisma.buildingAlarmToken.findUnique({ where: { token } });
    if (!alarmToken || !alarmToken.isActive) throw new NotFoundException('Jeton invalide ou désactivé');

    const building = await this.prisma.building.findUnique({ where: { id: alarmToken.buildingId } });
    if (!building) throw new NotFoundException('Bâtiment introuvable');

    // Tout signal prouve que le boîtier est en vie ; le premier signe de vie
    // périodique (HEARTBEAT) met le boîtier sous surveillance.
    const now = new Date();
    await this.prisma.buildingAlarmToken
      .update({
        where: { id: alarmToken.id },
        data: {
          ...(signal === 'HEARTBEAT' ? {} : { lastSignal: signal, lastSignalAt: now }),
          lastHeartbeatAt: now,
          ...(signal === 'HEARTBEAT' && !alarmToken.supervisedSince ? { supervisedSince: now } : {}),
        },
      })
      .catch(() => undefined);

    if (signal !== 'HEARTBEAT') {
      void this.coroEvents?.recordSafely({
        organizationId: building.organizationId,
        buildingId: building.id,
        source: 'ALARM_PANEL',
        type: `panel.${signal.toLowerCase()}`,
        severity: signal === 'ALARM' || signal === 'ALERT' ? 'CRITICAL' : 'INFO',
        floor: floor ?? null,
        payload: { signal },
        dedupeKey: `panel:${alarmToken.id}:${signal}:${now.toISOString()}`,
        occurredAt: now,
      });
    }

    if (signal === 'TEST' || signal === 'HEARTBEAT') {
      return { received: true, signal, building: building.name, incident: null };
    }

    const audit: IncidentAuditContext = {
      actorType: 'SYSTEM',
      actorId: `alarm-panel:${building.id}`,
      reason: `Verified building alarm signal (${signal})`,
    };
    const fireAlarmConfig = await this.prisma.buildingFireAlarmConfig.findUnique({ where: { buildingId: building.id } });
    const twoStage = isTwoStage(fireAlarmConfig);

    // Un incident incendie déjà ouvert : le signal le fait évoluer ou est
    // noté (contact du PAI maintenu, répétitions). Un autre type d'incident
    // en cours (malaise, panne…) n'empêche pas l'incendie d'être déclenché.
    const existing = await this.prisma.incidentEvent.findFirst({
      where: {
        buildingId: building.id,
        isActive: true,
        isExercise: false,
        type: { in: ['FIRE_ALERT', 'FIRE_ALARM'] },
        status: { in: ['PRE_ALERT', 'ACTIVE', 'CONTAINED'] },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (signal === 'RESET') {
      if (existing)
        await this.prisma.incidentLog.create({
          data: {
            incidentEventId: existing.id,
            action: "Panneau d'alarme réinitialisé (retour au calme)",
            details: "Le signal du panneau est retombé. La fin de l'incident reste à confirmer par le responsable.",
            isAutomatic: true,
          },
        });
      return { received: true, signal, incidentId: existing?.id ?? null };
    }

    if (existing) {
      const inAlertStage = existing.alarmStage === 'ALERT';
      if (signal === 'ALARM' && inAlertStage) {
        // Alerte → alarme générale : confirmée sans attendre, puis évacuation complète.
        if (existing.status === 'PRE_ALERT') await this.resolvePreAlert(existing.id, 'CONFIRMED', audit);
        await this.prisma.incidentLog.create({
          data: { incidentEventId: existing.id, action: "Alarme générale reçue du panneau d'alarme", isAutomatic: true },
        });
        const escalated = await this.escalateToGeneralAlarm(
          existing.id,
          building.organizationId,
          "Panneau d'alarme incendie (automatique)",
          audit,
        );
        return { received: true, signal, escalated: true, incidentId: escalated.id, status: escalated.status };
      }
      await this.prisma.incidentLog.create({
        data: {
          incidentEventId: existing.id,
          action: `Nouveau signal « ${signal === 'ALERT' ? 'alerte' : 'alarme'} » reçu du panneau d'alarme (incident déjà en cours)`,
          isAutomatic: true,
        },
      });
      return { received: true, signal, deduplicated: true, incidentId: existing.id, status: existing.status };
    }

    const asAlert = signal === 'ALERT' && twoStage;
    const result = await this.triggerIncident(
      {
        buildingId: building.id,
        type: asAlert ? 'FIRE_ALERT' : 'FIRE_ALARM',
        triggeredBy: "Panneau d'alarme incendie (automatique)",
        isExercise: false,
        ...(floor ? { originFloor: floor } : {}),
      },
      building.organizationId,
      { status: 'PRE_ALERT', deferNotifications: true },
      audit,
    );
    if (signal === 'ALERT' && !twoStage)
      await this.prisma.incidentLog.create({
        data: {
          incidentEventId: result.incident.id,
          action: "Signal d'alerte reçu : bâtiment configuré à une seule étape, traité comme une alarme",
          isAutomatic: true,
        },
      });

    this.scheduleAutoEscalation(result.incident.id);
    return { received: true, signal, ...result };
  }

  private scheduleAutoEscalation(incidentId: string) {
    setTimeout(() => {
      this.resolvePreAlert(incidentId, 'AUTO_ESCALATED', { actorType: 'SYSTEM', actorId: 'incident-auto-escalation', reason: 'Pre-alert confirmation window expired' }).catch(err =>
        console.error('[IncidentService] Erreur escalade automatique de pré-alerte:', err),
      );
    }, ALARM_ESCALATION_WINDOW_MS);
  }

  // ── Résolution d'une pré-alerte — confirmation, annulation ou expiration ──
  // Le updateMany conditionné sur status:'PRE_ALERT' agit comme verrou
  // atomique : si confirmation, annulation et minuterie se chevauchent, seul
  // le premier appel obtient claimed:true — les autres sont des no-op.
  private async resolvePreAlert(incidentId: string, outcome: 'CONFIRMED' | 'CANCELLED' | 'AUTO_ESCALATED', audit?: IncidentAuditContext) {
    const resolved = await this.resolvePreAlertInTransaction(incidentId, outcome, audit);
    if (resolved.claimed && outcome !== 'CANCELLED') {
      this.kickIncidentDispatch(incidentId);
      // Une alerte (1re étape) ne vise que la zone d'alerte : pas d'évacuation générale.
      if ((resolved as any).incident && (resolved as any).incident.alarmStage !== 'ALERT')
        await this.openEvacuationForIncident((resolved as any).incident);
    }
    return resolved;
  }

  private async resolvePreAlertInTransaction(incidentId: string, outcome: 'CONFIRMED' | 'CANCELLED' | 'AUTO_ESCALATED', audit?: IncidentAuditContext) {
    return this.prisma.$transaction(async (tx) => {
    const claimed = await tx.incidentEvent.updateMany({
      where: { id: incidentId, status: 'PRE_ALERT' },
      data: outcome === 'CANCELLED'
        ? { status: 'CANCELLED', isActive: false, resolvedAt: new Date(), publicAccessRevokedAt: new Date(), lockVersion: { increment: 1 } }
        : { status: 'ACTIVE' },
    });
    if (claimed.count === 0) return { claimed: false };

    const incident = await tx.incidentEvent.findUnique({ where: { id: incidentId } });
    if (!incident) return { claimed: false };

    if (outcome !== 'CANCELLED') {
      const building = await tx.building.findUnique({ where: { id: incident.buildingId } });
      if (building) {
        const mobilizableTeam = (incident.teamSnapshot as any[]) || [];
        const coordSteps      = (incident.procedureSnapshot as any[]) || [];
        const presentIds = new Set(
          ((incident.occupantsSnapshot as any[]) || [])
            .filter((r: any) => r.type === 'EMPLOYE')
            .map((r: any) => r.employeeId),
        );
        const opsCovered = this.opsEngine ? await this.opsEngine.coveredRolesForIncident(tx, incident.id) : new Set<string>();
        await this.dispatchIncidentNotifications(
          incident, building, mobilizableTeam, coordSteps,
          incident.assemblyPoint, incident.isExercise, incident.type, presentIds, tx, opsCovered,
        );
        await this.opsEngine?.startPendingRun(tx, incident.id);
      }
    } else {
      await this.opsEngine?.cancelForIncident(tx, incident.id, 'PRE_ALERT_CANCELLED');
    }

    const logAction =
      outcome === 'AUTO_ESCALATED' ? "Pré-alerte — délai écoulé, escalade automatique, notifications envoyées"
      : outcome === 'CONFIRMED'    ? 'Pré-alerte confirmée — notifications envoyées'
      :                              'Pré-alerte annulée — aucune notification envoyée';

    await tx.incidentLog.create({
      data: { incidentEventId: incident.id, action: logAction, isAutomatic: outcome !== 'CONFIRMED' },
    });

    if (audit) await this.appendCriticalAudit(tx, {
      organizationId: incident.organizationId, buildingId: incident.buildingId, incidentEventId: incident.id,
      operation: outcome === 'CANCELLED' ? 'INCIDENT_PRE_ALERT_CANCELLED' : outcome === 'CONFIRMED' ? 'INCIDENT_PRE_ALERT_CONFIRMED' : 'INCIDENT_PRE_ALERT_AUTO_ESCALATED',
      ...audit, previousState: { status: 'PRE_ALERT' }, resultingState: { status: incident.status, isActive: incident.isActive },
    });

    return { claimed: true, incident };
    });
  }

  async confirmPreAlert(incidentId: string, organizationId: string, confirmedBy: string, audit?: IncidentAuditContext) {
    const incident = await this.prisma.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
    if (!incident) throw new NotFoundException('Incident introuvable');

    const result = await this.resolvePreAlert(incidentId, 'CONFIRMED', audit);
    if (!result.claimed) throw new NotFoundException('Cette pré-alerte a déjà été traitée');

    await this.prisma.incidentLog.create({
      data: { incidentEventId: incidentId, action: `Confirmé par ${confirmedBy}`, isAutomatic: false },
    });
    return { confirmed: true };
  }

  async cancelPreAlert(incidentId: string, organizationId: string, cancelledBy: string, audit?: IncidentAuditContext) {
    const incident = await this.prisma.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
    if (!incident) throw new NotFoundException('Incident introuvable');

    const result = await this.resolvePreAlert(incidentId, 'CANCELLED', audit);
    if (!result.claimed) throw new NotFoundException('Cette pré-alerte a déjà été traitée');

    await this.prisma.incidentLog.create({
      data: { incidentEventId: incidentId, action: `Annulé par ${cancelledBy}`, isAutomatic: false },
    });
    return { cancelled: true };
  }

  // ── Incidents actifs ──────────────────────────────────────────────────────
  async getActiveIncidents(buildingId: string, organizationId: string) {
    const building = await this.prisma.building.findFirst({ where: { id: buildingId, organizationId } });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    const incidents = await this.prisma.incidentEvent.findMany({
      where: { buildingId, isActive: true, status: { in: ['PRE_ALERT', 'ACTIVE', 'CONTAINED'] }, organizationId },
      orderBy: { triggeredAt: 'desc' },
      include: { tasks: { orderBy: { stepOrder: 'asc' }, include: { employee: { select: { id: true, firstName: true, lastName: true } } } }, logs: { orderBy: { timestamp: 'asc' } } },
    });
    const names = await this.actorNames(incidents.flatMap((incident) => incident.logs), organizationId);
    return incidents.map((incident) => ({
      ...incident,
      tasks: incident.tasks.map(withoutTaskSecret),
      logs: incident.logs.map((log) => ({ ...log, actor: names.get(log.actor ?? '') ?? log.actor })),
    }));
  }

  /**
   * Les entrées manuelles du journal gardent l'identité technique
   * « TYPE:id » (traçabilité) ; l'affichage reçoit le nom de la personne.
   */
  private async actorNames(logs: Array<{ actor: string | null }>, organizationId: string) {
    const ids = { USER: new Set<string>(), CLIENT_USER: new Set<string>() };
    for (const log of logs ?? []) {
      const match = /^(USER|CLIENT_USER):(.+)$/.exec(log.actor ?? '');
      if (match) ids[match[1] as 'USER' | 'CLIENT_USER'].add(match[2]);
    }
    const names = new Map<string, string>();
    if (ids.USER.size) {
      const users = await this.prisma.user.findMany({ where: { id: { in: [...ids.USER] }, organizationId }, select: { id: true, firstName: true, lastName: true } });
      for (const user of users) names.set(`USER:${user.id}`, `${user.firstName} ${user.lastName}`.trim());
    }
    if (ids.CLIENT_USER.size) {
      const users = await this.prisma.clientUser.findMany({ where: { id: { in: [...ids.CLIENT_USER] }, organizationId }, select: { id: true, firstName: true, lastName: true } });
      for (const user of users) names.set(`CLIENT_USER:${user.id}`, `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim());
    }
    return names;
  }

  async getActiveIncident(buildingId: string, organizationId: string) {
    const incidents = await this.getActiveIncidents(buildingId, organizationId);
    return incidents[0] || null;
  }

  async configureTaskEscalation(
    taskId: string,
    input: { severity: IncidentTaskSeverityName; alternateEmployeeIds?: string[]; acknowledgmentSubjectType: 'USER' | 'CLIENT_USER'; acknowledgmentSubjectId: string; lockVersion: number; reason: string },
    organizationId: string,
    audit: IncidentAuditContext,
  ) {
    if (!input.reason?.trim()) throw new ConflictException('Une justification est obligatoire.');
    if (!Object.prototype.hasOwnProperty.call(TASK_ACK_DEADLINE_MS, input.severity)) throw new ConflictException('Severite invalide.');
    const requestedAlternateIds = input.alternateEmployeeIds || [];
    const alternateEmployeeIds = [...new Set(requestedAlternateIds)];
    if (alternateEmployeeIds.length !== requestedAlternateIds.length) throw new ConflictException('Chaque niveau de suppleance doit designer une identite distincte.');
    if (alternateEmployeeIds.length > 2) throw new ConflictException('Deux niveaux de suppleance maximum sont autorises.');
    if (!input.acknowledgmentSubjectType || !input.acknowledgmentSubjectId) throw new ConflictException("L'identite d'accuse explicite est obligatoire.");

    const task = await this.prisma.incidentTask.findFirst({
      where: { id: taskId, incidentEvent: { organizationId, isActive: true, status: { in: ['PRE_ALERT', 'ACTIVE', 'CONTAINED'] } } },
      include: { incidentEvent: { select: { buildingId: true } } },
    });
    if (!task || ['COMPLETED', 'CANCELLED'].includes(task.status)) throw new NotFoundException('Tache active introuvable.');
    if (task.employeeId && alternateEmployeeIds.includes(task.employeeId)) throw new ConflictException("L'intervenant principal ne peut pas etre son propre suppleant.");
    if (alternateEmployeeIds.length) {
      const eligible = await this.prisma.buildingEmployee.count({ where: { id: { in: alternateEmployeeIds }, buildingId: task.incidentEvent.buildingId, organizationId, isActive: true } });
      if (eligible !== alternateEmployeeIds.length) throw new NotFoundException('Un suppleant actif est introuvable dans le batiment cible.');
    }
    const identity = input.acknowledgmentSubjectType === 'USER'
      ? await this.prisma.user.findFirst({ where: { id: input.acknowledgmentSubjectId, organizationId, isActive: true }, select: { id: true } })
      : await this.prisma.clientUser.findFirst({ where: { id: input.acknowledgmentSubjectId, organizationId, isActive: true }, select: { id: true } });
    if (!identity) throw new NotFoundException("Identite active d'accuse introuvable dans l'organisation.");

    const now = new Date();
    const policy = taskAckPolicy(input.severity, now);
    const ackDeadlineAt = new Date(now.getTime() + policy.acknowledgmentWindowMs);
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.incidentTask.updateMany({
        where: { id: taskId, lockVersion: input.lockVersion, status: 'PENDING' },
        data: {
          severity: input.severity,
          ackDeadlineAt,
          ackPolicySnapshot: policy as any,
          alternateEmployeeIds,
          acknowledgmentSubjectType: input.acknowledgmentSubjectType,
          acknowledgmentSubjectId: input.acknowledgmentSubjectId,
          escalationStatus: 'PENDING',
          escalationLevel: 0,
          nextEscalationAt: ackDeadlineAt,
          operatorQueuedAt: null,
          escalationCancelledAt: null,
          escalationCancellationReason: null,
          lockVersion: { increment: 1 },
        },
      });
      if (claimed.count !== 1) throw new ConflictException('La tache a ete modifiee ou ne peut plus etre configuree.');
      const updated = await tx.incidentTask.findUniqueOrThrow({ where: { id: taskId } });
      await this.appendCriticalAudit(tx, {
        organizationId, buildingId: task.incidentEvent.buildingId, incidentEventId: task.incidentEventId,
        operation: 'TASK_ESCALATION_POLICY_CONFIGURED', ...audit, reason: input.reason.trim(),
        previousState: { severity: task.severity, alternateEmployeeIds: task.alternateEmployeeIds, lockVersion: task.lockVersion },
        resultingState: { severity: updated.severity, ackDeadlineAt: updated.ackDeadlineAt, alternateEmployeeIds: updated.alternateEmployeeIds, acknowledgmentSubjectType: updated.acknowledgmentSubjectType, acknowledgmentSubjectId: updated.acknowledgmentSubjectId, lockVersion: updated.lockVersion },
      });
      return withoutTaskSecret(updated);
    });
  }

  @Cron('*/15 * * * * *')
  async dispatchDueTaskEscalations() {
    return PlatformMonitor.track('incident.task-escalations', () =>
      this.dispatchDueTaskEscalationsRun(),
    );
  }

  async dispatchDueTaskEscalationsRun() {
    const due = await this.prisma.incidentTask.findMany({
      where: { status: 'PENDING', escalationStatus: { in: ['PENDING', 'LEVEL_1', 'LEVEL_2'] }, nextEscalationAt: { lte: new Date() }, incidentEvent: { isActive: true, status: { in: ['PRE_ALERT', 'ACTIVE', 'CONTAINED'] } } },
      select: { id: true }, orderBy: { nextEscalationAt: 'asc' }, take: 25,
    });
    for (const task of due) await this.processTaskEscalation(task.id);
    return { processed: due.length };
  }

  async processTaskEscalation(taskId: string, now = new Date()) {
    const task = await this.prisma.incidentTask.findUnique({
      where: { id: taskId },
      include: { incidentEvent: { select: { organizationId: true, buildingId: true, status: true, isActive: true } } },
    });
    if (!task || task.status !== 'PENDING' || !task.nextEscalationAt || task.nextEscalationAt > now || !task.incidentEvent.isActive || !['PRE_ALERT', 'ACTIVE', 'CONTAINED'].includes(task.incidentEvent.status)) return { claimed: false };
    // CORO Ops : un membre sans réponse cède l'étape au membre présent suivant
    // (avec son propre lien), sinon à la console — jamais un avis sans lien.
    if (task.opsRunStepId && task.employeeId && this.opsEngine) {
      const handed = await this.opsEngine.handOverTask(task.id, 'NO_ANSWER');
      if (handed.ok) this.kickIncidentDispatch(task.incidentEventId);
      return { claimed: handed.ok, level: 1, status: handed.ok ? handed.outcome : 'UNCHANGED', alternateNotified: handed.ok && handed.outcome === 'MEMBER' };
    }
    const nextLevel = Math.min(3, task.escalationLevel + 1);
    const nextStatus = nextLevel === 1 ? 'LEVEL_1' : nextLevel === 2 ? 'LEVEL_2' : 'OPERATOR_QUEUE';
    const policy = (task.ackPolicySnapshot || {}) as any;
    const windowMs = Number(policy.alternateWindowMs) > 0 ? Number(policy.alternateWindowMs) : TASK_ACK_DEADLINE_MS[task.severity];
    const alternateId = nextLevel <= 2 ? task.alternateEmployeeIds[nextLevel - 1] : undefined;
    const alternate = alternateId ? await this.prisma.buildingEmployee.findFirst({ where: { id: alternateId, buildingId: task.incidentEvent.buildingId, organizationId: task.incidentEvent.organizationId, isActive: true }, select: { id: true, email: true, phone: true, smsConsent: true, firstName: true, lastName: true } }) : null;

    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.incidentTask.updateMany({
        where: { id: task.id, lockVersion: task.lockVersion, status: 'PENDING', escalationStatus: task.escalationStatus, nextEscalationAt: { lte: now } },
        data: {
          escalationStatus: nextStatus as any,
          escalationLevel: nextLevel,
          missedAcknowledgmentAt: task.missedAcknowledgmentAt ?? now,
          nextEscalationAt: nextLevel < 3 ? new Date(now.getTime() + windowMs) : null,
          operatorQueuedAt: nextLevel === 3 ? now : task.operatorQueuedAt,
          lockVersion: { increment: 1 },
        },
      });
      if (claimed.count !== 1) return { claimed: false };
      if (nextLevel === 3 && this.dispatcher && Array.isArray(policy.escalation) && policy.escalation.includes('BUILDING_MANAGER')) {
        const building = await tx.building.findUnique({ where: { id: task.incidentEvent.buildingId }, select: { name: true, responsableEmail: true } });
        if (building?.responsableEmail) {
          await this.dispatcher.enqueue({ organizationId: task.incidentEvent.organizationId, incidentEventId: task.incidentEventId, channel: 'EMAIL', purpose: 'TASK_ACK_ESCALATION_MANAGER', idempotencyKey: `${task.incidentEventId}:task:${task.id}:cycle:${task.escalationCycle}:manager`, envelope: { destination: building.responsableEmail, subject: `CORO - Étape sans réponse · ${building.name}`, html: `<p>Aucun accusé de réception pour l’étape « ${escapeIncidentNotificationHtml(task.title)} ». Elle est placée dans la file de l’opérateur du poste.</p>` } }, tx);
        }
      }
      if (alternate && this.dispatcher) {
        const purpose = `TASK_ACK_ESCALATION_LEVEL_${nextLevel}`;
        const baseKey = `${task.incidentEventId}:task:${task.id}:cycle:${task.escalationCycle}:level:${nextLevel}`;
        const message = `CORO Incident - Accuse requis pour la tache: ${task.title}`;
        if (alternate.email) await this.dispatcher.enqueue({ organizationId: task.incidentEvent.organizationId, incidentEventId: task.incidentEventId, channel: 'EMAIL', purpose, idempotencyKey: `${baseKey}:email`, envelope: { destination: alternate.email, subject: 'CORO - Escalade de tache incident', html: `<p>${escapeIncidentNotificationHtml(message)}</p>` } }, tx);
        if (alternate.smsConsent && alternate.phone) await this.dispatcher.enqueue({ organizationId: task.incidentEvent.organizationId, incidentEventId: task.incidentEventId, channel: 'SMS', purpose, idempotencyKey: `${baseKey}:sms`, envelope: { destination: alternate.phone, message } }, tx);
      }
      const updated = await tx.incidentTask.findUniqueOrThrow({ where: { id: task.id } });
      await tx.incidentLog.create({ data: { incidentEventId: task.incidentEventId, action: nextLevel === 3 ? 'Tache placee dans la file operateur' : `Escalade tache niveau ${nextLevel}`, details: alternate ? `Suppleant explicite ${alternate.id}` : 'Aucun suppleant explicite eligible', isAutomatic: true } });
      await this.appendCriticalAudit(tx, {
        organizationId: task.incidentEvent.organizationId, buildingId: task.incidentEvent.buildingId, incidentEventId: task.incidentEventId,
        operation: nextLevel === 3 ? 'TASK_ESCALATED_TO_OPERATOR_QUEUE' : 'TASK_ACKNOWLEDGMENT_ESCALATED', actorType: 'SYSTEM', actorId: 'incident-task-escalation-dispatcher', reason: 'Acknowledgment deadline missed',
        previousState: { escalationStatus: task.escalationStatus, escalationLevel: task.escalationLevel, nextEscalationAt: task.nextEscalationAt, lockVersion: task.lockVersion },
        resultingState: { escalationStatus: updated.escalationStatus, escalationLevel: updated.escalationLevel, missedAcknowledgmentAt: updated.missedAcknowledgmentAt, nextEscalationAt: updated.nextEscalationAt, operatorQueuedAt: updated.operatorQueuedAt, alternateEmployeeId: alternate?.id ?? null, lockVersion: updated.lockVersion },
      });
      return { claimed: true, level: nextLevel, status: nextStatus, alternateNotified: !!alternate };
    });
  }

  async getOperatorEscalationQueue(organizationId: string) {
    const tasks = await this.prisma.incidentTask.findMany({
      where: { escalationStatus: 'OPERATOR_QUEUE', status: 'PENDING', incidentEvent: { organizationId, isActive: true } },
      include: { incidentEvent: { select: { id: true, buildingId: true, type: true, status: true, triggeredAt: true } }, employee: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: [{ operatorQueuedAt: 'asc' }, { createdAt: 'asc' }],
    });
    return tasks.map(withoutTaskSecret);
  }

  // Version sans organizationId — pour la borne kiosque (aucune authentification).
  // Ne retourne que le strict nécessaire pour afficher le QR ou l'écran de
  // pré-alerte, rien de sensible. Inclut PRE_ALERT pour que la borne puisse
  // proposer confirmer/annuler pendant la fenêtre de confirmation.
  async getActiveIncidentPublic(buildingId: string) {
    const incident = await this.prisma.incidentEvent.findFirst({
      where: { buildingId, isActive: true, status: { in: ['PRE_ALERT', 'ACTIVE', 'CONTAINED'] } },
      orderBy: { triggeredAt: 'desc' },
      select: {
        id: true, publicAccessToken: true, type: true, status: true, isActive: true,
        triggeredAt: true, publicAccessExpiresAt: true, publicAccessRevokedAt: true,
      },
    });
    if (!incident) return null;
    // La borne n'affiche jamais un QR révoqué ou expiré.
    return {
      id: incident.id,
      type: incident.type,
      status: incident.status,
      publicAccessToken: isInterventionAccessUsable(incident) ? incident.publicAccessToken : null,
    };
  }

  // ── Étapes coordonnateur ──────────────────────────────────────────────────
  async completeStep(taskId: string, organizationId: string, audit?: IncidentAuditContext) {
    const task = await this.prisma.incidentTask.findFirst({ where: { id: taskId, incidentEvent: { organizationId } }, include: { incidentEvent: { select: { buildingId: true } } } });
    if (!task) throw new NotFoundException('Étape introuvable');
    if (!['ACKNOWLEDGED', 'IN_PROGRESS'].includes(task.status)) throw new ConflictException('La tache doit etre accusee avant execution.');
    return this.prisma.$transaction(async (tx) => {
    const completedAt = new Date();
    const claimed = await tx.incidentTask.updateMany({ where: { id: taskId, lockVersion: task.lockVersion, status: { in: ['ACKNOWLEDGED', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt, escalationStatus: 'CANCELLED', nextEscalationAt: null, escalationCancelledAt: completedAt, escalationCancellationReason: 'TASK_COMPLETED', lockVersion: { increment: 1 } } });
    if (claimed.count !== 1) throw new ConflictException('La tache a ete modifiee.');
    const updated = await tx.incidentTask.findUniqueOrThrow({ where: { id: taskId } });
    await tx.incidentLog.create({ data: { incidentEventId: task.incidentEventId, action: 'Étape complétée', details: task.stepText?.substring(0, 120) || task.title, isAutomatic: false } });
    if (audit) await this.appendCriticalAudit(tx, { organizationId, buildingId: task.incidentEvent.buildingId, incidentEventId: task.incidentEventId, operation: 'TASK_COMPLETED', ...audit, previousState: { id: task.id, status: task.status, lockVersion: task.lockVersion }, resultingState: { id: updated.id, status: updated.status, lockVersion: updated.lockVersion } });
    return updated;
    }).then(async (updated) => {
      // CORO Ops : l'étape est faite, la suite du protocole démarre et ses avis partent.
      if (updated.opsRunStepId && this.opsEngine) {
        try {
          const result = await this.opsEngine.onTaskCompleted(taskId);
          if (result.advanced) this.kickIncidentDispatch(task.incidentEventId);
        } catch (error) {
          console.error('[IncidentService] Protocole Ops : suite non démarrée', error);
        }
      }
      return withoutTaskSecret(updated);
    });
  }

  /**
   * Confirmation à la console, en un geste : le membre a confirmé par radio
   * ou de vive voix (ou la console a fait l'étape). Le journal garde qui a
   * confirmé ; la suite du protocole démarre.
   */
  async confirmTaskOnBehalf(taskId: string, organizationId: string, audit: IncidentAuditContext) {
    const task = await this.prisma.incidentTask.findFirst({ where: { id: taskId, incidentEvent: { organizationId } }, include: { incidentEvent: { select: { buildingId: true, isActive: true } }, employee: { select: { firstName: true, lastName: true } } } });
    if (!task) throw new NotFoundException('Étape introuvable');
    if (task.status === 'COMPLETED') return withoutTaskSecret(task);
    if (!['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(task.status)) throw new ConflictException('Cette étape ne peut plus être confirmée.');
    if (!task.incidentEvent.isActive) throw new ConflictException('L’incident est terminé.');
    const account = audit.actorType === 'CLIENT_USER'
      ? await this.prisma.clientUser.findFirst({ where: { id: audit.actorId, organizationId }, select: { firstName: true, lastName: true } })
      : audit.actorType === 'USER'
        ? await this.prisma.user.findFirst({ where: { id: audit.actorId, organizationId }, select: { firstName: true, lastName: true } })
        : null;
    const label = (account ? `${account.firstName} ${account.lastName}`.trim() : 'Console du poste').slice(0, 120);
    const member = task.employee ? `${task.employee.firstName} ${task.employee.lastName}`.trim() : null;
    const updated = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.incidentTask.updateMany({
        where: { id: taskId, lockVersion: task.lockVersion, status: { in: ['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'] } },
        data: { status: 'COMPLETED', acknowledgedAt: task.acknowledgedAt ?? now, completedAt: now, escalationStatus: 'CANCELLED', nextEscalationAt: null, escalationCancelledAt: now, escalationCancellationReason: 'TASK_COMPLETED', lockVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) throw new ConflictException('La tache a ete modifiee.');
      const row = await tx.incidentTask.findUniqueOrThrow({ where: { id: taskId } });
      await tx.incidentLog.create({
        data: {
          incidentEventId: task.incidentEventId,
          action: task.viaRadio ? 'Étape confirmée par radio' : member ? 'Étape confirmée à la console pour le membre' : 'Étape confirmée à la console',
          details: `${task.title}${member ? ` — ${member}` : ''}`.slice(0, 240),
          actor: label,
          isAutomatic: false,
        },
      });
      await this.appendCriticalAudit(tx, { organizationId, buildingId: task.incidentEvent.buildingId, incidentEventId: task.incidentEventId, operation: 'TASK_COMPLETED', ...audit, previousState: { id: task.id, status: task.status, lockVersion: task.lockVersion }, resultingState: { id: row.id, status: row.status, lockVersion: row.lockVersion, confirmedOnBehalf: true, viaRadio: task.viaRadio } });
      return row;
    });
    if (updated.opsRunStepId && this.opsEngine) {
      try {
        const result = await this.opsEngine.onTaskCompleted(taskId, { type: audit.actorType === 'USER' ? 'USER' : 'CLIENT_USER', id: audit.actorId, label: task.viaRadio && member ? `${member} (radio, confirmé par ${label})` : label });
        if (result.advanced) this.kickIncidentDispatch(task.incidentEventId);
      } catch (error) {
        console.error('[IncidentService] Protocole Ops : suite non démarrée', error);
      }
    }
    return withoutTaskSecret(updated);
  }

  async uncompleteStep(taskId: string, organizationId: string, audit?: IncidentAuditContext, reopenReason?: string | null) {
    const task = await this.prisma.incidentTask.findFirst({ where: { id: taskId, incidentEvent: { organizationId } }, include: { incidentEvent: { select: { buildingId: true } } } });
    if (!task) throw new NotFoundException('Étape introuvable');
    // CORO Ops : une étape faite ne se décoche pas par erreur. Un superviseur
    // la rouvre avec un motif ; les suites non commencées repassent en attente.
    if (task.opsRunStepId && this.opsEngine) {
      const reason = String(reopenReason ?? '').replace(/\s+/g, ' ').trim();
      if (reason.length < 3) throw new BadRequestException('Indiquez le motif de la réouverture.');
      const account = audit?.actorType === 'CLIENT_USER'
        ? await this.prisma.clientUser.findFirst({ where: { id: audit.actorId, organizationId }, select: { firstName: true, lastName: true } })
        : audit?.actorType === 'USER'
          ? await this.prisma.user.findFirst({ where: { id: audit.actorId, organizationId }, select: { firstName: true, lastName: true } })
          : null;
      const label = account ? `${account.firstName} ${account.lastName}`.trim() : 'Superviseur';
      const result = await this.opsEngine.reopenStep(taskId, reason.slice(0, 300), label);
      if (!result.ok) throw new ConflictException(result.message);
      if (audit) await this.appendCriticalAudit(this.prisma as any, { organizationId, buildingId: task.incidentEvent.buildingId, incidentEventId: task.incidentEventId, operation: 'TASK_REOPENED', ...audit, reason: reason.slice(0, 300), previousState: { id: task.id, status: task.status, lockVersion: task.lockVersion }, resultingState: { id: task.id, status: 'PENDING', reopenedSteps: result.reset } });
      this.kickIncidentDispatch(task.incidentEventId);
      const updated = await this.prisma.incidentTask.findUniqueOrThrow({ where: { id: taskId } });
      return withoutTaskSecret(updated);
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.incidentTask.update({ where: { id: taskId }, data: { status: 'PENDING', completedAt: null, acknowledgedAt: null, lockVersion: { increment: 1 } } });
      if (audit) await this.appendCriticalAudit(tx, { organizationId, buildingId: task.incidentEvent.buildingId, incidentEventId: task.incidentEventId, operation: 'TASK_REOPENED', ...audit, previousState: { id: task.id, status: task.status, lockVersion: task.lockVersion }, resultingState: { id: updated.id, status: updated.status, lockVersion: updated.lockVersion } });
      return withoutTaskSecret(updated);
    });
  }

  async acknowledgeTask(taskId: string, organizationId: string, audit?: IncidentAuditContext) {
    const task = await this.prisma.incidentTask.findFirst({ where: { id: taskId, incidentEvent: { organizationId } }, include: { incidentEvent: { select: { buildingId: true } } } });
    if (!task) throw new NotFoundException('Tache introuvable');
    if (task.acknowledgmentSubjectType && (audit?.actorType !== task.acknowledgmentSubjectType || audit.actorId !== task.acknowledgmentSubjectId)) {
      throw new NotFoundException("Cette identite n'est pas l'intervenant designe pour cet accuse.");
    }
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
    const claimed = await tx.incidentTask.updateMany({ where: { id: taskId, lockVersion: task.lockVersion, status: 'PENDING' }, data: { status: 'ACKNOWLEDGED', acknowledgedAt: now, escalationStatus: 'ACKNOWLEDGED', nextEscalationAt: null, escalationCancelledAt: now, escalationCancellationReason: 'TASK_ACKNOWLEDGED', lockVersion: { increment: 1 } } });
    if (claimed.count !== 1) throw new ConflictException('La tache est deja accusee ou a ete modifiee.');
    await tx.incidentLog.create({ data: { incidentEventId: task.incidentEventId, action: 'Tache accusee', details: task.title, isAutomatic: false } });
    const updated = await tx.incidentTask.findUniqueOrThrow({ where: { id: taskId } });
    if (audit) await this.appendCriticalAudit(tx, { organizationId, buildingId: task.incidentEvent.buildingId, incidentEventId: task.incidentEventId, operation: task.missedAcknowledgmentAt ? 'TASK_ACKNOWLEDGED_LATE' : 'TASK_ACKNOWLEDGED', ...audit, previousState: { id: task.id, status: task.status, escalationStatus: task.escalationStatus, missedAcknowledgmentAt: task.missedAcknowledgmentAt, lockVersion: task.lockVersion }, resultingState: { id: updated.id, status: updated.status, escalationStatus: updated.escalationStatus, acknowledgedAt: updated.acknowledgedAt, late: !!task.missedAcknowledgmentAt, lockVersion: updated.lockVersion } });
    return withoutTaskSecret(updated);
    });
  }
  async completeTask(taskId: string, organizationId: string, audit?: IncidentAuditContext) { return this.completeStep(taskId, organizationId, audit); }

  async reassignTask(taskId: string, employeeId: string, expectedLockVersion: number, organizationId: string, actorId: string, audit?: IncidentAuditContext) {
    const task = await this.prisma.incidentTask.findFirst({ where: { id: taskId, incidentEvent: { organizationId } }, include: { incidentEvent: { select: { buildingId: true } } } });
    if (!task) throw new NotFoundException('Tache introuvable');
    const employee = await this.prisma.buildingEmployee.findFirst({ where: { id: employeeId, buildingId: task.incidentEvent.buildingId, organizationId, isActive: true }, select: { id: true } });
    if (!employee) throw new NotFoundException('Intervenant introuvable');
    const policy = (task.ackPolicySnapshot || taskAckPolicy(task.severity, new Date())) as any;
    const reassignedAt = new Date();
    const ackDeadlineAt = new Date(reassignedAt.getTime() + (Number(policy.acknowledgmentWindowMs) || TASK_ACK_DEADLINE_MS[task.severity]));
    return this.prisma.$transaction(async (tx) => {
    const claimed = await tx.incidentTask.updateMany({ where: { id: taskId, lockVersion: expectedLockVersion, status: { notIn: ['COMPLETED', 'CANCELLED'] } }, data: { employeeId, reassignedAt, reassignedByType: audit?.actorType ?? 'CLIENT_USER', reassignedById: actorId, status: 'PENDING', acknowledgedAt: null, ackDeadlineAt, nextEscalationAt: ackDeadlineAt, escalationStatus: 'PENDING', escalationLevel: 0, escalationCycle: { increment: 1 }, operatorQueuedAt: null, escalationCancelledAt: reassignedAt, escalationCancellationReason: 'TASK_REASSIGNED', lockVersion: { increment: 1 } } });
    if (claimed.count !== 1) throw new ConflictException('La tache a ete modifiee ou est fermee.');
    await tx.incidentLog.create({ data: { incidentEventId: task.incidentEventId, action: 'Tache reassignee', details: `Tache ${task.id}`, actor: actorId, isAutomatic: false } });
    const updated = await tx.incidentTask.findUniqueOrThrow({ where: { id: taskId } });
    if (audit) await this.appendCriticalAudit(tx, { organizationId, buildingId: task.incidentEvent.buildingId, incidentEventId: task.incidentEventId, operation: 'TASK_REASSIGNED', ...audit, previousState: { id: task.id, employeeId: task.employeeId, lockVersion: task.lockVersion }, resultingState: { id: updated.id, employeeId: updated.employeeId, lockVersion: updated.lockVersion } });
    return withoutTaskSecret(updated);
    });
  }

  async activatePca(input: { buildingId: string; projectId: string; incidentEventId?: string; reason: string }, organizationId: string, actorId: string, actorType: 'USER' | 'CLIENT_USER' = 'CLIENT_USER', audit?: IncidentAuditContext) {
    if (!input.reason?.trim()) throw new ConflictException('Une justification est obligatoire.');
    const project = await this.prisma.project.findFirst({ where: { id: input.projectId, buildingId: input.buildingId, organizationId, documentType: 'PCA', status: { in: ['VALIDATED', 'EXPORTED'] } }, select: { id: true } });
    if (!project) throw new NotFoundException('PCA introuvable pour ce batiment.');
    if (input.incidentEventId) {
      const incident = await this.prisma.incidentEvent.findFirst({ where: { id: input.incidentEventId, buildingId: input.buildingId, organizationId, isActive: true }, select: { id: true } });
      if (!incident) throw new NotFoundException('Incident actif introuvable.');
    }
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.pcaActivation.findFirst({ where: { organizationId, buildingId: input.buildingId, status: 'ACTIVE' }, select: { id: true } });
      if (existing) throw new ConflictException('Un PCA est deja actif pour ce batiment.');
      const activation = await tx.pcaActivation.create({ data: { organizationId, buildingId: input.buildingId, projectId: input.projectId, incidentEventId: input.incidentEventId, activatedByType: actorType, activatedById: actorId, activationReason: input.reason.trim() } });
      if (input.incidentEventId) {
        await tx.incidentLog.create({ data: { incidentEventId: input.incidentEventId, action: 'PCA active', details: input.reason.trim(), actor: actorId, isAutomatic: false } });
        await this.appendCriticalAudit(tx, { organizationId, buildingId: input.buildingId, incidentEventId: input.incidentEventId, operation: 'PCA_ACTIVATED', actorType, actorId, assignmentId: audit?.assignmentId, permission: 'PCA_ACTIVATE', reason: input.reason.trim(), requestId: audit?.requestId, previousState: null, resultingState: activation });
      }
      return activation;
    }).then((activation) => {
      // Événement CORO normalisé : lance les routines branchées sur l'activation du PCA (fiche PC001).
      void this.coroEvents?.recordSafely({
        organizationId,
        buildingId: input.buildingId,
        source: 'INCIDENT',
        type: 'pca.activated',
        severity: 'WARNING',
        floor: null,
        incidentEventId: input.incidentEventId ?? null,
        payload: { projectId: input.projectId, activationId: activation.id },
        dedupeKey: `pca:${activation.id}:activated`,
      });
      return activation;
    });
  }

  // ── Fiche d'intervention — accès public temporaire (QR) ──────────────────
  async getInterventionSheetByToken(token: string) {
    const incident = await this.prisma.incidentEvent.findUnique({ where: { publicAccessToken: token } });
    if (!incident || !isInterventionAccessUsable(incident)) {
      throw new NotFoundException('Lien invalide ou expiré — l\'incident n\'est plus actif.');
    }

    const now = new Date();
    const [building, present, evacuation] = await Promise.all([
      this.prisma.building.findUnique({ where: { id: incident.buildingId } }),
      this.prisma.occupancyRecord.count({ where: { buildingId: incident.buildingId, status: 'IN' } }),
      this.prisma.evacuationEvent.findFirst({
        where: { buildingId: incident.buildingId, status: 'ACTIVE' },
        orderBy: { triggeredAt: 'desc' },
        include: { checkins: { include: { occupantRecord: true } } },
      }),
    ]);

    // Preuve : une entrée au journal de l'incident à la première consultation,
    // puis au plus une toutes les 10 minutes (pas d'identité : lien sans compte).
    const shouldLog =
      !incident.publicAccessLastAt ||
      now.getTime() - incident.publicAccessLastAt.getTime() >= INTERVENTION_ACCESS_LOG_INTERVAL_MS;
    await this.prisma.incidentEvent.update({
      where: { id: incident.id },
      data: { publicAccessCount: { increment: 1 }, publicAccessLastAt: now },
    });
    if (shouldLog) {
      await this.prisma.incidentLog.create({
        data: {
          incidentEventId: incident.id,
          action: incident.publicAccessCount === 0
            ? 'Fiche d\'intervention consultée pour la première fois (lien QR)'
            : 'Fiche d\'intervention consultée (lien QR)',
          details: `Consultations : ${incident.publicAccessCount + 1}`,
          isAutomatic: true,
        },
      });
    }

    const accountability = evacuation ? summarizeAccountability(evacuation.checkins) : null;
    const person = (entry: { name: string; floor: string | null; lastKnownLocation: string | null; type: string | null }) => ({
      name: entry.name,
      floor: entry.floor,
      lastKnownLocation: entry.lastKnownLocation,
      type: entry.type,
    });

    return {
      incidentType: incident.type,
      status: incident.status,
      isExercise: incident.isExercise,
      triggeredAt: incident.triggeredAt,
      generatedAt: now,
      validUntil: interventionAccessValidUntil(incident),
      assemblyPoint: incident.assemblyPoint,
      sheet: incident.interventionSheet,
      team: incident.teamSnapshot,
      building: building ? { name: building.name, address: building.address, city: building.city } : null,
      live: {
        presentNow: present,
        evacuation: evacuation && accountability
          ? {
              triggeredAt: evacuation.triggeredAt,
              total: evacuation.checkins.length,
              accounted: accountability.accounted,
              missing: accountability.missing,
              injured: accountability.counts.INJURED,
              // Personnes à rechercher : noms, étage et dernier lieu connu
              // seulement, tant que l'évacuation est active.
              missingPeople: [...accountability.fireBrief.missing, ...accountability.fireBrief.pending].map(person),
              injuredPeople: accountability.fireBrief.injured.map(person),
            }
          : null,
      },
    };
  }

  /** Révoque le lien de la fiche d'intervention (lien partagé par erreur, etc.). */
  async revokeInterventionAccess(incidentId: string, organizationId: string, actorLabel: string) {
    const incident = await this.prisma.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
    if (!incident) throw new NotFoundException('Incident introuvable');
    if (!incident.publicAccessToken || incident.publicAccessRevokedAt) {
      return { revoked: true, alreadyRevoked: true };
    }
    await this.prisma.$transaction([
      this.prisma.incidentEvent.update({ where: { id: incidentId }, data: { publicAccessRevokedAt: new Date() } }),
      this.prisma.incidentLog.create({
        data: { incidentEventId: incidentId, action: 'Lien de la fiche d\'intervention révoqué', actor: actorLabel, isAutomatic: false },
      }),
    ]);
    return { revoked: true, alreadyRevoked: false };
  }

  /** Émet un nouveau lien (l'ancien cesse de fonctionner immédiatement). */
  async regenerateInterventionAccess(incidentId: string, organizationId: string, actorLabel: string) {
    const incident = await this.prisma.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
    if (!incident) throw new NotFoundException('Incident introuvable');
    if (!incident.isActive) throw new BadRequestException('Cet incident n\'est plus actif.');
    const publicAccessToken = randomUUID();
    const publicAccessExpiresAt = new Date(Date.now() + INTERVENTION_ACCESS_TTL_MS);
    await this.prisma.$transaction([
      this.prisma.incidentEvent.update({
        where: { id: incidentId },
        data: { publicAccessToken, publicAccessExpiresAt, publicAccessRevokedAt: null, publicAccessCount: 0, publicAccessLastAt: null },
      }),
      this.prisma.incidentLog.create({
        data: { incidentEventId: incidentId, action: 'Nouveau lien de fiche d\'intervention émis (l\'ancien est désactivé)', actor: actorLabel, isAutomatic: false },
      }),
    ]);
    return { publicAccessToken, validUntil: publicAccessExpiresAt };
  }

  async sendInterventionAccessByEmail(incidentId: string, emails: string[], organizationId: string) {
    const incident = await this.prisma.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
    if (!incident) throw new NotFoundException('Incident introuvable');
    if (!incident.publicAccessToken) throw new NotFoundException('Aucun accès public disponible pour cet incident');
    if (!isInterventionAccessUsable(incident)) throw new NotFoundException('Le lien de cet incident n\'est plus valide — régénérez-le avant de l\'envoyer');

    const validEmails = (emails || []).map(e => (e || '').trim()).filter(Boolean);
    if (validEmails.length === 0) throw new NotFoundException('Aucune adresse courriel fournie');

    const building = await this.prisma.building.findUnique({ where: { id: incident.buildingId } });
    const link = `${PORTAL_URL}/intervention/${incident.publicAccessToken}`;
    const label = INCIDENT_LABELS[incident.type] || 'Incident';

    const html = `
      <div style="font-family:-apple-system,sans-serif;max-width:540px;margin:0 auto;">
        <div style="background:#C0392B;padding:24px;border-radius:8px 8px 0 0;">
          <span style="color:#FFFFFF;font-size:28px;font-weight:900;">CO<span style="color:#FFF">RO</span></span>
        </div>
        <div style="background:#FFFFFF;padding:32px;border:1px solid #E9ECEF;border-radius:0 0 8px 8px;">
          <p style="font-size:18px;font-weight:800;color:#C0392B;margin:0 0 8px;">🚨 ${label}</p>
          <p style="font-size:14px;color:#6C757D;margin:0 0 24px;">${building?.name || ''}</p>
          <a href="${link}" style="display:inline-block;background:#2C3E50;color:#FFFFFF;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:700;font-size:15px;">Consulter la fiche d'intervention</a>
          <p style="margin:16px 0 0;font-size:11px;color:#ADB5BD;">Ce lien reste actif tant que l'incident n'est pas résolu.</p>
        </div>
      </div>`;

    for (const email of validEmails) {
      await this.sendEmail({ to: email, toName: '', subject: `🚨 Fiche d'intervention — ${label} · ${building?.name || ''}`, html }, organizationId);
    }

    await this.prisma.incidentLog.create({
      data: { incidentEventId: incidentId, action: `Fiche d'intervention envoyée par courriel à ${validEmails.length} destinataire(s)`, isAutomatic: false },
    });

    return { success: true, sentCount: validEmails.length };
  }

  // ── Journal ───────────────────────────────────────────────────────────────
  async addLog(incidentId: string, body: AddIncidentLogDto, organizationId: string, actor: { type: CoroActorType; id: string }) {
    const incident = await this.prisma.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
    if (!incident) throw new NotFoundException('Incident introuvable');
    return this.prisma.incidentLog.create({ data: { incidentEventId: incidentId, action: body.action.trim(), actor: `${actor.type}:${actor.id}`, details: body.details?.trim() || null, isAutomatic: false } });
  }

  // ── Contenir / Résoudre ───────────────────────────────────────────────────
  async containIncident(incidentId: string, organizationId: string, body: ContainIncidentDto = {}, audit?: IncidentAuditContext) {
    return this.prisma.$transaction(async (tx) => {
      const incident = await tx.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
      if (!incident) throw new NotFoundException('Incident introuvable');
      if (audit?.assignmentId) {
        const assignment = await tx.incidentAuthorityAssignment.findFirst({ where: { id: audit.assignmentId, organizationId, buildingId: incident.buildingId, OR: [{ incidentEventId: incidentId }, { incidentEventId: null }], status: 'ACTIVE', permissions: { has: IncidentPermission.INCIDENT_COMMAND } }, select: { id: true } });
        if (!assignment) throw new NotFoundException('Autorite incident introuvable.');
      }
      if (incident.status === IncidentStatus.CONTAINED) return incident;
      if (incident.status !== IncidentStatus.ACTIVE || !incident.isActive) throw new ConflictException('Seul un incident actif peut etre contenu.');
      if (body.lockVersion !== undefined && body.lockVersion !== incident.lockVersion) throw new ConflictException('La fiche a ete modifiee. Actualisez avant de poursuivre.');
      const result = await tx.incidentEvent.updateMany({ where: { id: incidentId, organizationId, status: IncidentStatus.ACTIVE, isActive: true, lockVersion: incident.lockVersion }, data: { status: IncidentStatus.CONTAINED, containedAt: new Date(), lockVersion: { increment: 1 } } });
      if (result.count !== 1) {
        const current = await tx.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
        if (current?.status === IncidentStatus.CONTAINED) return current;
        throw new ConflictException('Transition concurrente detectee.');
      }
      const updated = await tx.incidentEvent.findUniqueOrThrow({ where: { id: incidentId } });
      await tx.incidentLog.create({ data: { incidentEventId: incidentId, action: 'Incident contenu', isAutomatic: false } });
      if (audit) await this.appendCriticalAudit(tx, { organizationId, buildingId: incident.buildingId, incidentEventId: incidentId, operation: 'INCIDENT_CONTAINED', ...audit, previousState: { status: incident.status, lockVersion: incident.lockVersion }, resultingState: { status: updated.status, lockVersion: updated.lockVersion } });
      return updated;
    });
  }

  async resolveIncident(incidentId: string, body: ResolveIncidentDto, organizationId: string, audit?: IncidentAuditContext) {
    const closingNotes = body.closingNotes?.trim();
    if (!closingNotes) throw new BadRequestException('Le motif de resolution est obligatoire.');
    return this.prisma.$transaction(async (tx) => {
      const incident = await tx.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
      if (!incident) throw new NotFoundException('Incident introuvable');
      if (audit?.assignmentId) {
        const assignment = await tx.incidentAuthorityAssignment.findFirst({ where: { id: audit.assignmentId, organizationId, buildingId: incident.buildingId, OR: [{ incidentEventId: incidentId }, { incidentEventId: null }], status: 'ACTIVE', permissions: { has: IncidentPermission.INCIDENT_COMMAND } }, select: { id: true } });
        if (!assignment) throw new NotFoundException('Autorite incident introuvable.');
      }
      if (incident.status === IncidentStatus.RESOLVED && incident.closingNotes === closingNotes) return incident;
      if ((incident.status !== IncidentStatus.ACTIVE && incident.status !== IncidentStatus.CONTAINED) || !incident.isActive) throw new ConflictException('Cet incident ne peut pas etre resolu dans son etat actuel.');
      if (body.lockVersion !== undefined && body.lockVersion !== incident.lockVersion) throw new ConflictException('La fiche a ete modifiee. Actualisez avant de poursuivre.');
      const now = new Date();
      const result = await tx.incidentEvent.updateMany({ where: { id: incidentId, organizationId, status: { in: [IncidentStatus.ACTIVE, IncidentStatus.CONTAINED] }, isActive: true, lockVersion: incident.lockVersion }, data: { status: IncidentStatus.RESOLVED, resolvedAt: now, closingNotes, isActive: false, publicAccessRevokedAt: now, lockVersion: { increment: 1 } } });
      if (result.count !== 1) throw new ConflictException('Transition concurrente detectee.');
      const resolved = await tx.incidentEvent.findUniqueOrThrow({ where: { id: incidentId } });
      await tx.incidentTask.updateMany({ where: { incidentEventId: incidentId }, data: { ackRevokedAt: now, escalationStatus: 'CANCELLED', nextEscalationAt: null, escalationCancelledAt: now, escalationCancellationReason: 'INCIDENT_RESOLVED', lockVersion: { increment: 1 } } });
      if (this.dispatcher) await this.dispatcher.cancelIncident(incidentId, 'INCIDENT_RESOLVED', tx);
      await this.opsEngine?.cancelForIncident(tx, incidentId, 'INCIDENT_RESOLVED');
      await tx.incidentLog.create({ data: { incidentEventId: incidentId, action: 'Incident résolu', details: closingNotes, isAutomatic: false } });
      // Alerte non suivie d'une alarme générale : avis de fin à la zone alertée.
      if (incident.alarmStage === 'ALERT' && !incident.isExercise) {
        const building = await tx.building.findUnique({ where: { id: incident.buildingId } });
        const presentIds = new Set((await tx.occupancyRecord.findMany({ where: { buildingId: incident.buildingId, status: 'IN', type: 'EMPLOYE' }, select: { employeeId: true } })).map((r: any) => r.employeeId).filter(Boolean));
        if (building) await this.notifyOccupants(resolved, building, INCIDENT_LABELS[incident.type] || 'Incident', {
          kind: 'allclear',
          message: "Fin de l'alerte incendie : aucune évacuation n'est requise. Vous pouvez reprendre vos activités.",
          floors: incident.alertFloors ?? [],
          assemblyPoint: null,
          presentIds,
        }, tx);
        await tx.incidentLog.create({ data: { incidentEventId: incidentId, action: "Avis de fin d'alerte envoyé à la zone alertée", isAutomatic: true } });
      }
      // L'évacuation ouverte par cet incident se clôt avec lui si tout le monde
      // est confirmé ; sinon elle reste ouverte : la clôture avec des personnes
      // à confirmer exige son propre motif (dénombrement).
      const evacuations = await tx.evacuationEvent.findMany({ where: { incidentEventId: incidentId, organizationId, status: 'ACTIVE' }, select: { id: true } });
      for (const evacuation of evacuations) {
        const unresolved = await tx.evacuationCheckIn.count({ where: { evacuationEventId: evacuation.id, status: { in: ['PENDING', 'MISSING'] } } });
        if (unresolved === 0) {
          await tx.evacuationEvent.update({ where: { id: evacuation.id }, data: { status: 'RESOLVED', resolvedAt: now, resolvedBy: 'Clôture de l’incident', closureReason: 'Clôturée avec l’incident : tous les occupants confirmés.' } });
          await tx.incidentLog.create({ data: { incidentEventId: incidentId, action: 'Évacuation clôturée avec l’incident', isAutomatic: true } });
        } else {
          await tx.incidentLog.create({ data: { incidentEventId: incidentId, action: `Évacuation restée ouverte : ${unresolved} personne(s) à confirmer dans le dénombrement`, isAutomatic: true } });
        }
      }
      if (audit) await this.appendCriticalAudit(tx, { organizationId, buildingId: incident.buildingId, incidentEventId: incidentId, operation: 'INCIDENT_RESOLVED', ...audit, previousState: { status: incident.status, isActive: incident.isActive, lockVersion: incident.lockVersion }, resultingState: { status: resolved.status, isActive: resolved.isActive, lockVersion: resolved.lockVersion } });
      return resolved;
    }, { maxWait: 10_000, timeout: 60_000 });
  }

  // ── Historique + Détail ───────────────────────────────────────────────────
  async getIncidentHistory(
    buildingId: string,
    organizationId: string,
    query: IncidentHistoryQueryDto = new IncidentHistoryQueryDto(),
  ) {
    const baseWhere: Prisma.IncidentEventWhereInput = {
      buildingId,
      organizationId,
    };
    const search = normalizeIncidentSearch(query.search || '');
    const matchingTypes = search
      ? (Object.values(IncidentType) as IncidentType[]).filter((type) =>
          `${type.toLowerCase()} ${INCIDENT_SEARCH_LABELS[type]}`.includes(search),
        )
      : [];
    const statusWhere =
      query.status === IncidentHistoryStatusFilter.ALL
        ? {}
        : query.status === IncidentHistoryStatusFilter.OPEN
          ? { status: { in: OPEN_INCIDENT_STATUSES } }
          : { status: query.status as unknown as IncidentStatus };
    const exerciseWhere =
      query.exercise === IncidentHistoryExerciseFilter.ALL
        ? {}
        : { isExercise: query.exercise === IncidentHistoryExerciseFilter.EXERCISE };
    const where: Prisma.IncidentEventWhereInput = {
      ...baseWhere,
      ...statusWhere,
      ...exerciseWhere,
      ...(search
        ? {
            OR: [
              { procedureCode: { contains: search, mode: 'insensitive' } },
              ...(matchingTypes.length ? [{ type: { in: matchingTypes } }] : []),
            ],
          }
        : {}),
    };
    const orderBy: Prisma.IncidentEventOrderByWithRelationInput[] = [
      { [query.sortBy]: query.sortOrder },
      { id: query.sortOrder },
    ];
    const skip = (query.page - 1) * query.pageSize;
    const [
      total,
      all,
      preAlerts,
      active,
      contained,
      resolved,
      cancelled,
      exercises,
      incidents,
    ] = await this.prisma.$transaction([
      this.prisma.incidentEvent.count({ where }),
      this.prisma.incidentEvent.count({ where: baseWhere }),
      this.prisma.incidentEvent.count({ where: { ...baseWhere, status: IncidentStatus.PRE_ALERT } }),
      this.prisma.incidentEvent.count({ where: { ...baseWhere, status: IncidentStatus.ACTIVE } }),
      this.prisma.incidentEvent.count({ where: { ...baseWhere, status: IncidentStatus.CONTAINED } }),
      this.prisma.incidentEvent.count({ where: { ...baseWhere, status: IncidentStatus.RESOLVED } }),
      this.prisma.incidentEvent.count({ where: { ...baseWhere, status: IncidentStatus.CANCELLED } }),
      this.prisma.incidentEvent.count({ where: { ...baseWhere, isExercise: true } }),
      this.prisma.incidentEvent.findMany({
        where,
        orderBy,
        skip,
        take: query.pageSize,
        select: {
          id: true,
          status: true,
          type: true,
          triggeredAt: true,
          resolvedAt: true,
          procedureCode: true,
          isExercise: true,
          rexWentWell: true,
          rexToImprove: true,
          rexRecommendations: true,
          tasks: {
            where: { isCoordinatorStep: true },
            select: { status: true },
          },
        },
      }),
    ]);

    const countByStatus: Record<IncidentStatus, number> = {
      PRE_ALERT: preAlerts,
      ACTIVE: active,
      CONTAINED: contained,
      RESOLVED: resolved,
      CANCELLED: cancelled,
    };

    return {
      items: incidents.map((incident) => ({
        id: incident.id,
        status: incident.status,
        type: incident.type,
        triggeredAt: incident.triggeredAt,
        resolvedAt: incident.resolvedAt,
        procedureCode: incident.procedureCode,
        isExercise: incident.isExercise,
        hasRex: Boolean(
          incident.rexWentWell ||
            incident.rexToImprove ||
            incident.rexRecommendations,
        ),
        coordinatorStepsTotal: incident.tasks.length,
        coordinatorStepsCompleted: incident.tasks.filter(
          (task) => task.status === 'COMPLETED',
        ).length,
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
      counts: {
        all,
        open: OPEN_INCIDENT_STATUSES.reduce(
          (sum, status) => sum + countByStatus[status],
          0,
        ),
        byStatus: countByStatus,
        exercises,
        real: all - exercises,
      },
    };
  }

  async getIncidentDetail(incidentId: string, organizationId: string) {
    const incident = await this.prisma.incidentEvent.findFirst({
      where: { id: incidentId, organizationId },
      select: {
        id: true, buildingId: true, type: true, status: true, triggeredAt: true, triggeredBy: true,
        description: true, procedureCode: true, assemblyPoint: true, containedAt: true, resolvedAt: true,
        closingNotes: true, isActive: true, isExercise: true, createdAt: true, updatedAt: true, lockVersion: true,
        occupantsSnapshot: true, teamSnapshot: true,
        rexWentWell: true, rexToImprove: true, rexRecommendations: true, rexCorrectiveActions: true, rexCompletedAt: true,
        building: { select: { name: true } },
        tasks: { orderBy: [{ stepOrder: 'asc' }, { id: 'asc' }], select: { id: true, role: true, title: true, description: true, stepId: true, stepText: true, stepOrder: true, isCoordinatorStep: true, status: true, severity: true, ackDeadlineAt: true, missedAcknowledgmentAt: true, escalationStatus: true, escalationLevel: true, acknowledgedAt: true, completedAt: true, lockVersion: true } },
        logs: { orderBy: [{ timestamp: 'asc' }, { id: 'asc' }], select: { id: true, timestamp: true, action: true, actor: true, details: true, isAutomatic: true } },
      },
    });
    if (!incident) throw new NotFoundException('Incident introuvable');
    const {
      occupantsSnapshot,
      teamSnapshot,
      publicAccessToken: _publicAccessToken,
      interventionSheet: _interventionSheet,
      ...safeIncident
    } = incident as typeof incident & { publicAccessToken?: unknown; interventionSheet?: unknown };
    const occupants = Array.isArray(occupantsSnapshot) ? occupantsSnapshot : [];
    const team = Array.isArray(teamSnapshot) ? teamSnapshot : [];
    const actorNames = await this.actorNames(safeIncident.logs ?? [], organizationId);
    return {
      ...safeIncident,
      ...(safeIncident.logs ? { logs: safeIncident.logs.map((log) => ({ ...log, actor: actorNames.get(log.actor ?? '') ?? log.actor })) } : {}),
      occupantsSnapshot: occupants.map(() => ({})),
      teamSnapshot: team.map((member: any) => ({ id: member?.id, firstName: member?.firstName, lastName: member?.lastName, roles: Array.isArray(member?.roles) ? member.roles.map((role: any) => ({ role: role?.role })) : [] })),
      snapshotWarnings: [
        ...(!Array.isArray(occupantsSnapshot) ? ['occupantsSnapshot'] : []),
        ...(!Array.isArray(teamSnapshot) ? ['teamSnapshot'] : []),
      ],
      responsible: null,
    };
  }

  // ── REX ───────────────────────────────────────────────────────────────────
  async updateRex(incidentId: string, body: UpdateIncidentRexDto, organizationId: string) {
    const incident = await this.prisma.incidentEvent.findFirst({ where: { id: incidentId, organizationId } });
    if (!incident) throw new NotFoundException();
    return this.prisma.incidentEvent.update({
      where: { id: incidentId },
      data: {
        rexWentWell:          body.rexWentWell          ?? null,
        rexToImprove:         body.rexToImprove         ?? null,
        rexRecommendations:   body.rexRecommendations   ?? null,
        rexCorrectiveActions: body.rexCorrectiveActions ?? null,
        rexCompletedAt:       new Date(),
      },
    });
  }
}
