import { Module } from '@nestjs/common';
import { ConfiguratorModule } from '../configurator/configurator.module';
import { DemoEnvironmentModule } from '../demo-environment/demo-environment.module';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { FieldVisitNotesController } from './field-visit-notes.controller';
import { FieldVisitNotesService } from './field-visit-notes.service';
import { FieldVisitController } from './field-visit.controller';
import { FieldVisitService } from './field-visit.service';

@Module({
  imports: [PrismaModule, StorageModule, DemoEnvironmentModule, ConfiguratorModule],
  controllers: [FieldVisitController, FieldVisitNotesController],
  providers: [FieldVisitService, FieldVisitNotesService],
})
export class FieldVisitModule {}
