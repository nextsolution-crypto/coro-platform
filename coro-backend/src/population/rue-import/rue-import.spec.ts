import { buildDocumentText, MAX_DOCUMENT_CHARS, sanitizeRueProposal, sourceReference } from './rue-import-extraction';
import { RueImportService } from './rue-import.service';

describe('sanitizeRueProposal', () => {
  const raw = {
    summary: 'PUE de l’usine.',
    assessment: { status: 'CONFIRMED_SUBJECT', reference: 'PUE 2025', pages: [1] },
    substances: [
      { name: 'Ammoniac anhydre', casNumber: '7664-41-7', maximumQuantityTonnes: '12,5', pages: [3, 3, 99] },
      { name: 'Chlore', casNumber: 'pas un CAS', pages: [4] },
      { name: '', pages: [1] },
    ],
    scenarios: [
      { key: 'S1', nameFR: 'Rupture du réservoir', type: 'WORST_CASE', impactDistanceKm: 2.4, defaultProtectiveAction: 'NUKE', dispersionStudyDate: '2023-13-45', pages: [10] },
    ],
    zones: [
      { scenarioKey: 'S1', code: 'Z 1!', nameFR: 'Zone rouge', maxDistanceKm: 2.4, purpose: 'MODELED_IMPACT', pages: [11] },
      { scenarioKey: 'S9', nameFR: 'Orpheline', maxDistanceKm: 1, pages: [11] },
      { scenarioKey: 'S1', nameFR: 'Sans rayon', pages: [11] },
    ],
    measures: [{ scenarioKey: 'S1', phase: 'RESPONSE', titleFR: 'Fermer la vanne', pages: [12] }],
    assets: [{ type: 'SCHOOL', name: 'École Saint-Jean', latitude: 999, pages: [20] }, { type: 'CASTLE', name: 'X', pages: [1] }],
    authorities: [{ type: 'FIRE_DEPARTMENT', name: 'SSI', publicEmail: 'pas-un-courriel', pages: [21] }],
    warnings: ['Étude datée de 2015', 42],
  };
  const p = sanitizeRueProposal(raw, 30);

  it('garde les éléments valides avec des identifiants stables', () => {
    expect(p.assessment).toMatchObject({ id: 'a1', assessmentStatus: 'CONFIRMED_SUBJECT', assessmentReference: 'PUE 2025' });
    expect(p.substances.map((s) => s.id)).toEqual(['sub1', 'sub2']);
    expect(p.substances[0]).toMatchObject({ casNumber: '7664-41-7', maximumQuantityTonnes: 12.5, pages: [3] });
  });

  it('écarte les valeurs invalides au lieu de les deviner', () => {
    expect(p.substances[1].casNumber).toBeUndefined();
    expect(p.scenarios[0].defaultProtectiveAction).toBeUndefined();
    expect(p.scenarios[0].dispersionStudyDate).toBeUndefined();
    expect(p.assets).toHaveLength(1);
    expect(p.assets[0].latitude).toBeUndefined();
    expect(p.authorities[0].publicEmail).toBeUndefined();
  });

  it('écarte les zones sans scénario connu ou sans rayon, et nettoie le code', () => {
    expect(p.zones).toHaveLength(1);
    expect(p.zones[0]).toMatchObject({ code: 'Z1', maxDistanceKm: 2.4 });
    expect(p.measures).toHaveLength(1);
    expect(p.warnings).toEqual(['Étude datée de 2015']);
  });

  it('tronque un document trop long et le signale', () => {
    const big = Array.from({ length: 10 }, (_, i) => ({ pageNumber: i + 1, text: 'x'.repeat(MAX_DOCUMENT_CHARS / 4) }));
    const { text, truncated } = buildDocumentText(big);
    expect(truncated).toBe(true);
    expect(text.length).toBeLessThanOrEqual(MAX_DOCUMENT_CHARS);
    expect(buildDocumentText([{ pageNumber: 1, text: 'court' }]).truncated).toBe(false);
  });

  it('note la provenance « fichier, p. N »', () => {
    expect(sourceReference('PUE.pdf', [3])).toBe('PUE.pdf, p. 3');
    expect(sourceReference('PUE.pdf', [3, 4])).toBe('PUE.pdf, p. 3, 4');
    expect(sourceReference('PUE.pdf', [])).toBe('PUE.pdf');
  });
});

describe('RueImportService.apply', () => {
  const proposal = sanitizeRueProposal(
    {
      substances: [{ name: 'Ammoniac', casNumber: '7664-41-7', pages: [3] }, { name: 'Sans CAS', pages: [4] }],
      scenarios: [{ key: 'S1', nameFR: 'Rupture', impactDistanceKm: 2, pages: [10] }],
      zones: [{ scenarioKey: 'S1', code: 'Z1', nameFR: 'Zone', maxDistanceKm: 2, pages: [11] }],
      warnings: [],
    },
    20,
  );

  function setup() {
    const prisma: any = {
      rueDocumentImport: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'imp', status: 'READY', proposal, appliedItemIds: [], documentKind: 'DISPERSION', projectFileId: 'file-1',
          projectFile: { name: 'Etude.pdf' },
        }),
        update: jest.fn(),
      },
      rueFacilityProfile: { findUnique: jest.fn().mockResolvedValue(null) },
      rueRegulatedSubstance: { findFirst: jest.fn().mockResolvedValue({ id: 'reg-1' }) },
      rueFacilitySubstance: { findMany: jest.fn().mockResolvedValue([{ id: 'fs-1', regulatedSubstance: { casNumber: '7664-41-7' } }]) },
      rueEmergencyScenario: { update: jest.fn(), findFirst: jest.fn() },
    };
    const rue: any = {
      saveProfile: jest.fn(),
      addSubstance: jest.fn(),
      addScenario: jest.fn().mockResolvedValue({ id: 'sc-1' }),
      addZone: jest.fn(),
    };
    const service = new RueImportService(prisma, {} as any, {} as any, {} as any, rue);
    return { prisma, rue, service };
  }

  it('applique les éléments choisis en IMPORT avec leur provenance', async () => {
    const { prisma, rue, service } = setup();
    const out = await service.apply('b', 'org', 'imp', ['sub1', 'sub2', 'sc1', 'z1'], { type: 'CLIENT_USER', id: 'u' });
    expect(rue.saveProfile).toHaveBeenCalledWith('b', 'org', { assessmentStatus: 'ASSESSMENT_IN_PROGRESS' }, expect.anything());
    expect(rue.addSubstance).toHaveBeenCalledWith('b', 'org', expect.objectContaining({ regulatedSubstanceId: 'reg-1' }), { source: 'IMPORT', sourceReference: 'Etude.pdf, p. 3' });
    expect(rue.addZone).toHaveBeenCalledWith('b', 'org', 'sc-1', expect.objectContaining({ code: 'Z1', maxDistanceKm: 2 }), expect.objectContaining({ source: 'IMPORT' }));
    expect(prisma.rueEmergencyScenario.update).toHaveBeenCalledWith({ where: { id: 'sc-1' }, data: { dispersionSourceFileId: 'file-1' } });
    expect(out.results.find((r) => r.id === 'sub2')).toMatchObject({ status: 'SKIPPED' });
    expect(out.applied).toBe(3);
    expect(prisma.rueDocumentImport.update.mock.calls[0][0].data.appliedItemIds).toEqual({ push: ['sub1', 'sc1', 'z1'] });
  });

  it('une zone sans son scénario n’est pas appliquée', async () => {
    const { rue, service } = setup();
    const out = await service.apply('b', 'org', 'imp', ['z1'], { type: 'CLIENT_USER', id: 'u' });
    expect(rue.addZone).not.toHaveBeenCalled();
    expect(out.results).toEqual([{ id: 'z1', status: 'SKIPPED', reason: 'Scénario absent du site : cochez aussi le scénario' }]);
  });

  it('refuse une sélection vide', async () => {
    const { service } = setup();
    await expect(service.apply('b', 'org', 'imp', [], { type: 'CLIENT_USER', id: 'u' })).rejects.toThrow('au moins un élément');
  });
});
