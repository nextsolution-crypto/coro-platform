import { Module } from '@nestjs/common';
import { AdminAuditModule } from '../admin-audit/admin-audit.module';
import { PrismaModule } from '../prisma/prisma.module';
import {
  CapabilityCoverageController,
  CapabilityCoverageSummaryController,
  CapabilityEntitlementsController,
  ClientEntitlementsController,
  ContractEntitlementProvisioningController,
  SiteEntitlementsController,
} from './capability-entitlements.controller';
import { CapabilityEntitlementsService } from './capability-entitlements.service';
import { EntitlementResolver } from './entitlement-resolver.service';
import { EntitlementCommandService } from './entitlement-command.service';
import { CapabilityObservationModule } from '../control-center/capability-observation.module';
import { ClientFeatureEntitlementService } from './client-feature-entitlement.service';
import { FamilyEntitlementService } from './family-entitlement.service';
import { CapabilityCoverageService } from './capability-coverage.service';
import { EnforcementSettingService } from './enforcement-setting.service';
@Module({
  imports: [PrismaModule, AdminAuditModule, CapabilityObservationModule],
  controllers: [
    CapabilityCoverageController,
    CapabilityCoverageSummaryController,
    CapabilityEntitlementsController,
    ClientEntitlementsController,
    SiteEntitlementsController,
    ContractEntitlementProvisioningController,
  ],
  providers: [
    CapabilityEntitlementsService,
    EntitlementResolver,
    EntitlementCommandService,
    ClientFeatureEntitlementService,
    FamilyEntitlementService,
    CapabilityCoverageService,
    EnforcementSettingService,
  ],
  exports: [
    CapabilityEntitlementsService,
    EntitlementResolver,
    EntitlementCommandService,
    ClientFeatureEntitlementService,
    FamilyEntitlementService,
  ],
})
export class CapabilityEntitlementsModule {}
