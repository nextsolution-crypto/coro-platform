import { Controller, Get, NotFoundException, Param, Query, Request, UseGuards } from '@nestjs/common';
import { ClientJwtGuard } from './client-jwt.guard';
import { ClientPortalService } from './client-portal.service';
import { PrismaService } from '../prisma/prisma.service';
import { PopulationWeatherService } from '../population/emergency-map/population-weather.service';
import { compareWithStudy, sector8, sector8LabelFR, type StudyComparison } from '../population/emergency-map/weather';

// Carte d'urgence Sentinelle Population : météo en direct au site
// (Environnement Canada) et comparaison avec l'hypothèse météo de l'étude.
// Lecture seule ; aucune donnée personnelle.

@Controller('client-portal/buildings/:buildingId/population/weather')
@UseGuards(ClientJwtGuard)
export class ClientPopulationMapController {
  constructor(
    private readonly portal: ClientPortalService,
    private readonly prisma: PrismaService,
    private readonly weather: PopulationWeatherService,
  ) {}

  @Get()
  async current(@Param('buildingId') buildingId: string, @Query('scenarioId') scenarioId: string | undefined, @Request() req: any) {
    await this.portal.assertBuildingAccess(buildingId, req.clientUser);
    const building = await this.prisma.building.findFirst({
      where: { id: buildingId, organizationId: req.clientUser.organizationId },
      select: { latitude: true, longitude: true },
    });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    if (building.latitude === null || building.longitude === null) {
      return { weather: null, error: 'Coordonnées du site manquantes : météo impossible', comparison: null, suggestedPropagation: null };
    }

    const { weather, error } = await this.weather.current(building.latitude, building.longitude);

    let comparison: StudyComparison | null = null;
    if (scenarioId) {
      const scenario = await this.prisma.rueEmergencyScenario.findFirst({
        where: { id: scenarioId, facilityProfile: { buildingId }, isActive: true },
        select: { windSpeedMetersPerSecond: true, atmosphericStabilityClass: true },
      });
      if (scenario) comparison = compareWithStudy(weather, scenario);
    }

    // Secteur de propagation proposé (8 directions du ciblage directionnel) :
    // la personne le confirme, CORO ne l'applique jamais seul.
    const code = weather ? sector8(weather.wind.towardDeg) : null;
    return {
      weather,
      error,
      comparison,
      suggestedPropagation: code ? { code, labelFR: sector8LabelFR(code) } : null,
    };
  }
}
