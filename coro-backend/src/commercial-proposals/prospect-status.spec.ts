import { ConflictException } from '@nestjs/common';
import { CommercialProposalsService } from './commercial-proposals.service';

function build(status: string) {
  const tx = {
    commercialProspect: {
      findUnique: jest.fn().mockResolvedValue({ id: 'p1', status }),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'p1', ...data })),
    },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
  const audit = { normalizeReason: (r: string) => r.trim(), record: jest.fn() };
  const service = new CommercialProposalsService(prisma as never, audit as never, {} as never);
  return { service, tx, audit };
}

describe('écarter ou réactiver un prospect', () => {
  it('écarte un prospect actif avec sa raison et l’audite', async () => {
    const { service, tx, audit } = build('ACTIVE');
    const out = await service.setProspectDisqualified('p1', true, { reason: ' Pas de budget ' }, { userId: 'u1' } as never);
    expect(out.status).toBe('DISQUALIFIED');
    expect(tx.commercialProspect.update.mock.calls[0][0].data.disqualificationReason).toBe('Pas de budget');
    expect(audit.record.mock.calls[0][1].action).toBe('PROSPECT_DISQUALIFIED');
  });
  it('réactive seulement un prospect écarté', async () => {
    await expect(build('CONVERTED').service.setProspectDisqualified('p1', false, { reason: 'x' }, { userId: 'u1' } as never)).rejects.toBeInstanceOf(ConflictException);
    const { service } = build('DISQUALIFIED');
    expect((await service.setProspectDisqualified('p1', false, { reason: 'Rappel' }, { userId: 'u1' } as never)).status).toBe('ACTIVE');
  });
});
