import { buildAnnualPrompt, fallbackContent, ReviewComputed, sanitizeAnnualContent, sanitizeEditedContent } from './annual-review.content';
import { buildBuildingReviewDocument, buildGlobalReviewDocument } from './annual-review.html';
import { decisionStatus } from './annual-reviews.service';

const computed: ReviewComputed = {
  year: 2026,
  clientName: 'Client Démo',
  generatedAt: '2026-12-03T15:00:00.000Z',
  summary: { buildings: 2, progress: { done: 5, total: 8, late: 1, percent: 63 }, exercises: 2, evacuations: 1, tabletops: 1, evacuationsUnder10Min: 1, buildingsLate: 1, buildingsWithoutExercise: 0, urgentFixes: 1, unclassifiedGaps: 0 },
  buildings: [
    { id: 'b1', name: 'Tour A', address: '1 rue A', city: 'Montréal', progress: { done: 3, total: 4, late: 1, planned: 0, unscheduled: 0, percent: 75 }, activities: [{ id: 'a', label: 'Exercice', typeKey: 'EX', typeLabel: 'Exercice', date: '2026-05-20T14:00:00Z', state: 'DONE', report: null }], assessment: { rating: 4, comment: 'Équipe engagée' } },
    { id: 'b2', name: 'Tour B', address: null, city: null, progress: { done: 2, total: 4, late: 0, planned: 2, unscheduled: 0, percent: 50 }, activities: [], assessment: null },
  ],
  reports: [
    { id: 'r1', buildingId: 'b1', type: 'EVACUATION', date: '2026-05-20T14:00:00Z', rating: 'Satisfaisant', evacuationSeconds: 516, occupants: 'environ 1 500',
      positives: [{ title: 'Évacuation fluide', description: 'Personne devant le bâtiment.', category: 'EVACUATION' }],
      gaps: [
        { title: 'L1', description: 'Occupants dispersés.', category: 'ASSEMBLY_POINT', urgent: false, verifyBy: null, recommendations: ['Afficher le point de rassemblement.'] },
        { title: 'L2', description: 'Monte-charge pompier hors service.', category: 'ELEVATORS', urgent: true, verifyBy: 'Fournisseur d’ascenseur', recommendations: [] },
      ] },
    { id: 'r2', buildingId: 'b2', type: 'TABLETOP', date: '2026-09-30T14:00:00Z', rating: 'À améliorer', evacuationSeconds: null, occupants: null, positives: [], gaps: [{ title: 'L1', description: 'Radio sans confirmation.', category: 'COMMUNICATIONS', urgent: false, verifyBy: null, recommendations: [] }] },
  ],
  recurringGaps: [{ category: 'ASSEMBLY_POINT', label: 'Point de rassemblement', technical: false, buildings: ['Tour A'] }],
  technicalFixes: [{ buildingId: 'b1', buildingName: 'Tour A', category: 'ELEVATORS', label: 'Ascenseurs, escaliers mécaniques et monte-charge', description: 'Monte-charge pompier hors service.', urgent: true, verifyBy: 'Fournisseur d’ascenseur' }],
  evolution: { b1: { years: [{ year: 2025, percent: 60, exercises: [] }, { year: 2026, percent: 75, exercises: [{ type: 'EVACUATION', date: '2026-05-20T14:00:00Z', rating: 'Satisfaisant', evacuationSeconds: 516 }] }], gapTrends: [{ category: 'ASSEMBLY_POINT', label: 'Point de rassemblement', trend: 'RECURRING', years: [2025, 2026] }] } },
};

describe('Bilan annuel', () => {
  it('produit une ébauche sans IA, fidèle aux rapports', () => {
    const c = fallbackContent(computed);
    expect(c.global.summary).toContain('2 exercices');
    expect(c.global.summary).toContain('63 %');
    expect(c.global.keyMessages[0]).toContain('Tour A');
    expect(c.buildings.b1.recommendations).toEqual(['Afficher le point de rassemblement.']);
    expect(c.buildings.b2.weaknesses[0]).toContain('Communications et radio');
  });

  it('donne à CORO AI les données du parc et la consigne de ne pas classer', () => {
    const prompt = buildAnnualPrompt(computed);
    expect(prompt).toContain('### Bâtiment b1 — Tour A');
    expect(prompt).toContain('8 min 36 s');
    expect(prompt).toContain('Ne classe pas les bâtiments');
  });

  it('ignore un bâtiment inventé par l’IA et garde l’ébauche d’un bâtiment oublié', () => {
    const fb = fallbackContent(computed);
    const c = sanitizeAnnualContent({ summary: 'Résumé.', strengths: ['A'], weaknesses: [], rootCause: '', keyMessages: ['1', '2', '3'], proposals: [], buildings: [{ buildingId: 'b1', strengths: ['Fort'], weaknesses: [], recommendations: [] }, { buildingId: 'inconnu', strengths: ['x'], weaknesses: [], recommendations: [] }] }, fb, ['b1', 'b2']);
    expect(Object.keys(c.buildings).sort()).toEqual(['b1', 'b2']);
    expect(c.buildings.b1.strengths).toEqual(['Fort']);
    expect(c.buildings.b2).toEqual(fb.buildings.b2);
    expect(c.meta?.aiStatus).toBe('READY');
  });

  it('retrouve un bâtiment désigné par son nom ou par « id — nom »', () => {
    const fb = fallbackContent(computed);
    const c = sanitizeAnnualContent({ buildings: [
      { buildingId: 'b1 — Tour A', strengths: ['Par id'], weaknesses: [], recommendations: [] },
      { buildingId: 'Tour B', strengths: ['Par nom'], weaknesses: [], recommendations: [] },
    ] }, fb, ['b1', 'b2'], { b1: 'Tour A', b2: 'Tour B' });
    expect(c.buildings.b1.strengths).toEqual(['Par id']);
    expect(c.buildings.b2.strengths).toEqual(['Par nom']);
  });

  it('borne le contenu modifié par le conseiller aux bâtiments du bilan', () => {
    const c = sanitizeEditedContent({ global: { summary: 'S', strengths: ['a', '', 'b'] }, buildings: { b1: { strengths: ['x'] }, autre: { strengths: ['y'] } } }, ['b1', 'b2'], { aiStatus: 'READY' });
    expect(c.global.strengths).toEqual(['a', 'b']);
    expect(Object.keys(c.buildings)).toEqual(['b1', 'b2']);
  });

  it('met en page le bilan global et l’extrait d’un bâtiment', () => {
    const content = fallbackContent(computed);
    const global = buildGlobalReviewDocument(computed, content, { organizationName: 'Firme', logoDataUri: null }, { versionNumber: 1 });
    expect(global.html).toContain('CLIENT DÉMO — BILAN 2026'.replace('CLIENT DÉMO', 'Client Démo'));
    expect(global.html).toContain('Correctifs techniques à faire suivre');
    expect(global.html).toContain('URGENT');
    expect(global.html).toContain('environ 1 500');
    expect(global.footerTemplate).toContain('Version 1');
    const building = buildBuildingReviewDocument(computed, content, 'b1', { organizationName: 'Firme', logoDataUri: null });
    expect(building.html).toContain('Tour A');
    expect(building.html).not.toContain('Tour B');
    expect(building.html).toContain('Récurrente');
    expect(() => buildBuildingReviewDocument(computed, content, 'zz', { organizationName: 'F', logoDataUri: null })).toThrow();
  });

  it('une signature fait foi sur une demande de correction', () => {
    expect(decisionStatus([])).toBe('PENDING');
    expect(decisionStatus([{ decision: 'CHANGES_REQUESTED' }])).toBe('CHANGES_REQUESTED');
    expect(decisionStatus([{ decision: 'CHANGES_REQUESTED' }, { decision: 'SIGNED' }])).toBe('SIGNED');
  });
});
