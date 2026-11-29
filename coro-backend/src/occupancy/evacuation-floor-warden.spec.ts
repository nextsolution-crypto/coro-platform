import { OccupancyService } from './occupancy.service';

describe('Dénombrement par responsable d’étage', () => {
  function setup() {
    const pending = [
      { occupantRecordId: 'r1', occupantRecord: { floor: '5', company: 'Cabinet A' } },
      { occupantRecordId: 'r2', occupantRecord: { floor: '5', company: 'Firme B' } },
      { occupantRecordId: 'r3', occupantRecord: { floor: '4', company: 'Cabinet A' } },
      { occupantRecordId: 'r4', occupantRecord: { floor: null, company: null } },
    ];
    const prisma: any = { evacuationCheckIn: { findMany: jest.fn(async () => pending) } };
    const service = new OccupancyService(prisma);
    const set = jest.spyOn(service, 'setAccountabilityStatus').mockResolvedValue({} as any);
    return { service, set };
  }
  const actor = { type: 'CLIENT_USER', id: 'u1', name: 'Martin Gagnon' };

  it('« étage 5 évacué » localise tous les occupants à confirmer de l’étage', async () => {
    const { service, set } = setup();
    await expect(service.declareGroupEvacuated('e1', 'o1', { floor: '5' }, actor)).resolves.toMatchObject({ accounted: 2 });
    expect(set.mock.calls.map(([input]) => input.occupantRecordId)).toEqual(['r1', 'r2']);
    expect(set.mock.calls[0][0]).toMatchObject({ status: 'PRESENT', source: 'FLOOR_WARDEN', note: 'Étage 5 déclaré évacué par le responsable d’étage' });
  });

  it('« locataire évacué à tel étage » ne vise que ce locataire à cet étage', async () => {
    const { service, set } = setup();
    await expect(service.declareGroupEvacuated('e1', 'o1', { floor: '5', company: 'cabinet a' }, actor)).resolves.toMatchObject({ accounted: 1 });
    expect(set.mock.calls.map(([input]) => input.occupantRecordId)).toEqual(['r1']);
  });
});
