import { Module } from '@nestjs/common';
import { AdminAuditModule } from '../admin-audit/admin-audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { SsoAdminController, SsoLoginController } from './sso.controller';
import { SsoService } from './sso.service';

/** Connexion unique OIDC par organisation (Okta, Entra ID, Google…). */
@Module({
  imports: [PrismaModule, AdminAuditModule, AuthModule],
  controllers: [SsoLoginController, SsoAdminController],
  providers: [SsoService],
})
export class SsoModule {}
