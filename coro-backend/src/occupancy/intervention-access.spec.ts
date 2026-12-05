import { NotFoundException } from '@nestjs/common';
import {
  IncidentService,
  INTERVENTION_ACCESS_TTL_MS,
  interventionAccessValidUntil,
  isInterventionAccessUsable,
} from './incident.service';

const base = {
  isActive: true,
  publicAccessToken: 'token-1',
  publicAccessRevokedAt: null as Date | null,
  triggeredAt: new Date('2026-12-05T10:00:00Z'),
  publicAccessExpiresAt: new Date('2026-12-05T10:15:00Z'),
};

describe('QR Intervention — validité du lien', () => {
  it('reste valide bien après 15 minutes tant que l’incident est actif', () => {
    expect(isInterventionAccessUsable(base, new Date('2026-12-05T11:30:00Z'))).toBe(true);
  });

  it('expire au plus tard 72 h après le déclenchement', () => {
    const limit = new Date(base.triggeredAt.getTime() + INTERVENTION_ACCESS_TTL_MS);
    expect(interventionAccessValidUntil(base)).toEqual(limit);
    expect(isInterventionAccessUsable(base, new Date(limit.getTime() + 1))).toBe(false);
  });

  it('un lien régénéré repart pour 72 h', () => {
    const regenerated = { ...base, publicAccessExpiresAt: new Date('2026-12-09T10:00:00Z') };
    expect(isInterventionAccessUsable(regenerated, new Date('2026-12-08T12:00:00Z'))).toBe(true);
  });

  it('est refusé si révoqué, si l’incident est terminé ou sans jeton', () => {
    const now = new Date('2026-12-05T10:30:00Z');
    expect(isInterventionAccessUsable({ ...base, publicAccessRevokedAt: now }, now)).toBe(false);
    expect(isInterventionAccessUsable({ ...base, isActive: false }, now)).toBe(false);
    expect(isInterventionAccessUsable({ ...base, publicAccessToken: null }, now)).toBe(false);
  });
});

describe('QR Intervention — fiche en direct, révocation, régénération', () => {
  function makePrisma(incident: any, evacuation: any = null) {
    const prisma: any = {
      incidentEvent: {
        findUnique: jest.fn(async () => incident),
        findFirst: jest.fn(async () => incident),
        update: jest.fn(async ({ data }: any) => ({ ...incident, ...data })),
      },
      incidentLog: { create: jest.fn(async () => ({})) },
      building: { findUnique: jest.fn(async () => ({ name: 'Tour A', address: '1 rue', city: 'Québec' })) },
      occupancyRecord: { count: jest.fn(async () => 42) },
      evacuationEvent: { findFirst: jest.fn(async () => evacuation) },
    };
    prisma.$transaction = jest.fn(async (ops: any[]) => Promise.all(ops));
    return prisma;
  }
  const now = Date.now();
  const active = {
    id: 'inc-1',
    buildingId: 'b-1',
    type: 'FIRE_ALARM',
    status: 'ACTIVE',
    isExercise: false,
    isActive: true,
    publicAccessToken: 'tok',
    publicAccessRevokedAt: null,
    publicAccessCount: 0,
    publicAccessLastAt: null,
    triggeredAt: new Date(now - 40 * 60 * 1000),
    publicAccessExpiresAt: new Date(now - 25 * 60 * 1000),
    assemblyPoint: 'Stationnement nord',
    interventionSheet: { acces: {} },
    teamSnapshot: [],
  };

  it('donne la situation en direct et les personnes à retrouver', async () => {
    const evacuation = {
      triggeredAt: new Date(),
      checkins: [
        { status: 'PRESENT', occupantRecord: { firstName: 'A', lastName: 'Un', floor: '3' } },
        { status: 'MISSING', lastKnownLocation: 'Salle 402', occupantRecord: { firstName: 'B', lastName: 'Deux', floor: '4' } },
        { status: 'PENDING', occupantRecord: { firstName: 'C', lastName: 'Trois', floor: '2' } },
      ],
    };
    const prisma = makePrisma(active, evacuation);
    const result: any = await new IncidentService(prisma).getInterventionSheetByToken('tok');
    expect(result.live.presentNow).toBe(42);
    expect(result.live.evacuation).toMatchObject({ total: 3, accounted: 1, missing: 2 });
    expect(result.live.evacuation.missingPeople.map((p: any) => p.name)).toEqual(['B Deux', 'C Trois']);
    expect(result.live.evacuation.missingPeople[0]).toEqual({
      name: 'B Deux', floor: '4', lastKnownLocation: 'Salle 402', type: null,
    });
    // Première consultation journalisée.
    expect(prisma.incidentLog.create).toHaveBeenCalledTimes(1);
  });

  it('ne journalise pas chaque rafraîchissement', async () => {
    const prisma = makePrisma({ ...active, publicAccessCount: 5, publicAccessLastAt: new Date(now - 60 * 1000) });
    await new IncidentService(prisma).getInterventionSheetByToken('tok');
    expect(prisma.incidentLog.create).not.toHaveBeenCalled();
  });

  it('refuse un lien révoqué', async () => {
    const prisma = makePrisma({ ...active, publicAccessRevokedAt: new Date() });
    await expect(new IncidentService(prisma).getInterventionSheetByToken('tok')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('révoque et trace au journal', async () => {
    const prisma = makePrisma(active);
    const result = await new IncidentService(prisma).revokeInterventionAccess('inc-1', 'org', 'CLIENT_USER:u1');
    expect(result).toEqual({ revoked: true, alreadyRevoked: false });
    expect(prisma.incidentEvent.update.mock.calls[0][0].data.publicAccessRevokedAt).toBeInstanceOf(Date);
    expect(prisma.incidentLog.create.mock.calls[0][0].data.actor).toBe('CLIENT_USER:u1');
  });

  it('régénère un nouveau jeton valide 72 h', async () => {
    const prisma = makePrisma({ ...active, publicAccessRevokedAt: new Date() });
    const result = await new IncidentService(prisma).regenerateInterventionAccess('inc-1', 'org', 'USER:u2');
    const data = prisma.incidentEvent.update.mock.calls[0][0].data;
    expect(data.publicAccessToken).not.toBe('tok');
    expect(data.publicAccessRevokedAt).toBeNull();
    expect(result.validUntil.getTime()).toBeGreaterThan(Date.now() + INTERVENTION_ACCESS_TTL_MS - 5000);
  });

  it('la borne ne reçoit pas de jeton révoqué', async () => {
    const prisma = makePrisma({ ...active, publicAccessRevokedAt: new Date() });
    const result = await new IncidentService(prisma).getActiveIncidentPublic('b-1');
    expect(result?.publicAccessToken).toBeNull();
  });
});
