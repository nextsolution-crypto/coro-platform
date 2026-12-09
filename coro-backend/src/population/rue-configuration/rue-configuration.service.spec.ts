import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { readiness, RueConfigurationService } from './rue-configuration.service';
import { assetFields, zoneFields } from './rue-configuration.fields';

const ID = '11111111-1111-4111-8111-111111111111';
const ORG = 'org-1';
const B = 'b-1';

function prismaMock() {
  const model = () => ({
    findFirst: jest.fn().mockResolvedValue({ id: ID }),
    findUnique: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockImplementation(({ data }) => ({ id: ID, ...data })),
    update: jest.fn().mockImplementation(({ data }) => ({ id: ID, ...data })),
    findMany: jest.fn().mockResolvedValue([]),
  });
  const prisma: any = {
    building: { findFirst: jest.fn().mockResolvedValue({ id: B, latitude: 45.5, longitude: -73.6 }) },
    rueFacilityProfile: { ...model(), findUnique: jest.fn().mockResolvedValue({ id: 'p-1' }) },
    rueRegulatedSubstance: model(),
    rueFacilitySubstance: model(),
    rueFacilityContainerSystem: model(),
    rueEmergencyScenario: model(),
    rueImpactZone: model(),
    rueEmergencyMeasure: model(),
    rueSurroundingAsset: model(),
    rueLocalAuthority: model(),
    rueSurroundingAssetContact: model(),
    rueLocalAuthorityContact: model(),
  };
  return prisma;
}

describe('RueConfigurationService', () => {
  it('refuse un bâtiment d’une autre organisation', async () => {
    const prisma = prismaMock();
    prisma.building.findFirst.mockResolvedValue(null);
    await expect(new RueConfigurationService(prisma).getSite(B, 'autre-org')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuse un élément qui n’appartient pas au site', async () => {
    const prisma = prismaMock();
    prisma.rueImpactZone.findFirst.mockResolvedValue(null);
    await expect(new RueConfigurationService(prisma).updateZone(B, ORG, ID, { nameFR: 'X' })).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.rueImpactZone.update).not.toHaveBeenCalled();
    expect(prisma.rueImpactZone.findFirst.mock.calls[0][0].where).toMatchObject({ scenario: { facilityProfileId: 'p-1' } });
  });

  it('une zone modifiée perd sa validation et son approbation pour l’alerte', async () => {
    const prisma = prismaMock();
    await new RueConfigurationService(prisma).updateZone(B, ORG, ID, { maxDistanceKm: 2.5 });
    const data = prisma.rueImpactZone.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ maxDistanceKm: 2.5, approvedForAlerting: false, alertingApprovedAt: null, validatedAt: null });
  });

  it('une nouvelle zone n’est jamais approuvée pour l’alerte', async () => {
    const prisma = prismaMock();
    await new RueConfigurationService(prisma).addZone(B, ORG, ID, { code: 'Z1', nameFR: 'Zone 1', maxDistanceKm: 1, approvedForAlerting: true });
    expect(prisma.rueImpactZone.create.mock.calls[0][0].data).toMatchObject({ approvedForAlerting: false, source: 'MANUAL' });
  });

  it('refuse un code de zone déjà utilisé dans le scénario', async () => {
    const prisma = prismaMock();
    prisma.rueImpactZone.findUnique.mockResolvedValue({ id: 'z', isActive: true });
    await expect(new RueConfigurationService(prisma).addZone(B, ORG, ID, { code: 'Z1', nameFR: 'Zone', maxDistanceKm: 1 }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('modifier l’étude de dispersion efface sa revue, pas le reste', async () => {
    const prisma = prismaMock();
    const service = new RueConfigurationService(prisma);
    await service.updateScenario(B, ORG, ID, { toxicEndpointConcentrationPpm: 150 });
    expect(prisma.rueEmergencyScenario.update.mock.calls[0][0].data).toMatchObject({ dispersionReviewedAt: null });
    await service.updateScenario(B, ORG, ID, { publicInstructionFR: 'Restez à l’intérieur' });
    expect(prisma.rueEmergencyScenario.update.mock.calls[1][0].data).not.toHaveProperty('dispersionReviewedAt');
  });

  it('la validation note qui a validé', async () => {
    const prisma = prismaMock();
    await new RueConfigurationService(prisma).validate(B, ORG, 'scenario', ID, { type: 'CLIENT_USER', id: 'u-1' });
    expect(prisma.rueEmergencyScenario.update.mock.calls[0][0].data).toMatchObject({ validatedByType: 'CLIENT_USER', validatedById: 'u-1' });
  });

  it('retirer désactive, ne supprime pas', async () => {
    const prisma = prismaMock();
    await new RueConfigurationService(prisma).remove(B, ORG, 'zone', ID);
    expect(prisma.rueImpactZone.update.mock.calls[0][0].data).toEqual({ isActive: false, approvedForAlerting: false });
  });

  it('une substance doit venir de la liste officielle active', async () => {
    const prisma = prismaMock();
    prisma.rueRegulatedSubstance.findFirst.mockResolvedValue(null);
    await expect(new RueConfigurationService(prisma).addSubstance(B, ORG, { regulatedSubstanceId: 'x' }))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('champs RUE', () => {
  it('un rayon de zone est requis et borné', () => {
    expect(() => zoneFields({ code: 'Z1', nameFR: 'Z' }, true)).toThrow('Rayon');
    expect(() => zoneFields({ code: 'Z1', nameFR: 'Z', maxDistanceKm: 900 }, true)).toThrow();
    expect(zoneFields({ code: 'Z1', nameFR: 'Z', maxDistanceKm: '1,5' }, true).maxDistanceKm).toBe(1.5);
    expect(() => zoneFields({ code: 'Z 1', nameFR: 'Z', maxDistanceKm: 1 }, true)).toThrow('Code');
  });

  it('école, hôpital, garderie, résidence aînés : sensibles d’office', () => {
    expect(assetFields({ type: 'SCHOOL', name: 'École' }, true).isSensitive).toBe(true);
    expect(assetFields({ type: 'PARK', name: 'Parc' }, true).isSensitive).toBeUndefined();
  });
});

describe('readiness', () => {
  it('liste ce qui manque avant d’alerter', () => {
    const r = readiness(
      { assessmentStatus: 'NOT_ASSESSED', substances: [], emergencyScenarios: [{ nameFR: 'Fuite', impactZones: [], publicInstructionFR: null }], surroundingAssets: [], localAuthorities: [] },
      { latitude: null, longitude: null },
    );
    expect(r.missing.join(' | ')).toMatch(/GPS.*assujettissement.*substance.*Zones du scénario « Fuite ».*Consigne.*autorité/);
    expect(r.toValidate).toEqual(['Scénario « Fuite »']);
  });
});
