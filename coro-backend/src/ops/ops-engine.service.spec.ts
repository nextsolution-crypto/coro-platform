jest.mock('@prisma/client', () => ({ Prisma: {} }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../platform-monitor/platform-monitor', () => ({ PlatformMonitor: { track: (_: string, fn: any) => fn() } }));
jest.mock('../occupancy/incident-notification-dispatcher.service', () => ({ IncidentNotificationDispatcherService: class {} }));

import { OpsEngineService } from './ops-engine.service';
import { normalizeDefinition } from './ops-definition';

// ── Petite base en mémoire (égalité, { in }, { not: null }, { lte }) ──
function matches(row: any, where: any = {}): boolean {
  return Object.entries(where).every(([k, v]: [string, any]) => {
    if (k === 'run') return true;
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v) return v.in.includes(row[k]);
      if ('not' in v) return v.not === null ? row[k] != null : row[k] !== v.not;
      if ('lte' in v) return row[k] != null && row[k] <= v.lte;
      return true;
    }
    return row[k] === v;
  });
}
function table(rows: any[] = []) {
  let n = rows.length;
  return {
    rows,
    findFirst: jest.fn(async ({ where }: any = {}) => rows.find((r) => matches(r, where)) ?? null),
    findUnique: jest.fn(async ({ where }: any) => rows.find((r) => matches(r, where)) ?? null),
    findMany: jest.fn(async ({ where }: any = {}) => rows.filter((r) => matches(r, where))),
    count: jest.fn(async ({ where }: any = {}) => rows.filter((r) => matches(r, where)).length),
    create: jest.fn(async ({ data }: any) => { const row = { id: `id${++n}`, status: 'PENDING', ...data }; rows.push(row); return row; }),
    createMany: jest.fn(async ({ data }: any) => { for (const d of data) rows.push({ id: `id${++n}`, status: 'WAITING', lockVersion: 0, ...d }); return { count: data.length }; }),
    update: jest.fn(async ({ where, data }: any) => { const r = rows.find((x) => matches(x, where)); Object.assign(r, strip(data)); return r; }),
    updateMany: jest.fn(async ({ where, data }: any) => { const hit = rows.filter((x) => matches(x, where)); hit.forEach((r) => Object.assign(r, strip(data, r))); return { count: hit.length }; }),
  };
}
function strip(data: any, row?: any) {
  const out: any = {};
  for (const [k, v] of Object.entries(data)) out[k] = v && typeof v === 'object' && 'increment' in (v as any) ? (row?.[k] ?? 0) + (v as any).increment : v;
  return out;
}

const definition = normalizeDefinition({
  lanes: [{ roleCode: 'ROLE-CU', label: 'CU' }, { roleCode: 'ROLE-ACC', label: 'ACC' }, { roleCode: 'ROLE-SS', label: 'SS' }],
  steps: [
    { id: 'cu1', kind: 'TASK', lane: 'ROLE-CU', title: 'Aller au poste', origin: { type: 'PLAN' }, after: [], ackSeconds: 120, escalation: ['ALTERNATE', 'OPERATOR'] },
    { id: 'ss1', kind: 'TASK', lane: 'ROLE-SS', title: 'Dégager la sortie', origin: { type: 'PLAN' }, after: [], ackSeconds: 120, escalation: ['ALTERNATE'], originFloorFirst: true },
    { id: 'c', kind: 'CONDITION', lane: 'SYSTEM', title: 'Accompagnateur présent ?', origin: { type: 'EDITOR' }, after: [{ stepId: 'cu1' }], condition: { predicate: 'ROLE_PRESENT', roleCode: 'ROLE-ACC' } },
    { id: 'acc', kind: 'TASK', lane: 'ROLE-ACC', title: 'Accompagner', origin: { type: 'PLAN' }, after: [{ stepId: 'c', when: 'YES' }] },
    { id: 'w', kind: 'WAIT', lane: 'SYSTEM', title: 'Laisser passer 5 min', origin: { type: 'EDITOR' }, after: [{ stepId: 'c', when: 'NO' }], wait: { mode: 'DURATION', seconds: 300 } },
  ],
});

function setup() {
  const db: any = {
    building: table([{ id: 'b1', organizationId: 'o', name: 'Tour A', timeZone: 'America/Toronto', client: { opsEngineEnabled: true } }]),
    opsProtocol: table([{ id: 'p1', organizationId: 'o', buildingId: 'b1', key: 'incident:FIRE_ALARM', archivedAt: null, activeVersionId: 'v1' }]),
    opsProtocolVersion: table([{ id: 'v1', protocolId: 'p1', status: 'APPROVED', versionNumber: 3, definition }]),
    opsRun: table(),
    opsRunStep: table(),
    incidentLog: table(),
    incidentTask: table(),
    incidentEvent: table([{ id: 'i1', organizationId: 'o', buildingId: 'b1', isExercise: true, originFloor: '3', alarmStage: null, status: 'ACTIVE' }]),
    occupancyRecord: table([{ buildingId: 'b1', status: 'IN', type: 'EMPLOYE', employeeId: 'e1' }, { buildingId: 'b1', status: 'IN', type: 'EMPLOYE', employeeId: 'e2' }]),
    buildingEmployee: table([
      { id: 'e1', buildingId: 'b1', isActive: true, isEmergencyMember: true, firstName: 'Ana', lastName: 'B', email: 'ana@x', emergencyRoles: [{ role: 'EXIT_WARDEN', assignType: 'PRIMARY', priority: 1 }] },
      { id: 'e2', buildingId: 'b1', isActive: true, isEmergencyMember: true, firstName: 'Luc', lastName: 'C', email: 'luc@x', emergencyRoles: [{ role: 'COORDINATOR', assignType: 'PRIMARY', priority: 1 }] },
    ]),
  };
  db.$transaction = jest.fn(async (fn: any) => fn(db));
  const runFind = db.opsRun.findUnique;
  db.opsRun.findUnique = jest.fn(async (args: any) => {
    const r = await runFind(args);
    return r && { ...r, steps: db.opsRunStep.rows.filter((s: any) => s.runId === r.id) };
  });
  const sent: any[] = [];
  const dispatcher: any = { enqueue: jest.fn(async (input: any) => { sent.push(input); }) };
  return { db, sent, engine: new OpsEngineService(db, dispatcher) };
}

describe('CORO Ops — moteur d’exécution', () => {
  it('choisit la version approuvée seulement si la bascule du client est ouverte', async () => {
    const { db, engine } = setup();
    expect((await engine.activeVersionFor('o', 'b1', 'FIRE_ALARM'))?.versionNumber).toBe(3);
    expect(await engine.activeVersionFor('o', 'b1', 'GAS_LEAK')).toBeNull();
    db.building.rows[0].client.opsEngineEnabled = false;
    expect(await engine.activeVersionFor('o', 'b1', 'FIRE_ALARM')).toBeNull();
  });

  it('démarre : console pour le coordonnateur, étape et avis pour le surveillant ; puis suit la branche « non »', async () => {
    const { db, sent, engine } = setup();
    const version = (await engine.activeVersionFor('o', 'b1', 'FIRE_ALARM'))!;
    await engine.createRun(db, db.incidentEvent.rows[0], version, true);
    const tasks = db.incidentTask.rows;
    const cu = tasks.find((t: any) => t.stepId === 'ops:cu1');
    const ss = tasks.find((t: any) => t.stepId === 'ops:ss1');
    expect(cu).toMatchObject({ employeeId: null, isCoordinatorStep: true, role: 'COORDINATOR' });
    expect(cu.ackDeadlineAt).toBeInstanceOf(Date);
    expect(ss).toMatchObject({ employeeId: 'e1', role: 'EXIT_WARDEN', isCoordinatorStep: false });
    expect(ss.stepText).toContain('étage d’origine : 3');
    expect(sent.map((s) => s.envelope.destination)).toEqual(['ana@x']);
    expect(sent[0].envelope.subject).toMatch(/^\[EXERCICE \/ DRILL\] CORO — Dégager la sortie/);

    // Le coordonnateur termine son étape : la condition est évaluée (personne d'accompagnateur → non).
    cu.status = 'COMPLETED';
    cu.opsRunStepId = db.opsRunStep.rows.find((r: any) => r.stepId === 'cu1').id;
    db.incidentTask.findUnique.mockImplementationOnce(async () => cu);
    await engine.onTaskCompleted(cu.id);
    const state = Object.fromEntries(db.opsRunStep.rows.map((r: any) => [r.stepId, r.status]));
    expect(state).toMatchObject({ cu1: 'DONE', c: 'DONE', acc: 'SKIPPED', w: 'ACTIVE', ss1: 'ACTIVE' });
    expect(db.incidentLog.rows.map((l: any) => l.action)).toEqual(expect.arrayContaining(['Condition « Accompagnateur présent ? » : non', 'Étape non requise : Accompagner']));

    // L'attente de 5 min se termine par la tâche programmée.
    const wait = db.opsRunStep.rows.find((r: any) => r.stepId === 'w');
    wait.dueAt = new Date(Date.now() - 1000);
    db.opsRunStep.findMany.mockImplementationOnce(async () => [{ ...wait, run: { incidentEventId: 'i1', versionId: 'v1' } }]);
    expect((await engine.tickRun()).finished).toBe(1);
    expect(wait.status).toBe('DONE');

    // Le surveillant termine : tout est fait, le déroulement se clôt.
    ss.status = 'COMPLETED';
    ss.opsRunStepId = db.opsRunStep.rows.find((r: any) => r.stepId === 'ss1').id;
    db.incidentTask.findUnique.mockImplementationOnce(async () => ss);
    await engine.onTaskCompleted(ss.id);
    expect(db.opsRun.rows[0].status).toBe('COMPLETED');
  });

  it('en pré-alerte, rien ne démarre avant la confirmation ; l’annulation clôt le déroulement', async () => {
    const { db, sent, engine } = setup();
    const version = (await engine.activeVersionFor('o', 'b1', 'FIRE_ALARM'))!;
    await engine.createRun(db, db.incidentEvent.rows[0], version, false);
    expect(db.incidentTask.rows).toHaveLength(0);
    expect([...(await engine.coveredRolesForIncident(db, 'i1'))].sort()).toEqual(['EXIT_WARDEN', 'PNA_ESCORT']);
    await engine.cancelForIncident(db, 'i1', 'PRE_ALERT_CANCELLED');
    expect(db.opsRun.rows[0].status).toBe('CANCELLED');
    expect(db.opsRunStep.rows.every((r: any) => r.status === 'CANCELLED')).toBe(true);
    expect(sent).toHaveLength(0);
  });

  it('sans membre présent pour un rôle, l’étape va à la console pour délégation', async () => {
    const { db, engine } = setup();
    db.occupancyRecord.rows.splice(0, 1); // le surveillant n'est pas là
    const version = (await engine.activeVersionFor('o', 'b1', 'FIRE_ALARM'))!;
    await engine.createRun(db, db.incidentEvent.rows[0], version, true);
    const ss = db.incidentTask.rows.find((t: any) => t.stepId === 'ops:ss1');
    expect(ss).toMatchObject({ employeeId: null, isCoordinatorStep: true });
    expect(ss.title).toMatch(/^À déléguer — SS : /);
    expect(ss.stepText).toMatch(/^À déléguer — SS : /);
  });

  it('relais radio : l’étape va à la console, sans lien ni avis, avec un rappel de silence', async () => {
    const { db, sent, engine } = setup();
    db.buildingEmployee.rows[0].radioRelay = true;
    const version = (await engine.activeVersionFor('o', 'b1', 'FIRE_ALARM'))!;
    await engine.createRun(db, db.incidentEvent.rows[0], version, true);
    const ss = db.incidentTask.rows.find((t: any) => t.stepId === 'ops:ss1');
    expect(ss).toMatchObject({ employeeId: 'e1', isCoordinatorStep: true, viaRadio: true, ackToken: null, ackDeadlineAt: null, nextEscalationAt: null });
    expect(ss.title).toMatch(/^Par radio — SS \(Ana B\.\) : Dégager la sortie/);
    expect(sent).toHaveLength(0);
    const row = db.opsRunStep.rows.find((r: any) => r.stepId === 'ss1');
    expect(row.dueAt).toBeInstanceOf(Date);
    // Silence : rappel au journal, puis nouveau rappel plus tard.
    row.dueAt = new Date(Date.now() - 1000);
    db.opsRunStep.findMany.mockImplementationOnce(async () => [{ ...row, run: { incidentEventId: 'i1', versionId: 'v1' } }]);
    await engine.tickRun();
    expect(db.incidentLog.rows.map((l: any) => l.action)).toEqual(expect.arrayContaining([expect.stringMatching(/^Sans nouvelles depuis 10 min : « Dégager la sortie »/)]));
    expect(row.status).toBe('ACTIVE');
    expect(row.dueAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('« Je ne peux pas » : l’étape passe au membre suivant du rôle, puis à la console ; personne ne la reçoit deux fois', async () => {
    const { db, sent, engine } = setup();
    db.buildingEmployee.rows.push({ id: 'e3', buildingId: 'b1', isActive: true, isEmergencyMember: true, firstName: 'Zoé', lastName: 'D', email: 'zoe@x', emergencyRoles: [{ role: 'EXIT_WARDEN', assignType: 'ALTERNATE', priority: 1 }] });
    db.occupancyRecord.rows.push({ buildingId: 'b1', status: 'IN', type: 'EMPLOYE', employeeId: 'e3' });
    const version = (await engine.activeVersionFor('o', 'b1', 'FIRE_ALARM'))!;
    await engine.createRun(db, db.incidentEvent.rows[0], version, true);
    const ss = db.incidentTask.rows.find((t: any) => t.stepId === 'ops:ss1');
    ss.lockVersion = 0;
    const firstToken = ss.ackToken;
    // Relations attendues par handOverTask (la petite base ne les joint pas).
    const taskFind = db.incidentTask.findUnique;
    db.incidentTask.findUnique = jest.fn(async (args: any) => { const t = await taskFind(args); return t && { ...t, incidentEvent: { id: 'i1', organizationId: 'o', buildingId: 'b1', isActive: true, status: 'ACTIVE' } }; });
    const stepFind = db.opsRunStep.findUnique;
    db.opsRunStep.findUnique = jest.fn(async (args: any) => { const r = await stepFind(args); return r && { ...r, run: { versionId: 'v1', status: 'RUNNING' } }; });

    const first = await engine.handOverTask(ss.id, 'DECLINED', 'je suis blessé');
    expect(first).toEqual({ ok: true, outcome: 'MEMBER', to: 'Zoé D' });
    expect(ss).toMatchObject({ employeeId: 'e3', isCoordinatorStep: false, status: 'PENDING', declinedByEmployeeIds: ['e1'] });
    expect(ss.ackToken).toBeTruthy();
    expect(ss.ackToken).not.toBe(firstToken);
    expect(sent.map((x) => x.envelope.destination)).toContain('zoe@x');
    expect(db.incidentLog.rows.map((l: any) => l.action)).toEqual(expect.arrayContaining([expect.stringMatching(/ne peut pas faire l’étape « Dégager la sortie » — confiée à Zoé D$/)]));

    const second = await engine.handOverTask(ss.id, 'DECLINED');
    expect(second).toMatchObject({ ok: true, outcome: 'CONSOLE', to: null });
    expect(ss).toMatchObject({ employeeId: null, isCoordinatorStep: true, ackToken: null, declinedByEmployeeIds: ['e1', 'e3'] });
    expect(ss.title).toMatch(/^À déléguer — SS : /);
  });

  it('sans réponse : le suivant seulement si le protocole prévoit le suppléant', async () => {
    const { db, engine } = setup();
    const version = (await engine.activeVersionFor('o', 'b1', 'FIRE_ALARM'))!;
    await engine.createRun(db, db.incidentEvent.rows[0], version, true);
    const ss = db.incidentTask.rows.find((t: any) => t.stepId === 'ops:ss1');
    ss.lockVersion = 0;
    ss.ackPolicySnapshot = { escalation: [] };
    const taskFind = db.incidentTask.findUnique;
    db.incidentTask.findUnique = jest.fn(async (args: any) => { const t = await taskFind(args); return t && { ...t, incidentEvent: { id: 'i1', organizationId: 'o', buildingId: 'b1', isActive: true, status: 'ACTIVE' } }; });
    const stepFind = db.opsRunStep.findUnique;
    db.opsRunStep.findUnique = jest.fn(async (args: any) => { const r = await stepFind(args); return r && { ...r, run: { versionId: 'v1', status: 'RUNNING' } }; });
    const result = await engine.handOverTask(ss.id, 'NO_ANSWER');
    expect(result).toMatchObject({ ok: true, outcome: 'CONSOLE' });
    expect(ss).toMatchObject({ employeeId: null, isCoordinatorStep: true });
  });

  it('menace active : aucun avis aux téléphones, les étapes des membres se confirment à la console', async () => {
    const { db, sent, engine } = setup();
    db.incidentEvent.rows[0].type = 'ACTIVE_THREAT';
    const version = (await engine.activeVersionFor('o', 'b1', 'FIRE_ALARM'))!;
    await engine.createRun(db, db.incidentEvent.rows[0], version, true);
    const ss = db.incidentTask.rows.find((t: any) => t.stepId === 'ops:ss1');
    expect(ss).toMatchObject({ employeeId: 'e1', isCoordinatorStep: true, viaRadio: false, ackToken: null, nextEscalationAt: null });
    expect(ss.title).toMatch(/^Sans avis \(menace\) — SS \(Ana B\.\) : /);
    expect(sent).toHaveLength(0);
  });

  it('rouvrir une étape : refusé si la suite a été prise en charge, sinon la suite repasse en attente', async () => {
    const { db, engine } = setup();
    const version = (await engine.activeVersionFor('o', 'b1', 'FIRE_ALARM'))!;
    await engine.createRun(db, db.incidentEvent.rows[0], version, true);
    db.incidentEvent.rows[0].isActive = true;
    const cu = db.incidentTask.rows.find((t: any) => t.stepId === 'ops:cu1');
    cu.status = 'COMPLETED';
    cu.opsRunStepId = db.opsRunStep.rows.find((r: any) => r.stepId === 'cu1').id;
    db.incidentTask.findUnique.mockImplementationOnce(async () => cu);
    await engine.onTaskCompleted(cu.id);
    const state = () => Object.fromEntries(db.opsRunStep.rows.map((r: any) => [r.stepId, r.status]));
    expect(state()).toMatchObject({ cu1: 'DONE', c: 'DONE', acc: 'SKIPPED', w: 'ACTIVE' });

    const taskFind = db.incidentTask.findUnique;
    db.incidentTask.findUnique = jest.fn(async (args: any) => { const t = await taskFind(args); return t && { ...t, incidentEvent: { isActive: true } }; });
    const result = await engine.reopenStep(cu.id, 'Coché par erreur', 'Martin G.');
    expect(result).toEqual({ ok: true, reset: 3 });
    expect(state()).toMatchObject({ cu1: 'ACTIVE', c: 'WAITING', acc: 'WAITING', w: 'WAITING', ss1: 'ACTIVE' });
    expect(cu.status).toBe('PENDING');
    expect(db.incidentLog.rows.map((l: any) => l.action)).toContain('Étape rouverte : Aller au poste');

    // Une étape suivante déjà prise en charge : refus.
    cu.status = 'COMPLETED';
    db.opsRunStep.rows.find((r: any) => r.stepId === 'cu1').status = 'DONE';
    const accRow = db.opsRunStep.rows.find((r: any) => r.stepId === 'acc');
    accRow.status = 'DONE';
    accRow.doneByLabel = 'Ana B';
    expect(await engine.reopenStep(cu.id, 'Encore', 'Martin G.')).toMatchObject({ ok: false });
  });
});
