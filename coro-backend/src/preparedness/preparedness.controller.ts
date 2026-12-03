import { Body, Controller, Get, Param, Put, Query, Request, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { OrganizationStatusGuard } from '../auth/organization-status.guard';
import { ClientJwtGuard } from '../client-portal/client-jwt.guard';
import { AdviserActor } from '../auth/project-access';
import { PreparednessService } from './preparedness.service';

function yearOf(value?: string): number | undefined {
  const n = Number(value);
  return value && Number.isInteger(n) ? n : undefined;
}

/** Application : avancement d'un client (lecture) et appréciation annuelle (écriture). */
@Controller('preparedness')
@UseGuards(AuthGuard('jwt'), OrganizationStatusGuard)
export class PreparednessController {
  constructor(private readonly service: PreparednessService) {}

  @Get('clients/:clientId')
  client(
    @Param('clientId') clientId: string,
    @Query('year') year: string | undefined,
    @Request() req: { user: AdviserActor },
  ) {
    return this.service.forAdviser(req.user, clientId, yearOf(year));
  }

  @Get('buildings/:buildingId')
  building(@Param('buildingId') buildingId: string, @Request() req: { user: AdviserActor }) {
    return this.service.buildingForAdviser(req.user, buildingId);
  }

  @Put('buildings/:buildingId/assessment')
  assessment(
    @Param('buildingId') buildingId: string,
    @Body() body: { year?: number; rating?: number | null; comment?: string | null },
    @Request() req: { user: AdviserActor },
  ) {
    return this.service.saveAssessment(req.user, buildingId, body);
  }
}

/** Portail client (lecture seule) : corporatif = tout le parc ; gestionnaire = ses bâtiments. */
@Controller('client-portal/preparedness')
@UseGuards(ClientJwtGuard)
export class PreparednessPortalController {
  constructor(private readonly service: PreparednessService) {}

  @Get()
  overview(@Query('year') year: string | undefined, @Request() req: any) {
    return this.service.forPortal(req.clientUser, yearOf(year));
  }

  @Get('buildings/:buildingId')
  building(@Param('buildingId') buildingId: string, @Request() req: any) {
    return this.service.buildingForPortal(req.clientUser, buildingId);
  }
}
