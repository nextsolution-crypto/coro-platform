import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import {
  DisplayContentAdminController,
  DisplayContentAdvisorController,
} from './display-content.controller';
import { DisplayContentService } from './display-content.service';

@Module({
  imports: [PrismaModule, StorageModule],
  controllers: [DisplayContentAdminController, DisplayContentAdvisorController],
  providers: [DisplayContentService],
  exports: [DisplayContentService],
})
export class DisplayContentModule {}
