import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DemoCommunicationChannel, Prisma } from '@prisma/client';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { NotificationsService } from '../notifications/notifications.service';
import { notifyReviewers } from '../notifications/review-request';
import { EmailService } from '../client-portal/email.service';
import { ClientPortalService } from '../client-portal/client-portal.service';
import { DemoCommunicationPolicyService } from '../demo-environment/demo-communication-policy.service';
import { AdviserActor, projectReadWhere } from '../auth/project-access';
import { launchHardenedPdfBrowser } from '../pdf-engine/hardened-pdf-browser';
import { logoDataUri } from '../exercise-reports/exercise-report.html';
import { cleanText } from '../exercise-reports/exercise-prefill';
import { PreparednessService, PortalActor } from '../preparedness/preparedness.service';
import {
  ANNUAL_REVIEW_MODEL,
  ANNUAL_REVIEW_TOOL,
  ReviewComputed,
  ReviewContent,
  buildAnnualPrompt,
  fallbackContent,
  sanitizeAnnualContent,
  sanitizeEditedContent,
} from './annual-review.content';
import {
  AnnualReviewBranding,
  buildBuildingReviewDocument,
  buildGlobalReviewDocument,
} from './annual-review.html';

const TZ = 'America/Toronto';
const ADVISER_ROLES = ['OPERATOR', 'ADMIN', 'SUPER_ADMIN'];
export const ANNUAL_REVIEW_GENERATOR = 'coro-annual-review/1.0.0';

function when(date: Date) {
  return new Intl.DateTimeFormat('fr-CA', { timeZone: TZ, dateStyle: 'long', timeStyle: 'short' }).format(date);
}

export function decisionStatus(decisions: Array<{ decision: string }>) {
  if (decisions.some((d) => d.decision === 'SIGNED')) return 'SIGNED';
  if (decisions.some((d) => d.decision === 'CHANGES_REQUESTED')) return 'CHANGES_REQUESTED';
  return 'PENDING';
}

interface TransitionInput {
  lockVersion?: unknown;
  reason?: unknown;
}

@Injectable()
export class AnnualReviewsService {
  private readonly logger = new Logger(AnnualReviewsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly preparedness: PreparednessService,
    private readonly notifications: NotificationsService,
    private readonly email: EmailService,
    private readonly portal: ClientPortalService,
    @Optional() private readonly demoPolicy?: DemoCommunicationPolicyService,
  ) {}

  // ── Accès conseiller ─────────────────────────────────────────────────

  private async assertClient(actor: AdviserActor, clientId: string) {
    if (!ADVISER_ROLES.includes(actor.role)) throw new ForbiddenException('Accès réservé aux conseillers.');
    const visible = await this.prisma.project.findFirst({
      where: { AND: [projectReadWhere(actor), { clientId }] },
      select: { id: true },
    });
    const client = await this.prisma.client.findFirst({
      where: { id: clientId, organizationId: actor.organizationId },
      select: { id: true, name: true },
    });
    if (!client || !visible) throw new NotFoundException('Client introuvable');
    return client;
  }

  private async review(actor: AdviserActor, id: string) {
    const review = await this.prisma.annualReview.findFirst({
      where: { id, organizationId: actor.organizationId },
      include: { versions: { orderBy: { versionNumber: 'desc' }, include: { decisions: { orderBy: { createdAt: 'asc' } } } } },
    });
    if (!review) throw new NotFoundException('Bilan introuvable');
    await this.assertClient(actor, review.clientId);
    return review;
  }

  private present(review: any) {
    return {
      id: review.id,
      clientId: review.clientId,
      year: review.year,
      status: review.status,
      lockVersion: review.lockVersion,
      computed: review.computed,
      content: review.content,
      createdById: review.createdById,
      reviewSubmittedById: review.reviewSubmittedById,
      reviewSubmittedAt: review.reviewSubmittedAt,
      approvedById: review.approvedById,
      publishedAt: review.publishedAt,
      rejectionReason: review.rejectionReason,
      generatedAt: review.generatedAt,
      aiModel: review.aiModel,
      versions: (review.versions ?? []).map((v: any) => ({
        id: v.id,
        versionNumber: v.versionNumber,
        createdAt: v.createdAt,
        documentSha256: v.documentSha256,
        clientNotifiedAt: v.clientNotifiedAt,
        clientStatus: decisionStatus(v.decisions ?? []),
        decisions: (v.decisions ?? []).map((d: any) => ({
          decision: d.decision,
          fullName: d.fullName,
          email: d.email,
          comment: d.comment,
          decidedAt: d.createdAt,
        })),
      })),
    };
  }

  async get(actor: AdviserActor, clientId: string, year: number) {
    await this.assertClient(actor, clientId);
    const review = await this.prisma.annualReview.findUnique({
      where: { clientId_year: { clientId, year } },
      include: { versions: { orderBy: { versionNumber: 'desc' }, include: { decisions: { orderBy: { createdAt: 'asc' } } } } },
    });
    if (!review || review.organizationId !== actor.organizationId) return null;
    return this.present(review);
  }

  private aiEnabled() {
    return !!process.env.ANTHROPIC_API_KEY;
  }

  /**
   * Prépare (ou recalcule) le bilan : données figées du parc et ébauche des textes.
   * redraft = true : CORO AI réécrit les textes ; sinon les textes existants sont gardés.
   */
  async prepare(actor: AdviserActor, clientId: string, year: number, redraft: boolean) {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new BadRequestException('Année invalide');
    await this.assertClient(actor, clientId);
    const existing = await this.prisma.annualReview.findUnique({ where: { clientId_year: { clientId, year } } });
    if (existing && existing.organizationId !== actor.organizationId) throw new NotFoundException('Client introuvable');
    if (existing && existing.status !== 'DRAFT')
      throw new ConflictException('Le bilan est en révision ou publié : ouvrez une nouvelle révision pour le modifier.');
    const meta = existing ? (existing.content as unknown as ReviewContent).meta : undefined;
    if (meta?.aiStatus === 'PROCESSING' && meta.aiStartedAt && Date.now() - Date.parse(meta.aiStartedAt) < 10 * 60_000)
      throw new ConflictException('CORO AI rédige déjà ce bilan. Patientez un moment.');
    const computed = (await this.preparedness.computeForReview(actor.organizationId, clientId, year)) as ReviewComputed;
    if (!computed.buildings.length) throw new BadRequestException('Ce client n’a aucun bâtiment.');
    const fallback = fallbackContent(computed);
    let content: ReviewContent;
    if (existing && !redraft) {
      const previous = existing.content as unknown as ReviewContent;
      content = {
        global: previous.global,
        buildings: Object.fromEntries(computed.buildings.map((b) => [b.id, previous.buildings?.[b.id] ?? fallback.buildings[b.id]])),
        meta: previous.meta ?? { aiStatus: 'NONE' },
      };
    } else {
      content = fallback;
      content.meta = this.aiEnabled()
        ? { aiStatus: 'PROCESSING', aiStartedAt: new Date().toISOString() }
        : { aiStatus: 'NONE', aiError: 'CORO AI n’est pas configuré : l’ébauche vient directement des rapports.' };
    }
    const data = {
      computed: computed as unknown as Prisma.InputJsonValue,
      content: content as unknown as Prisma.InputJsonValue,
      generatedAt: new Date(),
      createdById: actor.userId,
      rejectionReason: null,
    };
    const saved = existing
      ? await this.prisma.annualReview.update({ where: { id: existing.id }, data: { ...data, lockVersion: { increment: 1 } } })
      : await this.prisma.annualReview.create({ data: { ...data, organizationId: actor.organizationId, clientId, year } });
    if (content.meta?.aiStatus === 'PROCESSING') void this.draftWithAi(saved.id, saved.lockVersion);
    return this.present(await this.reload(saved.id));
  }

  private reload(id: string) {
    return this.prisma.annualReview.findUniqueOrThrow({
      where: { id },
      include: { versions: { orderBy: { versionNumber: 'desc' }, include: { decisions: { orderBy: { createdAt: 'asc' } } } } },
    });
  }

  private async allowExternal(organizationId: string, key: string) {
    if (this.demoPolicy) {
      const decision = await this.demoPolicy.evaluate({
        organizationId,
        channel: DemoCommunicationChannel.AI_PROVIDER,
        operation: 'ANNUAL_REVIEW_DRAFT',
        payload: { reviewId: key },
        idempotencyKey: `annual-review:${key}:${Date.now()}`,
      } as never);
      if (decision.disposition !== 'LIVE') throw new Error('EXTERNAL_AI_DISABLED_FOR_DEMO');
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error('DEMO_COMMUNICATION_POLICY_REQUIRED');
    }
  }

  /** Rédaction par CORO AI, en arrière-plan ; l'ébauche calculée reste en place en cas d'échec. */
  async draftWithAi(reviewId: string, lockVersion: number) {
    const review = await this.prisma.annualReview.findUnique({ where: { id: reviewId } });
    if (!review) return;
    const computed = review.computed as unknown as ReviewComputed;
    const current = review.content as unknown as ReviewContent;
    let content: ReviewContent;
    try {
      await this.allowExternal(review.organizationId, review.id);
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Anthropic = require('@anthropic-ai/sdk').default;
      const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 9 * 60 * 1000 });
      const response = await client.messages.create({
        model: ANNUAL_REVIEW_MODEL,
        max_tokens: 32000,
        tools: [ANNUAL_REVIEW_TOOL],
        tool_choice: { type: 'tool', name: ANNUAL_REVIEW_TOOL.name },
        messages: [{ role: 'user', content: buildAnnualPrompt(computed) }],
      });
      const block = response.content.find((b: { type: string }) => b.type === 'tool_use') as { input?: unknown } | undefined;
      if (!block) throw new Error('NO_TOOL_OUTPUT');
      content = sanitizeAnnualContent(block.input, current, computed.buildings.map((b) => b.id), Object.fromEntries(computed.buildings.map((b) => [b.id, b.name])));
    } catch (error) {
      const code = error instanceof Error ? error.message : 'AI_ERROR';
      if (code !== 'EXTERNAL_AI_DISABLED_FOR_DEMO') this.logger.warn(`Bilan ${reviewId} : rédaction IA en échec : ${code.slice(0, 200)}`);
      content = {
        ...current,
        meta: {
          aiStatus: 'FAILED',
          aiError: code === 'EXTERNAL_AI_DISABLED_FOR_DEMO'
            ? 'CORO AI est bloqué dans cet environnement de démonstration : l’ébauche vient directement des rapports.'
            : 'CORO AI n’a pas pu rédiger le bilan : l’ébauche vient directement des rapports. Vous pouvez relancer la rédaction.',
        },
      };
    }
    await this.prisma.annualReview.updateMany({
      where: { id: reviewId, status: 'DRAFT', lockVersion },
      data: {
        content: content as unknown as Prisma.InputJsonValue,
        aiModel: content.meta?.aiStatus === 'READY' ? ANNUAL_REVIEW_MODEL : review.aiModel,
        lockVersion: { increment: 1 },
      },
    });
  }

  async update(actor: AdviserActor, id: string, body: { lockVersion?: unknown; content?: unknown }) {
    const review = await this.review(actor, id);
    if (review.status !== 'DRAFT') throw new ConflictException('Seul un bilan en brouillon se modifie.');
    const meta = (review.content as unknown as ReviewContent).meta;
    if (meta?.aiStatus === 'PROCESSING') throw new ConflictException('CORO AI rédige encore ce bilan. Patientez un moment.');
    const computed = review.computed as unknown as ReviewComputed;
    const content = sanitizeEditedContent(body.content, computed.buildings.map((b) => b.id), meta);
    const claimed = await this.prisma.annualReview.updateMany({
      where: { id, status: 'DRAFT', lockVersion: Number(body.lockVersion) },
      data: { content: content as unknown as Prisma.InputJsonValue, lockVersion: { increment: 1 } },
    });
    if (claimed.count !== 1) throw new ConflictException('Le bilan a changé entre-temps : actualisez la page.');
    return this.present(await this.reload(id));
  }

  private isProducer(review: { createdById: string; reviewSubmittedById: string | null }, actor: AdviserActor) {
    return review.createdById === actor.userId || review.reviewSubmittedById === actor.userId;
  }

  private async transition(
    id: string,
    input: TransitionInput,
    from: 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED',
    data: Prisma.AnnualReviewUpdateManyMutationInput & { status: 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED' },
  ) {
    const claimed = await this.prisma.annualReview.updateMany({
      where: { id, status: from, lockVersion: Number(input.lockVersion) },
      data: { ...data, lockVersion: { increment: 1 } },
    });
    if (claimed.count !== 1) throw new ConflictException('Le bilan a changé entre-temps : actualisez la page.');
    return this.present(await this.reload(id));
  }

  async submit(actor: AdviserActor, id: string, input: TransitionInput) {
    const review = await this.review(actor, id);
    const content = review.content as unknown as ReviewContent;
    if (content.meta?.aiStatus === 'PROCESSING') throw new ConflictException('CORO AI rédige encore ce bilan.');
    if ((content.global?.summary ?? '').trim().length < 20)
      throw new BadRequestException('Rédigez le sommaire avant de soumettre le bilan.');
    const result = await this.transition(id, input, 'DRAFT', {
      status: 'IN_REVIEW',
      reviewSubmittedById: actor.userId,
      reviewSubmittedAt: new Date(),
      rejectionReason: null,
    });
    const computed = review.computed as unknown as ReviewComputed;
    await notifyReviewers(this.prisma, this.notifications, {
      organizationId: review.organizationId,
      producerId: actor.userId,
      type: 'ANNUAL_REVIEW_REVIEW_REQUESTED',
      title: `Bilan ${review.year} à réviser`,
      message: `Le bilan ${review.year} de ${computed.clientName} attend la révision d’un collègue : approuvez-le pour l’envoyer au client, ou renvoyez-le en correction.`,
      link: `/clients/${review.clientId}/bilan?annee=${review.year}`,
    }).catch((e) => this.logger.warn(`Avis de révision non envoyé : ${String(e?.message ?? e).slice(0, 160)}`));
    return result;
  }

  async reject(actor: AdviserActor, id: string, input: TransitionInput) {
    const review = await this.review(actor, id);
    if (this.isProducer(review, actor))
      throw new ForbiddenException('Le producteur du bilan ne peut pas le renvoyer lui-même : un collègue doit le réviser.');
    const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 2000) : '';
    if (reason.length < 3) throw new BadRequestException('Indiquez ce qu’il faut corriger.');
    const result = await this.transition(id, input, 'IN_REVIEW', { status: 'DRAFT', rejectionReason: reason });
    await this.notifications
      .create({
        userId: review.reviewSubmittedById ?? review.createdById,
        organizationId: review.organizationId,
        type: 'ANNUAL_REVIEW_RETURNED',
        title: `Bilan ${review.year} renvoyé en correction`,
        message: reason.slice(0, 300),
        link: `/clients/${review.clientId}/bilan?annee=${review.year}`,
      })
      .catch(() => undefined);
    return result;
  }

  async reopen(actor: AdviserActor, id: string, input: TransitionInput) {
    await this.review(actor, id);
    return this.transition(id, input, 'PUBLISHED', {
      status: 'DRAFT',
      reviewSubmittedById: null,
      reviewSubmittedAt: null,
      approvedById: null,
    });
  }

  /** Le collègue approuve : la version officielle est produite, figée et envoyée au client. */
  async approve(actor: AdviserActor, id: string, input: TransitionInput) {
    const review = await this.review(actor, id);
    if (review.status !== 'IN_REVIEW' || review.lockVersion !== Number(input.lockVersion))
      throw new ConflictException('Le bilan a changé entre-temps : actualisez la page.');
    if (this.isProducer(review, actor))
      throw new ForbiddenException('Le producteur du bilan ne peut pas l’approuver : un collègue doit le réviser.');
    const branding = await this.branding(review.organizationId);
    const computed = review.computed as unknown as ReviewComputed;
    const content = review.content as unknown as ReviewContent;
    const versionNumber = (review.versions[0]?.versionNumber ?? 0) + 1;
    const pdf = await this.render(buildGlobalReviewDocument(computed, content, branding, { versionNumber }), `Bilan ${review.year} - ${computed.clientName}`, branding);
    const sha = createHash('sha256').update(pdf).digest('hex');
    const key = `annual-reviews/${review.organizationId}/${review.id}/v${versionNumber}-${sha.slice(0, 12)}.pdf`;
    await this.storage.uploadPrivateImmutable(pdf, key, 'application/pdf');
    const snapshot = { computed, content, branding: { organizationName: branding.organizationName }, generator: ANNUAL_REVIEW_GENERATOR };
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.annualReview.updateMany({
        where: { id, status: 'IN_REVIEW', lockVersion: review.lockVersion },
        data: { status: 'PUBLISHED', approvedById: actor.userId, approvedAt: new Date(), publishedAt: new Date(), lockVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) throw new ConflictException('Le bilan a changé entre-temps : actualisez la page.');
      await tx.annualReviewVersion.create({
        data: {
          reviewId: id,
          versionNumber,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          pdfStorageKey: key,
          pdfSize: pdf.length,
          documentSha256: sha,
          publishedById: actor.userId,
        },
      });
    });
    await this.notifyClient(id).catch((e) => this.logger.warn(`Avis client du bilan non envoyé : ${String(e?.message ?? e).slice(0, 160)}`));
    return this.present(await this.reload(id));
  }

  async preview(actor: AdviserActor, id: string, buildingId?: string) {
    const review = await this.review(actor, id);
    const branding = await this.branding(review.organizationId);
    const computed = review.computed as unknown as ReviewComputed;
    const content = review.content as unknown as ReviewContent;
    const doc = buildingId
      ? buildBuildingReviewDocument(computed, content, buildingId, branding, { preview: true })
      : buildGlobalReviewDocument(computed, content, branding, { preview: true });
    return { bytes: await this.render(doc, `Aperçu bilan ${review.year}`, branding), fileName: `apercu-bilan-${review.year}.pdf` };
  }

  async advisorPdf(actor: AdviserActor, id: string, versionNumber: number) {
    const review = await this.review(actor, id);
    const version = review.versions.find((v) => v.versionNumber === versionNumber);
    if (!version) throw new NotFoundException('Version introuvable');
    return this.signedGlobal(review, version);
  }

  // ── Rendu ───────────────────────────────────────────────────────────

  private async branding(organizationId: string): Promise<AnnualReviewBranding> {
    try {
      const org = await this.prisma.organization.findUnique({
        where: { id: organizationId },
        select: { name: true, companyName: true, companyLogoFullB64: true, companyLogoB64: true },
      });
      return {
        organizationName: org?.companyName || org?.name || 'CORO',
        logoDataUri: logoDataUri(org?.companyLogoFullB64) ?? logoDataUri(org?.companyLogoB64),
      };
    } catch {
      return { organizationName: 'CORO', logoDataUri: null };
    }
  }

  private async render(doc: { html: string; headerTemplate: string; footerTemplate: string }, title: string, branding: AnnualReviewBranding): Promise<Buffer> {
    try {
      const browser = await launchHardenedPdfBrowser();
      try {
        const page = await browser.newPage();
        await page.setContent(doc.html, { waitUntil: 'load' });
        const bytes = await page.pdf({
          format: 'Letter',
          printBackground: true,
          displayHeaderFooter: true,
          headerTemplate: doc.headerTemplate,
          footerTemplate: doc.footerTemplate,
          margin: { top: '26mm', right: '18mm', bottom: '20mm', left: '18mm' },
        });
        const pdf = await PDFDocument.load(bytes);
        pdf.setTitle(title);
        pdf.setAuthor(branding.organizationName);
        pdf.setCreator(ANNUAL_REVIEW_GENERATOR);
        pdf.setProducer('CORO');
        return Buffer.from(await pdf.save({ useObjectStreams: false }));
      } finally {
        await browser.close();
      }
    } catch (error) {
      this.logger.warn(`Rendu du bilan indisponible : ${String((error as { message?: unknown })?.message ?? error).slice(0, 200)}`);
      throw new ServiceUnavailableException('Le PDF du bilan n’a pas pu être produit. Réessayez dans un moment.');
    }
  }

  /** PDF officiel global ; si le client a répondu, une page d'attestation est ajoutée à la fin. */
  private async signedGlobal(review: { year: number }, version: { id: string; versionNumber: number; pdfStorageKey: string | null; documentSha256: string | null; createdAt: Date; decisions?: any[]; snapshot?: unknown }) {
    if (!version.pdfStorageKey) throw new NotFoundException('PDF introuvable');
    const original = await this.storage.downloadPrivate(version.pdfStorageKey);
    const sha = createHash('sha256').update(original).digest('hex');
    if (version.documentSha256 && sha !== version.documentSha256) throw new ConflictException('Intégrité du PDF officiel invalide.');
    const decisions = await this.prisma.annualReviewClientDecision.findMany({ where: { versionId: version.id }, orderBy: { createdAt: 'asc' } });
    const status = decisionStatus(decisions);
    const base = `bilan-${review.year}-v${version.versionNumber}`;
    if (!decisions.length) return { bytes: original, fileName: `${base}.pdf`, status };
    const pdf = await PDFDocument.load(original);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const page = pdf.addPage([612, 792]);
    let y = 730;
    const text = (value: string, size = 9.5, f = font, color = rgb(0.12, 0.12, 0.12)) => {
      const words = (cleanText(value, 2000) ?? '').replace(/\n/g, ' ').split(/\s+/);
      let line = '';
      for (const w of words) {
        const next = line ? `${line} ${w}` : w;
        if (f.widthOfTextAtSize(next, size) > 504) { page.drawText(line, { x: 54, y, size, font: f, color }); y -= size + 4; line = w; } else line = next;
      }
      if (line) { page.drawText(line, { x: 54, y, size, font: f, color }); y -= size + 4; }
    };
    page.drawRectangle({ x: 54, y: y - 8, width: 504, height: 30, color: rgb(0.12, 0.22, 0.39) });
    page.drawText('ATTESTATION D’APPROBATION DU CLIENT', { x: 66, y: y + 2, size: 13, font: bold, color: rgb(1, 1, 1) });
    y -= 40;
    text(`Bilan annuel ${review.year} — version officielle ${version.versionNumber}, publiée le ${when(version.createdAt)}`, 10, bold);
    text(`Empreinte SHA-256 du document approuvé : ${sha}`, 8, font, rgb(0.35, 0.35, 0.35));
    y -= 10;
    for (const d of decisions) {
      const signed = d.decision === 'SIGNED';
      page.drawRectangle({ x: 54, y: y - 6, width: 504, height: 22, color: signed ? rgb(0.91, 0.96, 0.92) : rgb(0.99, 0.93, 0.92) });
      page.drawText(signed ? 'APPROUVÉ ET SIGNÉ ÉLECTRONIQUEMENT' : 'CORRECTION DEMANDÉE', { x: 62, y: y + 1, size: 10, font: bold, color: signed ? rgb(0.18, 0.49, 0.2) : rgb(0.75, 0, 0) });
      y -= 26;
      text(`${d.fullName} (${d.email})`, 10, bold);
      text(`Le ${when(d.createdAt)}${d.ipAddress ? ` — adresse IP ${d.ipAddress}` : ''}`);
      if (d.comment) text(`Commentaire : ${d.comment}`);
      y -= 12;
      if (y < 120) break;
    }
    page.drawText('Signature électronique enregistrée dans le portail client CORO (identité authentifiée, horodatage, version et empreinte du document).', { x: 54, y: 46, size: 7, font, color: rgb(0.4, 0.4, 0.4) });
    return { bytes: Buffer.from(await pdf.save({ useObjectStreams: false })), fileName: `${base}${status === 'SIGNED' ? '-signe' : ''}.pdf`, status };
  }

  // ── Portail client ───────────────────────────────────────────────────

  private async notifyClient(reviewId: string) {
    const version = await this.prisma.annualReviewVersion.findFirst({
      where: { reviewId, clientNotifiedAt: null },
      orderBy: { versionNumber: 'desc' },
      include: { review: true },
    });
    if (!version) return;
    const claimed = await this.prisma.annualReviewVersion.updateMany({ where: { id: version.id, clientNotifiedAt: null }, data: { clientNotifiedAt: new Date() } });
    if (claimed.count !== 1) return;
    const computed = (version.snapshot as any).computed as ReviewComputed;
    const ids = computed.buildings.map((b) => b.id);
    const users = await this.prisma.clientUser.findMany({
      where: { clientId: version.review.clientId, isActive: true, OR: [{ role: 'CLIENT_CORPORATE' }, { role: 'CLIENT_MANAGER', buildingIds: { hasSome: ids } }] },
      select: { email: true, firstName: true, lastName: true, role: true },
    });
    await Promise.allSettled(
      users.map((u) =>
        this.email.sendDocumentAvailable({
          toEmail: u.email,
          toName: `${u.firstName} ${u.lastName}`.trim(),
          projectName: u.role === 'CLIENT_CORPORATE' ? `Bilan annuel ${version.review.year}` : `Bilan annuel ${version.review.year} de vos bâtiments`,
          documentType: 'Bilan annuel',
          clientName: computed.clientName,
        }),
      ),
    );
  }

  private assertPortalRole(actor: PortalActor) {
    if (!['CLIENT_CORPORATE', 'CLIENT_MANAGER'].includes(actor.role)) throw new ForbiddenException('Accès refusé');
  }

  private async publishedFor(actor: PortalActor) {
    this.assertPortalRole(actor);
    const reviews = await this.prisma.annualReview.findMany({
      where: { organizationId: actor.organizationId, clientId: actor.clientId, versions: { some: {} } },
      include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1, include: { decisions: { orderBy: { createdAt: 'asc' } } } } },
      orderBy: { year: 'desc' },
    });
    const mine = new Set(actor.buildingIds ?? []);
    return reviews
      .map((r) => ({ review: r, version: r.versions[0] }))
      .filter(({ version }) => {
        if (!version) return false;
        if (actor.role === 'CLIENT_CORPORATE') return true;
        const computed = (version.snapshot as any).computed as ReviewComputed;
        return computed.buildings.some((b) => mine.has(b.id));
      });
  }

  async listForClient(actor: PortalActor) {
    const list = await this.publishedFor(actor);
    return list.map(({ review, version }) => ({
      id: review.id,
      year: review.year,
      version: version.versionNumber,
      publishedAt: version.createdAt,
      status: decisionStatus(version.decisions),
      canSeeGlobal: actor.role === 'CLIENT_CORPORATE',
    }));
  }

  private async corporateVersion(actor: PortalActor, year: number) {
    if (actor.role !== 'CLIENT_CORPORATE') throw new ForbiddenException('Le bilan global est réservé aux responsables corporatifs.');
    const found = (await this.publishedFor(actor)).find((x) => x.review.year === year);
    if (!found) throw new NotFoundException('Aucun bilan publié pour cette année.');
    return found;
  }

  async clientGlobal(actor: PortalActor, year: number) {
    const { review, version } = await this.corporateVersion(actor, year);
    const snapshot = version.snapshot as any;
    return {
      id: review.id,
      year: review.year,
      version: version.versionNumber,
      publishedAt: version.createdAt,
      computed: snapshot.computed,
      content: snapshot.content,
      organizationName: snapshot.branding?.organizationName ?? null,
      status: decisionStatus(version.decisions),
      myDecision: version.decisions.find((d) => d.clientUserId === actor.sub) ?? null,
      decisions: version.decisions.map((d) => ({ decision: d.decision, fullName: d.fullName, comment: d.comment, decidedAt: d.createdAt })),
    };
  }

  async clientGlobalPdf(actor: PortalActor, id: string) {
    const list = await this.publishedFor(actor);
    const found = list.find((x) => x.review.id === id);
    if (!found || actor.role !== 'CLIENT_CORPORATE') throw new NotFoundException('Bilan introuvable');
    return this.signedGlobal(found.review, found.version);
  }

  async clientBuildingPdf(actor: PortalActor, id: string, buildingId: string) {
    const found = (await this.publishedFor(actor)).find((x) => x.review.id === id);
    if (!found) throw new NotFoundException('Bilan introuvable');
    if (actor.role === 'CLIENT_MANAGER' && !(actor.buildingIds ?? []).includes(buildingId)) throw new NotFoundException('Bâtiment introuvable');
    const snapshot = found.version.snapshot as any;
    const computed = snapshot.computed as ReviewComputed;
    if (!computed.buildings.some((b) => b.id === buildingId)) throw new NotFoundException('Ce bâtiment ne figure pas dans ce bilan.');
    const branding = await this.branding(found.review.organizationId);
    const doc = buildBuildingReviewDocument(computed, snapshot.content as ReviewContent, buildingId, branding, { versionNumber: found.version.versionNumber });
    const name = computed.buildings.find((b) => b.id === buildingId)?.name ?? 'batiment';
    return { bytes: await this.render(doc, `Bilan ${found.review.year} - ${name}`, branding), fileName: `bilan-${found.review.year}-${name}.pdf` };
  }

  async decide(actor: PortalActor & { email?: string }, id: string, input: { decision?: string; fullName?: string; comment?: string; ipAddress?: string }) {
    this.portal.assertPilotOperationAllowed(actor.organizationId, 'DOCUMENT_SIGNATURE');
    if (actor.role !== 'CLIENT_CORPORATE') throw new ForbiddenException('L’approbation du bilan global est réservée aux responsables corporatifs.');
    const decision = input.decision === 'CHANGES_REQUESTED' ? 'CHANGES_REQUESTED' : input.decision === 'SIGNED' ? 'SIGNED' : null;
    if (!decision) throw new BadRequestException('Décision invalide.');
    const fullName = typeof input.fullName === 'string' ? input.fullName.trim().slice(0, 200) : '';
    const comment = typeof input.comment === 'string' ? input.comment.trim().slice(0, 4000) : '';
    if (fullName.length < 3) throw new BadRequestException('Indiquez votre nom complet.');
    if (decision === 'CHANGES_REQUESTED' && comment.length < 3) throw new BadRequestException('Décrivez la correction demandée.');
    const found = (await this.publishedFor(actor)).find((x) => x.review.id === id);
    if (!found) throw new NotFoundException('Bilan introuvable');
    if (found.review.status !== 'PUBLISHED') throw new ConflictException('Une nouvelle version du bilan est en préparation.');
    const user = await this.prisma.clientUser.findFirst({ where: { id: actor.sub, clientId: actor.clientId }, select: { email: true } });
    const existing = await this.prisma.annualReviewClientDecision.findUnique({ where: { versionId_clientUserId: { versionId: found.version.id, clientUserId: actor.sub } } });
    if (existing) throw new ConflictException('Vous avez déjà répondu pour cette version du bilan.');
    const created = await this.prisma.annualReviewClientDecision.create({
      data: {
        versionId: found.version.id,
        clientUserId: actor.sub,
        decision,
        fullName,
        email: user?.email ?? actor.email ?? '',
        comment: comment || null,
        ipAddress: input.ipAddress?.slice(0, 100) ?? null,
        documentSha256: found.version.documentSha256,
      },
    });
    const recipients = [...new Set([found.version.publishedById, found.review.createdById].filter(Boolean))];
    for (const userId of recipients) {
      await this.notifications
        .create({
          userId,
          organizationId: found.review.organizationId,
          type: decision === 'SIGNED' ? 'ANNUAL_REVIEW_SIGNED' : 'ANNUAL_REVIEW_CHANGES_REQUESTED',
          title: decision === 'SIGNED' ? `Bilan ${found.review.year} signé par le client` : `Correction demandée sur le bilan ${found.review.year}`,
          message: decision === 'SIGNED'
            ? `${fullName} a approuvé et signé le bilan ${found.review.year} (version ${found.version.versionNumber}).`
            : `${fullName} demande une correction : ${comment.slice(0, 300)}`,
          link: `/clients/${found.review.clientId}/bilan?annee=${found.review.year}`,
        } as never)
        .catch((e: any) => this.logger.warn(`Avis conseiller non envoyé : ${String(e?.message ?? e).slice(0, 160)}`));
    }
    return { decision: created.decision, decidedAt: created.createdAt };
  }
}
