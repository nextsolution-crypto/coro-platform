import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { ProceduresService } from './procedures.service';
import { ACTIVATION_RULES } from '../generator/procedures/index';

function service(overrides: any = {}) {
  const prisma: any = {
    procedureDefault: {
      findUnique: jest.fn().mockResolvedValue({ id: 'proc-1' }),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'proc-1', code: 'P001', ...data })),
      create: jest.fn().mockResolvedValue({ id: 'new' }),
      delete: jest.fn(),
    },
    procedureOverride: { deleteMany: jest.fn() },
    ...overrides,
  };
  return { prisma, svc: new ProceduresService(prisma) };
}

describe('Bibliothèque de procédures (super admin)', () => {
  it('retirer une procédure la désactive sans rien détruire', async () => {
    const { prisma, svc } = service();
    const res = await svc.deleteDefault('proc-1');
    expect(res.isActive).toBe(false);
    expect(prisma.procedureDefault.delete).not.toHaveBeenCalled();
    expect(prisma.procedureOverride.deleteMany).not.toHaveBeenCalled();
  });

  it('une procédure retirée peut être remise', async () => {
    const { svc } = service();
    expect((await svc.restoreDefault('proc-1')).isActive).toBe(true);
  });

  it('les procédures retirées ne sont listées que sur demande', async () => {
    const { prisma, svc } = service();
    await svc.findAll();
    expect(prisma.procedureDefault.findMany.mock.calls[0][0].where).toEqual({ isActive: true });
    await svc.findAll({ includeRetired: true });
    expect(prisma.procedureDefault.findMany.mock.calls[1][0].where).toEqual({});
  });

  it('refuse une règle d’activation inconnue du générateur', async () => {
    const { svc } = service();
    await expect(svc.createDefault({ code: 'P099', activationRule: 'has_generator', documentTypes: ['PMU'] }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.updateDefault('proc-1', { activationRule: 'industriel', documentTypes: ['PMU'] }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuse des types de document vides ou inconnus', async () => {
    const { svc } = service();
    await expect(svc.updateDefault('proc-1', { activationRule: 'always', documentTypes: [] }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.updateDefault('proc-1', { activationRule: 'always', documentTypes: ['XYZ'] }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('l’écran propose exactement les règles connues du générateur', () => {
    const file = path.resolve(__dirname, '../../../coro-frontend/lib/procedure-activation-rules.ts');
    const source = fs.readFileSync(file, 'utf8');
    const screenKeys = Array.from(source.matchAll(/^\s+([a-z_0-9]+): '/gm)).map((m) => m[1]).sort();
    expect(screenKeys).toEqual(Object.keys(ACTIVATION_RULES).sort());
  });
});

describe('Éditeur du modèle CORO', () => {
  it('charge le modèle commun (jamais la version personnalisée de l’organisation)', async () => {
    const prisma: any = {
      procedureDefault: {
        findUnique: jest.fn().mockResolvedValue({ id: 'proc-1', code: 'P001', isActive: true, content: { titleFR: 'Modèle' } }),
      },
      procedureOverride: { count: jest.fn().mockResolvedValue(3), findUnique: jest.fn(), findFirst: jest.fn() },
    };
    const res: any = await new ProceduresService(prisma).findDefault('proc-1');
    expect(res.content.titleFR).toBe('Modèle');
    expect(res.overrides).toBe(3);
    expect(prisma.procedureOverride.findUnique).not.toHaveBeenCalled();
    expect(prisma.procedureOverride.findFirst).not.toHaveBeenCalled();
  });
});
