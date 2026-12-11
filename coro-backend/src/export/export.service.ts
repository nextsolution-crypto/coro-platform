import { applyCustomSections, type OutlineModule } from './custom-sections.export';
import { customSectionsOf } from '../generator/custom-sections';
import { withEnglishCustomSections } from './custom-sections.translate';
import { translateModule2Row } from '../generator/module2.templates';
import { ExportTranslator } from './export-translator';
import { englishModule7, prepareEnglishContent, protectedNames, withCurrentReferences } from './english-content';
import {
  ApprovalStamp,
  approvalStampFromVersion,
  shortContentHash,
} from './approval-stamp';
import { resolveActiveRoleCodes } from '../generator/regeneration.helpers';
import { sanitizeAssignments } from '../generator/role-coverage';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { buildFlipchartPages } from '../flipchart/flipchart.render';
import { StorageService } from '../storage/storage.service';
import { resolveApprovedPlans } from './approved-plan-blobs';
import {
  ExportDataSource,
  frozenExportDataSource,
  liveExportDataSource,
} from './export-frozen-data';
import { withHardenedPdfBrowser } from '../pdf-engine/hardened-pdf-browser';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { PrismaService } from '../prisma/prisma.service';
import { BASE_STYLES } from './templates/base.styles';
import { COVER_STYLES } from './templates/cover.styles';
import {
  generateCoverPage,
  generateLastPage,
} from './templates/cover.template';
import {
  generateSeparatorPage,
  SEPARATOR_STYLES,
} from './templates/separator.template';
import {
  generateTocPage,
  TOC_STYLES,
  TocEntry,
} from './templates/toc.template';
import {
  renderModule1,
  renderModule1Section,
  renderModule2,
  renderModule2Section,
  renderModule8,
} from './templates/modules/simple-modules.template';
import { renderModule7 } from './templates/modules/module7.template';
import { renderModule3 } from './templates/modules/module3.template';
import {
  renderModule4,
  renderProcedure,
} from './templates/modules/module4.template';
import { createDocumentBuilder } from './builders/document-builder.factory';
import {
  generateCertificationPage,
  CertificationData,
  CERTIFICATION_STYLES,
} from './templates/certification.template';
import { sanitizeDocumentContent } from '../generator/document-content-security';

export interface ExportOptions {
  selectedModules: number[]; // ex: [1, 2, 3, 4, 7, 8]
  moduleOrder: number[]; // ordre choisi par l'utilisateur
  language: 'fr' | 'en' | 'both';
  isPreview?: boolean;
  /** Version approuvée imprimée en couverture et en pied de page (M1-05). */
  approval?: ApprovalStamp;
}

type PdfSegment =
  | {
      type: 'html';
      content: string;
      sequentialNumber: number;
      subsectionId?: string;
      colorBar?: string;
    }
  | { type: 'separator'; html: string; sequentialNumber: number }
  | {
      type: 'plans';
      plans: { buffer: Buffer; section: string }[];
      sequentialNumber: number;
    };

const DOCUMENT_TYPE_LABELS: Record<string, { fr: string; en: string }> = {
  PMU: { fr: "Plan de mesures d'urgence", en: 'Emergency Response Plan' },
  PSI: { fr: 'Plan de sécurité incendie', en: 'Fire Safety Plan' },
  PCA: {
    fr: 'Plan de continuité des affaires',
    en: 'Business Continuity Plan',
  },
  PGC: { fr: 'Plan de gestion de crise', en: 'Crisis Management Plan' },
  PRA: { fr: 'Plan de reprise des activités', en: 'Disaster Recovery Plan' },
  PUE: {
    fr: "Plan d'urgence environnementale",
    en: 'Environmental Emergency Plan',
  },
};

const MODULE_TITLES: Record<number, { fr: string; en: string }> = {
  1: { fr: 'Introduction', en: 'Introduction' },
  2: { fr: 'Liste téléphonique', en: 'Phone Directory' },
  3: {
    fr: "Rôles et responsabilités de l'équipe d'urgence",
    en: 'Emergency Team Roles and Responsibilities',
  },
  4: { fr: 'Procédures', en: 'Procedures' },
  6: { fr: 'Plans techniques du bâtiment', en: 'Technical Building Plans' },
  7: {
    fr: 'Description du site et équipements de sécurité',
    en: 'Site Description and Safety Equipment',
  },
  8: { fr: 'Registres et annexes', en: 'Records and Appendices' },
};

@Injectable()
export class ExportService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly storage?: StorageService,
  ) {}

  // ============================================================
  // POINT D'ENTRÉE PRINCIPAL
  // ============================================================

  async generatePdf(
    projectId: string,
    options: ExportOptions,
    organizationId: string,
  ): Promise<{ fr?: Buffer; en?: Buffer }> {
    const doc = await this.prisma.document.findFirst({
      where: { projectId, project: { organizationId } },
      include: {
        project: {
          include: { client: true, building: true, user: true, organization: true },
        },
      },
    });
    if (!doc) throw new NotFoundException('Document introuvable');

    // La certification est une couche documentaire CORO, distincte des modules.
    // Elle n'est chargée que pour un rendu non-aperçu et uniquement si la
    // version documentaire courante possède une signature client rattachée.
    const certification = options.isPreview
      ? null
      : await this.getCurrentVersionCertification(projectId);

    return this.generateFromDocument(
      doc,
      options,
      certification,
      liveExportDataSource(this.prisma, doc.projectId, doc.project.organizationId),
    );
  }

  /**
   * Plan du document tel qu'il sortira dans le PDF (ordre des modules par
   * défaut) : numéros et titres des sections, sections personnalisées
   * comprises. Aucun rendu PDF : seulement la structure, pour l'éditeur.
   */
  async outline(projectId: string, organizationId: string): Promise<{
    documentType: string;
    modules: Array<OutlineModule & { title: string }>;
  }> {
    const doc = await this.prisma.document.findFirst({
      where: { projectId, project: { organizationId } },
      include: {
        project: {
          include: { client: true, building: true, user: true, organization: true },
        },
      },
    });
    if (!doc) throw new NotFoundException('Document introuvable');
    // Les plans ne comptent que par leur présence : aucun fichier n'est lu.
    const plans = await this.prisma.buildingPlan.findMany({
      where: { projectId },
      select: { section: true },
      orderBy: { order: 'asc' },
    });
    const outlineDoc = {
      ...doc,
      approvedPlans: plans.map((plan) => ({ fileBase64: '', section: plan.section })),
    };
    const content = withCurrentReferences(sanitizeDocumentContent(doc.content as any));
    const data = liveExportDataSource(this.prisma, projectId, organizationId);
    const probe = createDocumentBuilder(
      doc.project.documentType,
      this.prisma,
      outlineDoc,
      content,
      'fr',
      { selectedModules: [], moduleOrder: [] },
      data,
    );
    const order = probe.getDefaultModules();
    const builder = createDocumentBuilder(
      doc.project.documentType,
      this.prisma,
      outlineDoc,
      content,
      'fr',
      { selectedModules: order, moduleOrder: order },
      data,
    );
    const segments: PdfSegment[] = [];
    const chunk = { value: '' };
    const chunkSeq = { value: 0 };
    const moduleBySeq: Record<number, number> = {};
    for (const moduleNum of builder.orderedModules) {
      const before = builder.currentSequentialNumber;
      await builder.buildModuleSegments(moduleNum, segments, chunk, chunkSeq);
      if (builder.currentSequentialNumber !== before)
        moduleBySeq[builder.currentSequentialNumber] = moduleNum;
    }
    if (chunk.value)
      segments.push({ type: 'html', content: chunk.value, sequentialNumber: chunkSeq.value });
    const { outline } = applyCustomSections({
      segments,
      titles: builder.subsectionTitlesById,
      customs: customSectionsOf(content),
      lang: 'fr',
      moduleBySeq,
    });
    // Modules sans séparateur (ex. aucun plan) : absents du PDF, donc du plan.
    return {
      documentType: doc.project.documentType,
      modules: outline.map((entry) => ({
        ...entry,
        title: this.findModuleTitleBySeq([entry.module], 1, 'fr', doc.project.documentType),
      })),
    };
  }

  async generateApprovedSnapshotPdf(
    snapshot: any,
    options: ExportOptions,
    scope: { projectId: string; organizationId: string },
    certification: CertificationData | null = null,
  ): Promise<{ fr?: Buffer; en?: Buffer }> {
    if (
      snapshot?.project?.id !== scope?.projectId ||
      ![2, 3].includes(snapshot?.schemaVersion) ||
      !snapshot?.document?.content ||
      !snapshot?.project?.client ||
      !snapshot?.project?.building ||
      !snapshot?.project?.adviser ||
      !Array.isArray(snapshot?.project?.plans)
    ) {
      throw new Error('APPROVED_SNAPSHOT_UNSUPPORTED');
    }
    // Schéma v3 (audit M1-01) : procédures et module 7 figés à l'approbation,
    // le PDF officiel ne lit plus rien en direct. Schéma v2 (approbations
    // antérieures) : seules ces données restent lues en direct, dans la
    // portée de l'organisation et du projet approuvés.
    const { doc, data } = await this.approvedSnapshotSource(snapshot, scope);
    return this.generateFromDocument(doc, options, certification, data);
  }

  /** Document et données figés d'une version approuvée (PDF officiel, flipchart). */
  private async approvedSnapshotSource(
    snapshot: any,
    scope: { projectId: string; organizationId: string },
  ): Promise<{ doc: any; data: ExportDataSource }> {
    let data: ExportDataSource;
    if (snapshot.schemaVersion === 3) {
      data = frozenExportDataSource(snapshot.exportData);
    } else {
      data = liveExportDataSource(
        this.prisma,
        scope.projectId,
        scope.organizationId,
      );
    }
    const doc = {
      id: snapshot.document.id,
      projectId: snapshot.project.id,
      title: snapshot.document.title,
      content: snapshot.document.content,
      project: {
        id: snapshot.project.id,
        organizationId: scope.organizationId,
        name: snapshot.project.name,
        documentType: snapshot.project.documentType,
        year: snapshot.project.year,
        configData: snapshot.project.configData,
        client: snapshot.project.client,
        building: snapshot.project.building,
        user: snapshot.project.adviser,
      },
      // M1-10 : plans référencés par empreinte, relus et vérifiés.
      approvedPlans: await resolveApprovedPlans(snapshot.project.plans, {
        storage: this.storage,
        db: this.prisma,
        organizationId: scope.organizationId,
        projectId: scope.projectId,
      }),
    };
    return { doc, data };
  }

  // ============================================================
  // FLIPCHART DU COORDONNATEUR (11 × 17, onglets en escalier)
  // ============================================================

  /**
   * Flipchart généré depuis la dernière version approuvée du PMU (données figées).
   * Sans version approuvée : rendu du document en cours, marqué « Aperçu ».
   */
  async generateFlipchartPdf(
    projectId: string,
    organizationId: string,
    lang: 'fr' | 'en',
    options: { approvedOnly?: boolean } = {},
  ): Promise<{ pdf: Buffer; approved: boolean; filename: string }> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId, isActive: true },
      select: { id: true, name: true, documentType: true },
    });
    if (!project) throw new NotFoundException('Projet introuvable');
    if (!['PMU', 'PSI'].includes(project.documentType)) {
      throw new BadRequestException('Le flipchart est offert pour les PMU et les PSI');
    }
    const version = await this.prisma.projectVersion.findFirst({
      where: { projectId, project: { organizationId }, snapshot: { path: ['type'], equals: 'APPROVAL' } },
      orderBy: { versionNumber: 'desc' },
      select: { versionNumber: true, snapshot: true },
    });
    const approval = version ? approvalStampFromVersion(version) : undefined;
    const submitted = (version?.snapshot as any)?.submittedSnapshot;
    let doc: any;
    let data: ExportDataSource;
    let approved = false;
    if (approval && [2, 3].includes(submitted?.schemaVersion)) {
      ({ doc, data } = await this.approvedSnapshotSource(submitted, { projectId, organizationId }));
      approved = true;
    } else {
      if (options.approvedOnly) throw new NotFoundException('Aucune version approuvée de ce plan');
      doc = await this.prisma.document.findFirst({
        where: { projectId, project: { organizationId } },
        include: { project: { include: { client: true, building: true, user: true } } },
      });
      if (!doc) throw new NotFoundException('Document introuvable');
      data = liveExportDataSource(this.prisma, projectId, organizationId);
    }

    let content = withCurrentReferences(sanitizeDocumentContent(doc.content as any));
    if (lang === 'en') content = await this.englishContent(content, doc.project);
    const allModules = [1, 2, 3, 4, 5, 6, 7, 8];
    const builder: any = createDocumentBuilder(
      doc.project.documentType,
      this.prisma,
      doc,
      content,
      lang,
      { selectedModules: allModules, moduleOrder: allModules },
      data,
    );
    const procedures = await builder.getModule4Procedures();
    const modules = lang === 'fr' ? content.modules_fr : content.modules_en;
    const module2 = (modules || []).find((m: any) => m.moduleNumber === 2);
    const phoneSections = builder.mergeModule2SavedData(module2?.sections || [], content.module2);
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { name: true, companyLogoFullB64: true, companyLogoB64: true },
    });
    const building = doc.project.building || {};
    const isFr = lang === 'fr';
    const day = (iso: string | null | undefined) =>
      iso ? new Date(iso).toLocaleDateString(isFr ? 'fr-CA' : 'en-CA', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    const docType = doc.project.documentType;
    const versionLabel = approved && approval
      ? isFr
        ? `${docType} — version approuvée v${approval.versionNumber}${approval.approvedAt ? ` du ${day(approval.approvedAt)}` : ''}`
        : `${docType === 'PMU' ? 'ERP' : 'FSP'} — approved version v${approval.versionNumber}${approval.approvedAt ? `, ${day(approval.approvedAt)}` : ''}`
      : isFr
        ? `Aperçu — ${docType} en cours, non approuvé`
        : 'Preview — plan in progress, not approved';

    const input = {
      lang,
      buildingName: building.name || doc.project.name,
      buildingAddress: [building.address, building.city, building.province].filter(Boolean).join(', '),
      clientName: doc.project.client?.name || '',
      clientLogo: doc.project.client?.logoBase64 || null,
      orgName: organization?.name || null,
      orgLogo: organization?.companyLogoFullB64 || organization?.companyLogoB64 || null,
      procedures,
      phoneSections,
      config: content.config || {},
      versionLabel,
      approved,
    };

    const pdf = await withHardenedPdfBrowser(async (browser) => {
      const page = await browser.newPage();
      // Logo réduit une fois : sinon l'image d'origine est intégrée à chaque page (PDF de 30 Mo).
      const shrinkLogo = async (src: string | null): Promise<string | null> => {
        if (!src || !src.startsWith('data:image/')) return src;
        try {
          await page.setViewport({ width: 900, height: 400, deviceScaleFactor: 1 });
          await page.setContent(
            `<html><body style="margin:0;background:transparent"><img id="l" src="${src.replace(/"/g, '&quot;')}" style="display:block;max-width:720px;max-height:300px"/></body></html>`,
            { waitUntil: 'load' },
          );
          const img = await page.$('#l');
          const box = img ? await img.boundingBox() : null;
          if (!img || !box || box.width < 2 || box.height < 2) return src;
          const png = await img.screenshot({ type: 'png', omitBackground: true });
          const small = `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
          return small.length < src.length ? small : src;
        } catch {
          return src;
        }
      };
      input.clientLogo = await shrinkLogo(input.clientLogo);
      input.orgLogo = await shrinkLogo(input.orgLogo);
      const render = async (html: string) => {
        await page.setContent(html, { waitUntil: 'load' });
        return Buffer.from(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
      };
      const pages = await buildFlipchartPages(input, async (html) => (await PDFDocument.load(await render(html))).getPageCount());
      const out = await PDFDocument.create();
      out.setTitle(isFr ? `Flipchart du coordonnateur — ${input.buildingName}` : `Coordinator flipchart — ${input.buildingName}`);
      out.setProducer('CORO');
      for (const p of pages) {
        const src = await PDFDocument.load(await render(p.html));
        const [copied] = await out.copyPages(src, [0]);
        out.addPage(copied);
      }
      return Buffer.from(await out.save());
    });
    const safe = (project.name || 'plan').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');
    return { pdf, approved, filename: `${safe}-Flipchart-${lang.toUpperCase()}.pdf` };
  }

  /**
   * Rend la dernière version approuvée depuis son snapshot (M1-01), avec le
   * tampon d'approbation (M1-05) et, si elle est signée, la certification.
   * Approbations très anciennes sans snapshot exploitable : rendu courant,
   * le plan étant de toute façon verrouillé en lecture seule.
   */
  async generateLatestApprovedPdf(
    projectId: string,
    organizationId: string,
    options: Omit<ExportOptions, 'approval' | 'isPreview'>,
  ): Promise<{ fr?: Buffer; en?: Buffer }> {
    const version = await this.prisma.projectVersion.findFirst({
      where: {
        projectId,
        project: { organizationId },
        snapshot: { path: ['type'], equals: 'APPROVAL' },
      },
      orderBy: { versionNumber: 'desc' },
      select: { versionNumber: true, snapshot: true },
    });
    const approval = version ? approvalStampFromVersion(version) : undefined;
    const submitted = (version?.snapshot as any)?.submittedSnapshot;
    const certification = await this.getCurrentVersionCertification(projectId);
    if (approval && [2, 3].includes(submitted?.schemaVersion)) {
      return this.generateApprovedSnapshotPdf(
        submitted,
        { ...options, isPreview: false, approval },
        { projectId, organizationId },
        certification,
      );
    }
    return this.generatePdf(
      projectId,
      { ...options, isPreview: false, approval },
      organizationId,
    );
  }

  private async generateFromDocument(
    doc: any,
    options: ExportOptions,
    certification: CertificationData | null,
    data: ExportDataSource,
  ): Promise<{ fr?: Buffer; en?: Buffer }> {
    // Historical snapshots are sanitized at the last trusted boundary before
    // HTML/PDF rendering; this does not rewrite or destroy their audit history.
    const content = sanitizeDocumentContent(doc.content as any);
    const result: { fr?: Buffer; en?: Buffer } = {};
    if (options.language === 'fr' || options.language === 'both') {
      result.fr = await this.generateSingleLanguagePdf(
        doc,
        content,
        'fr',
        options,
        certification,
        data,
      );
    }
    if (options.language === 'en' || options.language === 'both') {
      result.en = await this.generateSingleLanguagePdf(
        doc,
        content,
        'en',
        options,
        certification,
        data,
      );
    }

    // IMPORTANT : la génération PDF est un moteur de rendu, pas une étape
    // de workflow. Elle ne doit jamais modifier la progression du projet.
    // La progression est pilotée par les services métier (génération,
    // approbation, signature/finalisation), afin qu'un export ou un retry
    // ne puisse pas faire reculer un projet signé de 100 % à 85 %.
    return result;
  }

  /** Contenu prêt pour l'export anglais (voir english-content.ts). */
  private async englishContent(content: any, project?: any): Promise<any> {
    this.translator = this.translator || new ExportTranslator(this.prisma);
    return prepareEnglishContent(this.translator, content, project);
  }

  private translator?: ExportTranslator;

  // ============================================================
  // GÉNÉRATION D'UN PDF DANS UNE LANGUE
  // ============================================================

  private async generateSingleLanguagePdf(
    doc: any,
    content: any,
    lang: 'fr' | 'en',
    options: ExportOptions,
    certification: CertificationData | null,
    data: ExportDataSource,
  ): Promise<Buffer> {
    const project = doc.project;
    content = withCurrentReferences(content);
    if (lang === 'en') {
      content = await this.englishContent(content, project);
      // Module 7 : informations d'occupation et légendes de photos traduites.
      const sourceData = data;
      const module7 = await englishModule7(
        this.translator!,
        await sourceData.module7(),
        protectedNames(content, project),
      );
      data = { ...sourceData, module7: async () => module7 };
      // Sections personnalisées sans version anglaise : traduites pour ce rendu.
      const customs = customSectionsOf(content);
      if (customs.length)
        content = {
          ...content,
          customSections: await withEnglishCustomSections(
            this.translator!,
            customs,
            protectedNames(content, project),
          ),
        };
    }
    const modules = lang === 'fr' ? content.modules_fr : content.modules_en;
    const isFr = lang === 'fr';
    const isIndustrielForExport =
      project.building.buildingType?.toLowerCase() === 'industriel';

    // ── Page de couverture ──
    const docTypeLabel =
      DOCUMENT_TYPE_LABELS[project.documentType]?.[lang] ||
      project.documentType;
    const historiqueList = content.config?.historiqueList || [];
    const lastEntry =
      historiqueList.length > 0
        ? historiqueList[historiqueList.length - 1]
        : null;
    const versionNumber = historiqueList.length > 0 ? historiqueList.length : 1;

    const coverHtml = generateCoverPage({
      documentType: project.documentType,
      documentTypeLabel: docTypeLabel,
      buildingName: project.building.name,
      buildingType: project.building.buildingType || '',
      buildingAddress: `${project.building.address}, ${project.building.city}, ${project.building.province}`,
      buildingPhotoBase64: project.building.photoBase64 || undefined,
      clientName: project.client.name,
      clientPhone: project.client.phone,
      year: project.year,
      language: lang,
      clientLogoBase64: project.client.logoBase64,
      coroLogoBase64:
        project.organization?.companyLogoFullB64 ||
        project.organization?.companyLogoB64 ||
        undefined,
      coroPhone: project.organization?.companyPhone || undefined,
      coroEmail: project.organization?.companyEmail || undefined,
      revisionDate: lastEntry?.date || content.config?.dateReleve || undefined,
      revisionType:
        lastEntry?.type || content.config?.versionDocument || undefined,
      versionNumber,
      approval: options.approval
        ? {
            versionNumber: options.approval.versionNumber,
            approvedAt: options.approval.approvedAt,
            approvedBy: options.approval.approvedBy,
            shortHash: options.approval.contentHash
              ? shortContentHash(options.approval.contentHash)
              : null,
          }
        : undefined,
    });

    const fullCoverHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8" />
        <style>
          ${COVER_STYLES}
          @page { size: letter portrait; margin: 0; }
        </style>
      </head>
      <body>${coverHtml}</body>
      </html>
    `;

    // ── Instancie le builder selon le type de document ──
    const builder = createDocumentBuilder(
      project.documentType,
      this.prisma,
      doc,
      content,
      lang,
      {
        selectedModules: options.selectedModules,
        moduleOrder: options.moduleOrder,
      },
      data,
    );

    const orderedModules = builder.orderedModules;
    const pdfSegments: PdfSegment[] = [];
    const currentHtmlChunk = { value: '' };
    const currentHtmlSeqNumber = { value: 0 };

    const moduleBySeq: Record<number, number> = {};
    for (const moduleNum of orderedModules) {
      const before = builder.currentSequentialNumber;
      await builder.buildModuleSegments(
        moduleNum,
        pdfSegments,
        currentHtmlChunk,
        currentHtmlSeqNumber,
      );
      if (builder.currentSequentialNumber !== before)
        moduleBySeq[builder.currentSequentialNumber] = moduleNum;
    }

    if (currentHtmlChunk.value) {
      pdfSegments.push({
        type: 'html',
        content: currentHtmlChunk.value,
        sequentialNumber: currentHtmlSeqNumber.value,
      });
    }

    // Sections personnalisées : insérées, numérotées et ajoutées au sommaire.
    const withCustom = applyCustomSections({
      segments: pdfSegments,
      titles: builder.subsectionTitlesById,
      customs: customSectionsOf(content),
      lang,
      moduleBySeq,
    });
    pdfSegments.splice(0, pdfSegments.length, ...(withCustom.segments as PdfSegment[]));
    const subsectionTitlesById = withCustom.titles;

    // ── UN SEUL NAVIGATEUR PARTAGÉ pour tous les segments HTML ──
    // Moteur PDF durci (M1-07) : réseau bloqué, JavaScript coupé, rendus
    // simultanés limités. Le navigateur est fermé par le gestionnaire.
    return withHardenedPdfBrowser(async (browser) => {

    // Buffers de couverture + corps (sans le sommaire, généré après coup une fois les pages connues)
    const bodyBuffersWithMeta: {
      buffer: Buffer;
      sequentialNumber: number;
      isSeparator: boolean;
      subsectionId?: string;
      colorBar?: string;
    }[] = [];

    try {
      const headerTemplate = `
        <div style="width:100%;font-size:8px;padding:10px 50px 0 50px;color:#6C757D;"></div>
      `;
      const footerTemplate = `
        <div style="width:100%;font-size:9px;padding:0;color:transparent;"></div>
      `;

      for (const segment of pdfSegments) {
        if (segment.type === 'separator') {
          const separatorFullHtml = `
            <!DOCTYPE html>
            <html>
            <head>
              <meta charset="UTF-8" />
              <style>
                ${SEPARATOR_STYLES}
                @page { size: letter portrait; margin: 0; }
              </style>
            </head>
            <body>${segment.html}</body>
            </html>
          `;
          const sepPage = await browser.newPage();
          await sepPage.setContent(separatorFullHtml, { waitUntil: 'load' });
          const sepBytes = await sepPage.pdf({
            format: 'Letter',
            printBackground: true,
            displayHeaderFooter: false,
            margin: { top: '0', bottom: '0', left: '0', right: '0' },
          });
          bodyBuffersWithMeta.push({
            buffer: Buffer.from(sepBytes),
            sequentialNumber: segment.sequentialNumber,
            isSeparator: true,
          });
          await sepPage.close();
        } else if (segment.type === 'html') {
          const segmentHtml = `
            <!DOCTYPE html>
            <html lang="${lang}">
            <head>
              <meta charset="UTF-8" />
              <style>${BASE_STYLES}</style>
            </head>
            <body>${segment.content}</body>
            </html>
          `;
          const segPage = await browser.newPage();
          await segPage.setContent(segmentHtml, { waitUntil: 'load' });
          const segBytes = await segPage.pdf({
            format: 'Letter',
            printBackground: true,
            displayHeaderFooter: true,
            headerTemplate,
            footerTemplate,
            margin: {
              top: '100px',
              bottom: '80px',
              left: '50px',
              right: '50px',
            },
          });
          bodyBuffersWithMeta.push({
            buffer: Buffer.from(segBytes),
            sequentialNumber: segment.sequentialNumber,
            isSeparator: false,
            subsectionId:
              segment.type === 'html' ? segment.subsectionId : undefined,
            colorBar: segment.type === 'html' ? segment.colorBar : undefined,
          });
          await segPage.close();
        } else {
          for (const planEntry of segment.plans) {
            bodyBuffersWithMeta.push({
              buffer: planEntry.buffer,
              sequentialNumber: segment.sequentialNumber,
              isSeparator: false,
              subsectionId: `plan_${planEntry.section}`,
            });
          }
        }
      }

      // ── Helper : calcule la page de départ de chaque module ET de chaque
      // ── sous-section, étant donné le nombre de pages du sommaire ──
      const computePageStarts = (
        tocPageCount: number,
      ): {
        moduleStarts: Record<number, number>;
        subsectionStarts: Record<string, number>; // clé "seqNum:subsectionId"
      } => {
        const moduleStarts: Record<number, number> = {};
        const subsectionStarts: Record<string, number> = {};
        let runningPageCount = 1 + tocPageCount;

        for (const item of bodyBuffersWithMeta) {
          const pageCount = pageCountsBySegment.get(item) as number;

          if (
            item.isSeparator &&
            moduleStarts[item.sequentialNumber] === undefined
          ) {
            moduleStarts[item.sequentialNumber] = runningPageCount + 1;
          }
          if (item.subsectionId) {
            const key = `${item.sequentialNumber}:${item.subsectionId}`;
            if (subsectionStarts[key] === undefined) {
              subsectionStarts[key] = runningPageCount + 1;
            }
          }
          runningPageCount += pageCount;
        }
        return { moduleStarts, subsectionStarts };
      };

      // Précalcule le nombre de pages de chaque buffer (évite de recharger 2x)
      const pageCountsBySegment = new Map<
        (typeof bodyBuffersWithMeta)[number],
        number
      >();
      for (const item of bodyBuffersWithMeta) {
        const pdf = await PDFDocument.load(item.buffer);
        pageCountsBySegment.set(item, pdf.getPageCount());
      }

      const buildTocEntries = (
        moduleStarts: Record<number, number>,
        subsectionStarts: Record<string, number>,
      ): TocEntry[] => {
        return Object.keys(moduleStarts)
          .map(Number)
          .sort((a, b) => a - b)
          .map((seqNum) => {
            // Reconstruit les sous-sections de ce module avec leur vraie page
            const subsectionsForModule = Object.keys(subsectionTitlesById)
              .filter((key) => key.startsWith(`${seqNum}:`))
              .map((key) => {
                const subsectionId = key.split(':')[1];
                return {
                  id: subsectionId,
                  title: subsectionTitlesById[key],
                  page: subsectionStarts[key] ?? moduleStarts[seqNum],
                };
              });

            return {
              sequentialNumber: seqNum,
              moduleTitle: this.findModuleTitleBySeq(
                orderedModules,
                seqNum,
                lang,
                doc.project.documentType,
              ),
              pageNumber: moduleStarts[seqNum],
              subsections: subsectionsForModule,
            };
          });
      };

      const renderTocToPdf = async (
        entries: TocEntry[],
      ): Promise<Uint8Array> => {
        const tocHtml = generateTocPage({ entries, isFr });
        const fullTocHtml = `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="UTF-8" />
            <style>${TOC_STYLES}</style>
          </head>
          <body>${tocHtml}</body>
          </html>
        `;
        const tocPage = await browser.newPage();
        await tocPage.setContent(fullTocHtml, { waitUntil: 'load' });
        const bytes = await tocPage.pdf({
          format: 'Letter',
          printBackground: true,
          displayHeaderFooter: false,
          margin: { top: '100px', bottom: '80px', left: '70px', right: '70px' },
        });
        await tocPage.close();
        return bytes;
      };

      // ── PASSE 1 — sommaire provisoire (numéros approximatifs) juste pour mesurer sa taille ──
      const provisional = computePageStarts(1); // suppose 1 page pour la mesure initiale
      const provisionalEntries = buildTocEntries(
        provisional.moduleStarts,
        provisional.subsectionStarts,
      );
      const provisionalTocBytes = await renderTocToPdf(provisionalEntries);
      const provisionalTocPdf = await PDFDocument.load(provisionalTocBytes);
      const realTocPageCount = provisionalTocPdf.getPageCount();

      // ── PASSE 2 — sommaire final, avec les vrais numéros de page une fois la taille réelle connue ──
      const final = computePageStarts(realTocPageCount);
      const finalEntries = buildTocEntries(
        final.moduleStarts,
        final.subsectionStarts,
      );
      const tocBytes = await renderTocToPdf(finalEntries);

      // ── Couverture ──
      const coverPage = await browser.newPage();
      await coverPage.setContent(fullCoverHtml, { waitUntil: 'load' });
      const coverBytes = await coverPage.pdf({
        format: 'Letter',
        printBackground: true,
        displayHeaderFooter: false,
        margin: { top: '0', bottom: '0', left: '0', right: '0' },
      });
      await coverPage.close();

      // ── Page de certification CORO ──
      // Présente uniquement pour un document non-aperçu dont la version courante
      // possède une signature client explicitement rattachée.
      let certificationPageBytes: Uint8Array | null = null;

      if (certification) {
        const certificationHtml = generateCertificationPage(
          certification,
          lang,
        );
        const fullCertificationHtml = `
          <!DOCTYPE html>
          <html lang="${lang}">
          <head>
            <meta charset="UTF-8" />
            <style>
              ${CERTIFICATION_STYLES}
              @page { size: letter portrait; margin: 0; }
            </style>
          </head>
          <body>${certificationHtml}</body>
          </html>
        `;

        const certificationPage = await browser.newPage();
        await certificationPage.setContent(fullCertificationHtml, {
          waitUntil: 'load',
        });
        certificationPageBytes = await certificationPage.pdf({
          format: 'Letter',
          printBackground: true,
          displayHeaderFooter: false,
          margin: { top: '0', bottom: '0', left: '0', right: '0' },
        });
        await certificationPage.close();
      }

      // ── Dernière page ──
      const lastPageHtml = generateLastPage({
        companyName: project.organization?.companyName || undefined,
        companyLogoFullB64:
          project.organization?.companyLogoB64 ||
          project.organization?.companyLogoFullB64 ||
          undefined,
        companyLogoB64: project.organization?.companyLogoB64 || undefined,
        companyPhone: project.organization?.companyPhone || undefined,
        companyEmail: project.organization?.companyEmail || undefined,
        companyAddress: project.organization?.companyAddress || undefined,
        companyWebsite: project.organization?.companyWebsite || undefined,
        companyTagline:
          (lang === 'en' && content.companyTaglineEn) ||
          project.organization?.companyTagline ||
          undefined,
        year: project.year,
        language: lang,
      });
      let lastPageBytes: Uint8Array | null = null;
      if (lastPageHtml) {
        const fullLastPageHtml = `<!DOCTYPE html><html><head><meta charset="UTF-8"/><style>@page{size:letter portrait;margin:0;}body{margin:0;padding:0;}</style></head><body>${lastPageHtml}</body></html>`;
        const lastPage = await browser.newPage();
        await lastPage.setContent(fullLastPageHtml, {
          waitUntil: 'load',
        });
        // « load » attend déjà les images intégrées (data:) ; aucun script
        // n'est exécuté dans la page (moteur PDF durci).
        lastPageBytes = await lastPage.pdf({
          format: 'Letter',
          printBackground: true,
          displayHeaderFooter: false,
          margin: { top: '0', bottom: '0', left: '0', right: '0' },
        });
        await lastPage.close();
      }

      // ── Assemblage final : Couverture → Sommaire → Corps (avec séparateurs et plans) → Dernière page ──
      const allBuffers = [
        Buffer.from(coverBytes),
        Buffer.from(tocBytes),
        ...bodyBuffersWithMeta.map((b) => b.buffer),
        ...(certificationPageBytes
          ? [Buffer.from(certificationPageBytes)]
          : []),
        ...(lastPageBytes ? [Buffer.from(lastPageBytes)] : []),
      ];

      // Identifie les sourceIndex correspondant aux pages de plans (Module 6),
      // pour les exclure du filigrane — leur subsectionId commence par 'plan_'
      const planSourceIndices = new Set<number>();
      bodyBuffersWithMeta.forEach((b, idx) => {
        if (b.subsectionId?.startsWith('plan_')) {
          planSourceIndices.add(idx + 2); // +2 car couverture(0) et sommaire(1) précèdent
        }
      });

      const mergedPdf = await this.mergePdfsAndGetCounts(allBuffers);
      await this.drawPageNumbers(
        mergedPdf.pdfDoc,
        mergedPdf.pageRanges,
        docTypeLabel,
        Boolean(lastPageBytes),
        options.approval
          ? `${isFr ? 'Version approuvée' : 'Approved version'} v${options.approval.versionNumber}${
              options.approval.contentHash
                ? ` · ${isFr ? 'empreinte' : 'fingerprint'} ${shortContentHash(options.approval.contentHash)}`
                : ''
            }`
          : null,
      );

      if (options.isPreview) {
        await this.drawPreviewWatermark(mergedPdf.pdfDoc, isFr);
      }
      // Identifie les sourceIndex correspondant aux pages séparateurs de module
      const separatorSourceIndices = new Set<number>();
      bodyBuffersWithMeta.forEach((b, idx) => {
        if (b.isSeparator) separatorSourceIndices.add(idx + 2);
      });

      // La certification possède sa propre identité visuelle CORO et ne reçoit
      // donc pas les filigranes génériques du corps du document.
      if (certificationPageBytes) {
        separatorSourceIndices.add(2 + bodyBuffersWithMeta.length);
      }

      await this.drawWatermarks(
        mergedPdf.pdfDoc,
        mergedPdf.pageRanges,
        project.user?.companyLogoFullB64 || project.user?.companyLogoB64,
        project.client?.logoBase64,
        planSourceIndices,
        separatorSourceIndices,
        Boolean(lastPageBytes),
      );
      await this.drawProcedureColorBars(
        mergedPdf.pdfDoc,
        mergedPdf.pageRanges,
        bodyBuffersWithMeta,
      );

      // The current Chromium/pdf-lib pipeline cannot produce a structurally
      // tagged PDF/UA document.  It can nevertheless expose stable document
      // metadata and the natural language to assist readers and catalogues.
      const accessibleTitle = `${docTypeLabel} - ${project.building?.name || project.name}`;
      mergedPdf.pdfDoc.setTitle(accessibleTitle);
      mergedPdf.pdfDoc.setAuthor(project.organization?.companyName || 'CORO');
      mergedPdf.pdfDoc.setSubject(
        isFr ? 'Document organisationnel approuvé' : 'Approved organizational document',
      );
      mergedPdf.pdfDoc.setCreator('CORO Document Export');
      mergedPdf.pdfDoc.catalog.set(
        PDFName.of('Lang'),
        PDFString.of(isFr ? 'fr-CA' : 'en-CA'),
      );

      const finalBytes = await mergedPdf.pdfDoc.save();
      return Buffer.from(finalBytes);
    } finally {
      // Fermeture du navigateur : withHardenedPdfBrowser.
    }
    });
  }

  // ============================================================
  // CERTIFICATION DE LA VERSION DOCUMENTAIRE COURANTE
  // ============================================================

  private async getCurrentVersionCertification(
    projectId: string,
  ): Promise<CertificationData | null> {
    const version = await this.prisma.projectVersion.findFirst({
      where: { projectId },
      orderBy: { versionNumber: 'desc' },
      include: {
        signatures: {
          orderBy: { signedAt: 'asc' },
          take: 1,
        },
        project: {
          include: {
            building: true,
          },
        },
      },
    });

    if (!version || version.signatures.length === 0) {
      return null;
    }

    const signature = version.signatures[0];
    const snapshot = (version.snapshot as any) || {};

    return {
      projectId,
      projectName: version.project.name,
      documentType: version.project.documentType,
      buildingName: version.project.building?.name || version.project.name,
      year: version.project.year,
      versionId: version.id,
      versionNumber: version.versionNumber,
      approvedBy: snapshot.approvedBy ?? null,
      approvedAt: snapshot.approvedAt ?? null,
      signatureId: signature.id,
      signedBy: signature.fullName,
      signedEmail: signature.email,
      signedAt: signature.signedAt,
      comment: signature.comment ?? null,
    };
  }

  // ============================================================
  // RETROUVE LE TITRE DU MODULE POUR UN NUMÉRO SÉQUENTIEL DONNÉ
  // ============================================================

  private findModuleTitleBySeq(
    orderedModules: number[],
    seqNum: number,
    lang: 'fr' | 'en',
    documentType?: string,
  ): string {
    const moduleNum = orderedModules[seqNum - 1];

    const PCA_MODULE_TITLES: Record<number, { fr: string; en: string }> = {
      1: {
        fr: 'Introduction et politique de continuité',
        en: 'Introduction and Continuity Policy',
      },
      2: {
        fr: 'Contexte organisationnel et gouvernance',
        en: 'Organizational Context and Governance',
      },
      3: { fr: 'Appréciation du risque (ARA)', en: 'Risk Assessment' },
      4: {
        fr: "Bilan d'impact sur les activités (BIA)",
        en: 'Business Impact Analysis (BIA)',
      },
      5: { fr: 'Stratégies de continuité', en: 'Continuity Strategies' },
      6: { fr: 'Communication de crise', en: 'Crisis Communication' },
      7: {
        fr: 'Activation et procédures de reprise',
        en: 'Activation and Recovery Procedures',
      },
      8: {
        fr: 'Exercices, registres et maintien du plan',
        en: 'Exercises, Records and Plan Maintenance',
      },
    };

    if (documentType === 'PCA') {
      return PCA_MODULE_TITLES[moduleNum]?.[lang] || `Module ${moduleNum}`;
    }
    // Le PSI titre ses procédures « Procédures de sécurité incendie » (comme ses séparateurs).
    if (documentType === 'PSI' && moduleNum === 4) {
      return lang === 'fr' ? 'Procédures de sécurité incendie' : 'Fire Safety Procedures';
    }

    return MODULE_TITLES[moduleNum]?.[lang] || `Module ${moduleNum}`;
  }

  // ============================================================
  // RÉCUPÈRE LES PROCÉDURES ACTIVES DU MODULE 4
  // ============================================================

  private getModule4Procedures(content: any, project: any): any[] {
    const { getActiveProcedures } = require('../generator/procedures/index');
    const module4Content = content.module4 || {};
    const module3Content = content.modules_fr?.find(
      (m: any) => m.moduleNumber === 3,
    );
    const savedOrgRoles =
      module3Content?.sections?.find((s: any) => s.id === '3.1')?.orgRoles ||
      [];

    const activeCodes = resolveActiveRoleCodes(savedOrgRoles, content.config);
    const activeRoleCodes = {
      activeCodes,
      orgRoles: savedOrgRoles,
      assignments: sanitizeAssignments(module4Content.roleAssignments, activeCodes),
    };

    return getActiveProcedures(
      content.config || {},
      project.documentType,
      activeRoleCodes,
    );
  }

  // ============================================================
  // FUSIONNE LES SECTIONS GÉNÉRÉES AVEC LES DONNÉES RÉELLEMENT
  // SAUVEGARDÉES PAR L'UTILISATEUR DANS L'ÉDITEUR MODULE 2
  // ============================================================

  private mergeModule2SavedData(
    generatedSections: any[],
    savedModule2: any,
    lang: 'fr' | 'en',
  ): any[] {
    if (!savedModule2) return generatedSections;

    const sectionKeyMap: Record<string, string> = {
      '2.1': 'section2_1',
      '2.2': 'section2_2',
      '2.3': 'section2_3',
      '2.4': 'section2_4',
    };

    const isFr = lang === 'fr';
    const section25Active =
      savedModule2.section2_5Enabled && savedModule2.section2_5?.length > 0;

    const merged = generatedSections
      .filter((section) => section.id !== '2.5' || section25Active)
      .map((section) => {
        const savedKey = sectionKeyMap[section.id];
        if (section.id === '2.5') {
          return {
            ...section,
            title: isFr ? 'RESSOURCES CORPORATIVES' : 'CORPORATE RESOURCES',
            entries: savedModule2.section2_5,
          };
        }
        if (savedKey && savedModule2[savedKey]) {
          const savedEntries = savedModule2[savedKey];
          const updated = {
            ...section,
            entries: isFr || !Array.isArray(savedEntries)
              ? savedEntries
              : savedEntries.map((row: any) => translateModule2Row(row)),
          };
          if (section.id === '2.1') {
            updated.internalEmergencyNumber =
              savedModule2.internalEmergencyNumber || '';
          }
          return updated;
        }
        return section;
      });

    return merged;
  }

  // ============================================================
  // FUSIONNE LES SECTIONS GÉNÉRÉES AVEC LES DONNÉES RÉELLEMENT
  // SAUVEGARDÉES PAR L'UTILISATEUR DANS L'ÉDITEUR MODULE 3
  // (rôles actifs, couleurs, positions, membres de l'équipe)
  // ============================================================

  private mergeModule3SavedData(
    generatedSections: any[],
    savedModule3: any,
  ): any[] {
    if (!savedModule3) return generatedSections;

    return generatedSections.map((section) => {
      if (section.id === '3.1' && savedModule3.orgRoles) {
        return { ...section, orgRoles: savedModule3.orgRoles };
      }
      if (section.id === '3.2' && savedModule3.members) {
        return { ...section, members: savedModule3.members };
      }
      return section;
    });
  }

  // ============================================================
  // RÉCUPÈRE LES PLANS TECHNIQUES (MODULE 6) TRIÉS PAR SECTION
  // Ordre fixe : Implantation → Coupe → Opération → Secteurs → Divers
  // Seules les sections ayant au moins un plan uploadé apparaissent
  // ============================================================

  private async getBuildingPlansSorted(
    projectId: string,
  ): Promise<{ buffer: Buffer; section: string }[]> {
    const plans = await this.prisma.buildingPlan.findMany({
      where: { projectId },
      orderBy: { order: 'asc' },
    });

    const sectionOrder = [
      'IMPLANTATION',
      'COUPE',
      'OPERATION',
      'SECTEURS',
      'DIVERS',
    ];

    const sorted = sectionOrder.flatMap((section) =>
      plans.filter((p) => p.section === section),
    );

    return sorted.map((plan) => ({
      buffer: Buffer.from(plan.fileBase64, 'base64'),
      section: plan.section,
    }));
  }

  // ============================================================
  // FUSIONNE LES PDF ET RETOURNE LES PLAGES DE PAGES PAR BUFFER
  // SOURCE — permet de savoir quelles pages sont la couverture,
  // le sommaire, un séparateur, du contenu, ou un plan
  // ============================================================

  private async mergePdfsAndGetCounts(buffers: Buffer[]): Promise<{
    pdfDoc: PDFDocument;
    pageRanges: { start: number; end: number; sourceIndex: number }[];
  }> {
    const mergedPdf = await PDFDocument.create();
    const pageRanges: { start: number; end: number; sourceIndex: number }[] =
      [];
    let currentPage = 0;

    for (let i = 0; i < buffers.length; i++) {
      const pdf = await PDFDocument.load(buffers[i]);
      const pages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
      pages.forEach((page) => mergedPdf.addPage(page));

      const pageCount = pdf.getPageCount();
      pageRanges.push({
        start: currentPage,
        end: currentPage + pageCount - 1,
        sourceIndex: i,
      });
      currentPage += pageCount;
    }

    return { pdfDoc: mergedPdf, pageRanges };
  }

  // ============================================================
  // DESSINE LE NUMÉRO DE PAGE CONTINU (1, 2, 3...) SUR CHAQUE
  // PAGE DE CONTENU — exclut couverture (index 0) et sommaire
  // (index 1, peu importe son nombre réel de pages)
  // ============================================================

  private async drawPageNumbers(
    pdfDoc: PDFDocument,
    pageRanges: { start: number; end: number; sourceIndex: number }[],
    docTypeLabel: string,
    hasLastPage: boolean,
    approvalLine: string | null = null,
  ): Promise<void> {
    const { rgb, StandardFonts } = await import('pdf-lib');
    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const pages = pdfDoc.getPages();
    const totalPages = pages.length;

    const FOOTER_Y = 28;

    // index 0 = couverture, index 1 = sommaire — jamais numérotés
    // dernière page (totalPages - 1) = page de fin — jamais numérotée
    const SKIP_SOURCE_INDICES = new Set([0, 1]);
    const lastSourceIndex = hasLastPage
      ? pageRanges[pageRanges.length - 1]?.sourceIndex
      : undefined;

    for (const range of pageRanges) {
      if (SKIP_SOURCE_INDICES.has(range.sourceIndex)) continue;
      if (range.sourceIndex === lastSourceIndex) continue; // Skip dernière page

      for (let pageIdx = range.start; pageIdx <= range.end; pageIdx++) {
        const page = pages[pageIdx];
        const { width } = page.getSize();
        const pageNumberLabel = `${pageIdx + 1}`;

        // Type de document — centré horizontalement, même hauteur que le numéro
        const docTypeFontSize = 9;
        const docTypeTextWidth = regularFont.widthOfTextAtSize(
          docTypeLabel,
          docTypeFontSize,
        );
        page.drawText(docTypeLabel, {
          x: (width - docTypeTextWidth) / 2,
          y: FOOTER_Y,
          size: docTypeFontSize,
          font: regularFont,
          color: rgb(0.678, 0.678, 0.678), // équivalent #ADB5BD
        });

        // Version approuvée et empreinte courte, sous le type de document.
        if (approvalLine) {
          const approvalWidth = regularFont.widthOfTextAtSize(approvalLine, 7);
          page.drawText(approvalLine, {
            x: (width - approvalWidth) / 2,
            y: FOOTER_Y - 11,
            size: 7,
            font: regularFont,
            color: rgb(0.424, 0.459, 0.49), // #6C757D
          });
        }

        // Numéro de page — coin droit, même hauteur
        page.drawText(pageNumberLabel, {
          x: width - 65,
          y: FOOTER_Y,
          size: 10,
          font: boldFont,
          color: rgb(0.663, 0.196, 0.149), // équivalent #A93226
        });
      }
    }
  }

  // ============================================================
  // DESSINE LES LOGOS EN FILIGRANE (CORO en bas à gauche,
  // client en haut à gauche) sur toutes les pages SAUF
  // couverture (index 0) et plans techniques (sans page de
  // contenu HTML — détectés via sourceIndex sans correspondance HTML)
  // ============================================================

  private async drawWatermarks(
    pdfDoc: PDFDocument,
    pageRanges: { start: number; end: number; sourceIndex: number }[],
    coroLogoBase64: string | undefined,
    clientLogoBase64: string | undefined,
    planSourceIndices: Set<number>,
    separatorSourceIndices: Set<number>,
    hasLastPage: boolean,
  ): Promise<void> {
    const pages = pdfDoc.getPages();
    const MAX_LOGO_WIDTH = 100;
    const MAX_LOGO_HEIGHT = 30;
    const OPACITY = 0.35;

    const computeFittedSize = (
      imgWidth: number,
      imgHeight: number,
    ): { width: number; height: number } => {
      const scaleByWidth = MAX_LOGO_WIDTH / imgWidth;
      const scaleByHeight = MAX_LOGO_HEIGHT / imgHeight;
      const scale = Math.min(scaleByWidth, scaleByHeight);
      return { width: imgWidth * scale, height: imgHeight * scale };
    };

    const embedLogo = async (base64?: string) => {
      if (!base64) return null;
      try {
        const cleaned = base64.includes(',') ? base64.split(',')[1] : base64;
        const bytes = Buffer.from(cleaned, 'base64');
        const isPng = base64.includes('image/png') || bytes[0] === 0x89;
        return isPng
          ? await pdfDoc.embedPng(bytes)
          : await pdfDoc.embedJpg(bytes);
      } catch (err) {
        console.warn(
          "Avertissement: impossible d'intégrer un logo filigrane :",
          err,
        );
        return null;
      }
    };

    const coroImage = await embedLogo(coroLogoBase64);
    const clientImage = await embedLogo(clientLogoBase64);

    if (!coroImage && !clientImage) return;

    // index 0 = couverture — jamais de filigrane
    // les pages de plans (Module 6) sont aussi exclues (PDF externes insérés tels quels)
    // dernière page (page de fin) — aussi exclue
    const lastSourceIndex = hasLastPage
      ? pageRanges[pageRanges.length - 1]?.sourceIndex
      : undefined;
    const SKIP_SOURCE_INDICES = new Set([
      0,
      lastSourceIndex,
      ...planSourceIndices,
      ...separatorSourceIndices,
    ]);

    for (const range of pageRanges) {
      if (SKIP_SOURCE_INDICES.has(range.sourceIndex)) continue;

      for (let pageIdx = range.start; pageIdx <= range.end; pageIdx++) {
        const page = pages[pageIdx];
        const { width, height } = page.getSize();

        if (coroImage) {
          const { width: logoW, height: logoH } = computeFittedSize(
            coroImage.width,
            coroImage.height,
          );
          // Centre verticalement le logo sur la même ligne que le texte/numéro (FOOTER_Y=28, taille texte ~9-10px)
          const footerCenterY = 28 + 5;
          page.drawImage(coroImage, {
            x: 40,
            y: footerCenterY - logoH / 2,
            width: logoW,
            height: logoH,
            opacity: OPACITY,
          });
        }

        if (clientImage) {
          const { width: logoW, height: logoH } = computeFittedSize(
            clientImage.width,
            clientImage.height,
          );
          page.drawImage(clientImage, {
            x: 40,
            y: height - logoH - 30,
            width: logoW,
            height: logoH,
            opacity: OPACITY,
          });
        }
      }
    }
  }

  // ============================================================
  // DESSINE LA BANDE COLORÉE 10PX PLEINE LARGEUR EN HAUT DE
  // CHAQUE PAGE APPARTENANT À UNE PROCÉDURE (Module 4), avec
  // la couleur officielle headerColor de cette procédure
  // ============================================================

  private async drawProcedureColorBars(
    pdfDoc: PDFDocument,
    pageRanges: { start: number; end: number; sourceIndex: number }[],
    bodyBuffersWithMeta: { colorBar?: string }[],
  ): Promise<void> {
    const { rgb } = await import('pdf-lib');
    const pages = pdfDoc.getPages();
    const BAR_HEIGHT = 10;

    const hexToRgb = (hex: string) => {
      const clean = hex.replace('#', '');
      const r = parseInt(clean.substring(0, 2), 16) / 255;
      const g = parseInt(clean.substring(2, 4), 16) / 255;
      const b = parseInt(clean.substring(4, 6), 16) / 255;
      return rgb(r, g, b);
    };

    for (const range of pageRanges) {
      // sourceIndex 0=couverture, 1=sommaire — décalage de 2 vers bodyBuffersWithMeta
      const metaIdx = range.sourceIndex - 2;
      if (metaIdx < 0 || metaIdx >= bodyBuffersWithMeta.length) continue;

      const colorBar = bodyBuffersWithMeta[metaIdx]?.colorBar;
      if (!colorBar) continue;

      const color = hexToRgb(colorBar);

      for (let pageIdx = range.start; pageIdx <= range.end; pageIdx++) {
        const page = pages[pageIdx];
        const { width, height } = page.getSize();
        page.drawRectangle({
          x: 0,
          y: height - BAR_HEIGHT,
          width,
          height: BAR_HEIGHT,
          color,
        });
      }
    }
  }

  // ============================================================
  // DESSINE LE FILIGRANE "APERÇU"/"PREVIEW" EN DIAGONALE, AU
  // CENTRE DE CHAQUE PAGE — appliqué uniformément, couverture
  // incluse, quand l'utilisateur active la case "version aperçu"
  // ============================================================

  private async drawPreviewWatermark(
    pdfDoc: PDFDocument,
    isFr: boolean,
  ): Promise<void> {
    const { rgb, StandardFonts, degrees } = await import('pdf-lib');
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const label = isFr ? 'APERÇU' : 'PREVIEW';
    const fontSize = 110;
    const textWidth = font.widthOfTextAtSize(label, fontSize);
    const angleRad = (45 * Math.PI) / 180;

    for (const page of pdfDoc.getPages()) {
      const { width, height } = page.getSize();

      // Centre réel du texte après rotation 45° : on ajuste x/y pour compenser
      // le décalage causé par la rotation autour du coin inférieur gauche du texte
      const centerX = width / 2;
      const centerY = height / 2;
      const x = centerX - (textWidth / 2) * Math.cos(angleRad);
      const y = centerY - (textWidth / 2) * Math.sin(angleRad);

      page.drawText(label, {
        x,
        y,
        size: fontSize,
        font,
        color: rgb(0.6, 0.6, 0.6),
        opacity: 0.25,
        rotate: degrees(45),
      });
    }
  }
}
