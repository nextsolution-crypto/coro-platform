import { Module } from '@nestjs/common';
import { AdminAuditModule } from '../admin-audit/admin-audit.module';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { ClientPurgeController } from './client-purge.controller';
import { ClientPurgeService } from './client-purge.service';

/** Fin de pilote : purge d'une fiche client avec attestation (déc. 2026). */
@Module({
  imports: [PrismaModule, AdminAuditModule, StorageModule],
  controllers: [ClientPurgeController],
  providers: [ClientPurgeService],
  exports: [ClientPurgeService],
})
export class ClientPurgeModule {}
