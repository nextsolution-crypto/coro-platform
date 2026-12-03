import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { requireJwtSecret } from '../auth/auth-security.config';
import { ClientJwtGuard } from '../client-portal/client-jwt.guard';
import { ClientPortalModule } from '../client-portal/client-portal.module';
import { ExerciseReportsModule } from '../exercise-reports/exercise-reports.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import {
  ExerciseReportClientPortalController,
  ExerciseReportClientStatusController,
} from './exercise-report-client.controller';
import { ExerciseReportClientService } from './exercise-report-client.service';

@Module({
  imports: [
    PrismaModule,
    StorageModule,
    NotificationsModule,
    ClientPortalModule,
    ExerciseReportsModule,
    JwtModule.register({ secret: requireJwtSecret() }),
  ],
  controllers: [ExerciseReportClientPortalController, ExerciseReportClientStatusController],
  providers: [ClientJwtGuard, ExerciseReportClientService],
})
export class ExerciseReportClientModule {}
