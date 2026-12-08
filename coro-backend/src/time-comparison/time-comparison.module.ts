import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import {
  ProjectActivePulseController,
  TimeComparisonController,
} from './time-comparison.controller';
import { TimeComparisonService } from './time-comparison.service';

/** Mesure du pilote : preuve du gain de temps (déc. 2026). */
@Module({
  imports: [PrismaModule],
  controllers: [TimeComparisonController, ProjectActivePulseController],
  providers: [TimeComparisonService],
})
export class TimeComparisonModule {}
