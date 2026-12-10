import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  assetFields,
  authorityFields,
  containerFields,
  contactFields,
  DISPERSION_FIELDS,
  measureFields,
  profileFields,
  scenarioFields,
  substanceFields,
  zoneFields,
} from './rue-configuration.fields';
import {
  MESSAGE_DEPENDENT_SCENARIO_FIELDS,
  MESSAGES_UNAPPROVED,
  messageFields,
  messagesMissing,
} from './scenario-messages';
import { resolveAssetPosition } from '../emergency-map/asset-position';

// Configurateur RUE autonome (Sentinelle Population, déc. 2026).
//
// Le client paramètre lui-même son site : substances de l'annexe 1,
// réservoirs, scénarios (base de dispersion), zones, établissements
// sensibles, autorités et mesures d'urgence. Les données sont rattachées au
// bâtiment : un conseiller CORO travaillant sur le même bâtiment voit les
// mêmes données.
//
// Règles de sécurité :
// - toute modification efface la validation de l'élément (à revalider) ;
// - toute modification d'une zone retire son approbation pour l'alerte ;
// - toute modification de la base de dispersion efface sa revue ;
// - rien n'est supprimé : un élément retiré est désactivé (preuve, alertes passées).

export type RueActor = { type: 'CLIENT_USER' | 'USER'; id: string };
export type Provenance = { source?: 'MANUAL' | 'IMPORT'; sourceReference?: string | null };

const UNVALIDATED = { validatedAt: null, validatedByType: null, validatedById: null };

@Injectable()
export class RueConfigurationService {
  constructor(private readonly prisma: PrismaService) {}

  // ── Lecture ───────────────────────────────────────────────────────────────

  private async building(buildingId: string, organizationId: string) {
    const building = await this.prisma.building.findFirst({
      where: { id: buildingId, organizationId },
      select: { id: true, name: true, address: true, city: true, latitude: true, longitude: true },
    });
    if (!building) throw new NotFoundException('Bâtiment introuvable');
    return building;
  }

  private async profile(buildingId: string, organizationId: string) {
    await this.building(buildingId, organizationId);
    const profile = await this.prisma.rueFacilityProfile.findUnique({ where: { buildingId }, select: { id: true } });
    if (!profile) throw new NotFoundException('Profil RUE à créer d’abord');
    return profile;
  }

  async getSite(buildingId: string, organizationId: string) {
    const building = await this.building(buildingId, organizationId);
    const profile = await this.prisma.rueFacilityProfile.findUnique({
      where: { buildingId },
      include: {
        substances: {
          where: { isActive: true },
          include: {
            regulatedSubstance: true,
            containerSystems: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
          },
          orderBy: { createdAt: 'asc' },
        },
        emergencyScenarios: {
          where: { isActive: true },
          include: {
            impactZones: { where: { isActive: true }, orderBy: { maxDistanceKm: 'asc' } },
            emergencyMeasures: { where: { isActive: true }, orderBy: [{ phase: 'asc' }, { sortOrder: 'asc' }] },
          },
          orderBy: { createdAt: 'asc' },
        },
        surroundingAssets: {
          where: { isActive: true },
          include: { contacts: { where: { isActive: true } } },
          orderBy: [{ isSensitive: 'desc' }, { name: 'asc' }],
        },
        localAuthorities: {
          where: { isActive: true },
          include: { contacts: { where: { isActive: true } } },
          orderBy: { name: 'asc' },
        },
      },
    });
    // Établissements saisis avant la carte d'urgence : sans coordonnées mais
    // avec « distance + direction » dans la description, ils sont affichés
    // à leur position approximative (comme sur la carte), sans rien écrire.
    const shown = profile
      ? {
          ...profile,
          surroundingAssets: profile.surroundingAssets.map((asset) => {
            if (asset.latitude !== null && asset.longitude !== null) return asset;
            const position = resolveAssetPosition(asset, building);
            return position
              ? { ...asset, latitude: position.latitude, longitude: position.longitude, positionApproximate: true }
              : asset;
          }),
        }
      : null;
    return { building, profile: shown, readiness: profile ? readiness(profile, building) : null };
  }

  async searchRegulatedSubstances(query: string) {
    const q = (query ?? '').trim();
    if (q.length < 2) return [];
    return this.prisma.rueRegulatedSubstance.findMany({
      where: {
        isActive: true,
        OR: [
          { nameFR: { contains: q, mode: 'insensitive' } },
          { nameEN: { contains: q, mode: 'insensitive' } },
          { casNumber: { startsWith: q } },
        ],
      },
      orderBy: [{ nameFR: 'asc' }],
      take: 20,
      select: {
        id: true,
        schedulePart: true,
        scheduleItem: true,
        casNumber: true,
        nameFR: true,
        nameEN: true,
        minimumConcentrationPercent: true,
        minimumQuantityTonnes: true,
        hazardCategory: true,
      },
    });
  }

  // ── Profil du site ───────────────────────────────────────────────────────

  async saveProfile(buildingId: string, organizationId: string, body: any, actor: RueActor) {
    await this.building(buildingId, organizationId);
    const data = profileFields(body);
    const existing = await this.prisma.rueFacilityProfile.findUnique({ where: { buildingId } });
    const statusChanged = data.assessmentStatus !== undefined && data.assessmentStatus !== existing?.assessmentStatus;
    const tracked = statusChanged
      ? { assessedAt: new Date(), assessedByType: actor.type, assessedById: actor.id, assessmentSource: 'MANUAL' as const }
      : {};
    if (!existing) {
      return this.prisma.rueFacilityProfile.create({ data: { buildingId, ...data, ...tracked } });
    }
    return this.prisma.rueFacilityProfile.update({ where: { id: existing.id }, data: { ...data, ...tracked } });
  }

  // ── Substances et réservoirs ─────────────────────────────────────────────

  async addSubstance(buildingId: string, organizationId: string, body: any, provenance: Provenance = {}) {
    const profile = await this.profile(buildingId, organizationId);
    const regulated = await this.prisma.rueRegulatedSubstance.findFirst({
      where: { id: String(body?.regulatedSubstanceId ?? ''), isActive: true },
      select: { id: true },
    });
    if (!regulated) throw new BadRequestException('Substance de l’annexe 1 introuvable');
    const existing = await this.prisma.rueFacilitySubstance.findUnique({
      where: { facilityProfileId_regulatedSubstanceId: { facilityProfileId: profile.id, regulatedSubstanceId: regulated.id } },
    });
    const data = { ...substanceFields(body), ...provenanceData(provenance), ...UNVALIDATED, isActive: true };
    if (existing) {
      if (existing.isActive) throw new ConflictException('Substance déjà déclarée pour ce site');
      return this.prisma.rueFacilitySubstance.update({ where: { id: existing.id }, data });
    }
    return this.prisma.rueFacilitySubstance.create({
      data: { facilityProfileId: profile.id, regulatedSubstanceId: regulated.id, ...data },
    });
  }

  async updateSubstance(buildingId: string, organizationId: string, id: string, body: any) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueFacilitySubstance', id, { facilityProfileId: profile.id });
    return this.prisma.rueFacilitySubstance.update({ where: { id }, data: { ...substanceFields(body), ...UNVALIDATED } });
  }

  async addContainer(buildingId: string, organizationId: string, substanceId: string, body: any, provenance: Provenance = {}) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueFacilitySubstance', substanceId, { facilityProfileId: profile.id });
    return this.prisma.rueFacilityContainerSystem.create({
      data: { facilitySubstanceId: substanceId, ...(containerFields(body, true) as any), ...provenanceData(provenance) },
    });
  }

  async updateContainer(buildingId: string, organizationId: string, id: string, body: any) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueFacilityContainerSystem', id, { facilitySubstance: { facilityProfileId: profile.id } });
    return this.prisma.rueFacilityContainerSystem.update({ where: { id }, data: { ...containerFields(body), ...UNVALIDATED } });
  }

  // ── Scénarios, zones, mesures ────────────────────────────────────────────

  private async assertSubstanceOfProfile(profileId: string, facilitySubstanceId: unknown) {
    if (facilitySubstanceId === undefined) return undefined;
    if (facilitySubstanceId === null || facilitySubstanceId === '') return null;
    await this.owned('rueFacilitySubstance', String(facilitySubstanceId), { facilityProfileId: profileId });
    return String(facilitySubstanceId);
  }

  async addScenario(buildingId: string, organizationId: string, body: any, provenance: Provenance = {}) {
    const profile = await this.profile(buildingId, organizationId);
    const facilitySubstanceId = await this.assertSubstanceOfProfile(profile.id, body?.facilitySubstanceId);
    return this.prisma.rueEmergencyScenario.create({
      data: {
        facilityProfileId: profile.id,
        ...(facilitySubstanceId ? { facilitySubstanceId } : {}),
        ...(scenarioFields(body, true) as any),
        ...provenanceData(provenance),
      },
    });
  }

  async updateScenario(buildingId: string, organizationId: string, id: string, body: any) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueEmergencyScenario', id, { facilityProfileId: profile.id });
    const data = scenarioFields(body);
    const facilitySubstanceId = await this.assertSubstanceOfProfile(profile.id, body?.facilitySubstanceId);
    const dispersionChanged = DISPERSION_FIELDS.some((field) => data[field] !== undefined);
    // La consigne et la mesure font partie du message envoyé : les changer
    // oblige à relire et réapprouver les messages prévalidés.
    const messagesChanged = MESSAGE_DEPENDENT_SCENARIO_FIELDS.some((field) => data[field] !== undefined);
    return this.prisma.rueEmergencyScenario.update({
      where: { id },
      data: {
        ...data,
        ...(facilitySubstanceId !== undefined ? { facilitySubstanceId } : {}),
        ...UNVALIDATED,
        ...(dispersionChanged ? { dispersionReviewedAt: null, dispersionReviewedByType: null, dispersionReviewedById: null } : {}),
        ...(messagesChanged ? MESSAGES_UNAPPROVED : {}),
      },
    });
  }

  // ── Messages prévalidés (envoi rapide) ───────────────────────────────────

  /** Enregistre les messages d'un scénario. Toute modification retire leur approbation. */
  async saveScenarioMessages(buildingId: string, organizationId: string, id: string, body: any) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueEmergencyScenario', id, { facilityProfileId: profile.id });
    const data = messageFields(body);
    if (!Object.keys(data).length) throw new BadRequestException('Aucun message transmis');
    return this.prisma.rueEmergencyScenario.update({
      where: { id },
      data: { ...data, ...MESSAGES_UNAPPROVED },
    });
  }

  /**
   * Approbation à froid des messages (permission « Approuver ») : c'est elle
   * qui permet l'envoi en une confirmation pendant l'urgence.
   */
  async approveScenarioMessages(buildingId: string, organizationId: string, id: string, actor: RueActor) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueEmergencyScenario', id, { facilityProfileId: profile.id });
    const scenario = await this.prisma.rueEmergencyScenario.findUniqueOrThrow({ where: { id } });
    const missing = messagesMissing(scenario);
    if (missing.length) throw new BadRequestException(`À compléter avant l’approbation : ${missing.join(', ')}`);
    return this.prisma.rueEmergencyScenario.update({
      where: { id },
      data: { messagesApprovedAt: new Date(), messagesApprovedByType: actor.type, messagesApprovedById: actor.id },
    });
  }

  async addZone(buildingId: string, organizationId: string, scenarioId: string, body: any, provenance: Provenance = {}) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueEmergencyScenario', scenarioId, { facilityProfileId: profile.id });
    const data = zoneFields(body, true) as any;
    const clash = await this.prisma.rueImpactZone.findUnique({ where: { scenarioId_code: { scenarioId, code: data.code } } });
    if (clash?.isActive) throw new ConflictException(`Le code de zone « ${data.code} » existe déjà dans ce scénario`);
    const payload = {
      ...data,
      // Pas de tracé : le ciblage prend un cercle autour du bâtiment.
      geometry: undefined,
      ...provenanceData(provenance),
      ...UNVALIDATED,
      approvedForAlerting: false,
      alertingApprovedAt: null,
      alertingApprovedByType: null,
      alertingApprovedById: null,
      isActive: true,
    };
    if (clash) return this.prisma.rueImpactZone.update({ where: { id: clash.id }, data: payload });
    return this.prisma.rueImpactZone.create({ data: { scenarioId, ...payload } });
  }

  async updateZone(buildingId: string, organizationId: string, id: string, body: any) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueImpactZone', id, { scenario: { facilityProfileId: profile.id } });
    return this.prisma.rueImpactZone.update({
      where: { id },
      data: {
        ...zoneFields(body),
        ...UNVALIDATED,
        // Zone modifiée : elle doit être réapprouvée avant de servir à une alerte.
        approvedForAlerting: false,
        alertingApprovedAt: null,
        alertingApprovedByType: null,
        alertingApprovedById: null,
      },
    });
  }

  /**
   * Zone d'alerte à partir d'une zone « impact modélisé » (qui ne peut pas
   * servir à alerter) : même rayon, usage selon la mesure de protection du
   * scénario, consigne reprise du scénario. Elle reste à valider et à approuver.
   */
  async createAlertZoneFrom(buildingId: string, organizationId: string, zoneId: string) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueImpactZone', zoneId, { scenario: { facilityProfileId: profile.id } });
    const source = await this.prisma.rueImpactZone.findUnique({
      where: { id: zoneId },
      include: { scenario: { select: { id: true, defaultProtectiveAction: true, publicInstructionFR: true, publicInstructionEN: true } } },
    });
    if (!source || source.maxDistanceKm == null) throw new BadRequestException('Zone sans rayon');
    const action = source.protectiveAction ?? source.scenario.defaultProtectiveAction ?? 'SHELTER_IN_PLACE';
    const purpose = action === 'EVACUATE' ? 'EVACUATION' : action === 'SHELTER_IN_PLACE' ? 'SHELTER_IN_PLACE' : 'PUBLIC_NOTIFICATION';
    let code = `${source.code}-ALERTE`.slice(0, 20);
    for (let i = 2; await this.prisma.rueImpactZone.findUnique({ where: { scenarioId_code: { scenarioId: source.scenarioId, code } } }); i++) {
      code = `${source.code.slice(0, 14)}-ALT${i}`;
    }
    return this.prisma.rueImpactZone.create({
      data: {
        scenarioId: source.scenarioId,
        code,
        nameFR: `Zone d’alerte — ${source.nameFR}`.slice(0, 160),
        nameEN: source.nameEN ? `Alert zone — ${source.nameEN}`.slice(0, 160) : null,
        purpose: purpose as any,
        maxDistanceKm: source.maxDistanceKm,
        protectiveAction: action as any,
        instructionFR: source.instructionFR ?? source.scenario.publicInstructionFR ?? null,
        instructionEN: source.instructionEN ?? source.scenario.publicInstructionEN ?? null,
        determinationMethod: `Rayon repris de la zone modélisée ${source.code}`,
        source: 'MANUAL',
        sourceReference: source.sourceReference,
        approvedForAlerting: false,
      },
    });
  }

  async addMeasure(buildingId: string, organizationId: string, scenarioId: string, body: any, provenance: Provenance = {}) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueEmergencyScenario', scenarioId, { facilityProfileId: profile.id });
    return this.prisma.rueEmergencyMeasure.create({
      data: { scenarioId, ...(measureFields(body, true) as any), ...provenanceData(provenance) },
    });
  }

  async updateMeasure(buildingId: string, organizationId: string, id: string, body: any) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueEmergencyMeasure', id, { scenario: { facilityProfileId: profile.id } });
    return this.prisma.rueEmergencyMeasure.update({ where: { id }, data: { ...measureFields(body), ...UNVALIDATED } });
  }

  // ── Milieu environnant et autorités ──────────────────────────────────────

  async addAsset(buildingId: string, organizationId: string, body: any, provenance: Provenance = {}) {
    const profile = await this.profile(buildingId, organizationId);
    const data = assetFields(body, true) as any;
    return this.prisma.rueSurroundingAsset.create({
      data: {
        facilityProfileId: profile.id,
        ...data,
        ...(await this.positionFor(buildingId, organizationId, data)),
        ...provenanceData(provenance),
      },
    });
  }

  async updateAsset(buildingId: string, organizationId: string, id: string, body: any) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueSurroundingAsset', id, { facilityProfileId: profile.id });
    const data = assetFields(body) as any;
    const current = await this.prisma.rueSurroundingAsset.findUniqueOrThrow({
      where: { id },
      select: { latitude: true, longitude: true, description: true, name: true, positionApproximate: true },
    });
    // Coordonnées saisies : elles font foi. Sinon, une position déjà
    // approximative suit la description modifiée.
    const merged = {
      latitude: data.latitude !== undefined ? data.latitude : current.positionApproximate ? null : current.latitude,
      longitude: data.longitude !== undefined ? data.longitude : current.positionApproximate ? null : current.longitude,
      description: data.description !== undefined ? data.description : current.description,
      name: data.name !== undefined ? data.name : current.name,
    };
    const position =
      data.latitude !== undefined || data.longitude !== undefined || data.description !== undefined || data.name !== undefined
        ? await this.positionFor(buildingId, organizationId, merged)
        : {};
    return this.prisma.rueSurroundingAsset.update({ where: { id }, data: { ...data, ...position, ...UNVALIDATED } });
  }

  /**
   * Sans coordonnées, l'établissement est placé d'après « distance +
   * direction » de sa description (« environ 1,5 km à l'ouest du site »),
   * toujours marqué comme position approximative.
   */
  private async positionFor(
    buildingId: string,
    organizationId: string,
    asset: { latitude?: number | null; longitude?: number | null; description?: string | null; name?: string | null },
  ) {
    const hasCoordinates = typeof asset.latitude === 'number' && typeof asset.longitude === 'number';
    if (hasCoordinates) return { latitude: asset.latitude, longitude: asset.longitude, positionApproximate: false };
    const site = await this.building(buildingId, organizationId);
    const resolved = resolveAssetPosition(
      { latitude: null, longitude: null, description: asset.description ?? null, name: asset.name ?? null },
      site,
    );
    return resolved
      ? { latitude: resolved.latitude, longitude: resolved.longitude, positionApproximate: true }
      : { latitude: null, longitude: null, positionApproximate: false };
  }

  async addAuthority(buildingId: string, organizationId: string, body: any, provenance: Provenance = {}) {
    const profile = await this.profile(buildingId, organizationId);
    return this.prisma.rueLocalAuthority.create({
      data: { facilityProfileId: profile.id, ...(authorityFields(body, true) as any), ...provenanceData(provenance) },
    });
  }

  async updateAuthority(buildingId: string, organizationId: string, id: string, body: any) {
    const profile = await this.profile(buildingId, organizationId);
    await this.owned('rueLocalAuthority', id, { facilityProfileId: profile.id });
    const data = authorityFields(body);
    return this.prisma.rueLocalAuthority.update({
      where: { id },
      data: {
        ...data,
        ...(data.planMadeAvailable === true ? { planMadeAvailableAt: new Date() } : data.planMadeAvailable === false ? { planMadeAvailableAt: null } : {}),
        ...UNVALIDATED,
      },
    });
  }

  async addContact(buildingId: string, organizationId: string, kind: 'asset' | 'authority', parentId: string, body: any) {
    const profile = await this.profile(buildingId, organizationId);
    const data = contactFields(body);
    if (!data.phone && !data.email) throw new BadRequestException('Téléphone ou courriel requis');
    if (kind === 'asset') {
      await this.owned('rueSurroundingAsset', parentId, { facilityProfileId: profile.id });
      return this.prisma.rueSurroundingAssetContact.create({ data: { surroundingAssetId: parentId, ...data } });
    }
    await this.owned('rueLocalAuthority', parentId, { facilityProfileId: profile.id });
    return this.prisma.rueLocalAuthorityContact.create({ data: { localAuthorityId: parentId, ...data } });
  }

  async removeContact(buildingId: string, organizationId: string, kind: 'asset' | 'authority', id: string) {
    const profile = await this.profile(buildingId, organizationId);
    if (kind === 'asset') {
      await this.owned('rueSurroundingAssetContact', id, { surroundingAsset: { facilityProfileId: profile.id } });
      return this.prisma.rueSurroundingAssetContact.update({ where: { id }, data: { isActive: false } });
    }
    await this.owned('rueLocalAuthorityContact', id, { localAuthority: { facilityProfileId: profile.id } });
    return this.prisma.rueLocalAuthorityContact.update({ where: { id }, data: { isActive: false } });
  }

  // ── Validation et retrait ────────────────────────────────────────────────

  async validate(buildingId: string, organizationId: string, kind: RueEntityKind, id: string, actor: RueActor) {
    const { model, scope } = await this.scoped(buildingId, organizationId, kind);
    await this.owned(model, id, scope);
    return (this.prisma as any)[model].update({
      where: { id },
      data: { validatedAt: new Date(), validatedByType: actor.type, validatedById: actor.id },
    });
  }

  async remove(buildingId: string, organizationId: string, kind: RueEntityKind, id: string) {
    const { model, scope } = await this.scoped(buildingId, organizationId, kind);
    await this.owned(model, id, scope);
    const data: Record<string, unknown> = { isActive: false };
    if (kind === 'zone') Object.assign(data, { approvedForAlerting: false });
    return (this.prisma as any)[model].update({ where: { id }, data });
  }

  private async scoped(buildingId: string, organizationId: string, kind: RueEntityKind) {
    const profile = await this.profile(buildingId, organizationId);
    const direct = { facilityProfileId: profile.id };
    const viaScenario = { scenario: { facilityProfileId: profile.id } };
    const map: Record<RueEntityKind, { model: string; scope: Record<string, unknown> }> = {
      substance: { model: 'rueFacilitySubstance', scope: direct },
      container: { model: 'rueFacilityContainerSystem', scope: { facilitySubstance: direct } },
      scenario: { model: 'rueEmergencyScenario', scope: direct },
      zone: { model: 'rueImpactZone', scope: viaScenario },
      measure: { model: 'rueEmergencyMeasure', scope: viaScenario },
      asset: { model: 'rueSurroundingAsset', scope: direct },
      authority: { model: 'rueLocalAuthority', scope: direct },
    };
    const entry = map[kind];
    if (!entry) throw new BadRequestException('Type d’élément inconnu');
    return entry;
  }

  /** L'élément doit appartenir au site (aucun accès inter-sites ou inter-clients). */
  private async owned(model: string, id: string, scope: Record<string, unknown>) {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw new NotFoundException('Élément introuvable');
    const found = await (this.prisma as any)[model].findFirst({ where: { id, isActive: true, ...scope }, select: { id: true } });
    if (!found) throw new NotFoundException('Élément introuvable');
    return found;
  }
}

export type RueEntityKind = 'substance' | 'container' | 'scenario' | 'zone' | 'measure' | 'asset' | 'authority';
export const RUE_ENTITY_KINDS: RueEntityKind[] = ['substance', 'container', 'scenario', 'zone', 'measure', 'asset', 'authority'];

function provenanceData(provenance: Provenance) {
  return {
    source: provenance.source ?? 'MANUAL',
    sourceReference: provenance.sourceReference ?? null,
  };
}

/** Ce qui manque avant de pouvoir alerter la population, en clair. */
export function readiness(profile: any, building: { latitude: number | null; longitude: number | null }) {
  const missing: string[] = [];
  const toValidate: string[] = [];
  if (building.latitude === null || building.longitude === null) missing.push('Coordonnées GPS du bâtiment (centre des zones)');
  if (!['CONFIRMED_SUBJECT', 'EXEMPT', 'CONFIRMED_NOT_SUBJECT'].includes(profile.assessmentStatus)) missing.push('Évaluation d’assujettissement au RUE');
  if (!profile.substances?.length) missing.push('Au moins une substance de l’annexe 1');
  if (!profile.emergencyScenarios?.length) missing.push('Au moins un scénario d’urgence');
  for (const scenario of profile.emergencyScenarios ?? []) {
    if (!scenario.impactZones?.length) missing.push(`Zones du scénario « ${scenario.nameFR} »`);
    if (!scenario.publicInstructionFR) missing.push(`Consigne au public du scénario « ${scenario.nameFR} »`);
    if (!scenario.validatedAt) toValidate.push(`Scénario « ${scenario.nameFR} »`);
    for (const zone of scenario.impactZones ?? []) {
      if (!zone.validatedAt) toValidate.push(`Zone ${zone.code} (${scenario.nameFR})`);
    }
  }
  for (const s of profile.substances ?? []) if (!s.validatedAt) toValidate.push(`Substance ${s.regulatedSubstance?.nameFR ?? ''}`.trim());
  const sensitive = (profile.surroundingAssets ?? []).filter((a: any) => a.isSensitive).length;
  const authorities = (profile.localAuthorities ?? []).length;
  if (!authorities) missing.push('Au moins une autorité locale (pompiers, municipalité…)');
  const zonesApproved = (profile.emergencyScenarios ?? []).flatMap((s: any) => s.impactZones ?? []).filter((z: any) => z.approvedForAlerting).length;
  return { missing, toValidate, sensitiveAssets: sensitive, authorities, zonesApprovedForAlerting: zonesApproved };
}
