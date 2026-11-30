import { Module } from '@nestjs/common';
import { AdminAuditModule } from '../admin-audit/admin-audit.module';
import { PrismaModule } from '../prisma/prisma.module';
import { MeteringController } from './metering.controller';
import { MeteringService } from './metering.service';
import { MeteringScheduleService } from './metering-schedule.service';

@Module({
  imports: [PrismaModule, AdminAuditModule],
  controllers: [MeteringController],
  providers: [MeteringService, MeteringScheduleService],
  exports: [MeteringService],
})
export class MeteringModule {}
