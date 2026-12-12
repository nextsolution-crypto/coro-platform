import { randomUUID } from 'crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CoroActorType, IncidentType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdviserActor, projectAccessWhere, projectReadWhere } from '../auth/project-access';
import { IncidentService, PROCEDURE_MAP } from '../occupancy/incident.service';
import { OpsEngineService } from './ops-engine.service';
import { getActivePcaProcedures } from '../generator/procedures/pca/index';
import { ExportTranslator } from '../export/export-translator';
import { EVENT_TYPES, OpsTriggerError, describeTrigger, normalizeTrigger } from './ops-triggers';
import {
  OpsDefinition,
  OpsDefinitionError,
  layoutDefinition,
  normalizeDefinition,
  planStepsChangedByClient,
  summarizeDefinition,
} from './ops-definition';
import {
  INCIDENT_TYPE_NAMES,
  INCIDENT_TYPE_PROCEDURES,
  PlanProcedure,
  definitionFromProcedure,
  pickPlanProcedure,
  planProceduresFromContent,
  roleLabelsFromPlan,
} from './ops-generate';

/** Qui agit : un conseiller (app CORO) ou un compte de gestion du portail client. */
export interface OpsActor {
  type: 'USER' | 'CLIENT_USER';
  id: string;
  organizationId: string;
  label: string;
}

type Editor = { type: string; id: string };

const OPEN_STATUSES = ['DRAFT', 'SUBMITTED'] as const;

/** Fiches du PCA lancées d'office à l'activation du PCA ; les autres se lancent à la demande. */
const PCA_ON_ACTIVATION = new Set(['PC001']);
const pcaKey = (code: string) => `pca:${code}`;
export const pcaName = (title: string) => `PCA — ${sentenceCase(String(title || '').toLowerCase()).replace(/\b(sitrep|ti|pca|rh)\b/g, (w) => w.toUpperCase())}`;
function sentenceCase(text: string) {
  const t = text.replace(/\s+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

function definitionError(error: unknown): never {
  if (error instanceof OpsDefinitionError) {
    throw new BadRequestException({ message: error.message, stepId: error.stepId ?? null });
  }
  throw error;
}

@Injectable()
export class OpsProtocolsService {
  private translator: ExportTranslator | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly incidents: IncidentService,
    private readonly engine: OpsEngineService,
  ) {}

  // ── Accès ────────────────────────────────────────────────────────────────

  async assertAdviserBuilding(actor: AdviserActor, buildingId: string, write: boolean) {
    const building = await this.prisma.building.findFirst({ where: { id: buildingId, organizationId: actor.organizationId }, select: { id: true, name: true } });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    if (actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN') return building;
    const where = write ? projectAccessWhere(actor) : projectReadWhere(actor);
    const project = await this.prisma.project.findFirst({ where: { AND: [where, { buildingId }] }, select: { id: true } });
    if (!project) {
      throw new ForbiddenException(write
        ? 'Seuls le conseiller responsable d’un plan de ce bâtiment et les administrateurs modifient ses protocoles.'
        : 'Aucun projet de ce bâtiment ne vous est accessible.');
    }
    return building;
  }

  async adviserActor(actor: AdviserActor): Promise<OpsActor> {
    const user = await this.prisma.user.findFirst({ where: { id: actor.userId, organizationId: actor.organizationId }, select: { firstName: true, lastName: true } });
    const label = [user?.firstName, user?.lastName].filter(Boolean).join(' ') || actor.email || 'Conseiller';
    return { type: 'USER', id: actor.userId, organizationId: actor.organizationId, label };
  }

  clientActor(clientUser: { sub?: string; id?: string; organizationId: string; firstName?: string; lastName?: string; email?: string }): OpsActor {
    const id = clientUser.sub || clientUser.id || '';
    const label = [clientUser.firstName, clientUser.lastName].filter(Boolean).join(' ') || clientUser.email || 'Client';
    return { type: 'CLIENT_USER', id, organizationId: clientUser.organizationId, label };
  }

  // ── Lecture ──────────────────────────────────────────────────────────────

  private async planFor(buildingId: string, organizationId: string) {
    const plan = await this.incidents.loadApprovedPlanForIncident(buildingId, organizationId);
    const procedures: PlanProcedure[] = planProceduresFromContent(plan?.content);
    return { plan, procedures };
  }

  private planOrigin(plan: Awaited<ReturnType<IncidentService['loadApprovedPlanForIncident']>>) {
    if (!plan) return null;
    return {
      projectId: plan.project.id,
      documentType: plan.project.documentType,
      documentId: plan.document?.id ?? null,
      documentVersion: plan.document?.version ?? null,
      approvedVersionNumber: plan.approvedVersionNumber,
    };
  }

  /** PCA validé du bâtiment et ses fiches actives (selon les scénarios retenus au configurateur). */
  private async pcaFor(buildingId: string, organizationId: string) {
    const project = await this.prisma.project.findFirst({
      where: { buildingId, organizationId, documentType: 'PCA', status: { in: ['VALIDATED', 'EXPORTED'] }, isActive: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (!project) return null;
    const [config, approval] = await Promise.all([
      this.prisma.pcaConfig.findUnique({ where: { projectId: project.id }, select: { riskScenarios: true } }),
      this.prisma.projectVersion.findFirst({ where: { projectId: project.id, snapshot: { path: ['type'], equals: 'APPROVAL' } }, orderBy: { versionNumber: 'desc' }, select: { versionNumber: true } }),
    ]);
    const scenarios = Array.isArray(config?.riskScenarios) ? (config!.riskScenarios as unknown[]) : [];
    const procedures = getActivePcaProcedures(scenarios as any[]);
    return {
      origin: { projectId: project.id, documentType: 'PCA', documentId: null, documentVersion: null, approvedVersionNumber: approval?.versionNumber ?? null },
      procedures,
    };
  }

  async overview(organizationId: string, buildingId: string) {
    const [protocols, { plan, procedures }, pca] = await Promise.all([
      this.prisma.opsProtocol.findMany({
        where: { organizationId, buildingId, archivedAt: null },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 5, select: { id: true, versionNumber: true, status: true, definition: true, origin: true, updatedAt: true, decidedAt: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.planFor(buildingId, organizationId),
      this.pcaFor(buildingId, organizationId),
    ]);
    const origin = this.planOrigin(plan);
    const keys = new Set(protocols.map((p) => p.key));
    const pcaGeneratable = (pca?.procedures ?? []).filter((proc) => !keys.has(pcaKey(proc.code))).map((proc) => ({ incidentType: pcaKey(proc.code), name: pcaName(proc.titleFR) }));
    const client = await this.prisma.building.findFirst({ where: { id: buildingId, organizationId }, select: { client: { select: { id: true, name: true, opsEngineEnabled: true, opsEngineChangedAt: true } } } });
    const covered = new Set(protocols.map((p) => p.incidentType).filter(Boolean));
    const generatable = Object.keys(INCIDENT_TYPE_PROCEDURES).filter((type) => !covered.has(type as IncidentType) && pickPlanProcedure(procedures, type));
    return {
      engine: client?.client ? { clientId: client.client.id, clientName: client.client.name, enabled: client.client.opsEngineEnabled, changedAt: client.client.opsEngineChangedAt } : null,
      plan: origin ? { ...origin, procedures: procedures.length } : null,
      generatable: [...generatable.map((type) => ({ incidentType: type, name: INCIDENT_TYPE_NAMES[type] ?? type })), ...pcaGeneratable],
      pca: pca ? { ...pca.origin, procedures: pca.procedures.length } : null,
      protocols: protocols.map((p) => {
        const active = p.versions.find((v) => v.id === p.activeVersionId) ?? null;
        const open = p.versions.find((v) => (OPEN_STATUSES as readonly string[]).includes(v.status)) ?? null;
        const activeOrigin = (active?.origin as any) ?? null;
        return {
          id: p.id,
          name: p.name,
          key: p.key,
          triggerKind: p.triggerKind,
          incidentType: p.incidentType,
          triggerConfig: p.triggerConfig,
          triggerLabel: describeTrigger(p.triggerKind, p.triggerConfig),
          active: active ? { id: active.id, versionNumber: active.versionNumber, decidedAt: active.decidedAt, summary: summarizeDefinition(active.definition as any) } : null,
          open: open ? { id: open.id, versionNumber: open.versionNumber, status: open.status, updatedAt: open.updatedAt } : null,
          // Le plan approuvé a changé depuis la version en service : à régénérer.
          // Version en service tirée du plan avant l'ajout de l'anglais : à régénérer.
          missingEnglish: Boolean(active && (active.definition as any)?.steps?.some((st: any) => st.kind === 'TASK' && st.origin?.type === 'PLAN' && !st.titleEN)),
          planChanged: (() => {
            const current = p.key.startsWith('pca:') ? pca?.origin ?? null : origin;
            return Boolean(current && activeOrigin?.plan && (activeOrigin.plan.projectId !== current.projectId || activeOrigin.plan.approvedVersionNumber !== current.approvedVersionNumber));
          })(),
        };
      }),
    };
  }

  async detail(organizationId: string, buildingId: string, protocolId: string) {
    const protocol = await this.prisma.opsProtocol.findFirst({
      where: { id: protocolId, organizationId, buildingId },
      include: {
        versions: { orderBy: { versionNumber: 'desc' } },
        audits: { orderBy: { createdAt: 'desc' }, take: 60 },
      },
    });
    if (!protocol) throw new NotFoundException('Protocole introuvable');
    const withLayout = (v: (typeof protocol.versions)[number]) => {
      const definition = v.definition as unknown as OpsDefinition;
      let layout: ReturnType<typeof layoutDefinition> | null = null;
      try { layout = layoutDefinition(definition); } catch { layout = null; }
      return {
        id: v.id,
        versionNumber: v.versionNumber,
        status: v.status,
        definition,
        layout,
        origin: v.origin,
        editors: v.editors,
        lockVersion: v.lockVersion,
        createdAt: v.createdAt,
        updatedAt: v.updatedAt,
        submittedAt: v.submittedAt,
        decidedAt: v.decidedAt,
        decidedByType: v.decidedByType,
        decisionNote: v.decisionNote,
        summary: summarizeDefinition(definition),
      };
    };
    const active = protocol.versions.find((v) => v.id === protocol.activeVersionId);
    const open = protocol.versions.find((v) => (OPEN_STATUSES as readonly string[]).includes(v.status));
    return {
      id: protocol.id,
      name: protocol.name,
      key: protocol.key,
      triggerKind: protocol.triggerKind,
      incidentType: protocol.incidentType,
      triggerConfig: protocol.triggerConfig,
      triggerLabel: describeTrigger(protocol.triggerKind, protocol.triggerConfig),
      eventTypes: EVENT_TYPES,
      archivedAt: protocol.archivedAt,
      active: active ? withLayout(active) : null,
      open: open ? withLayout(open) : null,
      history: protocol.versions.map((v) => ({ id: v.id, versionNumber: v.versionNumber, status: v.status, createdAt: v.createdAt, decidedAt: v.decidedAt, decisionNote: v.decisionNote })),
      audit: protocol.audits.map((a) => ({ id: a.id, action: a.action, actorType: a.actorType, actorLabel: a.actorLabel, details: a.details, createdAt: a.createdAt })),
    };
  }

  /** Aperçu d'une définition en cours d'édition (validation + mise en page), sans enregistrer. */
  preview(raw: unknown) {
    try {
      const definition = normalizeDefinition(raw);
      return { definition, layout: layoutDefinition(definition), summary: summarizeDefinition(definition) };
    } catch (error) {
      definitionError(error);
    }
  }

  // ── Génération à partir du plan ─────────────────────────────────────────

  /**
   * Crée, pour chaque type d'incident couvert par le plan approuvé, un
   * protocole et sa version 1 en brouillon (jamais en service sans
   * approbation). Les protocoles existants ne sont pas touchés.
   */
  async generateFromPlan(actor: OpsActor, buildingId: string, incidentTypes?: string[]) {
    const [{ plan, procedures }, pca] = await Promise.all([this.planFor(buildingId, actor.organizationId), this.pcaFor(buildingId, actor.organizationId)]);
    if (!plan && !pca) throw new BadRequestException('Aucun plan approuvé pour ce bâtiment (PMU, PSI ou PCA) : les protocoles se génèrent à partir du plan approuvé.');
    const building = await this.prisma.building.findFirst({ where: { id: buildingId, organizationId: actor.organizationId }, select: { address: true, city: true, province: true, postalCode: true } });
    const address = [building?.address, building?.city, building?.province, building?.postalCode].filter(Boolean).join(', ');
    const roleLabels = plan ? roleLabelsFromPlan(plan.content) : {};
    const origin = this.planOrigin(plan);
    const existing = await this.prisma.opsProtocol.findMany({ where: { buildingId, organizationId: actor.organizationId }, select: { incidentType: true, key: true } });
    const done = new Set(existing.map((p) => p.incidentType).filter(Boolean));
    const doneKeys = new Set(existing.map((p) => p.key));
    const wanted = plan ? (incidentTypes?.length ? incidentTypes : Object.keys(INCIDENT_TYPE_PROCEDURES)).filter((t) => t in INCIDENT_TYPE_PROCEDURES) : [];
    const created: Array<{ id: string; name: string }> = [];
    // PCA : chaque fiche active devient une routine (lancée à l'activation du PCA pour PC001, sinon à la demande).
    const wantedPca = (pca?.procedures ?? []).filter((proc) => !doneKeys.has(pcaKey(proc.code)) && (!incidentTypes?.length || incidentTypes.includes(pcaKey(proc.code))));
    for (const proc of wantedPca) {
      const definition = definitionFromProcedure(proc as any, { originType: 'PLAN', address });
      if (definition.steps.length === 0) continue;
      const name = pcaName(proc.titleFR);
      const onActivation = PCA_ON_ACTIVATION.has(proc.code);
      const protocol = await this.prisma.$transaction(async (tx) => {
        const row = await tx.opsProtocol.create({
          data: {
            organizationId: actor.organizationId, buildingId, key: pcaKey(proc.code), name,
            triggerKind: onActivation ? 'EVENT' : 'MANUAL',
            triggerConfig: onActivation ? ({ eventType: 'pca.activated' } as Prisma.InputJsonValue) : undefined,
          },
        });
        const version = await tx.opsProtocolVersion.create({
          data: {
            protocolId: row.id,
            organizationId: actor.organizationId,
            versionNumber: 1,
            status: 'DRAFT',
            definition: definition as unknown as Prisma.InputJsonValue,
            origin: { plan: pca!.origin, procedureCode: proc.code, procedureTitle: proc.titleFR ?? null, generatedAt: new Date().toISOString() } as Prisma.InputJsonValue,
            createdByType: 'SYSTEM',
            createdById: 'ops-plan-generator',
            editors: [] as Prisma.InputJsonValue,
          },
        });
        await this.audit(tx, actor, row.id, version.id, 'GENERATED_FROM_PLAN', { procedureCode: proc.code, plan: pca!.origin });
        return row;
      });
      created.push({ id: protocol.id, name });
    }
    for (const type of wanted) {
      if (done.has(type as IncidentType)) continue;
      const procedure = pickPlanProcedure(procedures, type);
      if (!procedure || !plan) continue;
      const definition = definitionFromProcedure(procedure, { originType: 'PLAN', roleLabels, address });
      const name = INCIDENT_TYPE_NAMES[type] ?? type;
      const protocol = await this.prisma.$transaction(async (tx) => {
        const row = await tx.opsProtocol.create({
          data: { organizationId: actor.organizationId, buildingId, key: `incident:${type}`, name, triggerKind: 'INCIDENT_TYPE', incidentType: type as IncidentType },
        });
        const version = await tx.opsProtocolVersion.create({
          data: {
            protocolId: row.id,
            organizationId: actor.organizationId,
            versionNumber: 1,
            status: 'DRAFT',
            definition: definition as unknown as Prisma.InputJsonValue,
            origin: { plan: origin, procedureCode: procedure.code, procedureTitle: procedure.titleFR ?? null, generatedAt: new Date().toISOString() } as Prisma.InputJsonValue,
            createdByType: 'SYSTEM',
            createdById: 'ops-plan-generator',
            editors: [] as Prisma.InputJsonValue,
          },
        });
        await this.audit(tx, actor, row.id, version.id, 'GENERATED_FROM_PLAN', { procedureCode: procedure.code, plan: origin });
        return row;
      });
      created.push({ id: protocol.id, name });
    }
    return { created, skipped: wanted.length + wantedPca.length - created.length };
  }

  /**
   * Le plan approuvé a changé : nouvelle version en brouillon, régénérée.
   * Les étapes ajoutées dans l'éditeur sont gardées si les étapes dont elles
   * dépendent existent encore ; les autres sont signalées.
   */
  async regenerateFromPlan(actor: OpsActor, buildingId: string, protocolId: string) {
    const protocol = await this.prisma.opsProtocol.findFirst({ where: { id: protocolId, organizationId: actor.organizationId, buildingId }, include: { versions: { orderBy: { versionNumber: 'desc' } } } });
    if (!protocol) throw new NotFoundException('Protocole introuvable');
    const isPca = protocol.key.startsWith('pca:');
    if (!protocol.incidentType && !isPca) throw new BadRequestException('Seul un protocole tiré d’un plan se régénère à partir du plan.');
    if (protocol.versions.some((v) => (OPEN_STATUSES as readonly string[]).includes(v.status))) throw new ConflictException('Une version est déjà en préparation : terminez-la ou abandonnez-la d’abord.');
    const building = await this.prisma.building.findFirst({ where: { id: buildingId }, select: { address: true, city: true, province: true, postalCode: true } });
    const address = [building?.address, building?.city, building?.province, building?.postalCode].filter(Boolean).join(', ');
    let procedure: { code?: string; titleFR?: string } | null;
    let generated: OpsDefinition;
    let planOrigin: unknown;
    if (isPca) {
      const pca = await this.pcaFor(buildingId, actor.organizationId);
      const proc = pca?.procedures.find((p) => pcaKey(p.code) === protocol.key) ?? null;
      if (!pca || !proc) throw new BadRequestException('Le PCA validé ne contient plus cette fiche.');
      procedure = proc;
      generated = definitionFromProcedure(proc as any, { originType: 'PLAN', address });
      planOrigin = pca.origin;
    } else {
      const { plan, procedures } = await this.planFor(buildingId, actor.organizationId);
      const proc = plan ? pickPlanProcedure(procedures, protocol.incidentType!) : null;
      if (!plan || !proc) throw new BadRequestException('Le plan approuvé ne contient plus de procédure pour ce type d’incident.');
      procedure = proc;
      generated = definitionFromProcedure(proc, { originType: 'PLAN', roleLabels: roleLabelsFromPlan(plan.content), address });
      planOrigin = this.planOrigin(plan);
    }
    const base = protocol.versions.find((v) => v.id === protocol.activeVersionId) ?? protocol.versions[0];
    const kept: OpsDefinition['steps'] = [];
    const dropped: string[] = [];
    if (base) {
      const known = new Set(generated.steps.map((s) => s.id));
      for (const step of (base.definition as unknown as OpsDefinition).steps.filter((s) => s.origin.type === 'EDITOR')) {
        if (step.after.every((p) => known.has(p.stepId))) { kept.push(step); known.add(step.id); } else dropped.push(step.title);
      }
    }
    let definition: OpsDefinition;
    try {
      definition = normalizeDefinition({ lanes: [...generated.lanes, ...((base?.definition as any)?.lanes ?? [])], steps: [...generated.steps, ...kept] });
    } catch (error) {
      definitionError(error);
    }
    const version = await this.prisma.$transaction(async (tx) => {
      const row = await tx.opsProtocolVersion.create({
        data: {
          protocolId: protocol.id,
          organizationId: actor.organizationId,
          versionNumber: (protocol.versions[0]?.versionNumber ?? 0) + 1,
          status: 'DRAFT',
          definition: definition as unknown as Prisma.InputJsonValue,
          origin: { plan: planOrigin, procedureCode: procedure.code, procedureTitle: procedure.titleFR ?? null, generatedAt: new Date().toISOString(), regeneratedFrom: base?.id ?? null } as Prisma.InputJsonValue,
          createdByType: actor.type,
          createdById: actor.id,
          // Tirée telle quelle du plan (aucune étape ajoutée à reprendre) : s'approuve directement.
          editors: (kept.length ? [{ type: actor.type, id: actor.id }] : []) as Prisma.InputJsonValue,
        },
      });
      await this.audit(tx, actor, protocol.id, row.id, 'REGENERATED_FROM_PLAN', { procedureCode: procedure.code, keptEditorSteps: kept.length, droppedEditorSteps: dropped });
      return row;
    });
    return { versionId: version.id, keptEditorSteps: kept.length, droppedEditorSteps: dropped };
  }

  /**
   * Version anglaise proposée pour les étapes ajoutées dans l'éditeur (même
   * moteur et même mémoire que l'export anglais des plans). Rien n'est
   * enregistré : la personne relit puis enregistre son brouillon.
   */
  async translate(actor: OpsActor, buildingId: string, protocolId: string, rawTexts: unknown) {
    const protocol = await this.prisma.opsProtocol.findFirst({ where: { id: protocolId, organizationId: actor.organizationId, buildingId }, select: { id: true } });
    if (!protocol) throw new NotFoundException('Protocole introuvable');
    const texts = (Array.isArray(rawTexts) ? rawTexts : []).slice(0, 4).map((t) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000));
    if (!texts.some(Boolean)) throw new BadRequestException('Rien à traduire');
    const building = await this.prisma.building.findFirst({ where: { id: buildingId, organizationId: actor.organizationId }, select: { name: true, address: true, city: true } });
    const protectedTerms = [building?.name, building?.address, building?.city].filter((t): t is string => typeof t === 'string' && t.trim().length >= 3);
    this.translator = this.translator || new ExportTranslator(this.prisma);
    const map = await this.translator.translate(texts.filter(Boolean), protectedTerms);
    return { translations: texts.map((t) => (t ? map.get(t) ?? t : '')) };
  }

  // ── Protocoles libres (manuel, horaire, événement) ──────────────────────

  async createCustom(actor: OpsActor, buildingId: string, input: { name?: string; triggerKind?: string }) {
    const name = String(input?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name) throw new BadRequestException('Donnez un nom au protocole.');
    const triggerKind = (['MANUAL', 'SCHEDULE', 'EVENT'] as const).find((k) => k === input?.triggerKind) ?? 'MANUAL';
    const definition = normalizeDefinition({
      lanes: [{ roleCode: 'ROLE-CU', label: 'Coordonnateur d’urgence' }],
      steps: [{ id: 'etape_1', kind: 'TASK', lane: 'ROLE-CU', title: 'Première étape', origin: { type: 'EDITOR' }, after: [], ackSeconds: 120, escalation: ['ALTERNATE', 'OPERATOR'] }],
    });
    return this.prisma.$transaction(async (tx) => {
      const protocol = await tx.opsProtocol.create({
        data: { organizationId: actor.organizationId, buildingId, key: `custom:${randomUUID()}`, name, triggerKind },
      });
      const version = await tx.opsProtocolVersion.create({
        data: {
          protocolId: protocol.id,
          organizationId: actor.organizationId,
          versionNumber: 1,
          status: 'DRAFT',
          definition: definition as unknown as Prisma.InputJsonValue,
          createdByType: actor.type,
          createdById: actor.id,
          editors: [{ type: actor.type, id: actor.id }] as Prisma.InputJsonValue,
        },
      });
      await this.audit(tx, actor, protocol.id, version.id, 'CREATED', { triggerKind });
      return { id: protocol.id, versionId: version.id };
    });
  }

  async rename(actor: OpsActor, buildingId: string, protocolId: string, nameInput: string) {
    const name = String(nameInput ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!name) throw new BadRequestException('Donnez un nom au protocole.');
    const protocol = await this.requireProtocol(actor, buildingId, protocolId);
    await this.prisma.$transaction(async (tx) => {
      await tx.opsProtocol.update({ where: { id: protocol.id }, data: { name } });
      await this.audit(tx, actor, protocol.id, null, 'RENAMED', { from: protocol.name, to: name });
    });
    return { ok: true };
  }

  async archive(actor: OpsActor, buildingId: string, protocolId: string) {
    const protocol = await this.requireProtocol(actor, buildingId, protocolId);
    await this.prisma.$transaction(async (tx) => {
      await tx.opsProtocol.update({ where: { id: protocol.id }, data: { archivedAt: new Date() } });
      await this.audit(tx, actor, protocol.id, null, 'ARCHIVED', null);
    });
    return { ok: true };
  }

  // ── Routines : déclencheur, lancement, exécutions ───────────────────────

  async updateTrigger(actor: OpsActor, buildingId: string, protocolId: string, input: { triggerKind?: unknown; triggerConfig?: unknown }) {
    const protocol = await this.requireProtocol(actor, buildingId, protocolId);
    if (protocol.triggerKind === 'INCIDENT_TYPE') throw new BadRequestException('Un protocole d’incident se déclenche avec l’incident.');
    let normalized: ReturnType<typeof normalizeTrigger>;
    try {
      normalized = normalizeTrigger(input?.triggerKind, input?.triggerConfig);
    } catch (error) {
      if (error instanceof OpsTriggerError) throw new BadRequestException(error.message);
      throw error;
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.opsProtocol.update({ where: { id: protocol.id }, data: { triggerKind: normalized.triggerKind, triggerConfig: (normalized.triggerConfig ?? Prisma.JsonNull) as any } });
      await this.audit(tx, actor, protocol.id, null, 'TRIGGER_CHANGED', { from: describeTrigger(protocol.triggerKind, protocol.triggerConfig), to: describeTrigger(normalized.triggerKind, normalized.triggerConfig) });
    });
    return { ok: true, triggerLabel: describeTrigger(normalized.triggerKind, normalized.triggerConfig) };
  }

  async launch(actor: OpsActor, buildingId: string, protocolId: string) {
    const protocol = await this.requireProtocol(actor, buildingId, protocolId);
    if (protocol.triggerKind === 'INCIDENT_TYPE') throw new BadRequestException('Un protocole d’incident démarre en déclenchant l’incident (ou un exercice) depuis la console.');
    if (!protocol.activeVersionId) throw new BadRequestException('La routine doit être approuvée avant d’être lancée.');
    const result = await this.engine.launchRoutine({ organizationId: actor.organizationId, buildingId, protocolId, trigger: 'MANUAL', occurrenceKey: `manual:${randomUUID()}`, actor });
    if (result.launched) {
      await this.prisma.$transaction((tx) => this.audit(tx, actor, protocol.id, protocol.activeVersionId, 'LAUNCHED', { runId: result.runId }));
    }
    return result;
  }

  routines(organizationId: string, buildingId: string, opts: { protocolId?: string; openOnly?: boolean }) {
    return this.engine.listRoutines(organizationId, buildingId, opts);
  }

  async completeRoutineStep(actor: OpsActor, buildingId: string, runId: string, runStepId: string, note?: string) {
    const result = await this.engine.completeRoutineStep(actor.organizationId, buildingId, runId, runStepId, actor, note);
    if (!result.ok) throw new ConflictException(result.reason === 'RUN_CLOSED' ? 'Cette routine est terminée ou annulée.' : 'Cette étape n’est pas à faire maintenant.');
    return result;
  }

  async cancelRoutine(actor: OpsActor, buildingId: string, runId: string, reason?: string) {
    const why = String(reason ?? '').trim();
    if (!why) throw new BadRequestException('Indiquez pourquoi la routine est annulée.');
    const result = await this.engine.cancelRoutine(actor.organizationId, buildingId, runId, `${why} (${actor.label})`);
    if (!result.ok) throw new ConflictException('Cette routine est déjà terminée.');
    return result;
  }

  incidentRun(organizationId: string, buildingId: string, incidentEventId: string) {
    return this.engine.runForIncident(organizationId, incidentEventId, buildingId);
  }

  // ── Bascule d'exécution (par client) ────────────────────────────────────

  /**
   * Ouvre ou ferme l'exécution des protocoles approuvés pendant les incidents,
   * pour tout le client du bâtiment. Fermée : l'ancien mode s'applique.
   */
  async setEngine(actor: OpsActor, buildingId: string, enabled: boolean) {
    const building = await this.prisma.building.findFirst({ where: { id: buildingId, organizationId: actor.organizationId }, select: { clientId: true, client: { select: { name: true, opsEngineEnabled: true } } } });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    if (building.client?.opsEngineEnabled === enabled) return { enabled };
    await this.prisma.$transaction(async (tx) => {
      await tx.client.update({ where: { id: building.clientId }, data: { opsEngineEnabled: enabled, opsEngineChangedAt: new Date(), opsEngineChangedById: actor.id } });
      const protocols = await tx.opsProtocol.findMany({ where: { organizationId: actor.organizationId, buildingId }, select: { id: true }, take: 1 });
      if (protocols[0]) await this.audit(tx, actor, protocols[0].id, null, enabled ? 'ENGINE_ENABLED' : 'ENGINE_DISABLED', { clientId: building.clientId, clientName: building.client?.name ?? null });
    });
    return { enabled };
  }

  // ── Versions : brouillon → soumise → approuvée ──────────────────────────

  /** Ouvre une nouvelle version en brouillon, copiée de la version en service. */
  async openDraft(actor: OpsActor, buildingId: string, protocolId: string) {
    const protocol = await this.requireProtocol(actor, buildingId, protocolId, true);
    const open = protocol.versions.find((v) => (OPEN_STATUSES as readonly string[]).includes(v.status));
    if (open) return { versionId: open.id, existing: true };
    const base = protocol.versions.find((v) => v.id === protocol.activeVersionId) ?? protocol.versions[0];
    if (!base) throw new NotFoundException('Aucune version à copier.');
    const version = await this.prisma.$transaction(async (tx) => {
      const row = await tx.opsProtocolVersion.create({
        data: {
          protocolId: protocol.id,
          organizationId: actor.organizationId,
          versionNumber: protocol.versions[0].versionNumber + 1,
          status: 'DRAFT',
          definition: base.definition as Prisma.InputJsonValue,
          origin: (base.origin ?? undefined) as Prisma.InputJsonValue | undefined,
          createdByType: actor.type,
          createdById: actor.id,
          editors: [] as Prisma.InputJsonValue,
        },
      });
      await this.audit(tx, actor, protocol.id, row.id, 'DRAFT_OPENED', { copiedFrom: base.versionNumber });
      return row;
    });
    return { versionId: version.id, existing: false };
  }

  async saveDraft(actor: OpsActor, buildingId: string, protocolId: string, versionId: string, input: { definition?: unknown; lockVersion?: number }) {
    const protocol = await this.requireProtocol(actor, buildingId, protocolId, true);
    const version = protocol.versions.find((v) => v.id === versionId);
    if (!version) throw new NotFoundException('Version introuvable');
    if (!(OPEN_STATUSES as readonly string[]).includes(version.status)) throw new ConflictException('Cette version n’est plus modifiable. Ouvrez une nouvelle version.');
    if (typeof input?.lockVersion === 'number' && input.lockVersion !== version.lockVersion) throw new ConflictException('Le protocole a été modifié entre-temps. Rechargez avant de continuer.');
    let definition: OpsDefinition;
    try {
      definition = normalizeDefinition(input?.definition);
    } catch (error) {
      definitionError(error);
    }
    if (actor.type === 'CLIENT_USER') {
      const reference = (protocol.versions.find((v) => v.id === protocol.activeVersionId) ?? version).definition as unknown as OpsDefinition;
      const touched = planStepsChangedByClient(reference, definition);
      if (touched.length) {
        throw new ForbiddenException({ message: 'Les étapes tirées du plan approuvé ne se retirent ni ne se réécrivent depuis le portail : demandez-le à votre firme. Vous pouvez ajouter des étapes, des conditions et des attentes, et régler les délais et escalades.', stepIds: touched });
      }
    }
    const editors = mergeEditor(version.editors, actor);
    const result = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.opsProtocolVersion.updateMany({
        where: { id: version.id, lockVersion: version.lockVersion, status: { in: ['DRAFT', 'SUBMITTED'] } },
        data: {
          definition: definition as unknown as Prisma.InputJsonValue,
          editors: editors as unknown as Prisma.InputJsonValue,
          // Modifier une version soumise la ramène en brouillon : la soumission portait sur l'ancien contenu.
          status: 'DRAFT',
          submittedAt: null,
          submittedById: null,
          submittedByType: null,
          lockVersion: { increment: 1 },
        },
      });
      if (claimed.count !== 1) throw new ConflictException('Le protocole a été modifié entre-temps. Rechargez avant de continuer.');
      await this.audit(tx, actor, protocol.id, version.id, version.status === 'SUBMITTED' ? 'SUBMISSION_WITHDRAWN_BY_EDIT' : 'DRAFT_SAVED', summarizeDefinition(definition));
      return tx.opsProtocolVersion.findUniqueOrThrow({ where: { id: version.id }, select: { id: true, lockVersion: true, status: true } });
    });
    return { ...result, layout: layoutDefinition(definition), summary: summarizeDefinition(definition) };
  }

  async submit(actor: OpsActor, buildingId: string, protocolId: string, versionId: string) {
    const protocol = await this.requireProtocol(actor, buildingId, protocolId, true);
    const version = protocol.versions.find((v) => v.id === versionId);
    if (!version) throw new NotFoundException('Version introuvable');
    if (version.status !== 'DRAFT') throw new ConflictException('Seul un brouillon se soumet pour approbation.');
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.opsProtocolVersion.updateMany({
        where: { id: version.id, status: 'DRAFT', lockVersion: version.lockVersion },
        data: { status: 'SUBMITTED', submittedAt: new Date(), submittedByType: actor.type, submittedById: actor.id, lockVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) throw new ConflictException('Le protocole a été modifié entre-temps. Rechargez avant de continuer.');
      await this.audit(tx, actor, protocol.id, version.id, 'SUBMITTED', null);
    });
    return { ok: true };
  }

  /**
   * Approbation (double contrôle) : la personne qui approuve n'a pas modifié
   * cette version. Une version générée telle quelle à partir du plan approuvé
   * (aucune modification humaine) s'approuve directement. La version en
   * service est remplacée d'un coup ; elle reste consultable.
   */
  async approve(actor: OpsActor, buildingId: string, protocolId: string, versionId: string, note?: string) {
    const protocol = await this.requireProtocol(actor, buildingId, protocolId, true);
    const version = protocol.versions.find((v) => v.id === versionId);
    if (!version) throw new NotFoundException('Version introuvable');
    if (!['DRAFT', 'SUBMITTED'].includes(version.status)) throw new ConflictException('Cette version n’attend pas d’approbation.');
    const editors = (Array.isArray(version.editors) ? version.editors : []) as unknown as Editor[];
    if (editors.some((e) => e.type === actor.type && e.id === actor.id)) {
      throw new ForbiddenException('Double contrôle : une autre personne que celles qui ont modifié cette version doit l’approuver.');
    }
    if (version.status === 'DRAFT' && editors.length > 0) {
      throw new ConflictException('Cette version a été modifiée : elle doit d’abord être soumise pour approbation.');
    }
    try {
      normalizeDefinition(version.definition);
    } catch (error) {
      definitionError(error);
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.opsProtocolVersion.updateMany({
        where: { id: version.id, lockVersion: version.lockVersion, status: { in: ['DRAFT', 'SUBMITTED'] } },
        data: { status: 'APPROVED', decidedAt: now, decidedByType: actor.type, decidedById: actor.id, decisionNote: note?.trim().slice(0, 500) || null, lockVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) throw new ConflictException('Le protocole a été modifié entre-temps. Rechargez avant de continuer.');
      if (protocol.activeVersionId) {
        await tx.opsProtocolVersion.updateMany({ where: { id: protocol.activeVersionId, status: 'APPROVED' }, data: { status: 'SUPERSEDED' } });
      }
      await tx.opsProtocol.update({ where: { id: protocol.id }, data: { activeVersionId: version.id } });
      await this.audit(tx, actor, protocol.id, version.id, 'APPROVED', { versionNumber: version.versionNumber, replaced: protocol.activeVersionId ?? null, note: note?.trim() || null });
    });
    return { ok: true };
  }

  async reject(actor: OpsActor, buildingId: string, protocolId: string, versionId: string, note?: string) {
    const reason = String(note ?? '').trim();
    if (!reason) throw new BadRequestException('Indiquez ce qui doit être corrigé.');
    const protocol = await this.requireProtocol(actor, buildingId, protocolId, true);
    const version = protocol.versions.find((v) => v.id === versionId);
    if (!version || !['DRAFT', 'SUBMITTED'].includes(version.status)) throw new ConflictException('Cette version n’attend pas de décision.');
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.opsProtocolVersion.updateMany({
        where: { id: version.id, lockVersion: version.lockVersion },
        data: { status: 'REJECTED', decidedAt: new Date(), decidedByType: actor.type, decidedById: actor.id, decisionNote: reason.slice(0, 500), lockVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) throw new ConflictException('Le protocole a été modifié entre-temps. Rechargez avant de continuer.');
      await this.audit(tx, actor, protocol.id, version.id, version.status === 'DRAFT' && (version.createdById === actor.id) ? 'DRAFT_ABANDONED' : 'REJECTED', { reason });
    });
    return { ok: true };
  }

  // ── Outils ───────────────────────────────────────────────────────────────

  private async requireProtocol(actor: OpsActor, buildingId: string, protocolId: string, includeVersions = false) {
    const protocol = await this.prisma.opsProtocol.findFirst({
      where: { id: protocolId, organizationId: actor.organizationId, buildingId, archivedAt: null },
      include: { versions: includeVersions ? { orderBy: { versionNumber: 'desc' } } : false },
    });
    if (!protocol) throw new NotFoundException('Protocole introuvable');
    return protocol as typeof protocol & { versions: Array<Prisma.OpsProtocolVersionGetPayload<object>> };
  }

  private audit(tx: Prisma.TransactionClient, actor: OpsActor, protocolId: string, versionId: string | null, action: string, details: unknown) {
    return tx.opsProtocolAudit.create({
      data: {
        organizationId: actor.organizationId,
        protocolId,
        versionId,
        action,
        actorType: actor.type as CoroActorType,
        actorId: actor.id,
        actorLabel: actor.label.slice(0, 120),
        details: (details ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }

  /** Procédure de la bibliothèque, pour un type d'incident absent du plan (aperçu seulement). */
  libraryProcedure(incidentType: string) {
    const code = INCIDENT_TYPE_PROCEDURES[incidentType]?.[0];
    return code ? PROCEDURE_MAP[code] ?? null : null;
  }
}

function mergeEditor(raw: unknown, actor: OpsActor): Editor[] {
  const list = (Array.isArray(raw) ? raw : []) as Editor[];
  return list.some((e) => e.type === actor.type && e.id === actor.id) ? list : [...list, { type: actor.type, id: actor.id }];
}
