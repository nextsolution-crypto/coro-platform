import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { UserRole } from '@prisma/client';
import { PLATFORM_ROLES_KEY } from '../auth/platform-roles.decorator';
import { CommercialConfigurationController } from './commercial-configuration.controller';
import {
  COMMERCIAL_CONFIGURATION_DEFINITIONS,
  definitionFingerprint,
} from './commercial-configuration.registry';

describe('CommercialConfiguration contracts', () => {
  it('is versioned and entirely SUPER_ADMIN protected', () => {
    expect(
      Reflect.getMetadata(PATH_METADATA, CommercialConfigurationController),
    ).toBe('admin/v1/commercial/configurations');
    expect(
      Reflect.getMetadata(
        PLATFORM_ROLES_KEY,
        CommercialConfigurationController,
      ),
    ).toEqual([UserRole.SUPER_ADMIN]);
    expect(
      Reflect.getMetadata(GUARDS_METADATA, CommercialConfigurationController),
    ).toHaveLength(2);
  });
  it('locks one immutable Professional definition', () => {
    expect(COMMERCIAL_CONFIGURATION_DEFINITIONS).toHaveLength(1);
    const d = COMMERCIAL_CONFIGURATION_DEFINITIONS[0];
    expect(`${d.code}/${d.version}`).toBe('professional-direct/v2');
    expect(d.components.map((c) => c.code)).toEqual([
      'CORO_PROFESSIONAL_ANNUAL',
      'CORO_PROFESSIONAL_ADDITIONAL_SITE',
      'CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD',
      'CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED',
      'DOCUMENT_COMPLIANCE_DELIVERY_HOUR',
      'DOCUMENT_COMPLIANCE_SENIOR_REVIEW_HOUR',
      'CORO_EXCLUSIVITY_ANNUAL',
      'CORO_SENTINELLE_SITE_ANNUAL',
      'CORO_SENTINELLE_ACTIVATION',
    ]);
    expect(d.components[0]).toMatchObject({
      pricingModel: 'CAPACITY_BAND',
      billingPeriod: 'YEAR',
      metric: 'SITE',
    });
    const tiers = 'tiers' in d.components[0] ? d.components[0].tiers : [];
    expect(tiers).toHaveLength(12);
    // Palier d'entrée 1 à 3 sites, puis 200 sites inclus au-delà.
    expect(tiers[0]).toEqual([1, 4, 240000]);
    expect(tiers[tiers.length - 1]).toEqual([201, null, 2250000]);
    expect(definitionFingerprint(d)).toMatch(/^[a-f0-9]{64}$/);
  });
});
