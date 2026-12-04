import { Body, Controller, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { AdvisorDepartureService } from './advisor-departure.service';

/** Plan de départ d'un conseiller — administrateurs seulement (vérifié dans le service). */
@Controller('advisor-departures')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class AdvisorDeparturesController {
  constructor(private readonly departures: AdvisorDepartureService) {}

  @Get()
  listPlanned(@Request() req: any) {
    return this.departures.listPlanned(req.user);
  }

  @Get('users/:userId')
  inventory(@Param('userId') userId: string, @Request() req: any) {
    return this.departures.inventory(userId, req.user);
  }

  @Post('users/:userId/plan')
  plan(
    @Param('userId') userId: string,
    @Body() body: { lastDay?: string; defaultReplacementUserId?: string | null; reason?: string },
    @Request() req: any,
  ) {
    return this.departures.plan(userId, body ?? {}, req.user);
  }

  @Post('users/:userId/cancel')
  cancel(@Param('userId') userId: string, @Request() req: any) {
    return this.departures.cancel(userId, req.user);
  }

  @Post('users/:userId/reassign')
  reassign(
    @Param('userId') userId: string,
    @Body() body: { section?: string; items?: Array<{ id?: string; toUserId?: string }> },
    @Request() req: any,
  ) {
    return this.departures.reassign(userId, body ?? {}, req.user);
  }
}
