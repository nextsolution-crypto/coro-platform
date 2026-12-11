import { Body, Controller, Get, Param, Post, Put, Request, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { PlatformPermission } from '@prisma/client';
import { RequirePlatformPermission } from '../auth/platform-permission.decorator';
import { SuperAdminOnly } from '../auth/platform-roles.decorator';
import { PlatformRolesGuard } from '../auth/platform-roles.guard';
import { BillingSettingsDto, QuebecTaxDto } from './commercial-billing.dto';
import { InvoiceDeliveryService } from './invoice-delivery.service';
import { SubscriptionBillingService } from './subscription-billing.service';
import { ApproveCreditNoteDto, BillingTransitionDto, CreateCreditNoteDto, CreateInvoiceDto, CreateTaxConfigurationDto, IssueCreditNoteDto, IssueInvoiceDto, RecordPaymentDto } from './commercial-billing.dto';
import { CommercialBillingService } from './commercial-billing.service';

type Req = { user: { userId: string } };

@Controller('admin/v1/organizations/:organizationId/billing')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class CommercialBillingController {
  constructor(
    private readonly service: CommercialBillingService,
    private readonly delivery: InvoiceDeliveryService,
    private readonly subscriptions: SubscriptionBillingService,
  ) {}

  /** TPS 5 % + TVQ 9,975 % du Québec, créées et approuvées en un geste. */
  @Post('tax-configurations/quebec')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_APPROVE, 'organizationId')
  quebecTax(@Param('organizationId') o: string, @Body() d: QuebecTaxDto, @Request() r: Req) { return this.subscriptions.createQuebecTaxes(o, d.reason, r.user); }

  @Get('invoices/:id/pdf')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_MANAGE, 'organizationId')
  async pdf(@Param('organizationId') o: string, @Param('id') id: string, @Res() res: Response) {
    const { filename, buffer } = await this.delivery.pdf(o, id, false);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'no-store' });
    res.send(buffer);
  }

  /** Approuver (si brouillon) puis émettre : numéro, dépôt chez l'organisation, avis courriel. */
  @Post('invoices/:id/approve-and-issue')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_APPROVE, 'organizationId')
  approveAndIssue(@Param('organizationId') o: string, @Param('id') id: string, @Body() d: BillingTransitionDto, @Request() r: Req) {
    return this.subscriptions.approveAndIssue(o, id, d.lockVersion, d.reason, r.user);
  }

  /** Renvoyer l'avis de facture si le premier envoi a échoué. */
  @Post('invoices/:id/deliver')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_APPROVE, 'organizationId')
  deliver(@Param('organizationId') o: string, @Param('id') id: string) { return this.delivery.redeliver(o, id); }

  @Get('tax-configurations')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_MANAGE, 'organizationId')
  taxes(@Param('organizationId') o: string) { return this.service.taxConfigurations(o); }
  @Post('tax-configurations')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_MANAGE, 'organizationId')
  createTax(@Param('organizationId') o: string, @Body() d: CreateTaxConfigurationDto, @Request() r: Req) { return this.service.createTaxConfiguration(o, d, r.user); }
  @Post('tax-configurations/:id/approve')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_APPROVE, 'organizationId')
  approveTax(@Param('organizationId') o: string, @Param('id') id: string, @Body() d: BillingTransitionDto, @Request() r: Req) { return this.service.approveTaxConfiguration(o, id, d, r.user); }

  @Get('invoices')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_MANAGE, 'organizationId')
  list(@Param('organizationId') o: string) { return this.service.list(o); }
  @Get('invoices/:id')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_MANAGE, 'organizationId')
  detail(@Param('organizationId') o: string, @Param('id') id: string) { return this.service.detail(o, id); }
  @Post('invoices')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_MANAGE, 'organizationId')
  create(@Param('organizationId') o: string, @Body() d: CreateInvoiceDto, @Request() r: Req) { return this.service.createInvoice(o, d, r.user); }
  @Post('invoices/:id/approve')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_APPROVE, 'organizationId')
  approve(@Param('organizationId') o: string, @Param('id') id: string, @Body() d: BillingTransitionDto, @Request() r: Req) { return this.service.transition(o, id, 'approve', d, r.user); }
  @Post('invoices/:id/issue')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_APPROVE, 'organizationId')
  async issue(@Param('organizationId') o: string, @Param('id') id: string, @Body() d: IssueInvoiceDto, @Request() r: Req) {
    const issued = await this.service.transition(o, id, 'issue', d, r.user);
    await this.delivery.deliver(id);
    return issued;
  }
  @Post('invoices/:id/past-due')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_MANAGE, 'organizationId')
  pastDue(@Param('organizationId') o: string, @Param('id') id: string, @Body() d: BillingTransitionDto, @Request() r: Req) { return this.service.transition(o, id, 'past-due', d, r.user); }
  @Post('invoices/:id/cancel')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_APPROVE, 'organizationId')
  cancel(@Param('organizationId') o: string, @Param('id') id: string, @Body() d: BillingTransitionDto, @Request() r: Req) { return this.service.transition(o, id, 'cancel', d, r.user); }
  @Post('invoices/:id/payments')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_PAYMENT_RECORD, 'organizationId')
  payment(@Param('organizationId') o: string, @Param('id') id: string, @Body() d: RecordPaymentDto, @Request() r: Req) { return this.service.recordPayment(o, id, d, r.user); }
  @Post('invoices/:id/credit-notes')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_MANAGE, 'organizationId')
  credit(@Param('organizationId') o: string, @Param('id') id: string, @Body() d: CreateCreditNoteDto, @Request() r: Req) { return this.service.createCreditNote(o, id, d, r.user); }
  @Post('invoices/:invoiceId/credit-notes/:id/approve')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_APPROVE, 'organizationId')
  approveCredit(@Param('organizationId') o: string, @Param('invoiceId') invoiceId: string, @Param('id') id: string, @Body() d: ApproveCreditNoteDto, @Request() r: Req) { return this.service.approveCreditNote(o, invoiceId, id, d, r.user); }
  @Post('invoices/:invoiceId/credit-notes/:id/issue')
  @RequirePlatformPermission(PlatformPermission.COMMERCIAL_BILLING_APPROVE, 'organizationId')
  issueCredit(@Param('organizationId') o: string, @Param('invoiceId') invoiceId: string, @Param('id') id: string, @Body() d: IssueCreditNoteDto, @Request() r: Req) { return this.service.issueCreditNote(o, invoiceId, id, d, r.user); }
}

/** Vue d'ensemble de la facturation (toutes les organisations). */
@Controller('admin/v1/billing')
@UseGuards(AuthGuard('jwt'), PlatformRolesGuard)
@SuperAdminOnly()
export class BillingOverviewController {
  constructor(private readonly subscriptions: SubscriptionBillingService) {}

  @Get()
  overview() { return this.subscriptions.overview(); }

  @Put('settings')
  settings(@Body() d: BillingSettingsDto, @Request() r: Req) { return this.subscriptions.updateSettings(d, r.user); }

  /** Prépare maintenant les brouillons des périodes commencées (idempotent). */
  @Post('run')
  run(@Request() r: Req) { return this.subscriptions.run(new Date(), r.user); }
}
