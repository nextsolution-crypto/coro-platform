import { Module } from '@nestjs/common';
import { DemoEnvironmentModule } from './demo-environment/demo-environment.module';
import { StorageModule } from './storage/storage.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ClientsModule } from './clients/clients.module';
import { BuildingsModule } from './buildings/buildings.module';
import { ProjectsModule } from './projects/projects.module';
import { LibraryModule } from './library/library.module';
import { ConfiguratorModule } from './configurator/configurator.module';
import { GeneratorModule } from './generator/generator.module';
import { Module2Module } from './module2/module2.module';
import { Module3Module } from './module3/module3.module';
import { Module4Module } from './module4/module4.module';
import { BuildingPlansModule } from './building-plans/building-plans.module';
import { Module7Module } from './module7/module7.module';
import { Module8Module } from './module8/module8.module';
import { ExportModule } from './export/export.module';
import { LanguageCheckModule } from './language-check/language-check.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { ChangelogModule } from './changelog/changelog.module';
import { PrivacyIncidentsModule } from './privacy-incidents/privacy-incidents.module';
import { DisplayContentModule } from './display-content/display-content.module';
import { DisplayTechnicianModule } from './display-technician/display-technician.module';
import { FieldVisitModule } from './field-visit/field-visit.module';
import { ExerciseReportClientModule } from './exercise-report-client/exercise-report-client.module';
import { PreparednessModule } from './preparedness/preparedness.module';
import { AnnualReviewsModule } from './annual-reviews/annual-reviews.module';
import { ProceduresModule } from './procedures/procedures.module';
import { SupportModule } from './support/support.module';
import { VersionsModule } from './versions/versions.module';
import { TemplatesModule } from './templates/templates.module';
import { AuditModule } from './audit/audit.module';
import { ActivitiesModule } from './activities/activities.module';
import { MandateModule } from './mandate/mandate.module';
import { TaskTemplatesModule } from './task-templates/task-templates.module';
import { TaskListsModule } from './task-lists/task-lists.module';
import { TimelogModule } from './timelog/timelog.module';
import { GuideModule } from './guide/guide.module';
import { DangerousSubstancesModule } from './dangerous-substances/dangerous-substances.module';
import { CustomProceduresModule } from './custom-procedures/custom-procedures.module';
import { BlogModule } from './blog/blog.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ApprovalModule } from './approval/approval.module';
import { ClientPortalModule } from './client-portal/client-portal.module';
import { ChatModule } from './chat/chat.module';
import { ScheduleModule } from '@nestjs/schedule';
import { RemindersModule } from './reminders/reminders.module';
import { AdvisorDeparturesModule } from './advisor-departures/advisor-departures.module';
import { BookingsModule } from './bookings/bookings.module';
import { ProjectFilesModule } from './project-files/project-files.module';
import { PcaConfiguratorModule } from './pca/pca-configurator/pca-configurator.module';
import { OccupancyModule } from './occupancy/occupancy.module';
import { ReferralsModule } from './referrals/referrals.module';
import { PopulationModule } from './population/population.module';
import { OperationalReviewsModule } from './operational-reviews/operational-reviews.module';
import { ExerciseReportsModule } from './exercise-reports/exercise-reports.module';
import { TrainingQuestionnairesModule } from './training-questionnaires/training-questionnaires.module';
import { WorkSchedulesModule } from './work-schedules/work-schedules.module';
import { PlanningModule } from './planning/planning.module';
import { ActivityTypesModule } from './activity-types/activity-types.module';
import { ClientPurgeModule } from './client-purge/client-purge.module';
import { TimeComparisonModule } from './time-comparison/time-comparison.module';
import { SsoModule } from './sso/sso.module';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { AdminAuditModule } from './admin-audit/admin-audit.module';
import { PlatformAuthorizationModule } from './auth/platform-authorization.module';
import { RueReferenceModule } from './population/rue-reference/rue-reference.module';
import { Organization360Module } from './organization-360/organization-360.module';
import { CommercialCatalogModule } from './commercial-catalog/commercial-catalog.module';
import { OrganizationContractsModule } from './organization-contracts/organization-contracts.module';
import { CapabilityEntitlementsModule } from './capability-entitlements/capability-entitlements.module';
import { CommercialProposalsModule } from './commercial-proposals/commercial-proposals.module';
import { ControlCenterModule } from './control-center/control-center.module';
import { MeteringModule } from './metering/metering.module';
import { SmsBillingModule } from './sms-billing/sms-billing.module';
import { OperationalObservationModule } from './operational-observation/operational-observation.module';
import { CommercialSimulatorModule } from './commercial-simulator/commercial-simulator.module';
import { CommercialConfigurationModule } from './commercial-configuration/commercial-configuration.module';
import { CommercialContentModule } from './commercial-content/commercial-content.module';
import { CommercialLegalIssuerModule } from './commercial-legal-issuer/commercial-legal-issuer.module';
import { CommercialClauseModule } from './commercial-clauses/commercial-clause.module';
import { ProposalDocumentCompositionModule } from './proposal-document-composition/proposal-document-composition.module';
import { CustomerNetworkModule } from './customer-network/customer-network.module';
import { QrCodesModule } from './qr-codes/qr-codes.module';
import { CommercialSubscriptionsModule } from './commercial-subscriptions/commercial-subscriptions.module';
import { CommercialBillingModule } from './commercial-billing/commercial-billing.module';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { PartnerMandatesModule } from './partner-mandates/partner-mandates.module';
import { UserManualModule } from './user-manual/user-manual.module';
import { PublicKnowledgeModule } from './public-knowledge/public-knowledge.module';
import { PilotScenariosModule } from './pilot-scenarios/pilot-scenarios.module';
import { SpatialModule } from './spatial/spatial.module';
import { DisplayPlansModule } from './display-plans/display-plans.module';
import { DisplayDeviceModule } from './display-device/display-device.module';
import { DisplayWebModule } from './display-web/display-web.module';
import { DisplayOrchestrationModule } from './display-orchestration/display-orchestration.module';
import { IncidentReportsModule } from './incident-reports/incident-reports.module';
import { OperationalLogModule } from './operational-log/operational-log.module';
import { OperationalShiftsModule } from './operational-shifts/operational-shifts.module';
import { OperationalDirectivesModule } from './operational-directives/operational-directives.module';

import { PdfSealModule } from './pdf-seal/pdf-seal.module';
import { PlatformMonitorModule } from './platform-monitor/platform-monitor.module';

@Module({
  imports: [
    PlatformMonitorModule,
    PdfSealModule,
    DemoEnvironmentModule,
    PrismaModule,
    AdminAuditModule,
    PlatformAuthorizationModule,
    RueReferenceModule,
    Organization360Module,
    CommercialCatalogModule,
    OrganizationContractsModule,
    CapabilityEntitlementsModule,
    CommercialProposalsModule,
    ControlCenterModule,
    MeteringModule,
    SmsBillingModule,
    OperationalObservationModule,
    CommercialSimulatorModule,
    CommercialConfigurationModule,
    CommercialContentModule,
    CommercialLegalIssuerModule,
    CommercialClauseModule,
    ProposalDocumentCompositionModule,
    CustomerNetworkModule,
    QrCodesModule,
    CommercialSubscriptionsModule,
    CommercialBillingModule,
    KnowledgeModule,
    PartnerMandatesModule,
    UserManualModule,
    PublicKnowledgeModule,
    PilotScenariosModule,
    SpatialModule,
    DisplayPlansModule,
    DisplayDeviceModule,
    DisplayWebModule,
    DisplayOrchestrationModule,
    AuthModule,
    UsersModule,
    ClientsModule,
    BuildingsModule,
    ProjectsModule,
    LibraryModule,
    ConfiguratorModule,
    GeneratorModule,
    Module2Module,
    Module3Module,
    Module4Module,
    BuildingPlansModule,
    Module7Module,
    Module8Module,
    ExportModule,
    LanguageCheckModule,
    OrganizationsModule,
    ChangelogModule,
    PrivacyIncidentsModule,
    DisplayContentModule,
    DisplayTechnicianModule,
    FieldVisitModule,
    ExerciseReportClientModule,
    PreparednessModule,
    AnnualReviewsModule,
    ProceduresModule,
    SupportModule,
    VersionsModule,
    TemplatesModule,
    AuditModule,
    ActivitiesModule,
    MandateModule,
    TaskTemplatesModule,
    TaskListsModule,
    TimelogModule,
    GuideModule,
    DangerousSubstancesModule,
    CustomProceduresModule,
    BlogModule,
    NotificationsModule,
    ApprovalModule,
    ClientPortalModule,
    StorageModule,
    ClientPurgeModule,
    TimeComparisonModule,
    SsoModule,
    ThrottlerModule.forRoot([
      {
        name: 'short',
        ttl: 60000, // 1 minute
        limit: 120, // max 120 requêtes par minute par IP
      },
      {
        name: 'long',
        ttl: 3600000, // 1 heure
        limit: 2000, // max 2000 requêtes par heure par IP
      },
      {
        name: 'reset',
        ttl: 900000,
        limit: 100000,
      },
    ]),
    ChatModule,
    ScheduleModule.forRoot(),
    RemindersModule,
    AdvisorDeparturesModule,
    BookingsModule,
    WorkSchedulesModule,
    PlanningModule,
    ActivityTypesModule,
    ProjectFilesModule,
    PcaConfiguratorModule,
    OccupancyModule,
    ReferralsModule,
    PopulationModule,
    OperationalReviewsModule,
    ExerciseReportsModule,
    TrainingQuestionnairesModule,
    IncidentReportsModule,
    OperationalLogModule,
    OperationalShiftsModule,
    OperationalDirectivesModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
