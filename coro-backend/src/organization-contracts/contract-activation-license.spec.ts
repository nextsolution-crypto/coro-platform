import { OrganizationContractsService } from './organization-contracts.service';

const now = new Date();
const contract = (status: string) => ({
  id: 'c1',
  organizationId: 'o1',
  reference: 'C-1',
  status,
  revisions: [{ id: 'r1', status: 'SIGNED', signedAt: now, signedByName: 'Client', effectiveFrom: new Date(now.getTime() - 1000), effectiveUntil: null }],
});

function build(licenseType: string) {
  let status = 'SCHEDULED';
  const tx = {
    $executeRaw: jest.fn(),
    organizationContract: {
      findFirst: jest.fn().mockImplementation(() => Promise.resolve(contract(status))),
      updateMany: jest.fn().mockImplementation(({ data }) => {
        status = data.status;
        return Promise.resolve({ count: 1 });
      }),
    },
    organization: {
      findUnique: jest.fn().mockResolvedValue({ name: 'Client', licenseType }),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    organizationContractRevision: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const audit = { record: jest.fn(), normalizeReason: (r: string) => r };
  const service = new OrganizationContractsService(prisma as never, audit as never, {} as never);
  (service as unknown as { serialize: (x: unknown) => unknown }).serialize = (x) => x;
  return { service, tx, audit };
}

describe('activation de contrat et palier d’essai', () => {
  it('lève les limites d’essai gratuit à l’activation', async () => {
    const { service, tx, audit } = build('ESSAI_GRATUIT');
    await service.contractTransition('o1', 'c1', 'activate', { reason: 'Signature reçue', lockVersion: 0 } as never, { userId: 'u1' } as never);
    expect(tx.organization.update).toHaveBeenCalledWith({ where: { id: 'o1' }, data: { licenseType: 'STANDARD' } });
    expect(audit.record.mock.calls.map((c) => c[1].action)).toContain('ORGANIZATION_LICENSE_CHANGED');
  });
  it('ne touche pas un palier déjà sans limite', async () => {
    const { service, tx } = build('ENTREPRISE');
    await service.contractTransition('o1', 'c1', 'activate', { reason: 'Signature reçue', lockVersion: 0 } as never, { userId: 'u1' } as never);
    expect(tx.organization.update).not.toHaveBeenCalled();
  });
});
