import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { ClientPortalModule } from '../client-portal/client-portal.module';
import { ApprovalModule } from '../approval/approval.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProjectOwnershipService } from './project-ownership.service';

@Module({
  imports: [ClientPortalModule, ApprovalModule, NotificationsModule],
  controllers: [ProjectsController],
  providers: [ProjectsService, ProjectOwnershipService],
  exports: [ProjectsService, ProjectOwnershipService],
})
export class ProjectsModule {}
