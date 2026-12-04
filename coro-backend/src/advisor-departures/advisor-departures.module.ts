import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProjectsModule } from '../projects/projects.module';
import { BookingsModule } from '../bookings/bookings.module';
import { AdvisorDeparturesController } from './advisor-departures.controller';
import { AdvisorDepartureService } from './advisor-departure.service';

@Module({
  imports: [PrismaModule, NotificationsModule, ProjectsModule, BookingsModule],
  controllers: [AdvisorDeparturesController],
  providers: [AdvisorDepartureService],
})
export class AdvisorDeparturesModule {}
