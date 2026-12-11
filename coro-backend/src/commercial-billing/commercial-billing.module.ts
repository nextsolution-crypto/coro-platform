import { Module } from '@nestjs/common';
import { AdminAuditModule } from '../admin-audit/admin-audit.module';
import { EmailService } from '../client-portal/email.service';
import { PrismaModule } from '../prisma/prisma.module';
import { BillingOverviewController, CommercialBillingController } from './commercial-billing.controller';
import { CommercialBillingService } from './commercial-billing.service';
import { InvoiceDeliveryService } from './invoice-delivery.service';
import { OrganizationBillingController } from './organization-billing.controller';
import { SubscriptionBillingService } from './subscription-billing.service';

@Module({
  imports: [PrismaModule, AdminAuditModule],
  controllers: [CommercialBillingController, BillingOverviewController, OrganizationBillingController],
  providers: [CommercialBillingService, InvoiceDeliveryService, SubscriptionBillingService, EmailService],
  exports: [CommercialBillingService, InvoiceDeliveryService],
})
export class CommercialBillingModule {}
