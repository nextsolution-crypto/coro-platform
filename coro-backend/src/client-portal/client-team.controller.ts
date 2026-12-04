import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Request,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ClientJwtGuard } from './client-jwt.guard';
import { ClientTeamService } from './client-team.service';
import type { SecurityAccountInput } from './client-team.service';

/** Équipe de sécurité gérée par le client (comptes de gestion seulement). */
@Controller('client-portal/team')
@UseGuards(ClientJwtGuard)
export class ClientTeamController {
  constructor(private readonly team: ClientTeamService) {}

  @Get()
  list(@Request() req: any) {
    return this.team.list(req.clientUser);
  }

  @Post('security-accounts')
  @Throttle({ short: { ttl: 60000, limit: 10 } })
  create(@Body() body: SecurityAccountInput, @Request() req: any) {
    return this.team.createSecurityAccount(req.clientUser, body ?? {});
  }

  @Put('security-accounts/:memberId')
  update(
    @Param('memberId') memberId: string,
    @Body() body: SecurityAccountInput,
    @Request() req: any,
  ) {
    return this.team.updateSecurityAccount(req.clientUser, memberId, body ?? {});
  }
}
