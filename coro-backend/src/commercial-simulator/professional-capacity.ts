import { BadRequestException } from '@nestjs/common';

/**
 * CORO Professional au-delà du dernier palier standard (200 sites) :
 * le forfait du dernier palier, plus chaque site additionnel facturé à
 * l'unité (CORO_PROFESSIONAL_ADDITIONAL_SITE). La quantité de sites
 * additionnels n'est jamais saisie : elle découle de la capacité déclarée.
 */
export const PROFESSIONAL_ANNUAL_COMPONENT = 'CORO_PROFESSIONAL_ANNUAL';
export const PROFESSIONAL_ADDITIONAL_SITE_COMPONENT =
  'CORO_PROFESSIONAL_ADDITIONAL_SITE';

type Quantity = { toString(): string } | string;
type TierLike = {
  minimumQuantity: Quantity;
  maximumQuantity?: Quantity | null;
};

/** Sites inclus dans le forfait : le palier ouvert commence juste après. */
export function includedSiteLimit(
  tiers: readonly TierLike[] | null | undefined,
): bigint | null {
  const open = (tiers ?? []).find((tier) => tier.maximumQuantity == null);
  if (!open) return null;
  return BigInt(open.minimumQuantity.toString()) - 1n;
}

/** Nombre de sites au-delà du forfait (0 s'il n'y en a pas). */
export function additionalSiteQuantity(
  activeSites: Quantity | bigint | null | undefined,
  annualTiers: readonly TierLike[] | null | undefined,
): bigint {
  const limit = includedSiteLimit(annualTiers);
  if (limit === null || activeSites == null) return 0n;
  const raw = activeSites.toString();
  if (!/^\d+$/.test(raw)) return 0n;
  const sites = BigInt(raw);
  return sites > limit ? sites - limit : 0n;
}

/**
 * La ligne de sites additionnels est présente si, et seulement si, la
 * capacité dépasse le forfait, avec exactement la quantité calculée.
 */
export function assertAdditionalSites(input: {
  annualSelected: boolean;
  activeSites: Quantity | bigint | null | undefined;
  annualTiers: readonly TierLike[] | null | undefined;
  additionalQuantity: Quantity | null | undefined;
  additionalSelected: boolean;
}) {
  if (!input.annualSelected) {
    if (input.additionalSelected)
      throw new BadRequestException('ADDITIONAL_SITES_NOT_APPLICABLE');
    return;
  }
  const expected = additionalSiteQuantity(input.activeSites, input.annualTiers);
  if (!input.additionalSelected) {
    if (expected > 0n)
      throw new BadRequestException('ADDITIONAL_SITES_REQUIRED');
    return;
  }
  if (expected === 0n)
    throw new BadRequestException('ADDITIONAL_SITES_NOT_APPLICABLE');
  const actual = input.additionalQuantity?.toString() ?? '';
  if (!/^\d+(?:\.0+)?$/.test(actual) || BigInt(actual.split('.')[0]) !== expected)
    throw new BadRequestException('ADDITIONAL_SITES_QUANTITY_MISMATCH');
}

/**
 * Forfaits annuels à capacité déclarée : le propriétaire paie selon ses
 * sites, la firme-conseil selon les mandats créés dans l'année. Chaque
 * forfait a son driver de capacité et son composant d'unités additionnelles.
 */
export const FIRM_ANNUAL_COMPONENT = 'CORO_FIRM_ANNUAL';
export const FIRM_ADDITIONAL_MANDATE_COMPONENT = 'CORO_FIRM_ADDITIONAL_MANDATE';

export type CapacityPlan = Readonly<{
  annualCode: string;
  additionalCode: string;
  driverCode: 'ACTIVE_SITES' | 'ANNUAL_MANDATES';
  familyCode: 'PROFESSIONAL' | 'PROFESSIONAL_FIRM';
  requiredError: string;
}>;

export const CAPACITY_PLANS: readonly CapacityPlan[] = Object.freeze([
  Object.freeze({
    annualCode: PROFESSIONAL_ANNUAL_COMPONENT,
    additionalCode: PROFESSIONAL_ADDITIONAL_SITE_COMPONENT,
    driverCode: 'ACTIVE_SITES' as const,
    familyCode: 'PROFESSIONAL' as const,
    requiredError: 'ACTIVE_SITES_REQUIRED',
  }),
  Object.freeze({
    annualCode: FIRM_ANNUAL_COMPONENT,
    additionalCode: FIRM_ADDITIONAL_MANDATE_COMPONENT,
    driverCode: 'ANNUAL_MANDATES' as const,
    familyCode: 'PROFESSIONAL_FIRM' as const,
    requiredError: 'ANNUAL_MANDATES_REQUIRED',
  }),
]);

export const capacityPlanForAnnual = (code: string) =>
  CAPACITY_PLANS.find((plan) => plan.annualCode === code);
export const capacityPlanForAdditional = (code: string) =>
  CAPACITY_PLANS.find((plan) => plan.additionalCode === code);
export const isAdditionalCapacityComponent = (code: string) =>
  Boolean(capacityPlanForAdditional(code));

/** Remise client fondateur : de 1 à 50 %, appliquée aux lignes récurrentes. */
export const FOUNDER_DISCOUNT_DRIVER = 'FOUNDER_DISCOUNT_PERCENT';
export const FOUNDER_DISCOUNT_MAX_PERCENT = 50;
export const FOUNDER_DISCOUNT_JUSTIFICATION = 'Tarif client fondateur';

export function founderDiscountBasisPoints(
  value: Quantity | bigint | null | undefined,
): number | null {
  if (value == null) return null;
  const raw = value.toString();
  if (!/^\d+$/.test(raw)) throw new BadRequestException('FOUNDER_DISCOUNT_INVALID');
  const percent = Number(raw);
  if (percent === 0) return null;
  if (percent < 1 || percent > FOUNDER_DISCOUNT_MAX_PERCENT)
    throw new BadRequestException('FOUNDER_DISCOUNT_OUT_OF_RANGE');
  return percent * 100;
}

/** Composants jamais remisés par la remise fondateur. */
export const FOUNDER_DISCOUNT_EXCLUDED_COMPONENTS: readonly string[] =
  Object.freeze(['CORO_EXCLUSIVITY_ANNUAL']);

/**
 * Ajustement de la remise fondateur pour une ligne : abonnements récurrents
 * seulement ; l'exclusivité n'est jamais remisée (décision du 4 déc. 2026).
 */
export function founderAdjustments(
  line: { chargeType: string; code?: string | null; componentCode?: string | null },
  basisPoints: number | null,
) {
  if (!basisPoints || line.chargeType !== 'RECURRING') return [];
  const code = line.componentCode ?? line.code ?? null;
  if (code && FOUNDER_DISCOUNT_EXCLUDED_COMPONENTS.includes(code)) return [];
  return [
    {
      scope: 'COMPONENT' as const,
      type: 'PERCENT_DISCOUNT' as const,
      basisPoints,
      justification: `${FOUNDER_DISCOUNT_JUSTIFICATION} (${basisPoints / 100} %)`,
    },
  ];
}
