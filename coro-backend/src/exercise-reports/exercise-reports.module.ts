import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ExerciseReportsController } from './exercise-reports.controller';
import { ExerciseReportsService } from './exercise-reports.service';
import { ExerciseReportGovernanceService } from './exercise-report-governance.service';
import { StorageModule } from '../storage/storage.module';
import { ExerciseReportAccessService } from './exercise-report-access.service';
import { ExerciseVoiceNotesService } from './exercise-voice-notes.service';
import { DemoEnvironmentModule } from '../demo-environment/demo-environment.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { KnowledgeConfig } from '../knowledge/knowledge.config';
import { KnowledgeExtractorService } from '../knowledge/knowledge-extractor.service';

@Module({
  imports: [PrismaModule, StorageModule, DemoEnvironmentModule, NotificationsModule],
  controllers: [ExerciseReportsController],
  providers: [
    ExerciseReportsService,
    ExerciseReportGovernanceService,
    ExerciseReportAccessService,
    ExerciseVoiceNotesService,
    KnowledgeConfig,
    KnowledgeExtractorService,
  ],
  exports: [ExerciseReportsService, ExerciseReportAccessService],
})
export class ExerciseReportsModule {}
