jest.mock('@prisma/client', () => ({ Prisma: {} }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../platform-monitor/platform-monitor', () => ({ PlatformMonitor: { track: (_: string, fn: any) => fn() } }));
jest.mock('../occupancy/incident-notification-dispatcher.service', () => ({ IncidentNotificationDispatcherService: class {} }));

import { PCA_PROCEDURES_REGISTRY } from '../generator/procedures/pca/index';
import { definitionFromProcedure } from './ops-generate';
import { laneAssignment } from './ops-run-planner';

describe('CORO Ops — protocoles tirés du PCA', () => {
  it('chaque fiche du PCA donne un protocole valide, exécuté à la console (cellule de gestion)', () => {
    for (const procedure of PCA_PROCEDURES_REGISTRY) {
      const definition = definitionFromProcedure(procedure as any, { originType: 'PLAN' });
      expect(definition.steps.length).toBeGreaterThan(0);
      expect(definition.lanes.length).toBeGreaterThan(0);
      for (const lane of definition.lanes) expect(laneAssignment(lane.roleCode)).toEqual({ mode: 'CONSOLE' });
    }
  });

  it('PC001 : coordonnateur PCA puis direction, libellés de la fiche', () => {
    const pc001 = PCA_PROCEDURES_REGISTRY.find((p) => p.code === 'PC001')!;
    const definition = definitionFromProcedure(pc001 as any, { originType: 'PLAN' });
    expect(definition.lanes.map((l) => l.label)).toEqual(['Coordonnateur PCA', 'Direction générale']);
    expect(definition.steps[0].title).toMatch(/^Évaluer la situation/);
  });
});

import { taskWording } from './ops-engine.service';

describe('CORO Ops — bilingue', () => {
  it('les étapes tirées du plan gardent leur anglais, couloirs compris', () => {
    const pc001 = PCA_PROCEDURES_REGISTRY.find((p) => p.code === 'PC001')!;
    const definition = definitionFromProcedure(pc001 as any, { originType: 'PLAN' });
    expect(definition.lanes[0].labelEN).toBe('BCP Coordinator');
    expect(definition.steps[0].titleEN).toMatch(/^Assess the situation/);
    expect(definition.steps.every((s) => s.titleEN)).toBe(true);
  });

  it('la formulation des tâches existe en français et en anglais', () => {
    const step: any = { id: 'a', kind: 'TASK', lane: 'ROLE-SS', title: 'Dégager la sortie', titleEN: 'Clear the exit', text: 'Dégager la sortie', textEN: 'Clear the exit', origin: { type: 'PLAN' }, after: [], originFloorFirst: true };
    const radio = taskWording(step, 'Surveillant de sortie', 'RADIO', { firstName: 'Jean', lastName: 'Tremblay' }, '3', 'Exit warden');
    expect(radio.title).toBe('Par radio — Surveillant de sortie (Jean T.) : Dégager la sortie');
    expect(radio.titleEN).toBe('By radio — Exit warden (Jean T.): Clear the exit');
    expect(radio.textEN).toContain('Start with the floor of origin: 3.');
    const fallback = taskWording({ ...step, titleEN: undefined, textEN: undefined }, 'SS', 'MEMBER', null, null);
    expect(fallback.titleEN).toBe('Dégager la sortie');
  });
});
