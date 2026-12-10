import { BadRequestException, Body, Controller, Param, Post, Request, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PopulationPermission } from '@prisma/client';
import { ClientJwtGuard } from './client-jwt.guard';
import { ClientPortalService } from './client-portal.service';
import { PopulationRapidSendService } from '../population/population-rapid-send.service';

// Envoi rapide Sentinelle Population : une confirmation, les quatre étapes
// enchaînées côté serveur. La personne qui envoie doit détenir les trois
// permissions du parcours détaillé (préparer, approuver, envoyer).

@Controller('client-portal/buildings/:buildingId/population/rapid-send')
@UseGuards(ClientJwtGuard)
export class ClientPopulationRapidSendController {
  constructor(
    private readonly portal: ClientPortalService,
    private readonly rapid: PopulationRapidSendService,
  ) {}

  @Post()
  @Throttle({ short: { ttl: 60_000, limit: 10 } })
  async send(@Param('buildingId') buildingId: string, @Body() body: any, @Request() req: any) {
    const kind = body?.kind;
    if (kind !== 'ALERT' && kind !== 'ALL_CLEAR') throw new BadRequestException('Type d’envoi invalide');
    if (typeof body?.scenarioId !== 'string' || !body.scenarioId) throw new BadRequestException('Scénario requis');
    const clientIntentId =
      typeof body?.clientIntentId === 'string' && /^[0-9a-f-]{36}$/i.test(body.clientIntentId) ? body.clientIntentId : undefined;

    await this.portal.assertBuildingAccess(buildingId, req.clientUser);
    for (const permission of [
      PopulationPermission.POPULATION_PREPARE,
      PopulationPermission.POPULATION_APPROVE,
      PopulationPermission.POPULATION_SEND,
    ]) {
      await this.portal.assertPopulationPermission(req.clientUser, permission);
    }
    if (!req.clientUser?.sub) throw new BadRequestException('Identité de l’utilisateur requise');

    return this.rapid.send(
      buildingId,
      req.clientUser.organizationId,
      { scenarioId: body.scenarioId, kind, clientIntentId },
      { type: 'CLIENT_USER', id: req.clientUser.sub },
    );
  }
}
