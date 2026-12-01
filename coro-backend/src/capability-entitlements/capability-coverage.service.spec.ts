import { CapabilityCoverageService, COVERAGE_OFFERS } from './capability-coverage.service';

const resolution = (ok: boolean) => ({
  availability: { isAvailable: ok },
  licensed: ok,
  enabled: ok,
  effectiveState: ok ? 'EFFECTIVE' : 'NONE',
});

describe('CapabilityCoverageService (M8-07)', () => {
  const prisma: any = {
    client: {
      findMany: jest.fn(async () => [
        {
          id: 'client-a',
          name: 'Client A',
          buildings: [
            { id: 'b1', name: 'Tour 1' },
            { id: 'b2', name: 'Tour 2' },
          ],
        },
      ]),
    },
  };

  it('résout par bâtiment, client et organisation, et signale les écarts avec le site', async () => {
    const resolver: any = {
      resolve: jest.fn(async (input: any) => {
        // Sentinelle sur le bâtiment b1 seulement ; Poste de sécurité au niveau client.
        if (input.capabilityCode === 'SENTINELLE') return resolution(input.buildingId === 'b1');
        if (input.capabilityCode === 'SECURITY_WORKSTATION') return resolution(input.clientId === 'client-a' && !input.buildingId);
        if (input.capabilityCode === 'NETWORK') throw new Error('unknown capability');
        return resolution(false);
      }),
    };
    delete process.env.INCIDENT_REPORTS_ENABLED;
    const report = await new CapabilityCoverageService(prisma, resolver).coverage('org-1');
    const client = report.clients[0];
    expect(client.offers.SENTINELLE).toBe(false);
    expect(client.buildings.find((b) => b.id === 'b1')!.offers.SENTINELLE).toBe(true);
    expect(client.buildings.find((b) => b.id === 'b2')!.offers.SENTINELLE).toBe(false);
    expect(client.offers.SECURITY_WORKSTATION).toBe(true);
    expect(client.buildings.every((b) => b.offers.SECURITY_WORKSTATION)).toBe(true);
    expect(client.offers.NETWORK).toBe(false);

    const kinds = report.gaps.map((gap) => `${gap.offer}:${gap.kind}`);
    // Sentinelle (active sur b1) couvre aussi Incident.
    expect(kinds).not.toContain('INCIDENT:PROMISED_NOT_ACTIVE');
    expect(kinds).not.toContain('SECURITY_WORKSTATION:ACTIVE_NOT_ON_SITE'); // présenté sur /sentinelle
    expect(kinds).toContain('SECURITY_WORKSTATION:INCLUDED_NOT_DEPLOYED');
    expect(kinds).not.toContain('SENTINELLE:PROMISED_NOT_ACTIVE');
    expect(report.offers).toHaveLength(COVERAGE_OFFERS.length);
  });

  it('ne fait que lire', async () => {
    const resolver: any = { resolve: jest.fn(async () => resolution(false)) };
    await new CapabilityCoverageService(prisma, resolver).coverage('org-1');
    expect(Object.keys(prisma)).toEqual(['client']);
    expect(Object.keys(prisma.client)).toEqual(['findMany']);
  });
});

describe('vue d’ensemble de toutes les organisations', () => {
  it('compte les droits de client et ignore l’organisation interne pour les écarts', async () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const prisma = {
      organization: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'o1', name: 'Client A', isInternal: false },
          { id: 'o2', name: 'CORO Internal', isInternal: true },
        ]),
      },
      capabilityEntitlement: {
        findMany: jest.fn().mockResolvedValue([
          { organizationId: 'o1', source: 'TRIAL', capability: { code: 'SENTINELLE' }, revisions: [{ lifecycle: 'GRANTED', enabled: true, effectiveFrom: new Date('2026-11-01'), effectiveUntil: null }] },
          { organizationId: 'o2', source: 'INTERNAL', capability: { code: 'SENTINELLE_POPULATION' }, revisions: [{ lifecycle: 'GRANTED', enabled: true, effectiveFrom: new Date('2026-11-01'), effectiveUntil: null }] },
        ]),
      },
    };
    const resolver = { resolve: jest.fn().mockRejectedValue(new Error('absent')) };
    const { CapabilityCoverageService: Service } = jest.requireActual('./capability-coverage.service');
    const out = await new Service(prisma, resolver).summary(now);
    expect(out.organizations[0].offers.SENTINELLE).toBe(true);
    expect(out.organizations[0].offers.INCIDENT).toBe(true);
    expect(out.gaps.map((g: { offer: string }) => g.offer)).toContain('SENTINELLE_POPULATION');
    expect(out.gaps.map((g: { offer: string }) => g.offer)).not.toContain('SENTINELLE');
  });
});

describe('fonctions incluses d’office', () => {
  it('Knowledge, AI et Performance ne sont jamais des écarts « non vendus »', () => {
    const { COVERAGE_OFFERS: offers } = jest.requireActual('./capability-coverage.service');
    for (const key of ['KNOWLEDGE', 'AI', 'PERFORMANCE', 'SECURITY_WORKSTATION', 'INCIDENT'])
      expect(offers.find((o: { key: string }) => o.key === key).includedIn).toBeTruthy();
    for (const key of ['SENTINELLE', 'SENTINELLE_POPULATION', 'NETWORK'])
      expect(offers.find((o: { key: string }) => o.key === key).includedIn).toBeUndefined();
  });
});
