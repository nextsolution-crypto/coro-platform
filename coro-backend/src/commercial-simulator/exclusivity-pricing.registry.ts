import { BadRequestException } from '@nestjs/common';

/**
 * Grille d'exclusivité CORO (validée par le fondateur, novembre 2026).
 *
 * Le prix d'une exclusivité est ce que CORO renonce à vendre : environ
 * 25 000 $ par an par concurrent bloqué. Prix annuel = somme des domaines
 * choisis (au tarif du territoire) × coefficient de durée.
 *
 * La portée est conservée sur la ligne du scénario :
 * - commercialRuleCode = EXCLUSIVITY_GRID ;
 * - commercialRuleVersion = « v1|SEC_COM+RES|QC|3 » (jeton canonique).
 */
export const EXCLUSIVITY_COMPONENT = 'CORO_EXCLUSIVITY_ANNUAL';
export const EXCLUSIVITY_RULE_CODE = 'EXCLUSIVITY_GRID';
export const EXCLUSIVITY_GRID_VERSION = 'v1';

export const EXCLUSIVITY_TERRITORIES = Object.freeze([
  { code: 'QC', labelFr: 'Québec', labelEn: 'Quebec' },
  { code: 'ON', labelFr: 'Ontario', labelEn: 'Ontario' },
  { code: 'QC_ON', labelFr: 'Québec et Ontario', labelEn: 'Quebec and Ontario' },
  { code: 'CA', labelFr: 'Canada', labelEn: 'Canada' },
] as const);
export type ExclusivityTerritory =
  (typeof EXCLUSIVITY_TERRITORIES)[number]['code'];

/** Prix annuels en cents, par territoire. */
export const EXCLUSIVITY_DOMAINS = Object.freeze([
  {
    code: 'SEC_COM',
    labelFr: 'Sécurité — immobilier commercial',
    labelEn: 'Security — commercial real estate',
    annualMinor: { QC: 5_000_000, ON: 6_000_000, QC_ON: 9_500_000, CA: 15_000_000 },
  },
  {
    code: 'RES',
    labelFr: 'Immobilier résidentiel',
    labelEn: 'Residential real estate',
    annualMinor: { QC: 2_500_000, ON: 3_000_000, QC_ON: 4_750_000, CA: 7_500_000 },
  },
  {
    code: 'IND',
    labelFr: 'Industriel et manufacturier',
    labelEn: 'Industrial and manufacturing',
    annualMinor: { QC: 2_500_000, ON: 3_000_000, QC_ON: 4_750_000, CA: 7_500_000 },
  },
  {
    code: 'INST',
    labelFr: 'Institutionnel (santé, éducation, public)',
    labelEn: 'Institutional (health, education, public)',
    annualMinor: { QC: 2_500_000, ON: 3_000_000, QC_ON: 4_750_000, CA: 7_500_000 },
  },
] as const);
export type ExclusivityDomain = (typeof EXCLUSIVITY_DOMAINS)[number]['code'];

/** Coefficients de durée, en centièmes (120 = × 1,20). */
export const EXCLUSIVITY_TERMS = Object.freeze([
  { years: 1, factorPercent: 120, labelFr: '1 an', labelEn: '1 year' },
  { years: 3, factorPercent: 100, labelFr: '3 ans', labelEn: '3 years' },
  { years: 5, factorPercent: 110, labelFr: '5 ans', labelEn: '5 years' },
] as const);

export type ExclusivityScope = {
  domains: string[];
  territory: string;
  termYears: number;
};

export function normalizeExclusivityScope(scope: ExclusivityScope) {
  const domains = EXCLUSIVITY_DOMAINS.filter((domain) =>
    scope.domains.includes(domain.code),
  );
  if (
    !domains.length ||
    domains.length !== new Set(scope.domains).size ||
    scope.domains.some((code) => !domains.some((d) => d.code === code))
  )
    throw new BadRequestException('EXCLUSIVITY_DOMAIN_INVALID');
  const territory = EXCLUSIVITY_TERRITORIES.find(
    (item) => item.code === scope.territory,
  );
  if (!territory) throw new BadRequestException('EXCLUSIVITY_TERRITORY_INVALID');
  const term = EXCLUSIVITY_TERMS.find(
    (item) => item.years === scope.termYears,
  );
  if (!term) throw new BadRequestException('EXCLUSIVITY_TERM_INVALID');
  return { domains, territory, term };
}

/** Prix annuel en cents (entier, arrondi au dollar). */
export function exclusivityAnnualMinor(scope: ExclusivityScope): bigint {
  const { domains, territory, term } = normalizeExclusivityScope(scope);
  const base = domains.reduce(
    (sum, domain) => sum + BigInt(domain.annualMinor[territory.code]),
    0n,
  );
  const raw = (base * BigInt(term.factorPercent)) / 100n;
  return (raw / 100n) * 100n;
}

export function exclusivityToken(scope: ExclusivityScope): string {
  const { domains, territory, term } = normalizeExclusivityScope(scope);
  return [
    EXCLUSIVITY_GRID_VERSION,
    domains.map((d) => d.code).join('+'),
    territory.code,
    String(term.years),
  ].join('|');
}

export function parseExclusivityToken(token: string): ExclusivityScope {
  const [version, domains, territory, years] = token.split('|');
  if (version !== EXCLUSIVITY_GRID_VERSION || !domains || !territory || !years)
    throw new BadRequestException('EXCLUSIVITY_SCOPE_INVALID');
  return {
    domains: domains.split('+'),
    territory,
    termYears: Number(years),
  };
}

/** Description lisible de la portée, reprise dans la proposition. */
export function exclusivityDescriptionFr(scope: ExclusivityScope): string {
  const { domains, territory, term } = normalizeExclusivityScope(scope);
  return `Exclusivité ${domains.map((d) => d.labelFr).join(', ')} — territoire : ${territory.labelFr} — durée : ${term.labelFr}`;
}

/**
 * Champs d'une ligne d'exclusivité calculés par le serveur : le prix vient
 * toujours de la grille, jamais du navigateur.
 */
export function exclusivityLineFields(
  scope: ExclusivityScope | undefined,
  catalogAmountMinor: { toString(): string } | null | undefined,
) {
  if (!scope) throw new BadRequestException('EXCLUSIVITY_SCOPE_REQUIRED');
  const amount = exclusivityAnnualMinor(scope);
  return {
    proposedUnitAmountMinor:
      catalogAmountMinor != null && BigInt(catalogAmountMinor.toString()) === amount
        ? null
        : amount,
    justification: exclusivityDescriptionFr(scope),
    commercialRuleCode: EXCLUSIVITY_RULE_CODE,
    commercialRuleVersion: exclusivityToken(scope),
  };
}

/** Vérifie qu'une ligne d'exclusivité enregistrée respecte la grille. */
export function assertExclusivityLinePrice(line: {
  componentCode: string;
  commercialRuleCode: string | null;
  commercialRuleVersion: string | null;
  proposedUnitAmountMinor: { toString(): string } | null;
  catalogAmountMinor: { toString(): string } | null | undefined;
}) {
  if (
    line.componentCode !== EXCLUSIVITY_COMPONENT ||
    line.commercialRuleCode !== EXCLUSIVITY_RULE_CODE
  )
    return false;
  const expected = exclusivityAnnualMinor(
    parseExclusivityToken(line.commercialRuleVersion ?? ''),
  );
  const actual = BigInt(
    (line.proposedUnitAmountMinor ?? line.catalogAmountMinor ?? -1).toString(),
  );
  if (actual !== expected)
    throw new BadRequestException('EXCLUSIVITY_PRICE_MISMATCH');
  return true;
}

/** Grille exposée au configurateur (montants en dollars). */
export function exclusivityGridView() {
  return {
    version: EXCLUSIVITY_GRID_VERSION,
    territories: EXCLUSIVITY_TERRITORIES.map((t) => ({
      code: t.code,
      labelFr: t.labelFr,
    })),
    domains: EXCLUSIVITY_DOMAINS.map((d) => ({
      code: d.code,
      labelFr: d.labelFr,
      annualCad: Object.fromEntries(
        Object.entries(d.annualMinor).map(([k, v]) => [k, v / 100]),
      ),
    })),
    terms: EXCLUSIVITY_TERMS.map((t) => ({
      years: t.years,
      labelFr: t.labelFr,
      factorPercent: t.factorPercent,
    })),
  };
}
