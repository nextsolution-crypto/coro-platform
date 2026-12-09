import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { PopulationPermission } from '@prisma/client';
import { ClientJwtGuard } from './client-jwt.guard';
import { ClientPortalService } from './client-portal.service';
import {
  RUE_ENTITY_KINDS,
  RueConfigurationService,
  RueEntityKind,
} from '../population/rue-configuration/rue-configuration.service';

// Configurateur RUE autonome du portail client (Sentinelle Population).
// Chemin sous « buildings/:id/population » : soumis au droit contractuel
// Sentinelle Population comme le reste du module.
// Lecture : accès au bâtiment. Écriture et validation : permission
// « Préparer » de Population.

@Controller('client-portal/buildings/:buildingId/population/rue')
@UseGuards(ClientJwtGuard)
export class ClientRueConfigurationController {
  constructor(
    private readonly portal: ClientPortalService,
    private readonly rue: RueConfigurationService,
  ) {}

  private async canRead(buildingId: string, req: any) {
    await this.portal.assertBuildingAccess(buildingId, req.clientUser);
    return req.clientUser.organizationId as string;
  }

  private async canPrepare(buildingId: string, req: any) {
    const organizationId = await this.canRead(buildingId, req);
    await this.portal.assertPopulationPermission(req.clientUser, PopulationPermission.POPULATION_PREPARE);
    return { organizationId, actor: { type: 'CLIENT_USER' as const, id: req.clientUser.sub as string } };
  }

  @Get()
  async site(@Param('buildingId') buildingId: string, @Request() req: any) {
    return this.rue.getSite(buildingId, await this.canRead(buildingId, req));
  }

  @Get('regulated-substances')
  async search(@Param('buildingId') buildingId: string, @Query('q') q: string, @Request() req: any) {
    await this.canRead(buildingId, req);
    return this.rue.searchRegulatedSubstances(q);
  }

  @Put('profile')
  async profile(@Param('buildingId') b: string, @Body() body: any, @Request() req: any) {
    const { organizationId, actor } = await this.canPrepare(b, req);
    return this.rue.saveProfile(b, organizationId, body, actor);
  }

  // Substances et réservoirs
  @Post('substances')
  async addSubstance(@Param('buildingId') b: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.addSubstance(b, organizationId, body);
  }

  @Patch('substances/:id')
  async updateSubstance(@Param('buildingId') b: string, @Param('id') id: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.updateSubstance(b, organizationId, id, body);
  }

  @Post('substances/:id/containers')
  async addContainer(@Param('buildingId') b: string, @Param('id') id: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.addContainer(b, organizationId, id, body);
  }

  @Patch('containers/:id')
  async updateContainer(@Param('buildingId') b: string, @Param('id') id: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.updateContainer(b, organizationId, id, body);
  }

  // Scénarios, zones et mesures
  @Post('scenarios')
  async addScenario(@Param('buildingId') b: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.addScenario(b, organizationId, body);
  }

  @Patch('scenarios/:id')
  async updateScenario(@Param('buildingId') b: string, @Param('id') id: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.updateScenario(b, organizationId, id, body);
  }

  @Post('scenarios/:id/zones')
  async addZone(@Param('buildingId') b: string, @Param('id') id: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.addZone(b, organizationId, id, body);
  }

  @Patch('zones/:id')
  async updateZone(@Param('buildingId') b: string, @Param('id') id: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.updateZone(b, organizationId, id, body);
  }

  @Post('scenarios/:id/measures')
  async addMeasure(@Param('buildingId') b: string, @Param('id') id: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.addMeasure(b, organizationId, id, body);
  }

  @Patch('measures/:id')
  async updateMeasure(@Param('buildingId') b: string, @Param('id') id: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.updateMeasure(b, organizationId, id, body);
  }

  // Milieu environnant et autorités
  @Post('assets')
  async addAsset(@Param('buildingId') b: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.addAsset(b, organizationId, body);
  }

  @Patch('assets/:id')
  async updateAsset(@Param('buildingId') b: string, @Param('id') id: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.updateAsset(b, organizationId, id, body);
  }

  @Post('authorities')
  async addAuthority(@Param('buildingId') b: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.addAuthority(b, organizationId, body);
  }

  @Patch('authorities/:id')
  async updateAuthority(@Param('buildingId') b: string, @Param('id') id: string, @Body() body: any, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.updateAuthority(b, organizationId, id, body);
  }

  @Post(':kind/:parentId/contacts')
  async addContact(
    @Param('buildingId') b: string,
    @Param('kind') kind: string,
    @Param('parentId') parentId: string,
    @Body() body: any,
    @Request() req: any,
  ) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.addContact(b, organizationId, contactKind(kind), parentId, body);
  }

  @Delete(':kind/contacts/:id')
  async removeContact(@Param('buildingId') b: string, @Param('kind') kind: string, @Param('id') id: string, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.removeContact(b, organizationId, contactKind(kind), id);
  }

  // Validation et retrait (génériques : déclarés après les routes précises)
  @Post(':kind/:id/validate')
  async validate(@Param('buildingId') b: string, @Param('kind') kind: string, @Param('id') id: string, @Request() req: any) {
    const { organizationId, actor } = await this.canPrepare(b, req);
    return this.rue.validate(b, organizationId, entityKind(kind), id, actor);
  }

  @Delete(':kind/:id')
  async remove(@Param('buildingId') b: string, @Param('kind') kind: string, @Param('id') id: string, @Request() req: any) {
    const { organizationId } = await this.canPrepare(b, req);
    return this.rue.remove(b, organizationId, entityKind(kind), id);
  }
}

/** « substances » → « substance », etc. (le pluriel de l'URL). */
function entityKind(value: string): RueEntityKind {
  const singular = value.replace(/ies$/, 'y').replace(/s$/, '') as RueEntityKind;
  if (!RUE_ENTITY_KINDS.includes(singular)) throw new BadRequestException('Type d’élément inconnu');
  return singular;
}

function contactKind(value: string): 'asset' | 'authority' {
  if (value === 'assets') return 'asset';
  if (value === 'authorities') return 'authority';
  throw new BadRequestException('Type de contact inconnu');
}
