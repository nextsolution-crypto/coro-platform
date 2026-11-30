import {
  assertExclusivityLinePrice,
  exclusivityAnnualMinor,
  exclusivityDescriptionFr,
  exclusivityLineFields,
  exclusivityToken,
  parseExclusivityToken,
} from './exclusivity-pricing.registry';

describe('Grille d’exclusivité', () => {
  it('reprend la case de référence : sécurité, Québec, 3 ans = 50 000 $', () => {
    expect(
      exclusivityAnnualMinor({
        domains: ['SEC_COM'],
        territory: 'QC',
        termYears: 3,
      }),
    ).toBe(5_000_000n);
  });

  it('additionne les domaines et applique le coefficient de durée', () => {
    // (50 000 + 25 000) × 1,00
    expect(
      exclusivityAnnualMinor({
        domains: ['SEC_COM', 'RES'],
        territory: 'QC',
        termYears: 3,
      }),
    ).toBe(7_500_000n);
    // 150 000 × 1,20 (1 an, Canada)
    expect(
      exclusivityAnnualMinor({ domains: ['SEC_COM'], territory: 'CA', termYears: 1 }),
    ).toBe(18_000_000n);
    // (30 000 + 30 000) × 1,10 (5 ans, Ontario)
    expect(
      exclusivityAnnualMinor({
        domains: ['IND', 'INST'],
        territory: 'ON',
        termYears: 5,
      }),
    ).toBe(6_600_000n);
  });

  it('refuse une portée invalide', () => {
    expect(() =>
      exclusivityAnnualMinor({ domains: [], territory: 'QC', termYears: 3 }),
    ).toThrow('EXCLUSIVITY_DOMAIN_INVALID');
    expect(() =>
      exclusivityAnnualMinor({ domains: ['XX'], territory: 'QC', termYears: 3 }),
    ).toThrow('EXCLUSIVITY_DOMAIN_INVALID');
    expect(() =>
      exclusivityAnnualMinor({ domains: ['RES'], territory: 'BC', termYears: 3 }),
    ).toThrow('EXCLUSIVITY_TERRITORY_INVALID');
    expect(() =>
      exclusivityAnnualMinor({ domains: ['RES'], territory: 'QC', termYears: 2 }),
    ).toThrow('EXCLUSIVITY_TERM_INVALID');
  });

  it('conserve la portée dans un jeton relu et vérifié côté serveur', () => {
    const scope = { domains: ['RES', 'SEC_COM'], territory: 'QC_ON', termYears: 5 };
    const token = exclusivityToken(scope);
    expect(token).toBe('v1|SEC_COM+RES|QC_ON|5');
    expect(parseExclusivityToken(token)).toEqual({
      domains: ['SEC_COM', 'RES'],
      territory: 'QC_ON',
      termYears: 5,
    });
    expect(exclusivityDescriptionFr(scope)).toBe(
      'Exclusivité Sécurité — immobilier commercial, Immobilier résidentiel — territoire : Québec et Ontario — durée : 5 ans',
    );
    const fields = exclusivityLineFields(scope, '5000000');
    // (95 000 + 47 500) × 1,10 = 156 750 $
    expect(fields.proposedUnitAmountMinor).toBe(15_675_000n);
    expect(
      assertExclusivityLinePrice({
        componentCode: 'CORO_EXCLUSIVITY_ANNUAL',
        commercialRuleCode: fields.commercialRuleCode,
        commercialRuleVersion: fields.commercialRuleVersion,
        proposedUnitAmountMinor: fields.proposedUnitAmountMinor,
        catalogAmountMinor: '5000000',
      }),
    ).toBe(true);
    expect(() =>
      assertExclusivityLinePrice({
        componentCode: 'CORO_EXCLUSIVITY_ANNUAL',
        commercialRuleCode: fields.commercialRuleCode,
        commercialRuleVersion: fields.commercialRuleVersion,
        proposedUnitAmountMinor: '100',
        catalogAmountMinor: '5000000',
      }),
    ).toThrow('EXCLUSIVITY_PRICE_MISMATCH');
    // Prix égal au catalogue : aucune dérogation enregistrée.
    expect(
      exclusivityLineFields(
        { domains: ['SEC_COM'], territory: 'QC', termYears: 3 },
        '5000000',
      ).proposedUnitAmountMinor,
    ).toBeNull();
    expect(() => exclusivityLineFields(undefined, '5000000')).toThrow(
      'EXCLUSIVITY_SCOPE_REQUIRED',
    );
  });
});
