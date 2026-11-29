import { OccupancyEmployeesService } from './occupancy-employees.service';

async function names(csv: string) {
  const prisma = {
    building: { findFirst: jest.fn().mockResolvedValue({ id: 'building-a' }) },
    buildingEmployee: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const service = new OccupancyEmployeesService(prisma as any);
  const create = jest.spyOn(service, 'createEmployee').mockResolvedValue({ id: 'employee-a' } as any);
  await service.importEmployeesCsv('building-a', csv, 'org-a', false, false);
  return create.mock.calls.map(([dto]: any[]) => `${dto.firstName}|${dto.lastName}`);
}

describe('Import CSV — colonnes Prénom/Nom', () => {
  it('ne confond pas « Prénom » et « Nom »', async () => {
    expect(await names('Prénom,Nom,Courriel\nAnnie,Bergeron,annie@example.com')).toEqual(['Annie|Bergeron']);
  });
  it('ne confond pas firstName/lastName avec une colonne « name »', async () => {
    expect(await names('firstName,lastName,email\nJean,Roy,jean@example.com')).toEqual(['Jean|Roy']);
  });
  it('utilise le nom complet en repli', async () => {
    expect(await names('displayName,mail\nJulie Tremblay,julie@example.com')).toEqual(['Julie|Tremblay']);
  });
});
