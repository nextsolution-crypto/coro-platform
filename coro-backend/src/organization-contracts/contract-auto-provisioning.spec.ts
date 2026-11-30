import { OrganizationContractsService } from './organization-contracts.service';

describe('Activation automatique des fonctions à la signature', () => {
  const line = (overrides: Record<string, unknown>) => ({
    id: 'line',
    componentCode: 'X',
    chargeType: 'RECURRING',
    revenueCategory: 'SAAS',
    internalUse: true,
    distributable: false,
    capability: { code: 'COMPLIANCE_OPERATIONS' },
    ...overrides,
  });

  it('ouvre un droit par abonnement utilisable et rapporte les échecs sans bloquer', async () => {
    const prisma = {
      organizationContractRevision: {
        findFirst: jest.fn().mockResolvedValue({
          effectiveFrom: new Date('2026-01-01T00:00:00Z'),
          effectiveUntil: null,
          priceLines: [
            line({ id: 'l1', componentCode: 'CORO_PROFESSIONAL_ANNUAL' }),
            line({
              id: 'l2',
              componentCode: 'CORO_SENTINELLE_SITE_ANNUAL',
              capability: { code: 'SENTINELLE' },
            }),
            line({
              id: 'l3',
              componentCode: 'CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED',
              chargeType: 'ONE_TIME',
              revenueCategory: 'IMPLEMENTATION',
            }),
            line({
              id: 'l4',
              componentCode: 'LEGACY',
              internalUse: null,
              distributable: null,
            }),
          ],
        }),
      },
    };
    const entitlements = {
      preview: jest.fn().mockResolvedValue({ requiredConfirmations: ['W1'] }),
      execute: jest.fn(async (command: { sourceSnapshotLineId: string }) => {
        if (command.sourceSnapshotLineId === 'l2')
          throw new Error('CAPABILITY_NOT_ASSIGNABLE');
        return {};
      }),
    };
    const service = new OrganizationContractsService(
      prisma as never,
      {} as never,
      {} as never,
      entitlements as never,
    );

    const result = await service.provisionSignedRevision('o', 'c', 'r', {
      userId: 'u',
    });

    expect(result).toEqual([
      {
        componentCode: 'CORO_PROFESSIONAL_ANNUAL',
        capabilityCode: 'COMPLIANCE_OPERATIONS',
        status: 'PROVISIONED',
      },
      {
        componentCode: 'CORO_SENTINELLE_SITE_ANNUAL',
        capabilityCode: 'SENTINELLE',
        status: 'FAILED',
        detail: 'CAPABILITY_NOT_ASSIGNABLE',
      },
      {
        componentCode: 'LEGACY',
        capabilityCode: 'COMPLIANCE_OPERATIONS',
        status: 'SKIPPED',
        detail: 'CONTRACT_LINE_NOT_USABLE',
      },
    ]);
    expect(entitlements.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'PROVISION_CONTRACT',
        scope: 'ORGANIZATION',
        source: 'CONTRACT',
        sourceSnapshotLineId: 'l1',
        acknowledgedWarningCodes: ['W1'],
      }),
      { userId: 'u' },
    );
  });
});
