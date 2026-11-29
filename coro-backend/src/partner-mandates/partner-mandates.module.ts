import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { requireJwtSecret } from '../auth/auth-security.config';
import { ClientJwtGuard } from '../client-portal/client-jwt.guard';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { PartnerMandatePublicationService } from './partner-mandate-publication.service';
import { PartnerMandatesClientController, PartnerMandatesController } from './partner-mandates.controller';
import { PartnerMandatesService } from './partner-mandates.service';

@Module({
  imports: [PrismaModule, StorageModule, JwtModule.register({ secret: requireJwtSecret() })],
  controllers: [PartnerMandatesController, PartnerMandatesClientController],
  providers: [PartnerMandatesService, PartnerMandatePublicationService, ClientJwtGuard],
})
export class PartnerMandatesModule {}
