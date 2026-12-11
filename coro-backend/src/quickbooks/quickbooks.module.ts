import { Module } from '@nestjs/common';
import { AdminAuditModule } from '../admin-audit/admin-audit.module';
import { PrismaModule } from '../prisma/prisma.module';
import { QuickBooksCallbackController, QuickBooksController } from './quickbooks.controller';
import { QuickBooksService } from './quickbooks.service';

@Module({
  imports: [PrismaModule, AdminAuditModule],
  controllers: [QuickBooksCallbackController, QuickBooksController],
  providers: [QuickBooksService],
})
export class QuickBooksModule {}
