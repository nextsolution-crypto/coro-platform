import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PrivacyIncidentsController } from './privacy-incidents.controller';
import { PrivacyIncidentsService } from './privacy-incidents.service';

@Module({
  imports: [PrismaModule],
  controllers: [PrivacyIncidentsController],
  providers: [PrivacyIncidentsService],
})
export class PrivacyIncidentsModule {}
