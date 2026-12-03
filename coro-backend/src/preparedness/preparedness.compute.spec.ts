import { activityState, buildEvolution, buildYear, RawActivity, RawReport } from './preparedness.compute';
import { missingForSubmission } from '../exercise-reports/exercise-report-readiness';
import { sanitizeProposal } from '../exercise-reports/exercise-prefill';

const today = new Date('2026-10-15T12:00:00');
const d = (s: string) => new Date(`${s}T10:00:00`);
const act = (id: string, projectId: string, over: Partial<RawActivity> = {}): RawActivity => ({
  id, projectId, type: 'formation', label: 'Formation', scheduledDate: null, reportedDate: null,
  status: 'a_faire', activityType: { code: 'FORM_EQ', nameFR: 'Formation équipe d’urgence' }, ...over,
});
const report = (over: Partial<RawReport>): RawReport => ({
  id: 'r', buildingId: 'b1', activityId: 'x', projectYear: 2026, type: 'EVACUATION', status: 'PUBLISHED',
  occurredAt: d('2026-05-20'), scheduledAt: null, globalRating: 'Satisfaisant', evacuationSeconds: 480,
  occupantCount: 200, occupantCountNote: null, findings: [], ...over,
});

describe('Avancement du portefeuille', () => {
  it('classe les activités : réalisée, en retard, planifiée, à planifier, annulée exclue', () => {
    const t = new Date('2026-10-15');
    expect(activityState(act('a', 'p', { status: 'termine' }), t)).toBe('DONE');
    expect(activityState(act('a', 'p', { status: 'fait' }), t)).toBe('DONE');
    expect(activityState(act('a', 'p', { scheduledDate: d('2026-09-01') }), t)).toBe('LATE');
    expect(activityState(act('a', 'p', { scheduledDate: d('2026-09-01'), reportedDate: d('2026-11-01'), status: 'reporte' }), t)).toBe('PLANNED');
    expect(activityState(act('a', 'p'), t)).toBe('UNSCHEDULED');
    expect(activityState(act('a', 'p', { status: 'annule' }), t)).toBeNull();
  });

  it('calcule l’année par bâtiment sans classement et compte les lacunes récurrentes du parc', () => {
    const y = buildYear({
      year: 2026,
      today,
      buildings: [
        { id: 'b2', name: 'Tour B', address: null, city: null },
        { id: 'b1', name: 'Tour A', address: null, city: null },
      ],
      projects: [
        { id: 'p1', buildingId: 'b1', year: 2026, documentType: 'PMU' },
        { id: 'p2', buildingId: 'b2', year: 2026, documentType: 'PMU' },
        { id: 'p0', buildingId: 'b1', year: 2025, documentType: 'PMU' },
      ],
      activities: [
        act('a1', 'p1', { status: 'termine', scheduledDate: d('2026-03-01') }),
        act('a2', 'p1', { scheduledDate: d('2026-09-01') }),
        act('a3', 'p1', { scheduledDate: d('2026-12-01') }),
        act('a4', 'p2', { status: 'annule' }),
        act('old', 'p0', { status: 'termine' }),
      ],
      reports: [
        report({ id: 'r1', buildingId: 'b1', activityId: 'a1', findings: [
          { id: 'f1', type: 'GAP', title: 'L1', description: 'x', category: 'ASSEMBLY_POINT', urgent: false, verifyBy: null },
          { id: 'f2', type: 'GAP', title: 'L2', description: 'x', category: 'ELEVATORS', urgent: true, verifyBy: 'Fournisseur d’ascenseur' },
          { id: 'f3', type: 'GAP', title: 'L3', description: 'x', category: null, urgent: false, verifyBy: null },
        ] }),
        report({ id: 'r2', buildingId: 'b2', activityId: 'zz', evacuationSeconds: 1980, findings: [
          { id: 'f4', type: 'GAP', title: 'L1', description: 'x', category: 'ASSEMBLY_POINT', urgent: false, verifyBy: null },
        ] }),
      ],
      openActionsByBuilding: new Map([['b1', 2]]),
      assessments: new Map([['b1', { rating: 4, comment: 'Bien' }]]),
    });
    expect(y.buildings.map((b) => b.name)).toEqual(['Tour A', 'Tour B']);
    const a = y.buildings[0];
    expect(a.progress).toEqual({ done: 1, total: 3, late: 1, planned: 1, unscheduled: 0, percent: 33 });
    expect(a.activities[0].report).toEqual({ id: 'r1', status: 'PUBLISHED', rating: 'Satisfaisant' });
    expect(a.urgentFixes).toBe(1);
    expect(a.technicalFixes).toBe(1);
    expect(a.openActions).toBe(2);
    expect(a.assessment).toEqual({ rating: 4, comment: 'Bien' });
    expect(a.lastExercise).toMatchObject({ rating: 'Satisfaisant', evacuationSeconds: 480, occupants: '200' });
    expect(y.buildings[1].progress.total).toBe(0);
    expect(y.summary.recurringGaps[0]).toMatchObject({ category: 'ASSEMBLY_POINT', buildings: 2 });
    expect(y.summary.unclassifiedGaps).toBe(1);
    expect(y.summary.evacuationsUnder10Min).toBe(1);
    expect(y.summary.buildingsLate).toBe(1);
  });

  it('compte comme réalisé un exercice dont le rapport est publié', () => {
    const y = buildYear({
      year: 2026, today, buildings: [{ id: 'b1', name: 'Tour A', address: null, city: null }],
      projects: [{ id: 'p1', buildingId: 'b1', year: 2026, documentType: 'PMU' }],
      activities: [act('ex', 'p1', { scheduledDate: d('2026-05-01') })],
      reports: [report({ id: 'r', activityId: 'ex', occurredAt: d('2026-05-20') })],
      openActionsByBuilding: new Map(), assessments: new Map(),
    });
    expect(y.buildings[0].activities[0]).toMatchObject({ state: 'DONE' });
    expect(y.buildings[0].activities[0].date?.slice(0, 10)).toBe('2026-05-20');
    expect(y.buildings[0].progress.late).toBe(0);
  });

  it('suit les lacunes d’une année à l’autre : récurrente, réglée, nouvelle', () => {
    const gap = (id: string, category: string) => ({ id, type: 'GAP', title: id, description: id, category, urgent: false, verifyBy: null });
    const e = buildEvolution({
      years: [2025, 2026],
      today,
      building: { id: 'b1', name: 'Tour A', address: null, city: null },
      projects: [
        { id: 'p25', buildingId: 'b1', year: 2025, documentType: 'PMU' },
        { id: 'p26', buildingId: 'b1', year: 2026, documentType: 'PMU' },
      ],
      activities: [],
      reports: [
        report({ id: 'r25', projectYear: 2025, findings: [gap('g1', 'ASSEMBLY_POINT'), gap('g2', 'HEADCOUNT')], recommendations: [{ findingId: 'g1', text: 'Afficher le point' }] }),
        report({ id: 'r26', projectYear: 2026, findings: [gap('g3', 'ASSEMBLY_POINT'), gap('g4', 'REENTRY')] }),
      ],
    });
    const trend = Object.fromEntries(e.gapTrends.map((g) => [g.category, g.trend]));
    expect(trend).toEqual({ ASSEMBLY_POINT: 'RECURRING', REENTRY: 'NEW', HEADCOUNT: 'RESOLVED' });
    expect(e.previousRecommendations).toEqual([
      { reportId: 'r25', text: 'Afficher le point', category: 'ASSEMBLY_POINT', stillObserved: true },
    ]);
  });
});

describe('Rapport prêt à soumettre', () => {
  it('exige date, cote, temps, occupants et lacunes classées pour une évacuation', () => {
    expect(missingForSubmission({ type: 'EVACUATION', findings: [{ type: 'GAP', category: null }] })).toEqual([
      'la date et l’heure de l’exercice',
      'la cote globale',
      'le temps d’évacuation',
      'le nombre d’occupants évacués (ou une estimation)',
      'la catégorie d’une lacune',
    ]);
    expect(missingForSubmission({
      type: 'EVACUATION', occurredAt: new Date(), globalRating: 'Excellent', evacuationSeconds: 300,
      occupantCountNote: 'environ 1 500', findings: [{ type: 'GAP', category: 'HEADCOUNT' }, { type: 'POSITIVE', category: null }],
    })).toEqual([]);
    expect(missingForSubmission({ type: 'TABLETOP', occurredAt: new Date(), globalRating: 'Satisfaisant' })).toEqual([]);
  });

  it('CORO AI propose la catégorie ; urgence et vérification seulement pour un correctif technique', () => {
    const p = sanitizeProposal({
      occupantCount: 250, evacuationSeconds: 360, occupantCountNote: null,
      gaps: [
        { ref: 'L1', title: 'Porte bloquée', description: 'x', category: 'EXITS_DOORS', urgent: true, verifyBy: 'Gestionnaire' },
        { ref: 'L2', title: 'Décompte', description: 'x', category: 'HEADCOUNT', urgent: true, verifyBy: 'Gestionnaire' },
        { ref: 'L3', title: 'Inconnue', description: 'x', category: 'PAS_UNE_CATEGORIE' },
      ],
    }, 1);
    expect(p.occupantCount).toBe(250);
    expect(p.evacuationSeconds).toBe(360);
    expect(p.gaps.map((g) => [g.category, g.urgent, g.verifyBy])).toEqual([
      ['EXITS_DOORS', true, 'Gestionnaire'],
      ['HEADCOUNT', false, null],
      [null, false, null],
    ]);
  });
});
