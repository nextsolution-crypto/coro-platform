import {
  CURRENT_PROFESSIONAL_DIRECT,
  PROFESSIONAL_DIRECT_V4,
  PROFESSIONAL_DIRECT_V5,
} from '../commercial-configuration/commercial-configuration.registry';
import { FIRST_WAVE_COMPONENTS } from './first-wave-commercial.registry';

const find = (code: string) =>
  PROFESSIONAL_DIRECT_V5.components.find((c) => c.code === code)!;

describe('Grille professional-direct v5 (4 déc. 2026)', () => {
  it('est la grille en vigueur', () => {
    expect(CURRENT_PROFESSIONAL_DIRECT).toBe(PROFESSIONAL_DIRECT_V5);
  });

  it('affiche Sentinelle au prix public (119 / 95 / 71 $ par site et par mois)', () => {
    const sentinelle = find('CORO_SENTINELLE_SITE_ANNUAL');
    expect('tiers' in sentinelle ? sentinelle.tiers : []).toEqual([
      [1, 11, 142800],
      [11, 51, 114000],
      [51, null, 85200],
    ]);
  });

  it('porte l’implantation standard à 3 000 $ et garde l’avancée à 5 000 $', () => {
    expect(find('CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD')).toMatchObject({
      amountMinor: '300000',
    });
    expect(find('CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED')).toMatchObject({
      amountMinor: '500000',
    });
  });

  it('vend la borne additionnelle et le déplacement en frais uniques estimés', () => {
    expect(find('CORO_SENTINELLE_ADDITIONAL_KIOSK')).toMatchObject({
      pricingModel: 'USAGE',
      chargeType: 'ONE_TIME',
      metric: 'USAGE_UNIT',
      amountMinor: '25000',
    });
    expect(find('CORO_TRAVEL_KM')).toMatchObject({
      pricingModel: 'USAGE',
      chargeType: 'ONE_TIME',
      metric: 'USAGE_UNIT',
      amountMinor: '73',
    });
    expect(FIRST_WAVE_COMPONENTS.CORO_SENTINELLE_ADDITIONAL_KIOSK).toBeDefined();
    expect(FIRST_WAVE_COMPONENTS.CORO_TRAVEL_KM).toBeDefined();
  });

  it('reprend la firme-conseil et l’exclusivité de la v4', () => {
    for (const code of ['CORO_FIRM_ANNUAL', 'CORO_EXCLUSIVITY_ANNUAL'])
      expect(find(code)).toEqual(
        PROFESSIONAL_DIRECT_V4.components.find((c) => c.code === code),
      );
  });
});
