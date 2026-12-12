import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { requireJwtSecret } from '../auth/auth-security.config';
import { ClientJwtGuard } from '../client-portal/client-jwt.guard';
import { ClientPortalModule } from '../client-portal/client-portal.module';
import { OccupancyModule } from '../occupancy/occupancy.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ClientOpsProtocolsController, ClientOpsRunsController, OpsProtocolsController, OpsRunsController } from './ops-protocols.controller';
import { OpsProtocolsService } from './ops-protocols.service';
import { OpsTriggersService } from './ops-triggers.service';

/** CORO Ops — protocoles exécutables (chantier 1). */
@Module({
  imports: [
    PrismaModule,
    OccupancyModule,
    ClientPortalModule,
    JwtModule.register({ secret: requireJwtSecret(), signOptions: { expiresIn: '7d' } }),
  ],
  controllers: [OpsProtocolsController, OpsRunsController, ClientOpsProtocolsController, ClientOpsRunsController],
  providers: [OpsProtocolsService, OpsTriggersService, ClientJwtGuard],
  exports: [OpsProtocolsService],
})
export class OpsModule {}
