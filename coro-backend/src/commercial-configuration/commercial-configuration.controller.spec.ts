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
    expect(`${d.code}/${d.version}`).toBe('professional-direct/v5');
    expect(d.components.map((c) => c.code)).toEqual([
      'CORO_PROFESSIONAL_ANNUAL',
      'CORO_PROFESSIONAL_ADDITIONAL_SITE',
      'CORO_FIRM_ANNUAL',
      'CORO_FIRM_ADDITIONAL_MANDATE',
      'CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD',
      'CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED',
      'DOCUMENT_COMPLIANCE_DELIVERY_HOUR',
      'DOCUMENT_COMPLIANCE_SENIOR_REVIEW_HOUR',
      'CORO_EXCLUSIVITY_ANNUAL',
      'CORO_SENTINELLE_SITE_ANNUAL',
      'CORO_SENTINELLE_ACTIVATION',
      'CORO_SENTINELLE_ADDITIONAL_KIOSK',
      'CORO_TRAVEL_KM',
    ]);
    expect(d.components[0]).toMatchObject({
      pricingModel: 'CAPACITY_BAND',
      billingPeriod: 'YEAR',
      metric: 'SITE',
    });
    const tiers = 'tiers' in d.components[0] ? d.components[0].tiers : [];
    expect(tiers).toHaveLength(13);
    // Palier d'entrée 1 à 3 sites, tranches 11-20 et 21-30, puis 200 sites
    // inclus au-delà.
    expect(tiers[0]).toEqual([1, 4, 240000]);
    expect(tiers[2]).toEqual([11, 21, 650000]);
    expect(tiers[3]).toEqual([21, 31, 800000]);
    expect(tiers[tiers.length - 1]).toEqual([201, null, 3300000]);
    expect(d.components[1]).toMatchObject({ amountMinor: '15000' });
    const firm = d.components.find((c) => c.code === 'CORO_FIRM_ANNUAL')!;
    expect(firm).toMatchObject({ pricingModel: 'CAPACITY_BAND', metric: 'MANDATE' });
    expect('tiers' in firm ? firm.tiers : []).toEqual([
      [1, 51, 950000],
      [51, 101, 1600000],
      [101, 201, 2950000],
      [201, null, 2950000],
    ]);
    expect(
      d.components.find((c) => c.code === 'CORO_FIRM_ADDITIONAL_MANDATE'),
    ).toMatchObject({ pricingModel: 'PER_MANDATE', metric: 'MANDATE', amountMinor: '12500' });
    expect(definitionFingerprint(d)).toMatch(/^[a-f0-9]{64}$/);
  });
});
