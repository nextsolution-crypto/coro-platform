import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { requireJwtSecret } from '../auth/auth-security.config';
import { ClientJwtGuard } from '../client-portal/client-jwt.guard';
import { ClientPortalModule } from '../client-portal/client-portal.module';
import { DemoEnvironmentModule } from '../demo-environment/demo-environment.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PreparednessModule } from '../preparedness/preparedness.module';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { AnnualReviewsController, AnnualReviewsPortalController } from './annual-reviews.controller';
import { AnnualReviewsService } from './annual-reviews.service';

@Module({
  imports: [
    PrismaModule,
    StorageModule,
    NotificationsModule,
    ClientPortalModule,
    DemoEnvironmentModule,
    PreparednessModule,
    JwtModule.register({ secret: requireJwtSecret() }),
  ],
  controllers: [AnnualReviewsController, AnnualReviewsPortalController],
  providers: [ClientJwtGuard, AnnualReviewsService],
})
export class AnnualReviewsModule {}
