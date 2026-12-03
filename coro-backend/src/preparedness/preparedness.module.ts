import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { requireJwtSecret } from '../auth/auth-security.config';
import { ClientJwtGuard } from '../client-portal/client-jwt.guard';
import { ClientPortalModule } from '../client-portal/client-portal.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PreparednessController, PreparednessPortalController } from './preparedness.controller';
import { PreparednessService } from './preparedness.service';

@Module({
  imports: [
    PrismaModule,
    ClientPortalModule,
    JwtModule.register({ secret: requireJwtSecret() }),
  ],
  controllers: [PreparednessController, PreparednessPortalController],
  providers: [ClientJwtGuard, PreparednessService],
  exports: [PreparednessService],
})
export class PreparednessModule {}
