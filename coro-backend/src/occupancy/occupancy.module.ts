import { Module } from '@nestjs/common';
import { OccupancyService } from './occupancy.service';
import { OccupancyController } from './occupancy.controller';
import { OccupancyEmployeesService } from './occupancy-employees.service';
import { OccupancyEmployeesController } from './occupancy-employees.controller';
import { IncidentService } from './incident.service';
import { IncidentController } from './incident.controller';
import { PrismaService } from '../prisma/prisma.service';
import { PopulationModule } from '../population/population.module';
import { IncidentNotificationDispatcherService } from './incident-notification-dispatcher.service';
import { PresenceFlowService } from './presence-flow.service';
import { SentinellePinMigrationService } from './sentinelle-pin-migration.service';
import { KioskOfflineWatchService } from './kiosk-offline-watch.service';
import { AlarmBridgeWatchService } from './alarm-bridge-watch.service';
import { KioskHealthService } from './kiosk-health.service';
import { AssemblyPointService } from './assembly-point.service';
import { EmailService } from '../client-portal/email.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { OpsEngineService } from '../ops/ops-engine.service';

@Module({
  imports: [PopulationModule, NotificationsModule],
  controllers: [
    OccupancyController,
    OccupancyEmployeesController,
    IncidentController,
  ],
  providers: [
    OccupancyService,
    OccupancyEmployeesService,
    PresenceFlowService,
    SentinellePinMigrationService,
    KioskOfflineWatchService,
    AlarmBridgeWatchService,
    KioskHealthService,
    AssemblyPointService,
    EmailService,
    IncidentService,
    IncidentNotificationDispatcherService,
    OpsEngineService,
    PrismaService,
  ],
  exports: [
    OccupancyService,
    OccupancyEmployeesService,
    PresenceFlowService,
    KioskHealthService,
    AssemblyPointService,
    IncidentService,
    IncidentNotificationDispatcherService,
    OpsEngineService,
  ],
})
export class OccupancyModule {}
