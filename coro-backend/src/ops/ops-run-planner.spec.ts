import { normalizeDefinition } from './ops-definition';
import { coordinatorPreview, coveredSentinelleRoles, evaluateCondition, isBusinessHours, laneAssignment, localClock, nextTransitions, runFinished } from './ops-run-planner';

const def = normalizeDefinition({
  lanes: [{ roleCode: 'ROLE-CU', label: 'CU' }, { roleCode: 'ROLE-ACC', label: 'ACC' }, { roleCode: 'ROLE-RPR', label: 'RPR' }],
  steps: [
    { id: 'cu1', kind: 'TASK', lane: 'ROLE-CU', title: 'Poste', text: 'Aller au poste', origin: { type: 'PLAN' }, after: [] },
    { id: 'c', kind: 'CONDITION', lane: 'SYSTEM', title: 'Accompagnateur ?', origin: { type: 'EDITOR' }, after: [{ stepId: 'cu1' }], condition: { predicate: 'ROLE_PRESENT', roleCode: 'ROLE-ACC' } },
    { id: 'acc', kind: 'TASK', lane: 'ROLE-ACC', title: 'Accompagner', origin: { type: 'PLAN' }, after: [{ stepId: 'c', when: 'YES' }] },
    { id: 'deleg', kind: 'TASK', lane: 'ROLE-CU', title: 'Déléguer', origin: { type: 'EDITOR' }, after: [{ stepId: 'c', when: 'NO' }] },
    { id: 'rpr', kind: 'TASK', lane: 'ROLE-RPR', title: 'Décompte', origin: { type: 'PLAN' }, after: [{ stepId: 'acc' }, { stepId: 'deleg' }] },
  ],
});
const ctx = (over: any = {}) => ({ isExercise: false, originFloor: null, alarmStage: null, presentRoles: new Set<string>(), occupants: 0, localHour: 10, localWeekday: 2, ...over });

describe('CORO Ops — planificateur', () => {
  it('démarre les entrées, puis suit la branche retenue et ignore l’autre', () => {
    const st: any = Object.fromEntries(def.steps.map((s) => [s.id, { status: 'WAITING' }]));
    expect(nextTransitions(def, st)).toEqual({ activate: ['cu1'], skip: [] });
    st.cu1 = { status: 'DONE' };
    expect(nextTransitions(def, st).activate).toEqual(['c']);
    st.c = { status: 'DONE', outcome: 'NO' };
    expect(nextTransitions(def, st)).toEqual({ activate: ['deleg'], skip: ['acc'] });
    st.acc = { status: 'SKIPPED' };
    st.deleg = { status: 'ACTIVE' };
    expect(nextTransitions(def, st)).toEqual({ activate: [], skip: [] });
    st.deleg = { status: 'DONE' };
    expect(nextTransitions(def, st)).toEqual({ activate: ['rpr'], skip: [] });
    st.rpr = { status: 'DONE' };
    expect(runFinished(def, st)).toBe(true);
  });

  it('ignore en cascade ce qui ne dépend que de branches écartées', () => {
    const st: any = { cu1: { status: 'DONE' }, c: { status: 'DONE', outcome: 'YES' }, acc: { status: 'SKIPPED' }, deleg: { status: 'SKIPPED' }, rpr: { status: 'WAITING' } };
    expect(nextTransitions(def, st)).toEqual({ activate: [], skip: ['rpr'] });
  });

  it('évalue les conditions sur la situation réelle', () => {
    const cond = def.steps.find((s) => s.id === 'c')!;
    expect(evaluateCondition(cond, ctx())).toBe(false);
    expect(evaluateCondition(cond, ctx({ presentRoles: new Set(['PNA_ESCORT']) }))).toBe(true);
    const mk = (condition: any) => ({ ...cond, condition });
    expect(evaluateCondition(mk({ predicate: 'IS_EXERCISE' }), ctx({ isExercise: true }))).toBe(true);
    expect(evaluateCondition(mk({ predicate: 'ORIGIN_FLOOR_KNOWN' }), ctx({ originFloor: ' 3 ' }))).toBe(true);
    expect(evaluateCondition(mk({ predicate: 'ALARM_STAGE_GENERAL' }), ctx({ alarmStage: 'ALERT' }))).toBe(false);
    expect(evaluateCondition(mk({ predicate: 'OCCUPANTS_AT_LEAST', minimum: 50 }), ctx({ occupants: 49 }))).toBe(false);
    expect(evaluateCondition(mk({ predicate: 'OUTSIDE_BUSINESS_HOURS' }), ctx({ localHour: 22 }))).toBe(true);
    expect(isBusinessHours(10, 6)).toBe(false);
  });

  it('console pour le coordonnateur et l’agent, membres pour les autres rôles', () => {
    expect(laneAssignment('ROLE-CU')).toEqual({ mode: 'CONSOLE' });
    expect(laneAssignment('ROLE-AS')).toEqual({ mode: 'CONSOLE' });
    expect(laneAssignment('ROLE-RM')).toEqual({ mode: 'MEMBER', sentinelleRole: 'MECHANICAL_LEAD' });
    expect(laneAssignment('ROLE-RS')).toEqual({ mode: 'MEMBER', sentinelleRole: 'SECTOR_WARDEN' });
    expect(laneAssignment('ROLE-BRI')).toEqual({ mode: 'MEMBER', sentinelleRole: 'BRIGADIER' });
    expect(laneAssignment('ROLE-ALT')).toEqual({ mode: 'CONSOLE' });
    expect(laneAssignment('ROLE-ACC')).toEqual({ mode: 'MEMBER', sentinelleRole: 'PNA_ESCORT' });
    expect([...coveredSentinelleRoles(def)].sort()).toEqual(['ASSEMBLY_WARDEN', 'PNA_ESCORT']);
    expect(coordinatorPreview(def, 'OPS-v1').map((s) => s.stepText)).toEqual(['Aller au poste', 'Déléguer']);
  });

  it('heure locale du bâtiment', () => {
    const clock = localClock('America/Toronto', new Date('2026-12-14T15:00:00Z'));
    expect(clock).toEqual({ hour: 10, weekday: 1 });
  });
});
