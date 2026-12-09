import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { RueReferenceController } from './rue-reference.controller';
import { RueReferenceService } from './rue-reference.service';

// Liste officielle de l'annexe 1 du RUE (réservée au fondateur).
@Module({
  imports: [PrismaModule],
  controllers: [RueReferenceController],
  providers: [RueReferenceService],
  exports: [RueReferenceService],
})
export class RueReferenceModule {}
