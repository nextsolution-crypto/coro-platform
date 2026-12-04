import {
  PROFESSIONAL_DIRECT_V3,
  PROFESSIONAL_DIRECT_V4,
  CURRENT_PROFESSIONAL_DIRECT,
} from '../commercial-configuration/commercial-configuration.registry';
import {
  FOUNDER_DISCOUNT_EXCLUDED_COMPONENTS,
  founderAdjustments,
} from './professional-capacity';

describe('Grille professional-direct v4 (4 déc. 2026)', () => {
  it('porte la tranche firmes-conseils 101 à 200 mandats à 29 500 $', () => {
    expect(CURRENT_PROFESSIONAL_DIRECT).toBe(PROFESSIONAL_DIRECT_V4);
    const firm = PROFESSIONAL_DIRECT_V4.components.find(
      (c) => c.code === 'CORO_FIRM_ANNUAL',
    )!;
    expect('tiers' in firm ? firm.tiers : []).toEqual([
      [1, 51, 950000],
      [51, 101, 1600000],
      [101, 201, 2950000],
      [201, null, 2950000],
    ]);
  });

  it('reprend tous les autres composants de la v3 sans changement', () => {
    const others = (d: { components: readonly { code: string }[] }) =>
      d.components.filter((c) => c.code !== 'CORO_FIRM_ANNUAL');
    expect(others(PROFESSIONAL_DIRECT_V4)).toEqual(others(PROFESSIONAL_DIRECT_V3));
    expect(PROFESSIONAL_DIRECT_V4.priceBook).toBe(PROFESSIONAL_DIRECT_V3.priceBook);
    expect(PROFESSIONAL_DIRECT_V4.policies).toBe(PROFESSIONAL_DIRECT_V3.policies);
  });
});

describe('Remise client fondateur', () => {
  it("ne s'applique jamais à l'exclusivité", () => {
    expect(FOUNDER_DISCOUNT_EXCLUDED_COMPONENTS).toContain('CORO_EXCLUSIVITY_ANNUAL');
    expect(
      founderAdjustments({ chargeType: 'RECURRING', code: 'CORO_EXCLUSIVITY_ANNUAL' }, 1500),
    ).toEqual([]);
    expect(
      founderAdjustments(
        { chargeType: 'RECURRING', componentCode: 'CORO_EXCLUSIVITY_ANNUAL' },
        1500,
      ),
    ).toEqual([]);
  });

  it('remise la licence de firme et pas les frais uniques', () => {
    expect(
      founderAdjustments({ chargeType: 'RECURRING', code: 'CORO_FIRM_ANNUAL' }, 1500),
    ).toEqual([
      expect.objectContaining({ type: 'PERCENT_DISCOUNT', basisPoints: 1500 }),
    ]);
    expect(
      founderAdjustments(
        { chargeType: 'ONE_TIME', code: 'CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD' },
        1500,
      ),
    ).toEqual([]);
  });
});
