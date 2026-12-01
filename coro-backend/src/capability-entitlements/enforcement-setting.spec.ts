import { capabilityEnforcementMode, enforcementModeSource, setPersistedEnforcementMode } from './family-entitlement';
import { EnforcementSettingService } from './enforcement-setting.service';

describe('bascule du contrôle des options', () => {
  afterEach(() => {
    setPersistedEnforcementMode(null);
    delete process.env.CAPABILITY_ENFORCEMENT;
  });
  it('applique le mode choisi dans l’application, sauf si le serveur l’impose', () => {
    expect(capabilityEnforcementMode()).toBe('AUDIT');
    setPersistedEnforcementMode('ENFORCE');
    expect(capabilityEnforcementMode()).toBe('ENFORCE');
    expect(enforcementModeSource()).toBe('APPLICATION');
    process.env.CAPABILITY_ENFORCEMENT = 'AUDIT';
    expect(capabilityEnforcementMode()).toBe('AUDIT');
    expect(enforcementModeSource()).toBe('ENVIRONMENT');
  });
  it('enregistre le changement avec une raison et l’audite', async () => {
    const tx = { platformControlCenterSetting: { upsert: jest.fn() } };
    const prisma = {
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
      client: { findMany: jest.fn().mockResolvedValue([]) },
      buildingKioskToken: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const audit = { record: jest.fn() };
    const service = new EnforcementSettingService(prisma as never, audit as never, { familiesFor: jest.fn() } as never);
    await expect(service.change('ENFORCE', '', 'u')).rejects.toThrow('Raison');
    const out = await service.change('ENFORCE', 'Lancement commercial', 'u');
    expect(out.mode).toBe('ENFORCE');
    expect(audit.record.mock.calls[0][1].action).toBe('CAPABILITY_ENFORCEMENT_CHANGED');
  });
});
