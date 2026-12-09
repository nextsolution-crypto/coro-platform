import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DemoCommunicationChannel, Prisma } from '@prisma/client';
import { DemoCommunicationPolicyService } from '../../demo-environment/demo-communication-policy.service';
import { KnowledgeExtractorService } from '../../knowledge/knowledge-extractor.service';
import { decodeUploadName } from '../../common/upload-file-name';
import { PrismaService } from '../../prisma/prisma.service';
import { ProjectFilesService } from '../../project-files/project-files.service';
import { StorageService } from '../../storage/storage.service';
import { RueActor, RueConfigurationService } from '../rue-configuration/rue-configuration.service';
import {
  buildDocumentText,
  buildRuePrompt,
  ProposalItem,
  RUE_IMPORT_MODEL,
  RUE_IMPORT_OPERATION,
  RUE_IMPORT_TOOL,
  RueProposal,
  sanitizeRueProposal,
  sourceReference,
} from './rue-import-extraction';
import { findDuplicates, matchScenario, SiteSnapshot } from './rue-import-duplicates';

// Import d'un PUE ou d'une analyse de dispersion du client (Sentinelle
// Population, déc. 2026).
// 1. Le document est déposé comme fichier du bâtiment (antivirus, empreinte).
// 2. Une tâche attend l'antivirus, extrait le texte (OCR au besoin) et
//    demande une proposition à CORO AI.
// 3. Le client coche ce qu'il garde : chaque élément entre en IMPORT,
//    avec « fichier, p. N », et reste à valider.

const ALLOWED_MIME = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const SCAN_WAIT_MS = 45 * 60 * 1000;
const STUCK_MS = 15 * 60 * 1000;

export type ApplyResult = { id: string; status: 'APPLIED' | 'SKIPPED'; reason?: string };

@Injectable()
export class RueImportService {
  private readonly logger = new Logger(RueImportService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: ProjectFilesService,
    private readonly storage: StorageService,
    private readonly extractor: KnowledgeExtractorService,
    private readonly rue: RueConfigurationService,
    @Optional() private readonly demoPolicy?: DemoCommunicationPolicyService,
  ) {}

  // ── Dépôt et consultation ────────────────────────────────────────────────

  async upload(
    buildingId: string,
    organizationId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined,
    documentKind: unknown,
    actor: RueActor,
  ) {
    if (!file?.buffer?.length) throw new BadRequestException('Document requis (PDF ou Word)');
    if (!process.env.ANTHROPIC_API_KEY) throw new ServiceUnavailableException('CORO AI n’est pas configuré sur ce serveur.');
    const building = await this.prisma.building.findFirst({ where: { id: buildingId, organizationId }, select: { id: true } });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    const pending = await this.prisma.rueDocumentImport.count({
      where: { buildingId, status: { in: ['WAITING_SCAN', 'EXTRACTING'] } },
    });
    if (pending >= 3) throw new ConflictException('Trois documents sont déjà en cours d’analyse pour ce site.');

    const stored = await this.files.uploadFile({
      buildingId,
      organizationId,
      name: decodeUploadName(file.originalname).slice(0, 200),
      category: 'documents_reference',
      buffer: file.buffer,
      mimeType: file.mimetype,
      size: file.size,
      visibility: 'shared',
      ...(actor.type === 'CLIENT_USER' ? { uploadedByClientId: actor.id } : { uploadedById: actor.id }),
    });
    if (!ALLOWED_MIME.has(stored.mimeType)) {
      // Le fichier reste au dossier du bâtiment ; seul l'import est refusé.
      throw new BadRequestException('Seuls les PDF et documents Word peuvent être analysés.');
    }
    const created = await this.prisma.rueDocumentImport.create({
      data: {
        organizationId,
        buildingId,
        projectFileId: stored.id,
        documentKind: documentKind === 'DISPERSION' ? 'DISPERSION' : 'PUE',
        createdByType: actor.type,
        createdById: actor.id,
      },
    });
    void this.process(created.id).catch(() => undefined);
    return this.present(created, stored.name);
  }

  async list(buildingId: string, organizationId: string) {
    const rows = await this.prisma.rueDocumentImport.findMany({
      where: { buildingId, organizationId, status: { not: 'DISCARDED' } },
      include: { projectFile: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return rows.map((row) => this.present(row, row.projectFile.name, false));
  }

  async get(buildingId: string, organizationId: string, id: string) {
    const row = await this.find(buildingId, organizationId, id);
    const duplicates = row.proposal
      ? findDuplicates(row.proposal as unknown as RueProposal, await this.siteSnapshot(buildingId))
      : {};
    return { ...this.present(row, row.projectFile.name), duplicates };
  }

  /** Ce que le site contient déjà (éléments actifs), pour repérer les doublons. */
  async siteSnapshot(buildingId: string): Promise<SiteSnapshot> {
    const profile = await this.prisma.rueFacilityProfile.findUnique({
      where: { buildingId },
      select: {
        assessmentStatus: true,
        substances: {
          where: { isActive: true },
          select: {
            id: true,
            regulatedSubstance: { select: { casNumber: true, nameFR: true } },
            containerSystems: { where: { isActive: true }, select: { name: true, code: true } },
          },
        },
        emergencyScenarios: {
          where: { isActive: true },
          select: {
            id: true,
            nameFR: true,
            impactDistanceKm: true,
            impactZones: { where: { isActive: true }, select: { code: true, nameFR: true, maxDistanceKm: true } },
            emergencyMeasures: { where: { isActive: true }, select: { titleFR: true } },
          },
        },
        surroundingAssets: { where: { isActive: true }, select: { name: true } },
        localAuthorities: { where: { isActive: true }, select: { name: true, publicPhone: true } },
      },
    });
    const p = profile as any;
    return {
      assessmentStatus: p?.assessmentStatus ?? null,
      substances: (p?.substances ?? []).map((x: any) => ({
        id: x.id, cas: x.regulatedSubstance.casNumber, name: x.regulatedSubstance.nameFR, containers: x.containerSystems,
      })),
      scenarios: (p?.emergencyScenarios ?? []).map((x: any) => ({
        id: x.id, name: x.nameFR, impactDistanceKm: x.impactDistanceKm,
        zones: x.impactZones.map((z: any) => ({ code: z.code, name: z.nameFR, maxDistanceKm: z.maxDistanceKm })),
        measures: x.emergencyMeasures.map((m: any) => ({ title: m.titleFR })),
      })),
      assets: p?.surroundingAssets ?? [],
      authorities: (p?.localAuthorities ?? []).map((x: any) => ({ name: x.name, phone: x.publicPhone })),
    };
  }

  async discard(buildingId: string, organizationId: string, id: string) {
    await this.find(buildingId, organizationId, id);
    await this.prisma.rueDocumentImport.update({ where: { id }, data: { status: 'DISCARDED' } });
    return { ok: true };
  }

  private async find(buildingId: string, organizationId: string, id: string) {
    const row = await this.prisma.rueDocumentImport.findFirst({
      where: { id, buildingId, organizationId },
      include: { projectFile: { select: { name: true } } },
    });
    if (!row) throw new NotFoundException('Import introuvable');
    return row;
  }

  private present(row: any, fileName: string, withProposal = true) {
    return {
      id: row.id,
      fileName,
      documentKind: row.documentKind,
      status: row.status,
      error: row.error,
      pageCount: row.pageCount,
      truncated: row.truncated,
      appliedItemIds: row.appliedItemIds ?? [],
      lastAppliedAt: row.lastAppliedAt,
      createdAt: row.createdAt,
      ...(withProposal ? { proposal: row.proposal ?? null } : {}),
    };
  }

  // ── Traitement en arrière-plan ───────────────────────────────────────────

  @Interval(20_000)
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      // Traitement interrompu (redémarrage) : on le relance une fois.
      await this.prisma.rueDocumentImport.updateMany({
        where: { status: 'EXTRACTING', updatedAt: { lt: new Date(Date.now() - STUCK_MS) } },
        data: { status: 'FAILED', error: 'L’analyse a été interrompue : relancez l’import.' },
      });
      const waiting = await this.prisma.rueDocumentImport.findMany({
        where: { status: 'WAITING_SCAN' },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: 3,
      });
      for (const row of waiting) await this.process(row.id);
    } catch (error) {
      this.logger.warn(`Imports RUE : ${error instanceof Error ? error.message : 'erreur'}`);
    } finally {
      this.running = false;
    }
  }

  async process(id: string) {
    const row = await this.prisma.rueDocumentImport.findUnique({
      where: { id },
      include: { projectFile: true, building: { select: { name: true } } },
    });
    if (!row || row.status !== 'WAITING_SCAN') return;
    const scan = row.projectFile.malwareScanStatus;
    if (scan === 'PENDING') {
      if (Date.now() - row.createdAt.getTime() > SCAN_WAIT_MS) {
        await this.fail(id, 'L’analyse antivirus du document n’a pas abouti : réessayez plus tard.');
      }
      return;
    }
    if (scan !== null && scan !== 'CLEAN') {
      await this.fail(id, 'Le document n’a pas passé l’analyse antivirus.');
      return;
    }
    // Une seule tâche prend l'import (plusieurs serveurs possibles).
    const claimed = await this.prisma.rueDocumentImport.updateMany({
      where: { id, status: 'WAITING_SCAN' },
      data: { status: 'EXTRACTING', model: RUE_IMPORT_MODEL },
    });
    if (!claimed.count) return;

    try {
      await this.allowExternal(row.organizationId, id);
      const bytes = await this.storage.downloadPrivate(row.projectFile.storageKey);
      const pages = await this.extractor.extract(bytes, row.projectFile.mimeType);
      if (!pages.some((p) => p.text.trim().length > 20)) throw new Error('EMPTY_DOCUMENT');
      const { text, truncated } = buildDocumentText(pages);
      const prompt = buildRuePrompt({
        fileName: row.projectFile.name,
        buildingName: row.building.name,
        documentKind: row.documentKind,
        text,
        truncated,
      });
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Anthropic = require('@anthropic-ai/sdk').default;
      const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 9 * 60 * 1000 });
      const response = await client.messages.create({
        model: RUE_IMPORT_MODEL,
        max_tokens: 16000,
        tools: [RUE_IMPORT_TOOL],
        tool_choice: { type: 'tool', name: RUE_IMPORT_TOOL.name },
        messages: [{ role: 'user', content: prompt }],
      });
      const block = response.content.find((b: { type: string }) => b.type === 'tool_use') as { input?: unknown } | undefined;
      if (!block) throw new Error('NO_TOOL_OUTPUT');
      const maxPage = Math.max(...pages.map((p) => p.pageNumber), 1);
      const proposal = sanitizeRueProposal(block.input, maxPage);
      await this.prisma.rueDocumentImport.update({
        where: { id },
        data: {
          status: 'READY',
          proposal: proposal as unknown as Prisma.InputJsonValue,
          pageCount: maxPage,
          truncated,
          error: null,
        },
      });
    } catch (error) {
      const code = error instanceof Error ? error.message : 'IMPORT_ERROR';
      const message =
        code === 'EXTERNAL_AI_DISABLED_FOR_DEMO'
          ? 'CORO AI est bloqué dans cet environnement de démonstration.'
          : code === 'EMPTY_DOCUMENT'
            ? 'Aucun texte lisible dans ce document.'
            : code === 'EXTRACTOR_BUSY'
              ? null
              : 'CORO AI n’a pas pu analyser le document : réessayez dans un moment.';
      if (message === null) {
        // Extracteur occupé : on remet l'import en file.
        await this.prisma.rueDocumentImport.update({ where: { id }, data: { status: 'WAITING_SCAN' } });
        return;
      }
      if (!['EXTERNAL_AI_DISABLED_FOR_DEMO', 'EMPTY_DOCUMENT'].includes(code)) {
        this.logger.warn(`Import RUE ${id} en échec : ${code.slice(0, 200)}`);
      }
      await this.fail(id, message);
    }
  }

  private async fail(id: string, message: string) {
    await this.prisma.rueDocumentImport.update({ where: { id }, data: { status: 'FAILED', error: message } });
  }

  private async allowExternal(organizationId: string, id: string) {
    if (this.demoPolicy) {
      const decision = await this.demoPolicy.evaluate({
        organizationId,
        channel: DemoCommunicationChannel.AI_PROVIDER,
        operation: RUE_IMPORT_OPERATION,
        payload: { importId: id },
        idempotencyKey: `rue-import:${id}:${Date.now()}`,
      } as never);
      if (decision.disposition !== 'LIVE') throw new Error('EXTERNAL_AI_DISABLED_FOR_DEMO');
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error('DEMO_COMMUNICATION_POLICY_REQUIRED');
    }
  }

  // ── Application des éléments choisis ─────────────────────────────────────

  async apply(buildingId: string, organizationId: string, id: string, itemIds: unknown, actor: RueActor) {
    const row = await this.find(buildingId, organizationId, id);
    if (row.status !== 'READY' || !row.proposal) throw new BadRequestException('Aucune proposition à appliquer');
    if (!Array.isArray(itemIds) || !itemIds.length) throw new BadRequestException('Choisissez au moins un élément');
    const chosen = new Set(itemIds.map(String));
    const already = new Set(row.appliedItemIds);
    const proposal = row.proposal as unknown as RueProposal;
    const fileName = row.projectFile.name;
    const results: ApplyResult[] = [];
    const ref = (item: ProposalItem) => ({ source: 'IMPORT' as const, sourceReference: sourceReference(fileName, item.pages) });
    const wanted = (item: ProposalItem) => chosen.has(item.id) && !already.has(item.id);
    const attempt = async (item: ProposalItem, fn: () => Promise<unknown>) => {
      try {
        await fn();
        results.push({ id: item.id, status: 'APPLIED' });
      } catch (error) {
        results.push({ id: item.id, status: 'SKIPPED', reason: error instanceof Error ? error.message : 'Erreur' });
      }
    };
    const pickFields = (item: ProposalItem, omit: string[]) =>
      Object.fromEntries(Object.entries(item).filter(([k]) => !['id', 'pages', 'quote', ...omit].includes(k)));

    // Profil : créé au besoin (sans changer un statut existant non choisi).
    const profileExists = !!(await this.prisma.rueFacilityProfile.findUnique({ where: { buildingId }, select: { id: true } }));
    const a = proposal.assessment;
    if (a && wanted(a)) {
      await attempt(a, () => this.rue.saveProfile(buildingId, organizationId, {
        assessmentStatus: a.assessmentStatus,
        assessmentReference: a.assessmentReference ?? sourceReference(fileName, a.pages),
      }, actor));
    } else if (!profileExists) {
      await this.rue.saveProfile(buildingId, organizationId, { assessmentStatus: 'ASSESSMENT_IN_PROGRESS' }, actor);
    }

    // Substances : rapprochées de la liste officielle par numéro CAS.
    const siteSubstances = async () =>
      this.prisma.rueFacilitySubstance.findMany({
        where: { facilityProfile: { buildingId }, isActive: true },
        select: { id: true, regulatedSubstance: { select: { casNumber: true } } },
      });
    for (const s of proposal.substances.filter(wanted)) {
      await attempt(s, async () => {
        if (!s.casNumber) throw new Error('Numéro CAS absent : ajoutez la substance à la main');
        const regulated = await this.prisma.rueRegulatedSubstance.findFirst({
          where: { casNumber: s.casNumber as string, isActive: true, ...(s.schedulePart ? { schedulePart: s.schedulePart as number } : {}) },
          orderBy: { schedulePart: 'asc' },
          select: { id: true },
        });
        if (!regulated) throw new Error(`CAS ${s.casNumber} absent de l’annexe 1`);
        await this.rue.addSubstance(buildingId, organizationId, {
          regulatedSubstanceId: regulated.id,
          maximumQuantityTonnes: s.maximumQuantityTonnes,
          concentrationPercent: s.concentrationPercent,
        }, ref(s));
      });
    }
    const byCas = new Map<string, string>((await siteSubstances()).map((s) => [s.regulatedSubstance.casNumber as string, s.id as string]));

    for (const c of proposal.containers.filter(wanted)) {
      await attempt(c, async () => {
        const substanceId = c.substanceCasNumber ? byCas.get(c.substanceCasNumber as string) : undefined;
        if (!substanceId) throw new Error('Substance du réservoir non déclarée pour le site');
        if (c.maximumCapacityTonnes === undefined) throw new Error('Capacité absente');
        await this.rue.addContainer(buildingId, organizationId, substanceId, pickFields(c, ['substanceCasNumber']), ref(c));
      });
    }

    // Scénarios : la clé (S1…) relie zones et mesures au scénario créé.
    const scenarioIds = new Map<string, string>();
    for (const sc of proposal.scenarios.filter(wanted)) {
      await attempt(sc, async () => {
        const created = await this.rue.addScenario(buildingId, organizationId, {
          ...pickFields(sc, ['key', 'substanceCasNumber']),
          facilitySubstanceId: sc.substanceCasNumber ? byCas.get(sc.substanceCasNumber as string) ?? null : null,
        }, ref(sc));
        scenarioIds.set(sc.key as string, created.id);
        if (row.documentKind === 'DISPERSION' || sc.impactDistanceKm !== undefined || sc.dispersionModelName) {
          await this.prisma.rueEmergencyScenario.update({ where: { id: created.id }, data: { dispersionSourceFileId: row.projectFileId } });
        }
      });
    }
    // Scénario non créé ici mais déjà présent sur le site (autre document,
    // passage précédent, saisie manuelle) : zones et mesures s'y rattachent.
    if (proposal.scenarios.some((sc) => !scenarioIds.has(sc.key as string))) {
      const site = await this.siteSnapshot(buildingId);
      for (const sc of proposal.scenarios) {
        if (scenarioIds.has(sc.key as string)) continue;
        const existing = matchScenario(sc, site);
        if (existing) scenarioIds.set(sc.key as string, existing.id);
      }
    }
    const scenarioFor = (item: ProposalItem) => {
      const scenarioId = scenarioIds.get(item.scenarioKey as string);
      if (!scenarioId) throw new Error('Scénario absent du site : cochez aussi le scénario');
      return scenarioId;
    };
    for (const z of proposal.zones.filter(wanted)) {
      await attempt(z, () => this.rue.addZone(buildingId, organizationId, scenarioFor(z), pickFields(z, ['scenarioKey']), ref(z)));
    }
    for (const m of proposal.measures.filter(wanted)) {
      await attempt(m, () => this.rue.addMeasure(buildingId, organizationId, scenarioFor(m), pickFields(m, ['scenarioKey']), ref(m)));
    }
    for (const as of proposal.assets.filter(wanted)) {
      await attempt(as, () => this.rue.addAsset(buildingId, organizationId, pickFields(as, []), ref(as)));
    }
    for (const au of proposal.authorities.filter(wanted)) {
      await attempt(au, () => this.rue.addAuthority(buildingId, organizationId, pickFields(au, []), ref(au)));
    }

    const applied = results.filter((r) => r.status === 'APPLIED').map((r) => r.id);
    if (applied.length) {
      await this.prisma.rueDocumentImport.update({
        where: { id },
        data: { appliedItemIds: { push: applied }, lastAppliedAt: new Date() },
      });
    }
    return { results, applied: applied.length, skipped: results.length - applied.length };
  }
}
