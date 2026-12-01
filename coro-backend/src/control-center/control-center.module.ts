import { Module } from '@nestjs/common';
import { CapabilityEntitlementsModule } from '../capability-entitlements/capability-entitlements.module';
import { PrismaModule } from '../prisma/prisma.module';
import { CapabilityObservationModule } from './capability-observation.module';
import { CommercialReconciliationService } from './commercial-reconciliation.service';
import { ControlCenterController } from './control-center.controller';
import {
  CommercialSalesController,
  ControlCenterCockpitController,
} from './control-center-cockpit.controller';
import { CommercialSalesService } from './commercial-sales.service';
import { ControlCenterService } from './control-center.service';
import { ControlCenterCockpitService } from './control-center-cockpit.service';
import { ControlCenterWatchService } from './control-center-watch.service';
import { PlatformProbesService } from './platform-probes.service';
import { OperationalObservationModule } from '../operational-observation/operational-observation.module';

@Module({
  imports: [
    PrismaModule,
    CapabilityEntitlementsModule,
    CapabilityObservationModule,
    OperationalObservationModule,
  ],
  controllers: [
    ControlCenterController,
    ControlCenterCockpitController,
    CommercialSalesController,
  ],
  providers: [
    ControlCenterService,
    CommercialReconciliationService,
    ControlCenterCockpitService,
    ControlCenterWatchService,
    PlatformProbesService,
    CommercialSalesService,
  ],
  exports: [CapabilityObservationModule, CommercialReconciliationService],
})
export class ControlCenterModule {}
