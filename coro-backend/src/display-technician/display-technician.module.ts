import { Module } from '@nestjs/common';
import { DisplayPlansModule } from '../display-plans/display-plans.module';
import { DisplayWebModule } from '../display-web/display-web.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SpatialModule } from '../spatial/spatial.module';
import { StorageModule } from '../storage/storage.module';
import { DisplayTechnicianController } from './display-technician.controller';
import { DisplayTechnicianService } from './display-technician.service';

@Module({
  imports: [
    PrismaModule,
    StorageModule,
    SpatialModule,
    DisplayPlansModule,
    DisplayWebModule,
  ],
  controllers: [DisplayTechnicianController],
  providers: [DisplayTechnicianService],
  exports: [DisplayTechnicianService],
})
export class DisplayTechnicianModule {}
