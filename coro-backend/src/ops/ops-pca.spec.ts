jest.mock('@prisma/client', () => ({ Prisma: {} }));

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
