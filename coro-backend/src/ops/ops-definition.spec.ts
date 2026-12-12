import { layoutDefinition, normalizeDefinition, planStepsChangedByClient, summarizeDefinition } from './ops-definition';
import { definitionFromProcedure, isHeadingStep, pickPlanProcedure, planProceduresFromContent, roleLabelsFromPlan, shortTitle } from './ops-generate';
import { P004_ALARME_INCENDIE } from '../generator/procedures/p004_alarme_incendie';

const task = (id: string, lane: string, after: any[] = [], extra: any = {}) => ({ id, kind: 'TASK', lane, title: id, origin: { type: 'EDITOR' }, after, ...extra });

describe('CORO Ops — définition', () => {
  it('refuse une boucle, un lien inconnu et une condition sans branche', () => {
    expect(() => normalizeDefinition({ steps: [task('a', 'R', [{ stepId: 'b' }]), task('b', 'R', [{ stepId: 'a' }])] })).toThrow(/boucle/);
    expect(() => normalizeDefinition({ steps: [task('a', 'R', [{ stepId: 'zz' }])] })).toThrow(/n’existe plus/);
    expect(() => normalizeDefinition({ steps: [{ id: 'c', kind: 'CONDITION', lane: 'SYSTEM', title: 'c', after: [], condition: { predicate: 'IS_EXERCISE' } }] })).toThrow(/mener/);
    expect(() => normalizeDefinition({ steps: [{ id: 'c', kind: 'CONDITION', lane: 'SYSTEM', title: 'c', after: [], condition: { predicate: 'IS_EXERCISE' } }, task('a', 'R', [{ stepId: 'c' }])] })).toThrow(/branche/);
    expect(() => normalizeDefinition({ steps: [task('a', 'R'), task('b', 'R', [{ stepId: 'a', when: 'YES' }])] })).toThrow(/Seule une condition/);
  });

  it('borne les délais d’accusé et normalise les attentes', () => {
    const def = normalizeDefinition({
      steps: [
        task('a', 'R', [], { ackSeconds: 5, escalation: ['OPERATOR', 'OPERATOR', 'NOPE'] }),
        { id: 'w', kind: 'WAIT', lane: 'R', title: 'Attendre', after: [{ stepId: 'a' }], wait: { mode: 'DURATION', seconds: 120 } },
      ],
    });
    expect(def.steps[0].ackSeconds).toBe(30);
    expect(def.steps[0].escalation).toEqual(['OPERATOR']);
    expect(def.steps[1].wait).toEqual({ mode: 'DURATION', seconds: 120 });
    expect(def.lanes.map((l) => l.roleCode)).toEqual(['R']);
  });

  it('dispose les étapes par profondeur et par couloir', () => {
    const def = normalizeDefinition({
      lanes: [{ roleCode: 'A', label: 'A' }, { roleCode: 'B', label: 'B' }],
      steps: [
        task('a1', 'A'),
        { id: 'c', kind: 'CONDITION', lane: 'SYSTEM', title: 'Exercice ?', after: [{ stepId: 'a1' }], condition: { predicate: 'IS_EXERCISE' } },
        task('b1', 'B', [{ stepId: 'c', when: 'NO' }]),
        task('a2', 'A', [{ stepId: 'a1' }]),
      ],
    });
    const layout = layoutDefinition(def);
    expect(layout.lanes[0].roleCode).toBe('SYSTEM');
    expect(layout.positions.a1).toEqual({ lane: 1, column: 0 });
    expect(layout.positions.c.column).toBe(1);
    expect(layout.positions.b1.column).toBe(2);
    expect(layout.positions.a2).toEqual({ lane: 1, column: 1 });
    expect(summarizeDefinition(def)).toMatchObject({ steps: 4, conditions: 1, tasks: 3 });
  });

  it('repère une étape du plan retirée ou réécrite par le client', () => {
    const before = normalizeDefinition({ steps: [{ ...task('p', 'R'), origin: { type: 'PLAN' }, text: 'Texte' }, task('e', 'R', [{ stepId: 'p' }])] });
    const fine = normalizeDefinition({ steps: [{ ...task('p', 'R'), origin: { type: 'PLAN' }, text: 'Texte', ackSeconds: 300 }] });
    expect(planStepsChangedByClient(before, fine)).toEqual([]);
    const rewritten = normalizeDefinition({ steps: [{ ...task('p', 'R'), origin: { type: 'PLAN' }, text: 'Autre' }] });
    expect(planStepsChangedByClient(before, rewritten)).toEqual(['p']);
    expect(planStepsChangedByClient(before, normalizeDefinition({ steps: [task('e', 'R')] }))).toEqual(['p']);
  });
});

describe('CORO Ops — génération à partir du plan', () => {
  it('fait un couloir par rôle de P004, accusé sur la première étape, intertitres en attentes', () => {
    const def = definitionFromProcedure(P004_ALARME_INCENDIE as any, { originType: 'PLAN', address: '1 rue Test, Montréal' });
    const lanes = def.lanes.map((l) => l.roleCode);
    expect(lanes).toEqual(expect.arrayContaining(['ROLE-AS', 'ROLE-CU', 'ROLE-RPR', 'ROLE-SS', 'ROLE-ACC']));
    expect(lanes).not.toContain('ROLE-OCC');
    const cu = def.steps.filter((s) => s.lane === 'ROLE-CU');
    expect(cu[0].after).toEqual([]);
    expect(cu[0].ackSeconds).toBe(120);
    expect(cu[0].escalation).toEqual(['ALTERNATE', 'OPERATOR', 'BUILDING_MANAGER']);
    expect(cu[1].ackSeconds).toBeNull();
    expect(cu[1].after).toEqual([{ stepId: cu[0].id }]);
    expect(cu[0].origin).toMatchObject({ type: 'PLAN', procedureCode: 'P004', roleCode: 'ROLE-CU' });
    const as = def.steps.filter((s) => s.lane === 'ROLE-AS');
    expect(as.some((s) => s.kind === 'WAIT' && /Réintégration/.test(s.title))).toBe(true);
    expect(as.find((s) => /9-1-1/.test(s.text ?? ''))?.text).toContain('1 rue Test, Montréal');
    expect(def.steps.every((s) => !/\*\*/.test(s.title + (s.text ?? '')))).toBe(true);
  });

  it('choisit la procédure du plan par type d’incident (bureaux puis industriel)', () => {
    const procs = [{ code: 'P102', roleSections: [{ roleCode: 'ROLE-CU', steps: [{ textFR: 'x' }] }] }];
    expect(pickPlanProcedure(procs, 'FIRE_ALARM')?.code).toBe('P102');
    expect(pickPlanProcedure(procs, 'GAS_LEAK')).toBeNull();
    expect(pickPlanProcedure([{ code: 'P113', roleSections: [{ roleCode: 'ROLE-OCC', steps: [] }] }], 'FIRE_ALARM')).toBeNull();
  });

  it('reprend un rôle renommé dans l’organigramme, pas un nom officiel en majuscules', () => {
    const labels = roleLabelsFromPlan({ module3: { roles: [
      { roleCode: 'ROLE-CU', label: "COORDONNATEUR D'URGENCE", isActive: true },
      { roleCode: 'ROLE-RS', label: "RESPONSABLE D'ÉTAGE", isActive: true },
    ] } });
    expect(labels).toEqual({ 'ROLE-RS': "Responsable d'étage" });
  });

  it('lit les procédures du plan enregistré (module 4 de modules_fr, sinon module4)', () => {
    const p = { code: 'P004', roleSections: [] };
    expect(planProceduresFromContent({ module4: { customProcedureIds: [] }, modules_fr: [{ moduleNumber: 3 }, { moduleNumber: 4, procedures: [p] }] })).toEqual([p]);
    expect(planProceduresFromContent({ module4: { procedures: [p] } })).toEqual([p]);
    expect(planProceduresFromContent(null)).toEqual([]);
  });

  it('titres et intertitres', () => {
    expect(isHeadingStep({ textFR: '**Post-événement**' })).toBe(true);
    expect(isHeadingStep({ textFR: '**Vérifiez** les portes.' })).toBe(false);
    expect(shortTitle('Contactez le 9-1-1 et fournissez : l’adresse.')).toBe('Contactez le 9-1-1 et fournissez');
  });
});
