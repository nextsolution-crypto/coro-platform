import { Module } from '@nestjs/common';
import { DemoEnvironmentModule } from '../demo-environment/demo-environment.module';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { FieldVisitController } from './field-visit.controller';
import { FieldVisitService } from './field-visit.service';

@Module({
  imports: [PrismaModule, StorageModule, DemoEnvironmentModule],
  controllers: [FieldVisitController],
  providers: [FieldVisitService],
})
export class FieldVisitModule {}
