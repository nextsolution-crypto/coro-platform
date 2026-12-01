import { Module } from '@nestjs/common';
import { AdminAuditModule } from '../admin-audit/admin-audit.module';
import { CommercialBillingModule } from '../commercial-billing/commercial-billing.module';
import { SmsBillingController } from './sms-billing.controller';
import { SmsBillingService } from './sms-billing.service';

/** Journal d'usage des SMS et refacturation mensuelle automatique. */
@Module({
  imports: [AdminAuditModule, CommercialBillingModule],
  controllers: [SmsBillingController],
  providers: [SmsBillingService],
})
export class SmsBillingModule {}
