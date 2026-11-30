import {
  previousMonthRange,
  zonedMonthStart,
} from './metering-schedule.service';
import { MeteringService } from './metering.service';
import { METRIC_REGISTRY } from './metric-registry';

describe('mesures mensuelles automatiques', () => {
  it('prend le mois écoulé à l’heure de Montréal (heure normale et heure avancée)', () => {
    expect(previousMonthRange(new Date('2026-12-01T07:30:00Z'))).toEqual({
      periodStart: new Date('2026-11-01T04:00:00.000Z'),
      periodEnd: new Date('2026-12-01T05:00:00.000Z'),
    });
    expect(zonedMonthStart(2027, 0)).toEqual(
      new Date('2027-01-01T05:00:00.000Z'),
    );
    expect(zonedMonthStart(2026, 6)).toEqual(
      new Date('2026-07-01T04:00:00.000Z'),
    );
    // Janvier : le mois précédent est décembre de l'année d'avant.
    expect(
      previousMonthRange(new Date('2027-01-01T07:30:00Z')).periodStart,
    ).toEqual(new Date('2026-12-01T05:00:00.000Z'));
  });

  it('calcule chaque mesure permise pour la portée, sans s’arrêter à une erreur', async () => {
    const service = new MeteringService({} as any, {} as any);
    const calls: string[] = [];
    jest.spyOn(service, 'calculate').mockImplementation(async (_org, dto) => {
      calls.push(dto.metricCode);
      if (dto.metricCode === 'ACTIVE_PROJECTS') throw new Error('panne');
      return { created: true, result: { quantity: '3' } } as any;
    });
    const { outcomes } = await service.calculateAll(
      'org',
      {
        scope: 'ORGANIZATION',
        periodStart: new Date('2026-11-01'),
        periodEnd: new Date('2026-12-01'),
        timezone: 'America/Toronto',
      },
      { userId: 'u', role: 'SUPER_ADMIN' },
      ['PROFESSIONAL'],
    );
    expect(calls).toEqual([
      'ACTIVE_BUILDINGS',
      'ACTIVE_ADVISORS',
      'ACTIVE_PROJECTS',
      'DOCUMENTS_APPROVED',
    ]);
    expect(
      outcomes.find((o) => o.metricCode === 'ACTIVE_PROJECTS')?.error,
    ).toBe('panne');
    expect(outcomes.filter((o) => o.created)).toHaveLength(3);
  });

  it('ne propose une mesure qu’aux portées qu’elle accepte', () => {
    const advisors = METRIC_REGISTRY.find((m) => m.code === 'ACTIVE_ADVISORS')!;
    expect(advisors.allowedScopes).toEqual(['ORGANIZATION']);
  });
});
