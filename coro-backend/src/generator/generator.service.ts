import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { keepManualEdits, resolveActiveRoleCodes, roleCoverageFromContent } from './regeneration.helpers';
import { projectRoleChoices } from './role-registry';
import { refreshSavedModule2 } from './module2-refresh';
import { applyRoleCoverage, findUncoveredRoles, RoleCoverage, sanitizeAssignments, toRoleCoverage } from './role-coverage';
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdviserActor, editableProjectAccessWhere, projectAccessWhere, projectReadWhere } from '../auth/project-access';
import { generateModule1, DocumentContext } from './module1/module1.index';
import { generateModule2 } from './module2.templates';
import { generateModule3 } from './module3.templates';
import {
  generateModule4,
  getActiveProcedures,
  getAllProcedures,
} from './module4.templates';
import { generateModule8 } from './module8.templates';
import { generatePcaModules } from './pca.templates';
export interface DocumentGenerationCommand {
  idempotencyKey?: string;
  expectedDocumentVersion?: string | number;
}
import { DocumentEditorIntegrityService } from './document-editor-integrity.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class GeneratorService {
  constructor(
    private prisma: PrismaService,
    private readonly editorIntegrity: DocumentEditorIntegrityService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Normalise les valeurs booléennes provenant du configurateur.
   * Conserve la compatibilité avec les anciennes valeurs stringifiées.
   */
  private asBool(value: any): boolean {
    if (value === true) return true;
    if (
      value === false ||
      value === null ||
      value === undefined ||
      value === ''
    )
      return false;

    if (typeof value === 'number') return value !== 0;

    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      return ['true', '1', 'oui', 'yes', 'y', 'o'].includes(normalized);
    }

    return Boolean(value);
  }

  private async loadProceduresFromDB(
    organizationId: string,
    config: any,
    documentType: string,
    activeRoleCodes: string[] | RoleCoverage,
    customProcedureIds: string[],
    projectId?: string,
  ): Promise<any[]> {
    const coverage = toRoleCoverage(activeRoleCodes);
    try {
      // ─────────────────────────────────────────────────────────────
      // 1) Procédures par défaut actives
      // ─────────────────────────────────────────────────────────────
      const defaults = await this.prisma.procedureDefault.findMany({
        where: { isActive: true },
        orderBy: { code: 'asc' },
      });

      // ─────────────────────────────────────────────────────────────
      // 2) Overrides organisation + projet
      //
      // Priorité métier :
      // override projet > override organisation > défaut
      // ─────────────────────────────────────────────────────────────
      const organizationOverrides: any[] =
        await this.prisma.procedureOverride.findMany({
          where: {
            organizationId,
            projectId: null,
          },
        });

      const projectOverrides: any[] = projectId
        ? await this.prisma.procedureOverride.findMany({
            where: {
              organizationId,
              projectId,
            },
          })
        : [];

      const organizationOverrideMap = new Map<string, any>(
        organizationOverrides.map((o: any) => [o.procedureId, o]),
      );

      const projectOverrideMap = new Map<string, any>(
        projectOverrides.map((o: any) => [o.procedureId, o]),
      );

      // ─────────────────────────────────────────────────────────────
      // 3) Construire la version effective de chaque procédure
      // ─────────────────────────────────────────────────────────────
      const allProcs = defaults.map((d) => {
        const organizationOverride = organizationOverrideMap.get(d.id);
        const projectOverride = projectOverrideMap.get(d.id);

        const content =
          (projectOverride?.content as any) ??
          (organizationOverride?.content as any) ??
          (d.content as any) ??
          {};

        return {
          ...content,
          id: d.id,
          _originalId: content.id,

          // L'activation/désactivation propre au projet est prioritaire.
          // En l'absence d'override projet, la procédure reste active.
          _projectIsActive: projectOverride
            ? projectOverride.isActive !== false
            : true,
        };
      });

      // ─────────────────────────────────────────────────────────────
      // 4) Déterminer les procédures automatiquement applicables
      //    avec la même logique que la registry TypeScript
      // ─────────────────────────────────────────────────────────────
      const autoFromTS = getActiveProcedures(config, documentType, coverage);

      const autoCodes = new Set(autoFromTS.map((p) => p?.code).filter(Boolean));

      const allTSCodes = new Set(
        getAllProcedures()
          .map((p) => p?.code)
          .filter(Boolean),
      );

      const filterRoleSections = (procedure: any) =>
        applyRoleCoverage(procedure, coverage);

      const isUsable = (procedure: any) => {
        if (!procedure) return false;
        if (procedure._projectIsActive === false) return false;

        const filtered = filterRoleSections(procedure);

        const hasGeneralDirectives =
          Array.isArray(filtered.directivesGenerales) &&
          filtered.directivesGenerales.length > 0;

        const hasApplicableRoleSections =
          Array.isArray(filtered.roleSections) &&
          filtered.roleSections.length > 0;

        return hasGeneralDirectives || hasApplicableRoleSections;
      };

      // ─────────────────────────────────────────────────────────────
      // 5) Procédures automatiques
      // ─────────────────────────────────────────────────────────────
      const autoProcedures = allProcs
        .filter((p) => autoCodes.has(p.code))
        .filter(isUsable)
        .map(filterRoleSections);

      // ─────────────────────────────────────────────────────────────
      // 6) Nouvelles procédures créées directement en DB
      //    (absentes des fichiers TS), activées par défaut avec
      //    activationRule = 'always'
      // ─────────────────────────────────────────────────────────────
      const newDefaultProcedures = allProcs
        .filter((p) => {
          if (p._projectIsActive === false) return false;
          if (allTSCodes.has(p.code)) return false;
          if (customProcedureIds.includes(p.id)) return false;
          if (p.activationRule !== 'always') return false;

          const docTypes: string[] = Array.isArray(p.documentTypes)
            ? p.documentTypes
            : [];

          if (docTypes.length === 0) return true;
          return docTypes.includes(documentType);
        })
        .filter(isUsable)
        .map(filterRoleSections);

      // ─────────────────────────────────────────────────────────────
      // 7) Procédures standards ajoutées manuellement
      // ─────────────────────────────────────────────────────────────
      const manualProcedures = allProcs
        .filter(
          (p) =>
            customProcedureIds.includes(p.id) &&
            !autoCodes.has(p.code) &&
            p._projectIsActive !== false,
        )
        .filter(isUsable)
        .map(filterRoleSections);

      // ─────────────────────────────────────────────────────────────
      // 8) Procédures IA / CustomProcedure ajoutées au projet
      // ─────────────────────────────────────────────────────────────
      const standardProcedureIds = new Set(allProcs.map((p) => p.id));

      const customIAIds = customProcedureIds.filter(
        (id: string) => !standardProcedureIds.has(id),
      );

      const customIAProcedures =
        customIAIds.length > 0
          ? await this.prisma.customProcedure.findMany({
              where: {
                organizationId,
                id: { in: customIAIds },
                OR: [
                  ...(projectId ? [{ projectId }] : []),
                  { isPublished: true },
                ],
              },
            })
          : [];

      const customIAMap = new Map(customIAProcedures.map((p) => [p.id, p]));

      // Respecter l'ordre de customProcedureIds.
      const iaProcedures = customIAIds
        .map((id) => customIAMap.get(id))
        .filter(Boolean)
        .filter((p: any) => {
          // Le toggle de l'éditeur utilise ACTIVE / DRAFT.
          // Si le champ status n'existe pas sur un ancien enregistrement,
          // on conserve la compatibilité en le considérant actif.
          return !p.status || p.status === 'ACTIVE';
        })
        .map((p: any) => {
          const content = (p.content as any) || {};

          return {
            id: p.id,
            code: p.code,
            titleFR: content.titleFR || p.titleFR,
            titleEN: content.titleEN || p.titleEN,
            icon: content.icon,
            headerColor:
              content.headerColor || content.color || p.color || '#2C3E50',
            color: content.color || p.color || '#2C3E50',
            activationRule: content.activationRule || 'manual',
            documentTypes: content.documentTypes || [],
            phase: content.phase,
            directivesGenerales: content.directivesGenerales || [],
            roleSections: (content.roleSections || [])
              .map((rs: any) => ({
                roleCode: rs.roleCode,
                roleLabelFR: rs.roleLabelFR || rs.roleName || rs.roleCode,
                roleLabelEN:
                  rs.roleLabelEN || rs.roleNameEN || rs.roleName || rs.roleCode,
                headerColor:
                  rs.headerColor || content.headerColor || p.color || '#2C3E50',
                steps: Array.isArray(rs.steps)
                  ? rs.steps
                  : (rs.actions || []).map((action: string, idx: number) => ({
                      id: `${p.code}_${idx}`,
                      textFR: action,
                      textEN:
                        rs.actionsEN && rs.actionsEN[idx]
                          ? rs.actionsEN[idx]
                          : action,
                    })),
              })),
            importantBoxes: content.importantBoxes || [],
            objective: content.objective || p.objective,
            _isCustomIA: true,
          };
        })
        .filter(isUsable)
        .map(filterRoleSections);

      // ─────────────────────────────────────────────────────────────
      // 9) Dédupliquer en conservant l'ordre
      // ─────────────────────────────────────────────────────────────
      const combined = [
        ...autoProcedures,
        ...newDefaultProcedures,
        ...manualProcedures,
        ...iaProcedures,
      ];

      const seen = new Set<string>();

      return combined.filter((proc) => {
        const key = proc.id || proc.code;
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    } catch (err) {
      console.warn('Fallback aux procédures TypeScript:', err);

      // Retourne vide :
      // generateModule4() utilisera alors son fallback TypeScript.
      return [];
    }
  }

  private async assertProjectOwnership(projectId: string, actor: AdviserActor) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, isActive: true, ...projectReadWhere(actor) },
    });
    if (!project) {
      throw new NotFoundException('Projet introuvable');
    }
  }

  private async assertMutableProjectAccess(projectId: string, actor: AdviserActor) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectAccessWhere(actor) },
      select: { id: true, isActive: true, status: true },
    });
    if (!project) {
      throw new NotFoundException('Projet introuvable');
    }
    if (!project.isActive || project.status === 'ARCHIVED') {
      throw new ConflictException(
        'Le projet archivé ou désactivé ne peut pas être généré.',
      );
    }
  }

  private normalizeGenerationCommand(command: DocumentGenerationCommand) {
    const idempotencyKey = command.idempotencyKey?.trim() || '';
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(idempotencyKey)) {
      throw new BadRequestException(
        'Une clé d’idempotence valide est requise pour générer le document.',
      );
    }
    const expectedDocumentVersion = Number(command.expectedDocumentVersion);
    if (
      !Number.isSafeInteger(expectedDocumentVersion) ||
      expectedDocumentVersion < 0
    ) {
      throw new BadRequestException(
        'La version documentaire attendue est requise et doit être positive ou nulle.',
      );
    }
    return { idempotencyKey, expectedDocumentVersion };
  }

  private stableValue(value: any): any {
    if (Array.isArray(value)) return value.map((item) => this.stableValue(item));
    if (value && typeof value === 'object') {
      return Object.keys(value)
        .sort()
        .reduce((result, key) => {
          result[key] = this.stableValue(value[key]);
          return result;
        }, {} as Record<string, any>);
    }
    return value;
  }

  private generationPayloadHash(documentType: string, config: any): string {
    return createHash('sha256')
      .update(JSON.stringify(this.stableValue({ documentType, config })))
      .digest('hex');
  }

  private responseFromDocument(document: any, replayed: boolean) {
    return {
      documentId: document.id,
      title: document.title,
      content: document.content,
      status: document.status,
      version: document.version,
      projectId: document.projectId,
      replayed,
    };
  }

  private async persistGeneratedDocument(
    projectId: string,
    actor: AdviserActor,
    command: ReturnType<GeneratorService['normalizeGenerationCommand']>,
    payloadHash: string,
    documentData: any,
  ) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`document-generation:${projectId}`}, 0))`;
      await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${projectId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${actor.userId} FOR UPDATE`;

      const currentActor = await tx.user.findFirst({
        where: {
          id: actor.userId,
          organizationId: actor.organizationId,
          role: actor.role as any,
          isActive: true,
        },
        select: { id: true },
      });
      if (!currentActor) {
        throw new ForbiddenException('L’accès de l’utilisateur a été retiré.');
      }

      const project = await tx.project.findFirst({
        where: { id: projectId, ...editableProjectAccessWhere(actor) },
        select: { id: true },
      });
      if (!project) {
        throw new ConflictException(
          'Le projet a changé d’état ou d’affectation pendant la génération.',
        );
      }

      const prior = await tx.documentGenerationRequest.findUnique({
        where: {
          projectId_idempotencyKey: {
            projectId,
            idempotencyKey: command.idempotencyKey,
          },
        },
        include: { document: true },
      });
      if (prior) {
        if (
          prior.actorUserId !== actor.userId ||
          prior.organizationId !== actor.organizationId ||
          prior.payloadHash !== payloadHash ||
          prior.expectedDocumentVersion !== command.expectedDocumentVersion
        ) {
          throw new ConflictException(
            'Cette clé d’idempotence appartient à une demande incompatible.',
          );
        }
        return this.responseFromDocument(prior.document, true);
      }

      const existingDocuments = await tx.document.findMany({
        where: { projectId },
        orderBy: { createdAt: 'asc' },
        take: 2,
      });
      if (existingDocuments.length > 1) {
        throw new ConflictException(
          'Plusieurs documents courants existent pour ce projet; une réconciliation est requise.',
        );
      }
      const existing = existingDocuments[0] ?? null;
      const currentVersion = existing?.version ?? 0;
      if (currentVersion !== command.expectedDocumentVersion) {
        throw new ConflictException(
          `Conflit de version documentaire: version ${currentVersion} active.`,
        );
      }

      const nextVersion = currentVersion + 1;
      const data = { ...documentData, version: nextVersion, projectId };
      const document = existing
        ? await tx.document.update({ where: { id: existing.id }, data })
        : await tx.document.create({ data });

      const updated = await tx.project.updateMany({
        where: { id: projectId, ...editableProjectAccessWhere(actor) },
        data: {
          status: 'IN_PROGRESS',
          progress: 50,
          ...(actor.userId ? { lastEditedById: actor.userId } : {}),
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException(
          'Le projet a changé d’état ou d’affectation pendant la génération.',
        );
      }

      await tx.documentGenerationRequest.create({
        data: {
          projectId,
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          idempotencyKey: command.idempotencyKey,
          payloadHash,
          expectedDocumentVersion: command.expectedDocumentVersion,
          documentId: document.id,
          documentVersion: nextVersion,
        },
      });
      return this.responseFromDocument(document, false);
    }, {
      maxWait: 5_000,
      timeout: 15_000,
    });
  }

  /**
   * Résout la configuration utilisée pour une génération.
   *
   * Source canonique : Project.configData sauvegardé par le configurateur.
   * Fallback legacy : body reçu par /generator/generate/:projectId lorsque
   * configData n'existe pas encore (anciens projets / transition).
   *
   * IMPORTANT :
   * - on ne fusionne pas le body avec configData : un navigateur possédant
   *   un ancien localStorage ne doit jamais réintroduire des valeurs obsolètes;
   * - false, 0, tableaux vides et chaînes explicites sont conservés tels quels;
   * - une copie JSON détache le snapshot de l'objet Prisma / du body.
   */
  private async resolveGenerationConfig(
    projectId: string,
    organizationId: string,
    fallbackConfig: any,
  ): Promise<any> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId },
      select: { configData: true },
    });

    if (!project) {
      throw new NotFoundException('Projet introuvable');
    }

    const persistedConfig = project.configData as any;
    const hasPersistedConfig =
      persistedConfig !== null &&
      persistedConfig !== undefined &&
      typeof persistedConfig === 'object' &&
      !Array.isArray(persistedConfig) &&
      Object.keys(persistedConfig).length > 0;

    const source = hasPersistedConfig
      ? persistedConfig
      : (fallbackConfig ?? {});

    return JSON.parse(JSON.stringify(source));
  }

  private async buildContext(
    projectId: string,
    config: any,
  ): Promise<DocumentContext> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        client: true,
        building: true,
        user: true,
        organization: true,
      },
    });

    if (!project) {
      throw new NotFoundException('Projet introuvable');
    }

    const isPca = project.documentType === 'PCA';

    const defaultResponsableNom = `${project.user.firstName} ${project.user.lastName} — ${project.organization.companyName || 'CORO'}`;

    return {
      clientName: project.client.name,
      buildingName: project.building.name,
      buildingAddress: `${project.building.address}, ${project.building.city}, ${project.building.province}`,
      city: project.building.city,
      province: isPca
        ? project.building.province || ''
        : config.province || project.building.province || 'Quebec',
      year: project.year,
      documentType: project.documentType,

      // Métadonnées générales du document.
      //
      // Pour un PCA, PcaConfig ne contient pas les champs historiques
      // responsableNom / responsableTitre / dateReleve / versionDocument.
      // On évite donc de fabriquer des valeurs propres au PMU / PSI.
      responsableNom: isPca
        ? defaultResponsableNom
        : config.responsableNom || defaultResponsableNom,

      responsableTitre: isPca
        ? ''
        : config.responsableTitre ||
          project.building.responsableTitre ||
          'Directeur de la sécurité',

      dateReleve: isPca
        ? config.effectiveDate
          ? new Date(config.effectiveDate).toISOString().split('T')[0]
          : ''
        : config.dateReleve || new Date().toISOString().split('T')[0],

      versionDocument: isPca
        ? ''
        : config.versionDocument || 'Création initiale',

      historiqueList: isPca
        ? []
        : Array.isArray(config.historiqueList)
          ? config.historiqueList
          : [],

      // Ces données sont utilisées par les générateurs PMU / PSI.
      // PcaConfig ne les recueille pas : pour un PCA on ne déduit pas
      // artificiellement leur présence ou leur absence.
      floors: isPca ? 0 : (config.floors ?? 0),

      hauteurBatiment: isPca ? false : (config.hauteurBatiment ?? false),

      multiLocataires: isPca ? false : this.asBool(config.multiLocataires),

      companyName: project.organization.companyName || 'CORO',

      companyPhone: project.organization.companyPhone || '',

      buildingManagerName: isPca
        ? ''
        : (config.responsableNom ||
            [project.building.responsableFirstName, project.building.responsableLastName]
              .filter(Boolean)
              .join(' ')
          ).trim(),

      responsablePhone: isPca ? '' : project.building.responsablePhone || '',

      centraleSurveillance: isPca ? '' : config.centraleSurveillance || '',

      centraleTelephone: isPca ? '' : config.centraleTelephone || '',

      buildingType: isPca
        ? project.building.buildingType || ''
        : config.buildingType || project.building.buildingType || 'office',

      has_sprinklers: isPca ? undefined : this.asBool(config.gicleurs),

      has_generator: isPca ? undefined : this.asBool(config.generatrice),

      has_elevators: isPca ? undefined : this.asBool(config.ascenseurs),

      has_hazardous_materials: isPca
        ? undefined
        : this.asBool(config.matieresDangereuses),
    };
  }

  async generateAndSave(
    projectId: string,
    config: any,
    actor: AdviserActor,
    rawCommand: DocumentGenerationCommand = {},
  ) {
    await this.assertMutableProjectAccess(projectId, actor);
    const command = this.normalizeGenerationCommand(rawCommand);
    const organizationId = actor.organizationId;
    const userId = actor.userId;

    // Une seule configuration résolue alimente toute la génération.
    // Project.configData est canonique; le body n'est qu'un fallback legacy.
    const resolvedConfig = await this.resolveGenerationConfig(
      projectId,
      organizationId,
      config,
    );

    const project = await this.prisma.project.findFirst({
      where: {
        id: projectId,
        organizationId,
      },
      select: {
        documentType: true,
      },
    });

    if (!project) {
      throw new NotFoundException('Projet introuvable');
    }

    let generationConfig = resolvedConfig;

    if (project.documentType === 'PCA') {
      const pcaConfig = await this.prisma.pcaConfig.findUnique({
        where: {
          projectId,
        },
      });

      if (!pcaConfig) {
        throw new NotFoundException(
          'Configuration PCA introuvable. Sauvegardez le configurateur avant de générer le document.',
        );
      }

      generationConfig = JSON.parse(JSON.stringify(pcaConfig));
    }

    const ctx = await this.buildContext(projectId, generationConfig);
    const isPca = ctx.documentType === 'PCA';
    const isPsi = ctx.documentType === 'PSI';
    const payloadHash = this.generationPayloadHash(
      ctx.documentType,
      generationConfig,
    );

    // ── Branche PCA ──
    if (isPca) {
      const existingPcaDoc = await this.prisma.document.findFirst({
        where: { projectId },
        select: { content: true },
      });
      const existingPcaContent = (existingPcaDoc?.content as any) || {};

      const pcaModules = generatePcaModules(ctx, generationConfig);

      const mergePcaModules = (
        newModules: any[],
        existingModules: any[],
      ): any[] => {
        if (!existingModules?.length) return newModules;
        return newModules.map((newMod: any) => {
          const existingMod = existingModules.find(
            (m: any) => m.moduleNumber === newMod.moduleNumber,
          );
          if (!existingMod) return newMod;
          const mergedSections = newMod.sections.map((newSec: any) => {
            const existingSec = existingMod.sections?.find(
              (s: any) => s.id === newSec.id,
            );
            if (
              existingSec?.content &&
              existingSec.content !== newSec.content
            ) {
              return { ...newSec, content: existingSec.content };
            }
            return newSec;
          });
          return { ...newMod, sections: mergedSections };
        });
      };

      const mergedFr = mergePcaModules(
        pcaModules.fr,
        existingPcaContent.modules_fr || [],
      );
      const mergedEn = mergePcaModules(
        pcaModules.en,
        existingPcaContent.modules_en || [],
      );

      const existing = await this.prisma.document.findFirst({
        where: { projectId },
      });
      const documentData = {
        title: `PCA - ${ctx.clientName} ${ctx.year}`,
        content: {
          modules_fr: mergedFr,
          modules_en: mergedEn,
          config: generationConfig,
          generatedAt: new Date(),
          // Sections personnalisées : jamais touchées par une régénération.
          customSections: await this.customSectionsToKeep(projectId, existingPcaContent),
        },
        status: 'IN_PROGRESS' as any,
        version: existing ? existing.version + 1 : 1,
        projectId,
      };
      return this.persistGeneratedDocument(
        projectId,
        actor,
        command,
        payloadHash,
        documentData,
      );
    }

    // Vérifier si l'organisation a un template Module 1 personnalisé
    const orgTemplate =
      await this.prisma.organizationModule1Template.findUnique({
        where: { organizationId },
      });

    let module1Result = generateModule1(ctx);

    if (orgTemplate && (orgTemplate.sections as any[]).length > 0) {
      const customSections = (orgTemplate.sections as any[]).map((s) => ({
        id: s.id,
        title: s.title,
        content: s.content
          .replace(/\{\{clientName\}\}/g, ctx.clientName)
          .replace(/\{\{buildingAddress\}\}/g, ctx.buildingAddress)
          .replace(/\{\{documentType\}\}/g, ctx.documentType),
      }));

      module1Result = {
        fr: {
          moduleNumber: 1,
          title: 'INTRODUCTION',
          language: 'fr',
          sections: customSections,
        },
        en: {
          moduleNumber: 1,
          title: 'INTRODUCTION',
          language: 'en',
          sections: customSections,
        },
      };
    }
    const module2Result = generateModule2(ctx);

    // Récupère section2_2 sauvegardée si elle existe
    const existingDoc = await this.prisma.document.findFirst({
      where: { projectId },
      select: { content: true },
    });
    const existingContent = (existingDoc?.content as any) || {};
    // Chercher les données M2 dans les deux structures possibles
    const section2_2 =
      existingContent?.module2?.section2_2 ||
      existingContent?.modules_fr
        ?.find((m: any) => m.moduleNumber === 2)
        ?.sections?.find((s: any) => s.id === '2.2' || s.id === 'm2_contacts')
        ?.contacts ||
      [];
    const existingCustomRoles = existingContent?.module3?.customRoles || [];

    const module3Result = isPsi
      ? null
      : generateModule3(ctx, resolvedConfig, section2_2, existingCustomRoles);

    // Récupère les rôles actifs depuis Module 3.
    // Chercher les rôles actifs dans les deux structures possibles.
    const savedOrgRoles =
      existingContent?.module3?.orgRoles ||
      existingContent?.modules_fr
        ?.find((m: any) => m.moduleNumber === 3)
        ?.sections?.find((s: any) => s.id === '3.1')?.orgRoles ||
      [];

    const activeRoleCodes = resolveActiveRoleCodes(savedOrgRoles, resolvedConfig);
    const roleCoverage: RoleCoverage = {
      activeCodes: activeRoleCodes,
      orgRoles: savedOrgRoles,
      assignments: sanitizeAssignments(
        existingContent?.module4?.roleAssignments,
        activeRoleCodes,
      ),
    };

    // Récupère les procédures manuelles ajoutées
    const customProcedureIds =
      existingContent?.module4?.customProcedureIds || [];

    // Charger les procédures depuis la DB (avec overrides par organisation)
    const proceduresFromDB = await this.loadProceduresFromDB(
      organizationId,
      resolvedConfig,
      ctx.documentType,
      roleCoverage,
      customProcedureIds,
      projectId,
    );

    // Module 4 :
    // Les procédures applicables au PSI sont déjà déterminées par
    // getActiveProcedures() / loadProceduresFromDB() selon
    // documentTypes + activationRule.
    // Ne pas imposer ici une seconde liste P001/P002 : cela supprimerait
    // des procédures pourtant explicitement compatibles avec le PSI.
    const module4Result = generateModule4(
      ctx,
      resolvedConfig,
      roleCoverage,
      customProcedureIds,
      proceduresFromDB,
    );

    // Module 6 — Plans techniques (structure vide, contenu géré via BuildingPlans)
    const module6FR = {
      moduleNumber: 6,
      title: 'PLANS TECHNIQUES DU BÂTIMENT',
      language: 'fr',
      sections: [],
    };

    const module6EN = {
      moduleNumber: 6,
      title: 'TECHNICAL PLANS OF THE BUILDING',
      language: 'en',
      sections: [],
    };

    // Module 7 — Description du site (contenu géré via Module7Data)
    const module7FR = {
      moduleNumber: 7,
      title: 'DESCRIPTION DU SITE ET ÉQUIPEMENTS DE SÉCURITÉ',
      language: 'fr',
      sections: [],
    };

    const module7EN = {
      moduleNumber: 7,
      title: 'SITE DESCRIPTION AND SAFETY EQUIPMENT',
      language: 'en',
      sections: [],
    };

    // Module 8 — Registres et Annexes
    const module8Result = generateModule8(ctx, resolvedConfig);

    const existing = await this.prisma.document.findFirst({
      where: { projectId },
    });

    const previousContent = (existing?.content as any) || {};

    const documentData = {
      title: `${ctx.documentType} - ${ctx.buildingName} ${ctx.year}`,
      content: {
        // Les sections retouchées à la main dans l'éditeur gardent leur texte.
        modules_fr: keepManualEdits(
          [
            module1Result.fr,
            module2Result.fr,
            ...(isPsi ? [] : [module3Result!.fr]),
            module4Result,
            module6FR,
            module7FR,
            module8Result.fr,
          ],
          previousContent.modules_fr,
        ),
        modules_en: keepManualEdits(
          [
            module1Result.en,
            module2Result.en,
            ...(isPsi ? [] : [module3Result!.en]),
            module4Result,
            module6EN,
            module7EN,
            module8Result.en,
          ],
          previousContent.modules_en,
        ),
        config: resolvedConfig,
        generatedAt: new Date(),
        // Préserve les données éditées manuellement, non régénérées automatiquement
        // Liste enregistrée conservée; lignes jamais remplies alignées sur le modèle à jour.
        module2: previousContent.module2
          ? refreshSavedModule2(previousContent.module2, module2Result.fr)
          : undefined,
        module3: previousContent.module3 || undefined,
        module4: previousContent.module4 || undefined,
        module8: previousContent.module8 || undefined,
        // Sections personnalisées : jamais touchées par une régénération.
        customSections: await this.customSectionsToKeep(projectId, previousContent),
      },
      status: 'IN_PROGRESS' as any,
      version: existing ? existing.version + 1 : 1,
      projectId,
    };

    return this.persistGeneratedDocument(
      projectId,
      actor,
      command,
      payloadHash,
      documentData,
    );
  }

  // ============================================================
  // Rôles des procédures (module 4) : rôles absents de l'organigramme
  // et décisions de reprise.
  // ============================================================

  private async loadRoleCoverageState(projectId: string, actor: AdviserActor) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectAccessWhere(actor) },
      select: { documentType: true, organizationId: true },
    });
    if (!project) throw new NotFoundException('Projet introuvable');
    if (project.documentType === 'PCA') {
      throw new BadRequestException('Les rôles du PCA sont gérés dans son configurateur.');
    }
    const document = await this.prisma.document.findFirst({
      where: { projectId },
      select: { id: true, content: true, lockVersion: true },
    });
    if (!document) throw new NotFoundException('Document introuvable');
    const content = (document.content as any) || {};
    const config = await this.resolveGenerationConfig(projectId, project.organizationId, content.config || {});
    const coverage = roleCoverageFromContent(content, config);
    return { project, document, content, config, coverage };
  }

  async getRoleCoverage(projectId: string, actor: AdviserActor) {
    const { project, document, content, config, coverage } =
      await this.loadRoleCoverageState(projectId, actor);
    const customProcedureIds = content?.module4?.customProcedureIds || [];
    const allNamed = await this.loadProceduresFromDB(
      project.organizationId,
      config,
      project.documentType,
      { ...coverage, keepAll: true },
      customProcedureIds,
      projectId,
    );
    const module4 = content?.modules_fr?.find((m: any) => m.moduleNumber === 4);
    const builtWith: string[] | undefined = module4?.activeRoleCodes;
    const savedAssignments = content?.module4?.roleAssignments || {};
    const sameRoles =
      Array.isArray(builtWith) &&
      [...builtWith].sort().join('|') === [...coverage.activeCodes].sort().join('|');
    return {
      lockVersion: document.lockVersion,
      activeRoles: projectRoleChoices(coverage.orgRoles, coverage.activeCodes),
      uncovered: findUncoveredRoles(allNamed, coverage),
      assignments: coverage.assignments,
      // Le module 4 du document a-t-il été bâti avec l'organigramme actuel ?
      upToDate:
        sameRoles &&
        JSON.stringify(module4?.roleAssignments || savedAssignments) === JSON.stringify(coverage.assignments),
    };
  }

  /** Enregistre les reprises et recalcule le module 4 (seulement) du document. */
  async saveRoleCoverage(
    projectId: string,
    body: { assignments?: unknown; expectedLockVersion?: unknown },
    actor: AdviserActor,
  ) {
    await this.assertMutableProjectAccess(projectId, actor);
    const { project, document, content, config, coverage } =
      await this.loadRoleCoverageState(projectId, actor);
    const assignments = sanitizeAssignments(body?.assignments, coverage.activeCodes);
    const nextCoverage: RoleCoverage = { ...coverage, assignments };
    const ctx = await this.buildContext(projectId, config);
    const customProcedureIds = content?.module4?.customProcedureIds || [];
    const procedures = await this.loadProceduresFromDB(
      project.organizationId,
      config,
      project.documentType,
      nextCoverage,
      customProcedureIds,
      projectId,
    );
    const module4 = {
      ...generateModule4(ctx, config, nextCoverage, customProcedureIds, procedures),
      roleAssignments: assignments,
    };
    const result = await this.editorIntegrity.mutateContent(
      document.id,
      actor,
      body?.expectedLockVersion,
      (current) => {
        const swap = (modules: any[] | undefined) =>
          (modules || []).map((m: any) => (m?.moduleNumber === 4 ? module4 : m));
        return {
          content: {
            ...current,
            modules_fr: swap(current.modules_fr),
            modules_en: swap(current.modules_en),
            module4: { ...(current.module4 || {}), roleAssignments: assignments },
          },
          value: null,
        };
      },
    );
    await this.auditService.log({
      action: 'EDIT_SECTION',
      entityType: 'DOCUMENT',
      entityId: result.documentId,
      projectId: result.projectId,
      description: 'Module 4 : reprise des rôles absents de l\'organigramme',
      metadata: { assignments, lockVersion: result.lockVersion },
      userId: actor.userId,
      organizationId: actor.organizationId,
    });
    return this.getRoleCoverage(projectId, actor);
  }

  async getDocument(projectId: string, actor: AdviserActor) {
    await this.assertProjectOwnership(projectId, actor);
    const document = await this.prisma.document.findFirst({
      where: { projectId },
      include: { project: { include: { client: true, building: true } } },
    });
    if (!document) return null;
    return {
      ...document,
      content: this.editorIntegrity.sanitize(document.content),
    };
  }

  /**
   * Sections personnalisées à garder lors d'une génération : celles du
   * document, sinon celles reprises du projet de l'année précédente.
   */
  private async customSectionsToKeep(projectId: string, previousContent: any) {
    if (Array.isArray(previousContent?.customSections)) return previousContent.customSections;
    try {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        select: { carriedCustomSections: true },
      });
      const carried = project?.carriedCustomSections;
      return Array.isArray(carried) && carried.length ? carried : undefined;
    } catch {
      return undefined;
    }
  }

  async updateModuleContent(
    documentId: string,
    moduleId: string,
    sectionId: string,
    content: string,
    language: string = 'fr',
    expectedLockVersion: number,
    actor: AdviserActor,
  ) {
    const result = await this.editorIntegrity.mutateContent(
      documentId,
      actor,
      expectedLockVersion,
      (docContent) => {
        const modulesKey = language === 'en' ? 'modules_en' : 'modules_fr';
        const modules = docContent[modulesKey] || [];
        const moduleIdx = modules.findIndex(
          (m: any) => m.moduleNumber === parseInt(moduleId),
        );
        if (moduleIdx === -1) throw new NotFoundException('Module introuvable');
        const sectionIdx = modules[moduleIdx].sections.findIndex(
          (s: any) => s.id === sectionId,
        );
        if (sectionIdx === -1)
          throw new NotFoundException('Section introuvable');
        const section = modules[moduleIdx].sections[sectionIdx];
        section.content = content;
        // Repère pour la régénération : ce texte ne sera pas écrasé.
        section.manuallyEdited = true;
        section.manuallyEditedAt = new Date().toISOString();
        return {
          content: { ...docContent, [modulesKey]: modules },
          value: { moduleId, sectionId, language },
        };
      },
    );
    await this.auditService.log({
      action: 'EDIT_SECTION',
      entityType: 'DOCUMENT',
      entityId: result.documentId,
      projectId: result.projectId,
      description: `Section ${moduleId}/${sectionId} modifiée`,
      metadata: {
        moduleId,
        sectionId,
        language,
        lockVersion: result.lockVersion,
      },
      userId: actor.userId,
      organizationId: actor.organizationId,
    });
    return { success: true, ...result.value, lockVersion: result.lockVersion };
  }
}
