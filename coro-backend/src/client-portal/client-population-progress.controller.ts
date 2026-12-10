import { Controller, Get, Param, Request, UseGuards } from '@nestjs/common';
import { ClientJwtGuard } from './client-jwt.guard';
import { ClientPortalService } from './client-portal.service';
import { PopulationDeliveryProgressService } from '../population/population-delivery-progress.service';

// Suivi en direct d'un envoi à la population (comptes agrégés seulement).
@Controller(
  'client-portal/buildings/:buildingId/population/alerts/:alertId/progress',
)
@UseGuards(ClientJwtGuard)
export class ClientPopulationProgressController {
  constructor(
    private readonly portal: ClientPortalService,
    private readonly progress: PopulationDeliveryProgressService,
  ) {}

  @Get()
  async get(
    @Param('buildingId') buildingId: string,
    @Param('alertId') alertId: string,
    @Request() req: any,
  ) {
    await this.portal.assertBuildingAccess(buildingId, req.clientUser);
    return this.progress.progress(
      buildingId,
      req.clientUser.organizationId,
      alertId,
    );
  }
}
