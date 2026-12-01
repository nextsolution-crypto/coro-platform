import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { launchHardenedPdfBrowser } from '../pdf-engine/hardened-pdf-browser';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import type {
  CompositionDiagnostic,
  ProposalDocumentCompositionContent,
} from './proposal-document-composition.types';
import { ProposalDocumentCompositionService } from './proposal-document-composition.service';
import {
  escapeHtml,
  renderGovernedProposalHtml,
} from './governed-proposal-html';

export const GOVERNED_PROPOSAL_PDF_TEMPLATE_VERSION =
  'governed-proposal-offer/v3';
export const GOVERNED_PROPOSAL_PDF_GENERATOR_VERSION = 'puppeteer/v2';

export { renderGovernedProposalHtml };

@Injectable()
export class GovernedProposalPdfService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AdminAuditService,
    private readonly compositions: ProposalDocumentCompositionService,
  ) {}

  async generate(
    proposalId: string,
    revisionId: string,
    snapshotId: string,
    idempotencyKey: string,
    actor: { userId: string },
  ) {
    const snapshot =
      await this.prisma.proposalDocumentCompositionSnapshot.findFirst({
        where: {
          id: snapshotId,
          proposalRevisionId: revisionId,
          proposalRevision: { proposalId },
        },
        include: { proposalRevision: { include: { proposal: true } } },
      });
    if (!snapshot) throw new NotFoundException('Composition introuvable.');
    if (snapshot.templateCode !== 'CORO_PROFESSIONAL')
      throw new ConflictException('D01 supporte CORO_PROFESSIONAL uniquement.');
    const evaluated = await this.compositions.evaluateCurrent(
      this.prisma,
      proposalId,
      revisionId,
      snapshot.id,
    );
    if (
      evaluated.current.canonicalHash !== snapshot.canonicalHash ||
      !evaluated.current.issuanceReady
    )
      throw new ConflictException(
        'TEMPORAL_COMPOSITION_STALE: composez un nouveau snapshot C01 avant de générer D01.',
      );
    const normalizedKey = idempotencyKey.trim();
    if (!normalizedKey)
      throw new ConflictException("Clé d'idempotence PDF requise.");
    const generationKey = `${snapshot.id}:GOVERNED_PDF_V2:${normalizedKey}`;
    const lockKey = `${snapshot.id}:GOVERNED_PDF_V2`;
    const reservation = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      const existing = await tx.proposalDocument.findUnique({
        where: { generationKey },
      });
      if (existing) {
        const leaseExpired =
          existing.status === 'GENERATING' &&
          existing.generationLeaseUntil !== null &&
          existing.generationLeaseUntil.getTime() <= Date.now();
        if (existing.status !== 'FAILED' && !leaseExpired)
          return { document: existing, generate: false };
        return {
          document: await tx.proposalDocument.update({
            where: { id: existing.id },
            data: {
              status: 'GENERATING',
              failedAt: null,
              failureCode: null,
              generationStartedAt: new Date(),
              generationLeaseUntil: new Date(Date.now() + 120000),
            },
          }),
          generate: true,
        };
      }
      const version =
        (
          await tx.proposalDocument.aggregate({
            where: {
              proposalRevisionId: revisionId,
              type: 'OFFER',
              language: snapshot.language,
            },
            _max: { artifactVersion: true },
          })
        )._max.artifactVersion ?? 0;
      const id = randomUUID();
      const artifactVersion = version + 1;
      return {
        document: await tx.proposalDocument.create({
          data: {
            id,
            proposalRevisionId: revisionId,
            type: 'OFFER',
            language: snapshot.language,
            artifactVersion,
            status: 'GENERATING',
            fileName: `${snapshot.proposalRevision.proposal.reference}-${snapshot.language}-V2-${artifactVersion}.pdf`,
            mimeType: 'application/pdf',
            storageKey: `commercial-proposals/${proposalId}/${revisionId}/governed-v2/${id}.pdf`,
            templateVersion: GOVERNED_PROPOSAL_PDF_TEMPLATE_VERSION,
            generatorVersion: GOVERNED_PROPOSAL_PDF_GENERATOR_VERSION,
            generationKey,
            generationStartedAt: new Date(),
            generationLeaseUntil: new Date(Date.now() + 120000),
            createdByUserId: actor.userId,
            compositionSnapshotId: snapshot.id,
            compositionSnapshotHash: snapshot.canonicalHash,
            compositionReadiness: snapshot.readiness,
          },
        }),
        generate: true,
      };
    });
    if (!reservation.generate) {
      if (reservation.document.status !== 'GENERATING')
        return reservation.document;
      return this.waitForGeneration(reservation.document.id);
    }
    try {
      const content =
        snapshot.snapshot as unknown as ProposalDocumentCompositionContent;
      const diagnostics =
        snapshot.diagnostics as unknown as CompositionDiagnostic[];
      const html = renderGovernedProposalHtml(
        content,
        diagnostics,
        snapshot.readiness,
      );
      const browser = await launchHardenedPdfBrowser();
      let bytes: Buffer;
      try {
        const page = await browser.newPage();
        // Réseau bloqué et JavaScript coupé par le moteur PDF durci.
        await page.setContent(html, { waitUntil: 'load' });
        bytes = Buffer.from(
          await page.pdf({
            format: 'Letter',
            printBackground: true,
            displayHeaderFooter: true,
            headerTemplate: '<div></div>',
            footerTemplate: `<div style="width:100%;font:8px Arial;color:#647386;padding:0 17mm;display:flex;justify-content:space-between"><span>${escapeHtml(snapshot.proposalRevision.proposal.reference)} · ${escapeHtml(snapshot.language)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
            margin: {
              top: '18mm',
              right: '17mm',
              bottom: '20mm',
              left: '17mm',
            },
          }),
        );
      } finally {
        await browser.close();
      }
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      await this.storage.uploadPrivateImmutable(
        bytes,
        reservation.document.storageKey,
        'application/pdf',
      );
      return await this.prisma.$transaction(async (tx) => {
        const document = await tx.proposalDocument.update({
          where: { id: reservation.document.id },
          data: {
            status: 'FINALIZED',
            sizeBytes: bytes.length,
            sha256,
            generatedAt: new Date(),
            generationLeaseUntil: null,
          },
        });
        await this.audit.record(tx, {
          actorUserId: actor.userId,
          action: 'GOVERNED_PROPOSAL_PDF_V2_GENERATED',
          targetType: 'ProposalDocument',
          targetId: document.id,
          organizationId: snapshot.proposalRevision.proposal.organizationId,
          afterData: {
            proposalId,
            revisionId,
            compositionSnapshotId: snapshot.id,
            compositionSnapshotHash: snapshot.canonicalHash,
            compositionReadiness: snapshot.readiness,
            templateVersion: document.templateVersion,
            artifactVersion: document.artifactVersion,
            sha256,
            sizeBytes: bytes.length,
          },
        });
        return document;
      });
    } catch {
      await this.prisma.proposalDocument
        .update({
          where: { id: reservation.document.id },
          data: {
            status: 'FAILED',
            failureCode: 'GOVERNED_PDF_V2_GENERATION_FAILED',
            failedAt: new Date(),
            generationLeaseUntil: null,
          },
        })
        .catch(() => undefined);
      throw new ConflictException('Génération PDF V2 échouée.');
    }
  }

  async download(
    proposalId: string,
    revisionId: string,
    snapshotId: string,
    documentId: string,
  ) {
    const document = await this.prisma.proposalDocument.findFirst({
      where: {
        id: documentId,
        proposalRevisionId: revisionId,
        compositionSnapshotId: snapshotId,
        status: 'FINALIZED',
        templateVersion: GOVERNED_PROPOSAL_PDF_TEMPLATE_VERSION,
        proposalRevision: { proposalId },
      },
    });
    if (!document) throw new NotFoundException('Document V2 introuvable.');
    const buffer = await this.storage.downloadPrivate(document.storageKey);
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    if (
      document.sizeBytes !== buffer.length ||
      !document.sha256 ||
      document.sha256 !== sha256
    )
      throw new ConflictException('Intégrité du document V2 invalide.');
    return {
      buffer,
      fileName: document.fileName,
      mimeType: document.mimeType,
    };
  }

  private async waitForGeneration(id: string) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      const document = await this.prisma.proposalDocument.findUnique({
        where: { id },
      });
      if (document && document.status !== 'GENERATING') return document;
    }
    return this.prisma.proposalDocument.findUniqueOrThrow({ where: { id } });
  }
}
