import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { EmailService } from '../client-portal/email.service';
import { withHardenedPdfBrowser } from '../pdf-engine/hardened-pdf-browser';
import { PrismaService } from '../prisma/prisma.service';
import {
  billToSnapshotFrom,
  InvoiceForDocument,
  issuerSnapshotFrom,
  moneyFr,
  renderInvoiceHtml,
} from './invoice-document';

/** Statuts visibles par l'organisation : la facture a été émise. */
export const ORGANIZATION_VISIBLE_STATUSES = ['ISSUED', 'PARTIAL', 'PAID', 'PAST_DUE', 'CANCELLED'] as const;

const documentInclude = {
  subscription: { select: { reference: true } },
  taxConfiguration: { select: { federalRatePartsPerMillion: true, provincialRatePartsPerMillion: true } },
  lines: { orderBy: { displayOrder: 'asc' as const } },
  payments: { orderBy: { paidAt: 'asc' as const } },
  creditNotes: { orderBy: { createdAt: 'asc' as const } },
};

/**
 * Dépôt des factures aux organisations : PDF bilingue rendu à la demande à
 * partir des données figées à l'émission, et avis par courriel aux
 * administrateurs de l'organisation (et au courriel de l'entreprise).
 */
@Injectable()
export class InvoiceDeliveryService {
  private readonly logger = new Logger(InvoiceDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly email?: EmailService,
  ) {}

  /** Factures émises d'une organisation (vue de l'organisation). */
  async organizationInvoices(organizationId: string) {
    const invoices = await this.prisma.commercialInvoice.findMany({
      where: { organizationId, status: { in: [...ORGANIZATION_VISIBLE_STATUSES] }, issuedAt: { not: null } },
      include: documentInclude,
      orderBy: { issuedAt: 'desc' },
    });
    return invoices.map((invoice) => ({
      id: invoice.id,
      number: invoice.number,
      status: invoice.status,
      periodStart: invoice.periodStart,
      periodEnd: invoice.periodEnd,
      issuedAt: invoice.issuedAt,
      dueDate: invoice.dueDate,
      currency: invoice.currency,
      subtotalMinor: invoice.subtotalMinor.toString(),
      federalTaxMinor: invoice.federalTaxMinor.toString(),
      provincialTaxMinor: invoice.provincialTaxMinor.toString(),
      totalMinor: invoice.totalMinor.toString(),
      paidMinor: invoice.paidMinor.toString(),
      contract: invoice.subscription?.reference ?? null,
      lines: invoice.lines.map((line) => ({ description: line.description, subtotalMinor: line.subtotalMinor.toString() })),
    }));
  }

  /**
   * PDF d'une facture. `organizationView` : seulement les factures émises.
   * Un brouillon (aperçu du fondateur) est rendu avec l'émetteur et le
   * client actuels, marqué « APERÇU ».
   */
  async pdf(organizationId: string, invoiceId: string, organizationView: boolean): Promise<{ filename: string; buffer: Buffer }> {
    const invoice = await this.prisma.commercialInvoice.findFirst({
      where: {
        id: invoiceId,
        organizationId,
        ...(organizationView ? { status: { in: [...ORGANIZATION_VISIBLE_STATUSES] }, issuedAt: { not: null } } : {}),
      },
      include: documentInclude,
    });
    if (!invoice) throw new NotFoundException('Facture introuvable.');
    const preview = !invoice.issuerSnapshot;
    const document: InvoiceForDocument = preview
      ? { ...invoice, ...(await this.previewSnapshots(organizationId)), number: invoice.number ?? 'APERÇU / PREVIEW' }
      : invoice;
    const html = renderInvoiceHtml(document);
    const buffer = await withHardenedPdfBrowser(async (browser) => {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      const bytes = await page.pdf({
        format: 'Letter',
        printBackground: true,
        margin: { top: '48px', bottom: '48px', left: '48px', right: '48px' },
      });
      return Buffer.from(bytes);
    });
    const name = invoice.number ?? `apercu-${invoice.id.slice(0, 8)}`;
    return { filename: `facture-${name}.pdf`, buffer };
  }

  private async previewSnapshots(organizationId: string) {
    const [issuer, organization, settings] = await Promise.all([
      this.prisma.commercialLegalIssuer.findUnique({
        where: { code: 'CORO' },
        include: { versions: { where: { status: 'VERIFIED' }, orderBy: { versionNumber: 'desc' }, take: 1 } },
      }),
      this.prisma.organization.findUnique({
        where: { id: organizationId },
        select: { name: true, companyName: true, companyAddress: true, companyEmail: true, companyPhone: true },
      }),
      this.prisma.platformControlCenterSetting.findUnique({ where: { id: 'platform' }, select: { invoicePaymentInstructions: true } }),
    ]);
    const version = issuer?.versions[0];
    return {
      issuerSnapshot: version
        ? { ...issuerSnapshotFrom(version), paymentInstructions: settings?.invoicePaymentInstructions ?? null }
        : { legalName: 'CORO (émetteur à vérifier)' },
      billToSnapshot: organization ? billToSnapshotFrom(organization) : { name: '—' },
    };
  }

  /** Destinataires : administrateurs actifs + courriel de l'entreprise (sans doublon). */
  async recipients(organizationId: string) {
    const [admins, organization] = await Promise.all([
      this.prisma.user.findMany({
        where: { organizationId, role: 'ADMIN', isActive: true },
        select: { email: true, firstName: true, lastName: true },
      }),
      this.prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true, companyName: true, companyEmail: true } }),
    ]);
    const list = new Map<string, { email: string; name: string }>();
    for (const admin of admins) {
      const email = admin.email.trim().toLowerCase();
      if (email) list.set(email, { email, name: `${admin.firstName} ${admin.lastName}`.trim() || email });
    }
    const companyEmail = organization?.companyEmail?.trim().toLowerCase();
    if (companyEmail && /.+@.+\..+/.test(companyEmail) && !list.has(companyEmail))
      list.set(companyEmail, { email: companyEmail, name: organization?.companyName || organization?.name || companyEmail });
    return { recipients: Array.from(list.values()), organizationName: organization?.companyName || organization?.name || '' };
  }

  /** Renvoi manuel de l'avis (fondateur), par exemple après un échec d'envoi. */
  async redeliver(organizationId: string, invoiceId: string) {
    const invoice = await this.prisma.commercialInvoice.findFirst({ where: { id: invoiceId, organizationId }, select: { id: true } });
    if (!invoice) throw new NotFoundException('Facture introuvable.');
    await this.prisma.commercialInvoice.update({ where: { id: invoiceId }, data: { deliveredAt: null } });
    return this.deliver(invoiceId);
  }

  /** Avis « nouvelle facture » (une seule fois par facture). */
  async deliver(invoiceId: string) {
    const invoice = await this.prisma.commercialInvoice.findUnique({
      where: { id: invoiceId },
      select: { id: true, organizationId: true, number: true, status: true, totalMinor: true, dueDate: true, deliveredAt: true },
    });
    if (!invoice || !invoice.number || invoice.deliveredAt) return { delivered: false, recipients: [] as string[] };
    if (!['ISSUED', 'PARTIAL', 'PAST_DUE'].includes(invoice.status)) return { delivered: false, recipients: [] as string[] };
    const { recipients, organizationName } = await this.recipients(invoice.organizationId);
    const sent: string[] = [];
    const failed: string[] = [];
    for (const recipient of recipients) {
      const result = await this.email
        ?.sendInvoiceAvailable({
          toEmail: recipient.email,
          toName: recipient.name,
          organizationName,
          invoiceNumber: invoice.number,
          totalLabel: `${moneyFr(invoice.totalMinor)} CAD`,
          dueDateLabel: invoice.dueDate ? invoice.dueDate.toISOString().slice(0, 10) : '—',
        })
        .catch(() => ({ success: false }));
      (result?.success ? sent : failed).push(recipient.email);
    }
    if (failed.length) this.logger.warn(`Avis de facture ${invoice.number} : ${failed.length} envoi(s) en échec.`);
    await this.prisma.commercialInvoice.update({
      where: { id: invoice.id },
      data: {
        deliveredAt: new Date(),
        deliveryRecipients: { sent, failed } as Prisma.InputJsonValue,
      },
    });
    return { delivered: true, recipients: sent, failed };
  }
}
