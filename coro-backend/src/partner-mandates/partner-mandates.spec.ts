import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PartnerMandatesService } from './partner-mandates.service';
import { PartnerMandatePublicationService } from './partner-mandate-publication.service';

// Base en mémoire minimale pour les mandats entre organisations.
function db() {
  const state: any = {
    mandates: [] as any[],
    links: [] as any[],
    events: [] as any[],
    files: [] as any[],
    lifecycle: [] as any[],
    buildings: [
      { id: 'b-owner', organizationId: 'org-coro', clientId: 'c-1', isActive: true, name: 'Tour A', address: '1 rue', city: 'Montréal', province: 'QC' },
      { id: 'b-other', organizationId: 'org-coro', clientId: 'c-2', isActive: true, name: 'Autre', address: '', city: '', province: '' },
      { id: 'b-partner', organizationId: 'org-partner', clientId: 'c-p', isActive: true, name: 'Tour A (partenaire)' },
    ],
    clients: [{ id: 'c-1', organizationId: 'org-coro', isActive: true, name: 'Client Un' }],
    projects: [] as any[],
  };
  const matches = (row: any, where: any): boolean =>
    Object.entries(where ?? {}).every(([k, v]: [string, any]) => {
      if (k === 'mandate') return matches(state.mandates.find((m: any) => m.id === row.mandateId), v);
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if ('in' in v) return v.in.includes(row[k]);
        if ('not' in v) return row[k] !== v.not;
        if ('equals' in v) return String(row[k]).toLowerCase() === String(v.equals).toLowerCase();
        return true;
      }
      return row[k] === v;
    });
  let seq = 0;
  const prisma: any = {
    partnerMandate: {
      create: jest.fn(async ({ data }: any) => {
        const id = `m-${++seq}`;
        const m = { id, status: 'PENDING', producerOrganizationId: null, ...data, buildings: undefined, events: undefined };
        state.mandates.push(m);
        for (const b of data.buildings.create) state.links.push({ id: `l-${++seq}`, mandateId: id, producerBuildingId: null, ...b });
        state.events.push({ mandateId: id, ...data.events.create });
        return m;
      }),
      findFirst: jest.fn(async ({ where, include }: any) => {
        const m = state.mandates.find((row: any) => matches(row, where));
        return m ? { ...m, ...(include?.buildings ? { buildings: state.links.filter((l: any) => l.mandateId === m.id) } : {}) } : null;
      }),
      findMany: jest.fn(async ({ where }: any) => state.mandates.filter((m: any) => matches(m, where)).map((m: any) => ({ ...m, buildings: state.links.filter((l: any) => l.mandateId === m.id), events: [] }))),
      update: jest.fn(async ({ where, data }: any) => {
        const m = state.mandates.find((row: any) => row.id === where.id);
        const { events, ...rest } = data;
        Object.assign(m, rest);
        if (events) state.events.push({ mandateId: m.id, ...events.create });
        return m;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const rows = state.mandates.filter((m: any) => matches(m, where));
        rows.forEach((m: any) => Object.assign(m, data));
        return { count: rows.length };
      }),
    },
    partnerMandateEvent: { create: jest.fn(async ({ data }: any) => state.events.push(data)) },
    partnerMandateBuilding: {
      update: jest.fn(async ({ where, data }: any) => Object.assign(state.links.find((l: any) => l.id === where.id), data)),
      findUnique: jest.fn(async ({ where }: any) => {
        const l = state.links.find((row: any) => row.id === where.id);
        return l ? { ...l, mandate: state.mandates.find((m: any) => m.id === l.mandateId) } : null;
      }),
      findMany: jest.fn(async () => []),
    },
    client: {
      findFirst: jest.fn(async ({ where }: any) => state.clients.find((c: any) => matches(c, where)) ?? null),
      findMany: jest.fn(async () => state.clients),
      create: jest.fn(async ({ data }: any) => { const c = { id: `c-${++seq}`, ...data }; state.clients.push(c); return c; }),
    },
    building: {
      findMany: jest.fn(async ({ where }: any) => state.buildings.filter((b: any) => matches(b, where))),
      findFirst: jest.fn(async ({ where }: any) => state.buildings.find((b: any) => matches(b, where)) ?? null),
      create: jest.fn(async ({ data }: any) => { const b = { id: `b-${++seq}`, isActive: true, ...data }; state.buildings.push(b); return b; }),
    },
    organization: {
      findMany: jest.fn(async () => [{ id: 'org-partner', name: 'Partenaire Inc.', companyName: null }]),
      findUnique: jest.fn(async () => ({ name: 'Partenaire Inc.', companyName: null })),
    },
    user: { findFirst: jest.fn(async () => ({ firstName: 'Ana', lastName: 'Admin' })) },
    clientUser: { findFirst: jest.fn(async () => ({ firstName: 'Carl', lastName: 'Client', buildingIds: [] })) },
    project: { findFirst: jest.fn(async ({ where }: any) => state.projects.find((p: any) => matches(p, where)) ?? null) },
    projectFile: {
      findMany: jest.fn(async ({ where }: any) => state.files.filter((f: any) => matches(f, where))),
      create: jest.fn(async ({ data }: any) => state.files.push({ ...data })),
      update: jest.fn(async ({ where, data }: any) => Object.assign(state.files.find((f: any) => f.id === where.id), { ...data, lockVersion: 1 })),
    },
    projectFileLifecycleEvent: {
      findFirst: jest.fn(async ({ where }: any) => state.lifecycle.find((e: any) => e.organizationId === where.organizationId && e.requestId === where.requestId) ?? null),
      create: jest.fn(async ({ data }: any) => state.lifecycle.push(data)),
    },
    $executeRaw: jest.fn(async () => 1),
  };
  prisma.$transaction = (fn: any) => fn(prisma);
  return { prisma, state };
}

const ownerAdmin = { type: 'USER' as const, id: 'u-coro', organizationId: 'org-coro', role: 'ADMIN' };
const partnerAdmin = { type: 'USER' as const, id: 'u-partner', organizationId: 'org-partner', role: 'ADMIN' };

describe('mandats documentaires entre organisations', () => {
  it('crée un mandat, le partenaire l’accepte avec le code et associe le bâtiment', async () => {
    const { prisma, state } = db();
    const service = new PartnerMandatesService(prisma);
    const { id, invitationCode } = await service.create(ownerAdmin, { clientId: 'c-1', buildingIds: ['b-owner'], documentTypes: ['PMU', 'XYZ'] });
    expect(invitationCode).toMatch(/^CORO-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(state.mandates[0].documentTypes).toEqual(['PMU']);
    expect(state.mandates[0].invitationCodeHash).not.toContain(invitationCode);

    await service.accept(partnerAdmin, invitationCode.toLowerCase());
    expect(state.mandates[0]).toMatchObject({ status: 'ACTIVE', producerOrganizationId: 'org-partner', invitationCodeHash: null });
    await expect(service.accept(partnerAdmin, invitationCode)).rejects.toBeInstanceOf(NotFoundException);

    await service.linkBuilding(partnerAdmin, id, state.links[0].id, { producerBuildingId: 'b-partner' });
    expect(state.links[0].producerBuildingId).toBe('b-partner');
    expect(state.events.map((e: any) => e.action)).toEqual(['CREATED', 'ACCEPTED', 'BUILDING_LINKED']);
  });

  it('refuse un bâtiment d’un autre client, l’auto-acceptation et un bâtiment étranger', async () => {
    const { prisma, state } = db();
    const service = new PartnerMandatesService(prisma);
    await expect(service.create(ownerAdmin, { clientId: 'c-1', buildingIds: ['b-other'] })).rejects.toBeInstanceOf(BadRequestException);
    const { id, invitationCode } = await service.create(ownerAdmin, { clientId: 'c-1', buildingIds: ['b-owner'] });
    await expect(service.accept(ownerAdmin, invitationCode)).rejects.toBeInstanceOf(ConflictException);
    await service.accept(partnerAdmin, invitationCode);
    await expect(service.linkBuilding(partnerAdmin, id, state.links[0].id, { producerBuildingId: 'b-owner' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('crée le bâtiment chez le partenaire à partir de la fiche du client', async () => {
    const { prisma, state } = db();
    const service = new PartnerMandatesService(prisma);
    const { id, invitationCode } = await service.create(ownerAdmin, { clientId: 'c-1', buildingIds: ['b-owner'] });
    await service.accept(partnerAdmin, invitationCode);
    const { producerBuildingId } = await service.linkBuilding(partnerAdmin, id, state.links[0].id, { create: true });
    const created = state.buildings.find((b: any) => b.id === producerBuildingId);
    expect(created).toMatchObject({ organizationId: 'org-partner', name: 'Tour A' });
    expect(state.clients.find((c: any) => c.id === created.clientId)).toMatchObject({ organizationId: 'org-partner', name: 'Client Un' });
  });

  it('réserve la gestion au compte corporatif du client et aux administrateurs', async () => {
    const { prisma } = db();
    const service = new PartnerMandatesService(prisma);
    const manager = { type: 'CLIENT_USER' as const, id: 'cu', organizationId: 'org-coro', role: 'CLIENT_MANAGER', clientId: 'c-1' };
    await expect(service.create(manager, { buildingIds: ['b-owner'] })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.create({ ...ownerAdmin, role: 'CONSULTANT' }, { clientId: 'c-1', buildingIds: ['b-owner'] })).rejects.toBeInstanceOf(ForbiddenException);
    const corporate = { ...manager, role: 'CLIENT_CORPORATE' };
    await expect(service.create(corporate, { buildingIds: ['b-owner'] })).resolves.toHaveProperty('invitationCode');
  });

  it('publie le plan approuvé du partenaire chez le client, remplace la version et cesse après révocation', async () => {
    const { prisma, state } = db();
    const service = new PartnerMandatesService(prisma);
    const storage: any = {
      downloadOfficialPdfReference: jest.fn(async () => Buffer.from('%PDF-1.7 plan')),
      uploadPrivateImmutable: jest.fn(async () => undefined),
    };
    const publication = new PartnerMandatePublicationService(prisma, storage);
    const { id, invitationCode } = await service.create(ownerAdmin, { clientId: 'c-1', buildingIds: ['b-owner'] });
    await service.accept(partnerAdmin, invitationCode);
    const linkId = state.links[0].id;
    await service.linkBuilding(partnerAdmin, id, linkId, { producerBuildingId: 'b-partner' });
    state.projects.push({ id: 'p-1', organizationId: 'org-partner', buildingId: 'b-partner', documentType: 'PMU', exportedPdfFr: 'ref-v1', projectVersions: [{ versionNumber: 1 }] });

    await publication.publish(linkId, 'p-1');
    state.files[0].lifecycleState = 'APPROVED';
    state.projects[0].exportedPdfFr = 'ref-v2';
    state.projects[0].projectVersions = [{ versionNumber: 2 }];
    await publication.publish(linkId, 'p-1');

    expect(state.files).toHaveLength(2);
    expect(state.files[1]).toMatchObject({
      organizationId: 'org-coro',
      buildingId: 'b-owner',
      category: 'plan_approuve',
      lifecycleState: 'APPROVED',
      producedByOrganizationName: 'Partenaire Inc.',
      name: 'Plan de mesures d’urgence approuvé — Tour A — v2.pdf',
      version: 2,
    });
    expect(state.files[0].lifecycleState).toBe('SUPERSEDED');
    expect(state.events.filter((e: any) => e.action === 'PUBLISHED')).toHaveLength(2);

    await service.revoke(ownerAdmin, id, 'Fin du contrat avec le partenaire');
    await expect(publication.publish(linkId, 'p-1')).rejects.toThrow('MANDATE_NOT_ACTIVE');
  });
});

describe('un seul plan en vigueur par type et par bâtiment', () => {
  function harness(files: any[]) {
    const events: any[] = [];
    const prisma: any = {
      projectFile: {
        findMany: jest.fn(async () => files.filter((f) => f.lifecycleState === 'APPROVED')),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const f = files.find((x) => x.id === where.id && x.lifecycleState === 'APPROVED');
          if (!f) return { count: 0 };
          Object.assign(f, data);
          return { count: 1 };
        }),
      },
      project: {
        findMany: jest.fn(async () => [
          { id: 'coro-pca', documentType: 'PCA' },
          { id: 'partner-pca', documentType: 'PCA' },
          { id: 'coro-pmu', documentType: 'PMU' },
        ]),
      },
      projectFileLifecycleEvent: { create: jest.fn(async ({ data }: any) => events.push(data)) },
    };
    return { service: new PartnerMandatePublicationService(prisma, {} as any), events };
  }

  it('le plan du partenaire, plus récent, remplace celui de CORO du même type ; les autres types restent', async () => {
    const files = [
      { id: 'f-coro-pca', projectId: 'coro-pca', partnerMandateId: null, partnerSourceProjectId: null, approvedAt: new Date('2026-11-01'), lifecycleState: 'APPROVED' },
      { id: 'f-partner-pca', projectId: null, partnerMandateId: 'm-1', partnerSourceProjectId: 'partner-pca', approvedAt: new Date('2026-11-29'), lifecycleState: 'APPROVED' },
      { id: 'f-coro-pmu', projectId: 'coro-pmu', partnerMandateId: null, partnerSourceProjectId: null, approvedAt: new Date('2026-10-01'), lifecycleState: 'APPROVED' },
    ];
    const { service, events } = harness(files);
    await expect(service.reconcileBuildingPlans('org-coro', 'b-owner')).resolves.toBe(1);
    expect(files.map((f) => [f.id, f.lifecycleState])).toEqual([
      ['f-coro-pca', 'SUPERSEDED'],
      ['f-partner-pca', 'APPROVED'],
      ['f-coro-pmu', 'APPROVED'],
    ]);
    expect(events[0]).toMatchObject({ projectFileId: 'f-coro-pca', metadata: { supersededByFileId: 'f-partner-pca', planType: 'PCA' } });
  });

  it('une nouvelle approbation CORO, plus récente, reprend la main sur le plan du partenaire', async () => {
    const files = [
      { id: 'f-coro-pca', projectId: 'coro-pca', partnerMandateId: null, partnerSourceProjectId: null, approvedAt: new Date('2026-12-15'), lifecycleState: 'APPROVED' },
      { id: 'f-partner-pca', projectId: null, partnerMandateId: 'm-1', partnerSourceProjectId: 'partner-pca', approvedAt: new Date('2026-11-29'), lifecycleState: 'APPROVED' },
    ];
    const { service } = harness(files);
    await service.reconcileBuildingPlans('org-coro', 'b-owner');
    expect(files[1].lifecycleState).toBe('SUPERSEDED');
    expect(files[0].lifecycleState).toBe('APPROVED');
  });
});
