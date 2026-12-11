import { Controller, ForbiddenException, Get, Param, Request, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { InvoiceDeliveryService } from './invoice-delivery.service';

type Req = { user: { userId: string; organizationId: string; role: string } };

/**
 * Factures de CORO déposées dans l'espace de l'organisation : réservées à
 * ses administrateurs, seulement les factures émises, jamais celles d'une
 * autre organisation.
 */
@Controller('organizations/me/invoices')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class OrganizationBillingController {
  constructor(private readonly delivery: InvoiceDeliveryService) {}

  @Get()
  list(@Request() req: Req) {
    this.assertAdmin(req);
    return this.delivery.organizationInvoices(req.user.organizationId);
  }

  @Get(':id/pdf')
  async pdf(@Param('id') id: string, @Request() req: Req, @Res() res: Response) {
    this.assertAdmin(req);
    const { filename, buffer } = await this.delivery.pdf(req.user.organizationId, id, true);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'no-store' });
    res.send(buffer);
  }

  private assertAdmin(req: Req) {
    if (!['ADMIN', 'SUPER_ADMIN'].includes(req.user.role)) throw new ForbiddenException('Accès réservé aux administrateurs.');
  }
}
