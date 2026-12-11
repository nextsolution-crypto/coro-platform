import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction, AuditService } from '../audit/audit.service';
import { AdviserActor, projectAccessWhere, projectReadWhere } from '../auth/project-access';
import { DocumentEditorIntegrityService } from './document-editor-integrity.service';
import { defaultModuleOrder } from '../export/module-order';
import {
  applyCustomSectionInput,
  CustomSection,
  CustomSectionInput,
  customSectionsOf,
  hasText,
  isCustomSectionId,
  MAX_CUSTOM_SECTIONS,
  newCustomSectionId,
  validateAnchor,
} from './custom-sections';
import { ExportTranslator } from '../export/export-translator';
import { proposeEnglish } from '../export/custom-sections.translate';
import { sanitizeDocumentString } from './document-content-security';

const MUTABLE_STATES = ['DRAFT', 'IN_PROGRESS'];

type CreateBody = CustomSectionInput & {
  module?: unknown;
  after?: unknown;
  expectedLockVersion?: unknown;
  scope?: unknown;
  origin?: { type?: unknown; id?: unknown } | null;
};

/** Modules où une section peut être insérée : ceux du document et de l'ordre CORO. */
function documentModules(content: any, documentType: string): number[] {
  const set = new Set<number>(defaultModuleOrder(documentType));
  for (const m of content?.modules_fr || []) if (Number.isInteger(m?.moduleNumber)) set.add(m.moduleNumber);
  return [...set];
}

/** Vrai si placer `id` après `after` créerait une boucle (A après B après A). */
function createsCycle(sections: CustomSection[], id: string, after: string | null) {
  const byId = new Map(sections.map((s) => [s.id, s]));
  let cursor = after;
  for (let guard = 0; cursor && guard <= MAX_CUSTOM_SECTIONS; guard++) {
    if (cursor === id) return true;
    cursor = byId.get(cursor)?.after ?? null;
  }
  return false;
}

/** Les sections qui suivaient `section` prennent sa place (elles ne bougent pas avec elle). */
function reanchorChildren(sections: CustomSection[], section: CustomSection) {
  return sections.map((s) =>
    s.id !== section.id && s.after === section.id && s.module === section.module
      ? { ...s, after: section.after }
      : s,
  );
}

@Injectable()
export class CustomSectionsService {
  private translator?: ExportTranslator;

  constructor(
    private readonly prisma: PrismaService,
    private readonly integrity: DocumentEditorIntegrityService,
    private readonly audit: AuditService,
  ) {}

  private async documentContext(documentId: string, actor: AdviserActor) {
    const document = await this.prisma.document.findFirst({
      where: { id: documentId, project: { is: projectAccessWhere(actor) } },
      select: {
        id: true,
        content: true,
        project: { select: { id: true, documentType: true, clientId: true, organizationId: true } },
      },
    });
    if (!document) throw new NotFoundException('Document introuvable');
    return document;
  }

  private log(actor: AdviserActor, action: AuditAction, projectId: string, documentId: string, description: string, metadata: any) {
    return this.audit
      .log({
        action,
        entityType: 'DOCUMENT',
        entityId: documentId,
        projectId,
        description,
        metadata,
        userId: actor.userId,
        organizationId: actor.organizationId,
      })
      .catch(() => undefined);
  }

  async create(documentId: string, body: CreateBody, actor: AdviserActor) {
    const context = await this.documentContext(documentId, actor);
    const modules = documentModules(context.content, context.project.documentType);
    const anchor = validateAnchor(body.module, body.after, modules);
    const origin =
      body.origin && ['TEMPLATE', 'COPY'].includes(String(body.origin.type)) && typeof body.origin.id === 'string'
        ? { type: body.origin.type as 'TEMPLATE' | 'COPY', id: body.origin.id.slice(0, 80) }
        : null;
    const section = applyCustomSectionInput(
      { module: anchor.module, after: anchor.after, origin },
      body,
      actor.userId,
    );
    const result = await this.integrity.mutateContent(documentId, actor, body.expectedLockVersion, (content) => {
      const sections = customSectionsOf(content);
      if (sections.length >= MAX_CUSTOM_SECTIONS)
        throw new BadRequestException(`${MAX_CUSTOM_SECTIONS} sections personnalisées au plus par document`);
      if (anchor.after && isCustomSectionId(anchor.after) && !sections.some((s) => s.id === anchor.after))
        throw new BadRequestException('La section de référence n’existe plus');
      // Placée juste après son ancre : avant les sections qui la suivaient déjà.
      const next = sections.map((s) =>
        s.module === section.module && s.after === section.after ? { ...s, after: section.id } : s,
      );
      return { content: { ...content, customSections: [...next, section] }, value: section };
    });
    await this.log(actor, 'CUSTOM_SECTION_CREATE', result.projectId, result.documentId, `Section personnalisée « ${section.titleFr} » ajoutée`, {
      sectionId: section.id,
      module: section.module,
      after: section.after,
      lockVersion: result.lockVersion,
    });

    // « Aussi les autres documents de ce client » : même emplacement.
    let propagated: { applied: number; skipped: number } | undefined;
    if (body.scope === 'CLIENT') propagated = await this.propagateToClient(context, section, actor);
    return { section: result.value, lockVersion: result.lockVersion, propagated };
  }

  private async propagateToClient(
    context: Awaited<ReturnType<CustomSectionsService['documentContext']>>,
    section: CustomSection,
    actor: AdviserActor,
  ) {
    const documents = await this.prisma.document.findMany({
      where: {
        id: { not: context.id },
        project: {
          is: {
            ...projectAccessWhere(actor),
            clientId: context.project.clientId,
            documentType: context.project.documentType as any,
            isActive: true,
          },
        },
      },
      select: { id: true, lockVersion: true, status: true, project: { select: { status: true } } },
    });
    let applied = 0;
    let skipped = 0;
    for (const doc of documents) {
      if (!MUTABLE_STATES.includes(doc.status) || !MUTABLE_STATES.includes(doc.project.status)) {
        skipped++;
        continue;
      }
      try {
        const copy: CustomSection = {
          ...section,
          id: newCustomSectionId(),
          // Une ancre propre à ce document (section personnalisée) n'existe pas
          // ailleurs : la section va alors en fin de module.
          after: section.after && isCustomSectionId(section.after) ? null : section.after,
          origin: { type: 'COPY', id: section.id },
        };
        await this.integrity.mutateContent(doc.id, actor, doc.lockVersion, (content) => ({
          content: { ...content, customSections: [...customSectionsOf(content), copy] },
          value: copy.id,
        }));
        applied++;
      } catch {
        skipped++;
      }
    }
    return { applied, skipped };
  }

  async update(documentId: string, sectionId: string, body: CustomSectionInput & { expectedLockVersion?: unknown }, actor: AdviserActor) {
    if (!isCustomSectionId(sectionId)) throw new NotFoundException('Section introuvable');
    const result = await this.integrity.mutateContent(documentId, actor, body.expectedLockVersion, (content) => {
      const sections = customSectionsOf(content);
      const current = sections.find((s) => s.id === sectionId);
      if (!current) throw new NotFoundException('Section introuvable');
      const updated = applyCustomSectionInput(current, body, actor.userId);
      return {
        content: { ...content, customSections: sections.map((s) => (s.id === sectionId ? updated : s)) },
        value: updated,
      };
    });
    await this.log(actor, 'CUSTOM_SECTION_EDIT', result.projectId, result.documentId, `Section personnalisée « ${result.value.titleFr} » modifiée`, {
      sectionId,
      enStatus: result.value.enStatus,
      lockVersion: result.lockVersion,
    });
    return { section: result.value, lockVersion: result.lockVersion };
  }

  async move(documentId: string, sectionId: string, body: { module?: unknown; after?: unknown; expectedLockVersion?: unknown }, actor: AdviserActor) {
    if (!isCustomSectionId(sectionId)) throw new NotFoundException('Section introuvable');
    const context = await this.documentContext(documentId, actor);
    const anchor = validateAnchor(body.module, body.after, documentModules(context.content, context.project.documentType));
    const result = await this.integrity.mutateContent(documentId, actor, body.expectedLockVersion, (content) => {
      let sections = customSectionsOf(content);
      const current = sections.find((s) => s.id === sectionId);
      if (!current) throw new NotFoundException('Section introuvable');
      if (anchor.after === sectionId) throw new BadRequestException('Position invalide');
      sections = reanchorChildren(sections, current);
      if (createsCycle(sections, sectionId, anchor.after)) throw new BadRequestException('Position invalide');
      if (anchor.after && isCustomSectionId(anchor.after) && !sections.some((s) => s.id === anchor.after))
        throw new BadRequestException('La section de référence n’existe plus');
      const moved = { ...current, module: anchor.module, after: anchor.after, updatedAt: new Date().toISOString(), updatedBy: actor.userId };
      // Elle passe devant les sections qui suivaient déjà cette ancre.
      sections = sections.map((s) =>
        s.id !== sectionId && s.module === moved.module && s.after === moved.after ? { ...s, after: moved.id } : s,
      );
      return {
        content: { ...content, customSections: [...sections.filter((s) => s.id !== sectionId), moved] },
        value: moved,
      };
    });
    await this.log(actor, 'CUSTOM_SECTION_MOVE', result.projectId, result.documentId, `Section personnalisée « ${result.value.titleFr} » déplacée`, {
      sectionId,
      module: anchor.module,
      after: anchor.after,
      lockVersion: result.lockVersion,
    });
    return { section: result.value, lockVersion: result.lockVersion };
  }

  async remove(documentId: string, sectionId: string, body: { expectedLockVersion?: unknown }, actor: AdviserActor) {
    if (!isCustomSectionId(sectionId)) throw new NotFoundException('Section introuvable');
    const result = await this.integrity.mutateContent(documentId, actor, body?.expectedLockVersion, (content) => {
      const sections = customSectionsOf(content);
      const current = sections.find((s) => s.id === sectionId);
      if (!current) throw new NotFoundException('Section introuvable');
      return {
        content: {
          ...content,
          customSections: reanchorChildren(sections, current).filter((s) => s.id !== sectionId),
        },
        value: current,
      };
    });
    await this.log(actor, 'CUSTOM_SECTION_DELETE', result.projectId, result.documentId, `Section personnalisée « ${result.value.titleFr} » retirée`, {
      sectionId,
      lockVersion: result.lockVersion,
    });
    return { removed: sectionId, lockVersion: result.lockVersion };
  }

  /** Proposition de version anglaise (rien n'est enregistré). */
  async translate(projectId: string, body: { titleFr?: unknown; htmlFr?: unknown }, actor: AdviserActor) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectReadWhere(actor) },
      select: { building: { select: { name: true, address: true, city: true } }, client: { select: { name: true } } },
    });
    if (!project) throw new NotFoundException('Projet introuvable');
    const titleFr = typeof body.titleFr === 'string' ? body.titleFr.slice(0, 200) : '';
    const htmlFr = typeof body.htmlFr === 'string' ? sanitizeDocumentString(body.htmlFr.slice(0, 300_000)) : '';
    if (!titleFr.trim() && !hasText(htmlFr)) throw new BadRequestException('Rien à traduire');
    this.translator = this.translator || new ExportTranslator(this.prisma);
    const protectedTerms = [project.building?.name, project.building?.address, project.building?.city, project.client?.name]
      .filter((t): t is string => typeof t === 'string' && t.trim().length >= 3);
    return proposeEnglish(this.translator, { titleFr, htmlFr }, protectedTerms);
  }

  // ── Bibliothèque de l'organisation ─────────────────────────

  async listTemplates(actor: AdviserActor, documentType?: string) {
    const type = ['PMU', 'PSI', 'PCA'].includes(String(documentType)) ? documentType : undefined;
    return this.prisma.customSectionTemplate.findMany({
      where: {
        organizationId: actor.organizationId,
        isActive: true,
        ...(type ? { OR: [{ documentType: null }, { documentType: type as any }] } : {}),
      },
      orderBy: { titleFr: 'asc' },
      select: { id: true, documentType: true, titleFr: true, titleEn: true, htmlFr: true, htmlEn: true, updatedAt: true },
    });
  }

  async saveTemplate(body: CustomSectionInput & { documentType?: unknown }, actor: AdviserActor) {
    const clean = applyCustomSectionInput({}, body, actor.userId);
    const documentType = ['PMU', 'PSI', 'PCA'].includes(String(body.documentType)) ? (body.documentType as any) : null;
    const count = await this.prisma.customSectionTemplate.count({
      where: { organizationId: actor.organizationId, isActive: true },
    });
    if (count >= 500) throw new BadRequestException('Bibliothèque pleine (500 modèles)');
    const template = await this.prisma.customSectionTemplate.create({
      data: {
        organizationId: actor.organizationId,
        documentType,
        titleFr: clean.titleFr,
        titleEn: clean.titleEn,
        htmlFr: clean.htmlFr,
        htmlEn: clean.htmlEn,
        createdById: actor.userId,
      },
      select: { id: true, documentType: true, titleFr: true, titleEn: true, htmlFr: true, htmlEn: true, updatedAt: true },
    });
    await this.audit
      .log({
        action: 'CUSTOM_SECTION_TEMPLATE_CREATE',
        entityType: 'CUSTOM_SECTION_TEMPLATE',
        entityId: template.id,
        description: `Modèle de section « ${template.titleFr} » ajouté à la bibliothèque`,
        userId: actor.userId,
        organizationId: actor.organizationId,
      })
      .catch(() => undefined);
    return template;
  }

  async removeTemplate(templateId: string, actor: AdviserActor) {
    const result = await this.prisma.customSectionTemplate.updateMany({
      where: { id: templateId, organizationId: actor.organizationId, isActive: true },
      data: { isActive: false },
    });
    if (!result.count) throw new NotFoundException('Modèle introuvable');
    return { removed: templateId };
  }

  /** Sections personnalisées des autres documents du même client (pour copie). */
  async copySources(projectId: string, actor: AdviserActor) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...projectReadWhere(actor) },
      select: { id: true, clientId: true },
    });
    if (!project) throw new NotFoundException('Projet introuvable');
    const documents = await this.prisma.document.findMany({
      where: {
        projectId: { not: projectId },
        project: { is: { ...projectReadWhere(actor), clientId: project.clientId, isActive: true } },
      },
      select: {
        content: true,
        project: { select: { id: true, name: true, year: true, documentType: true, building: { select: { name: true } } } },
      },
      take: 100,
    });
    return documents
      .map((doc) => ({
        projectId: doc.project.id,
        projectName: doc.project.name,
        year: doc.project.year,
        documentType: doc.project.documentType,
        buildingName: doc.project.building?.name ?? '',
        sections: customSectionsOf(doc.content).map((s) => ({
          id: s.id,
          titleFr: s.titleFr,
          titleEn: s.titleEn,
          htmlFr: s.htmlFr,
          htmlEn: s.htmlEn,
        })),
      }))
      .filter((doc) => doc.sections.length > 0);
  }
}

