import { BadRequestException } from '@nestjs/common';
import { CommercialRevenueCategory } from '@prisma/client';

export const PROFESSIONAL_SERVICE_ROLES = Object.freeze([
  'DELIVERY_PROFESSIONAL',
  'SENIOR_REVIEWER',
] as const);

export type ProfessionalServiceRole =
  (typeof PROFESSIONAL_SERVICE_ROLES)[number];

export const FIRST_WAVE_COST_ASSUMPTIONS = Object.freeze({
  LOADED_DIRECT_DELIVERY_COST: Object.freeze({
    version: 'v1',
    valueType: 'MONEY',
    unit: 'minor/hour',
    roleScopes: Object.freeze({
      DELIVERY_PROFESSIONAL: 'ROLE:DELIVERY_PROFESSIONAL',
      SENIOR_REVIEWER: 'ROLE:SENIOR_REVIEWER',
    }),
  }),
  STANDARD_DELIVERY_EFFORT: Object.freeze({
    version: 'v1',
    valueType: 'DECIMAL',
    unit: 'hour',
  }),
  STANDARD_SENIOR_REVIEW_EFFORT: Object.freeze({
    version: 'v1',
    valueType: 'DECIMAL',
    unit: 'hour',
  }),
  STANDARD_SUPPORT_EFFORT: Object.freeze({
    version: 'v1',
    valueType: 'DECIMAL',
    unit: 'hour/period',
  }),
} as const);

export const FIRST_WAVE_COMPONENTS = Object.freeze({
  CORO_PROFESSIONAL_ANNUAL: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.SAAS,
  }),
  CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.IMPLEMENTATION,
  }),
  CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.IMPLEMENTATION,
  }),
  DOCUMENT_COMPLIANCE_SUBSCRIPTION: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.SAAS,
  }),
  DOCUMENT_COMPLIANCE_IMPLEMENTATION: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.IMPLEMENTATION,
  }),
  DOCUMENT_COMPLIANCE_DELIVERY_HOUR: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: 'DELIVERY_PROFESSIONAL',
    expectedRevenueCategory: CommercialRevenueCategory.PROFESSIONAL_SERVICE,
  }),
  DOCUMENT_COMPLIANCE_SENIOR_REVIEW_HOUR: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: 'SENIOR_REVIEWER',
    expectedRevenueCategory: CommercialRevenueCategory.PROFESSIONAL_SERVICE,
  }),
  CORO_PROFESSIONAL_ADDITIONAL_SITE: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.SAAS,
  }),
  CORO_FIRM_ANNUAL: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.SAAS,
  }),
  CORO_FIRM_ADDITIONAL_MANDATE: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.SAAS,
  }),
  CORO_EXCLUSIVITY_ANNUAL: Object.freeze({
    capabilityCode: 'COMPLIANCE_OPERATIONS',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.OTHER_RECURRING,
  }),
  CORO_SENTINELLE_SITE_ANNUAL: Object.freeze({
    capabilityCode: 'SENTINELLE',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.SAAS,
  }),
  CORO_SENTINELLE_ACTIVATION: Object.freeze({
    capabilityCode: 'SENTINELLE',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.IMPLEMENTATION,
  }),
  CORO_SENTINELLE_ADDITIONAL_KIOSK: Object.freeze({
    capabilityCode: 'SENTINELLE',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.IMPLEMENTATION,
  }),
  CORO_TRAVEL_KM: Object.freeze({
    capabilityCode: 'SENTINELLE',
    professionalServiceRole: null,
    expectedRevenueCategory: CommercialRevenueCategory.OTHER_ONE_TIME,
  }),
} as const satisfies Record<
  string,
  {
    capabilityCode: 'COMPLIANCE_OPERATIONS' | 'SENTINELLE';
    professionalServiceRole: ProfessionalServiceRole | null;
    expectedRevenueCategory: CommercialRevenueCategory;
  }
>);

export function assertProfessionalServiceRole(
  roleCode: string,
): asserts roleCode is ProfessionalServiceRole {
  if (!(PROFESSIONAL_SERVICE_ROLES as readonly string[]).includes(roleCode))
    throw new BadRequestException('PROFESSIONAL_SERVICE_ROLE_INVALID');
}

export function professionalServiceRoleForComponent(
  componentCode: string,
): ProfessionalServiceRole | null {
  return (
    FIRST_WAVE_COMPONENTS[componentCode as keyof typeof FIRST_WAVE_COMPONENTS]
      ?.professionalServiceRole ?? null
  );
}

export function assertFirstWaveRevenueCategory(
  componentCode: string,
  revenueCategory: CommercialRevenueCategory,
): void {
  const expected =
    FIRST_WAVE_COMPONENTS[componentCode as keyof typeof FIRST_WAVE_COMPONENTS]
      ?.expectedRevenueCategory;
  if (expected && expected !== revenueCategory)
    throw new BadRequestException('REVENUE_CATEGORY_MISMATCH');
}

export function roleCostScope(roleCode: ProfessionalServiceRole): string {
  return FIRST_WAVE_COST_ASSUMPTIONS.LOADED_DIRECT_DELIVERY_COST.roleScopes[
    roleCode
  ];
}
