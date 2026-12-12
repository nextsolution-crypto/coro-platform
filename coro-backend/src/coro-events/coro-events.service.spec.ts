jest.mock('@prisma/client', () => ({ Prisma: {} }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../platform-monitor/platform-monitor', () => ({ PlatformMonitor: { track: (_: string, fn: any) => fn() } }));

import { CoroEventsService } from './coro-events.service';

function fakePrisma() {
  const rows: any[] = [];
  return {
    rows,
    coroEvent: {
      findUnique: jest.fn(async ({ where }: any) => where.id
        ? rows.find((r) => r.id === where.id) ?? null
        : rows.find((r) => r.organizationId === where.organizationId_dedupeKey.organizationId && r.dedupeKey === where.organizationId_dedupeKey.dedupeKey) ?? null),
      create: jest.fn(async ({ data }: any) => { const row = { id: `e${rows.length + 1}`, dispatchedAt: null, dispatchAttempts: 0, payload: null, receivedAt: new Date(), ...data }; rows.push(row); return row; }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = rows.find((r) => r.id === where.id && r.dispatchedAt === null && r.dispatchAttempts === where.dispatchAttempts);
        if (!row) return { count: 0 };
        row.dispatchAttempts += data.dispatchAttempts.increment;
        return { count: 1 };
      }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(rows.find((r) => r.id === where.id), data)),
      findMany: jest.fn(async () => rows.filter((r) => !r.dispatchedAt).map((r) => ({ id: r.id }))),
    },
  };
}

describe('Événement CORO normalisé', () => {
  it('un même signal ne crée qu’un événement ; le type est contrôlé', async () => {
    const prisma = fakePrisma();
    const service = new CoroEventsService(prisma as any);
    const input = { organizationId: 'o', buildingId: 'b', source: 'ALARM_PANEL' as any, type: 'panel.alarm', dedupeKey: 'k1' };
    const a = await service.record(input);
    const b = await service.record(input);
    expect(a).toEqual({ id: 'e1', created: true });
    expect(b).toEqual({ id: 'e1', created: false });
    await expect(service.record({ ...input, type: 'Panel Alarm!', dedupeKey: 'k2' })).rejects.toThrow(/invalide/);
  });

  it('remet l’événement aux consommateurs, une seule fois ; une erreur est gardée pour reprise', async () => {
    const prisma = fakePrisma();
    const service = new CoroEventsService(prisma as any);
    const seen: string[] = [];
    let fail = true;
    service.register({ name: 'ops', handle: async (e) => { if (fail) throw new Error('boom'); seen.push(e.type); } });
    prisma.rows.push({ id: 'x', organizationId: 'o', type: 'incident.triggered', dispatchedAt: null, dispatchAttempts: 0, receivedAt: new Date() });
    expect(await service.dispatchOne('x')).toBe('FAILED');
    expect(prisma.rows[0].dispatchError).toMatch(/ops: boom/);
    fail = false;
    expect(await service.dispatchOne('x')).toBe('DISPATCHED');
    expect(await service.dispatchOne('x')).toBe('SKIPPED');
    expect(seen).toEqual(['incident.triggered']);
  });
});
