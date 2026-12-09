import { findDuplicates, normalize, sameDistance, SiteSnapshot } from './rue-import-duplicates';
import { sanitizeRueProposal } from './rue-import-extraction';
import { RueImportService } from './rue-import.service';

const site: SiteSnapshot = {
  assessmentStatus: 'CONFIRMED_SUBJECT',
  substances: [{ id: 'fs-1', cas: '7664-41-7', name: 'Ammoniac (anhydre)', containers: [{ name: 'Réservoir haute pression', code: 'HPR' }] }],
  scenarios: [{
    id: 'sc-old', name: 'Rejet total du HPR (dispersion Pinchin)', impactDistanceKm: 4.85485,
    zones: [{ code: 'Z3', name: 'Zone S3', maxDistanceKm: 4.85485 }],
    measures: [{ title: 'Évacuation immédiate en cas de rejet intérieur' }],
  }],
  assets: [{ name: 'École de technologie gazière' }],
  authorities: [{ name: 'Service de sécurité incendie de Boucherville', phone: '450 449-8100' }],
};

// Le PUE décrit le même scénario sous un autre nom, avec la même distance.
const proposal = sanitizeRueProposal({
  assessment: { status: 'CONFIRMED_SUBJECT', pages: [1] },
  substances: [{ name: 'Ammoniac anhydre', casNumber: '7664-41-7', pages: [3] }],
  containers: [{ name: 'Réservoir haute-pression', substanceCasNumber: '7664-41-7', pages: [3] }],
  scenarios: [
    { key: 'S1', nameFR: 'Scénario normalisé – pire cas', impactDistanceKm: 4.855, pages: [22] },
    { key: 'S2', nameFR: 'Déversement de glycol', impactDistanceKm: 0.3, pages: [23] },
  ],
  zones: [
    { scenarioKey: 'S1', code: 'ZPU', nameFR: 'Zone de planification', maxDistanceKm: 4.85, pages: [24] },
    { scenarioKey: 'S1', code: 'ZX', nameFR: 'Zone d’exclusion', maxDistanceKm: 0.5, pages: [24] },
    { scenarioKey: 'S2', code: 'Z1', nameFR: 'Zone glycol', maxDistanceKm: 0.3, pages: [23] },
  ],
  measures: [
    { scenarioKey: 'S1', phase: 'RESPONSE', titleFR: 'Évacuation immédiate en cas de rejet intérieur.', pages: [30] },
    { scenarioKey: 'S1', phase: 'RESPONSE', titleFR: 'Fermer la vanne d’isolement', pages: [30] },
  ],
  assets: [{ type: 'SCHOOL', name: 'Ecole de Technologie Gaziere', pages: [5] }],
  authorities: [
    { type: 'FIRE_DEPARTMENT', name: 'SSI Boucherville', publicPhone: '1-450-449-8100', pages: [12] },
    { type: 'OTHER_GOVERNMENT', name: 'CANUTEC', publicPhone: '1 888 226-8832', pages: [12] },
  ],
  warnings: [],
}, 40);

describe('doublons entre un import et le site', () => {
  const dup = findDuplicates(proposal, site);

  it('normalise accents, casse et ponctuation', () => {
    expect(normalize('École de Technologie-Gazière')).toBe('ecole de technologie gaziere');
    expect(sameDistance(4.85485, 4.855)).toBe(true);
    expect(sameDistance(4.85, 1.77)).toBe(false);
  });

  it('reconnaît substance, statut, établissement et autorité (nom ou téléphone)', () => {
    expect(dup.a1).toBeDefined();
    expect(dup.sub1.existing).toBe('Ammoniac (anhydre)');
    expect(dup.as1).toBeDefined();
    expect(dup.au1.existing).toBe('Service de sécurité incendie de Boucherville');
    expect(dup.au2).toBeUndefined();
  });

  it('reconnaît un scénario par sa distance d’impact, même sous un autre nom', () => {
    expect(dup.sc1.existing).toMatch(/Pinchin/);
    expect(dup.sc2).toBeUndefined();
  });

  it('zones et mesures : doublon seulement dans le scénario correspondant', () => {
    expect(dup.z1).toBeDefined(); // même rayon que Z3
    expect(dup.z2).toBeUndefined(); // zone d'exclusion nouvelle
    expect(dup.z3).toBeUndefined(); // scénario glycol nouveau
    expect(dup.m1).toBeDefined();
    expect(dup.m2).toBeUndefined();
  });

  it('réservoir : même nom à la ponctuation près', () => {
    expect(dup.ct1).toBeDefined();
  });
});

describe('application : rattachement au scénario existant', () => {
  it('une zone nouvelle d’un scénario déjà présent s’y rattache', async () => {
    const prisma: any = {
      rueDocumentImport: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'imp', status: 'READY', proposal, appliedItemIds: [], documentKind: 'PUE', projectFileId: 'f', projectFile: { name: 'PUE.docx' },
        }),
        update: jest.fn(),
      },
      rueFacilityProfile: {
        findUnique: jest.fn().mockImplementation(({ select }) =>
          select?.emergencyScenarios
            ? {
                assessmentStatus: 'CONFIRMED_SUBJECT', substances: [], surroundingAssets: [], localAuthorities: [],
                emergencyScenarios: [{ id: 'sc-old', nameFR: 'Rejet total', impactDistanceKm: 4.85485, impactZones: [], emergencyMeasures: [] }],
              }
            : { id: 'p-1' },
        ),
      },
      rueFacilitySubstance: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const rue: any = { addZone: jest.fn(), addMeasure: jest.fn() };
    const service = new RueImportService(prisma, {} as any, {} as any, {} as any, rue);
    const out = await service.apply('b', 'org', 'imp', ['z2', 'm2'], { type: 'CLIENT_USER', id: 'u' });
    expect(rue.addZone).toHaveBeenCalledWith('b', 'org', 'sc-old', expect.objectContaining({ code: 'ZX' }), expect.anything());
    expect(rue.addMeasure).toHaveBeenCalledWith('b', 'org', 'sc-old', expect.objectContaining({ titleFR: 'Fermer la vanne d’isolement' }), expect.anything());
    expect(out.applied).toBe(2);
  });
});
