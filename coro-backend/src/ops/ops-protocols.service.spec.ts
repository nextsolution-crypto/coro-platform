jest.mock('@prisma/client', () => ({ Prisma: {} }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../occupancy/incident.service', () => ({ IncidentService: class {}, PROCEDURE_MAP: {} }));
jest.mock('./ops-engine.service', () => ({ OpsEngineService: class {} }));
jest.mock('../auth/project-access', () => ({
  projectAccessWhere: (a: any) => ({ organizationId: a.organizationId, userId: a.userId }),
  projectReadWhere: (a: any) => ({ organizationId: a.organizationId }),
}));

import { OpsProtocolsService } from './ops-protocols.service';

const planDef = {
  schema: 1,
  lanes: [{ roleCode: 'ROLE-CU', label: 'Coordonnateur' }],
  steps: [{ id: 'p1', kind: 'TASK', lane: 'ROLE-CU', title: 'Se rendre au poste', text: 'Se rendre au poste.', origin: { type: 'PLAN', procedureCode: 'P004' }, after: [], ackSeconds: 120, escalation: ['ALTERNATE'] }],
};

function setup(version: any, extra: any = {}) {
  const updates: any[] = [];
  const audits: any[] = [];
  const protocol = { id: 'proto', organizationId: 'org', buildingId: 'b1', name: 'Alarme', activeVersionId: extra.activeVersionId ?? null, versions: [version, ...(extra.others ?? [])] };
  const tx: any = {
    opsProtocolVersion: {
      updateMany: jest.fn(async (args: any) => { updates.push(args); return { count: 1 }; }),
      findUniqueOrThrow: jest.fn(async () => ({ id: version.id, lockVersion: version.lockVersion + 1, status: 'DRAFT' })),
    },
    opsProtocol: { update: jest.fn(async (args: any) => { updates.push({ protocol: args }); return {}; }) },
    opsProtocolAudit: { create: jest.fn(async (args: any) => { audits.push(args.data); return {}; }) },
  };
  const prisma: any = {
    opsProtocol: { findFirst: jest.fn(async () => protocol) },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  return { service: new OpsProtocolsService(prisma, {} as any, {} as any), updates, audits };
}

const firm = { type: 'USER' as const, id: 'u1', organizationId: 'org', label: 'Conseillère' };
const firm2 = { type: 'USER' as const, id: 'u2', organizationId: 'org', label: 'Collègue' };
const client = { type: 'CLIENT_USER' as const, id: 'c1', organizationId: 'org', label: 'Gestionnaire' };

describe('CORO Ops — approbation et règles du client', () => {
  it('approuve directement une version générée du plan, sans modification humaine', async () => {
    const { service, updates, audits } = setup({ id: 'v1', versionNumber: 1, status: 'DRAFT', editors: [], definition: planDef, lockVersion: 0 });
    await service.approve(firm, 'b1', 'proto', 'v1');
    expect(updates[0].data.status).toBe('APPROVED');
    expect(updates.find((u) => u.protocol)?.protocol.data).toEqual({ activeVersionId: 'v1' });
    expect(audits.map((a) => a.action)).toEqual(['APPROVED']);
  });

  it('double contrôle : la personne qui a modifié ne peut pas approuver', async () => {
    const { service } = setup({ id: 'v2', versionNumber: 2, status: 'SUBMITTED', editors: [{ type: 'USER', id: 'u1' }], definition: planDef, lockVersion: 3 });
    await expect(service.approve(firm, 'b1', 'proto', 'v2')).rejects.toThrow(/Double contrôle/);
    const ok = setup({ id: 'v2', versionNumber: 2, status: 'SUBMITTED', editors: [{ type: 'USER', id: 'u1' }], definition: planDef, lockVersion: 3 }, { activeVersionId: 'v1' });
    await ok.service.approve(client, 'b1', 'proto', 'v2');
    expect(ok.updates.some((u) => u.where?.id === 'v1' && u.data.status === 'SUPERSEDED')).toBe(true);
  });

  it('une version modifiée doit être soumise avant approbation', async () => {
    const { service } = setup({ id: 'v2', versionNumber: 2, status: 'DRAFT', editors: [{ type: 'CLIENT_USER', id: 'c1' }], definition: planDef, lockVersion: 0 });
    await expect(service.approve(firm2, 'b1', 'proto', 'v2')).rejects.toThrow(/soumise/);
  });

  it('le client ne retire ni ne réécrit une étape du plan, mais règle délais et ajoute des étapes', async () => {
    const active = { id: 'v1', versionNumber: 1, status: 'APPROVED', editors: [], definition: planDef, lockVersion: 0 };
    const draft = { id: 'v2', versionNumber: 2, status: 'DRAFT', editors: [], definition: planDef, lockVersion: 0 };
    const removed = setup(draft, { activeVersionId: 'v1', others: [active] });
    await expect(removed.service.saveDraft(client, 'b1', 'proto', 'v2', {
      definition: { lanes: planDef.lanes, steps: [{ id: 'n', kind: 'TASK', lane: 'ROLE-CU', title: 'Autre', origin: { type: 'EDITOR' }, after: [] }] },
    })).rejects.toThrow(/plan approuvé/);

    const adjusted = setup(draft, { activeVersionId: 'v1', others: [active] });
    const result = await adjusted.service.saveDraft(client, 'b1', 'proto', 'v2', {
      lockVersion: 0,
      definition: { lanes: planDef.lanes, steps: [
        { ...planDef.steps[0], ackSeconds: 300 },
        { id: 'n', kind: 'TASK', lane: 'ROLE-CU', title: 'Vérifier les portes du quai', origin: { type: 'EDITOR' }, after: [{ stepId: 'p1' }] },
      ] },
    });
    expect(result.summary.steps).toBe(2);
    const saved = adjusted.updates[0].data;
    expect(saved.editors).toEqual([{ type: 'CLIENT_USER', id: 'c1' }]);
    expect(saved.status).toBe('DRAFT');
  });

  it('refuse une définition invalide avec l’étape en cause', async () => {
    const { service } = setup({ id: 'v2', versionNumber: 2, status: 'DRAFT', editors: [], definition: planDef, lockVersion: 0 });
    await expect(service.saveDraft(firm, 'b1', 'proto', 'v2', { definition: { steps: [{ id: 'a', kind: 'TASK', lane: 'R', title: 'a', after: [{ stepId: 'a' }] }] } }))
      .rejects.toMatchObject({ response: { stepId: 'a' } });
  });
});
