import { Module } from '@nestjs/common';
import { DemoEnvironmentModule } from '../../demo-environment/demo-environment.module';
import { KnowledgeConfig } from '../../knowledge/knowledge.config';
import { KnowledgeExtractorService } from '../../knowledge/knowledge-extractor.service';
import { PrismaModule } from '../../prisma/prisma.module';
import { ProjectFilesModule } from '../../project-files/project-files.module';
import { StorageModule } from '../../storage/storage.module';
import { RueConfigurationService } from '../rue-configuration/rue-configuration.service';
import { PopulationSetupService } from '../rue-configuration/population-setup.service';
import { RueImportService } from './rue-import.service';

// Configurateur RUE et import de documents par CORO AI (Sentinelle Population).
@Module({
  imports: [PrismaModule, StorageModule, DemoEnvironmentModule, ProjectFilesModule],
  providers: [KnowledgeConfig, KnowledgeExtractorService, RueConfigurationService, RueImportService, PopulationSetupService],
  exports: [RueConfigurationService, RueImportService, PopulationSetupService],
})
export class RueImportModule {}
