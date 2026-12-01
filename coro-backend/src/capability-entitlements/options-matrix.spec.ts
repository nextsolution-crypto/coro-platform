import { grantState, optionsMatrix } from './capability-coverage.service';

const now = new Date('2026-12-01T12:00:00Z');
const rev = (o: Record<string, unknown> = {}) => ({ id: 'r', lifecycle: 'GRANTED', enabled: true, effectiveFrom: new Date('2026-11-01'), effectiveUntil: null, reason: 'x', ...o });

describe('interrupteurs des options', () => {
  it('calcule l’état d’un droit', () => {
    expect(grantState(rev(), now)).toBe('ACTIVE');
    expect(grantState(rev({ effectiveUntil: new Date('2026-11-30') }), now)).toBe('EXPIRED');
    expect(grantState(rev({ effectiveFrom: new Date('2026-12-05') }), now)).toBe('SCHEDULED');
    expect(grantState(rev({ enabled: false }), now)).toBe('DISABLED');
    expect(grantState(rev({ lifecycle: 'SUSPENDED' }), now)).toBe('SUSPENDED');
  });
  it('rend les droits avec leur contrat et masque les droits révoqués', async () => {
    const prisma = {
      organization: { findUnique: jest.fn().mockResolvedValue({ id: 'o', name: 'Org' }) },
      client: { findMany: jest.fn().mockResolvedValue([{ id: 'c', name: 'Client', buildings: [{ id: 'b', name: 'Tour' }] }]) },
      capabilityEntitlement: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'e1', scope: 'SITE', clientId: 'c', buildingId: 'b', source: 'CONTRACT', lockVersion: 0, capability: { code: 'SENTINELLE' }, sourceContract: { id: 'k', reference: 'C-1', title: 'Contrat', status: 'ACTIVE' }, sourceContractRevision: { revisionNumber: 1, status: 'SIGNED', termEndAt: new Date('2027-12-01'), effectiveUntil: null, renewalMode: 'AUTO', renewalNoticeDays: 60 }, revisions: [rev()] },
          { id: 'e2', scope: 'ORGANIZATION', clientId: null, buildingId: null, source: 'TRIAL', lockVersion: 0, capability: { code: 'NETWORK' }, sourceContract: null, sourceContractRevision: null, revisions: [rev({ lifecycle: 'REVOKED' })] },
        ]),
      },
    };
    (prisma as Record<string, unknown>).capabilityScopePolicy = {
      findMany: jest.fn().mockResolvedValue([
        { scope: 'ORGANIZATION', capability: { code: 'SENTINELLE', isAvailable: true } },
        { scope: 'SITE', capability: { code: 'SENTINELLE', isAvailable: true } },
      ]),
    };
    const out = await optionsMatrix(prisma as never, 'o', now);
    expect(out.options.find((o) => o.code === 'SENTINELLE')?.allowedScopes).toEqual(['ORGANIZATION', 'SITE']);
    expect(out.options.find((o) => o.code === 'DISPLAY')?.allowedScopes).toEqual([]);
    expect(out.grants).toHaveLength(1);
    expect(out.grants[0].contract).toMatchObject({ reference: 'C-1', renewalMode: 'AUTO', termEndAt: '2027-12-01T00:00:00.000Z' });
  });
});
