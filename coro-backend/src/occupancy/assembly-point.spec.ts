import { BadRequestException, GoneException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AssemblyPointService, cleanFloors } from './assembly-point.service';
import { isSecurityRouteAllowed } from '../client-portal/client-security-access';

const POINT_TOKEN = '11111111-2222-3333-4444-555555555555';
const BUILDING = '99999999-8888-7777-6666-555555555555';
const POINT = { id: 'point-b', name: 'Stationnement Est', location: 'Coin nord-est', buildingId: BUILDING, organizationId: 'org-a' };

describe('Points de rassemblement', () => {
  let prisma: any;
  let occupancy: any;
  let presence: any;
  let service: AssemblyPointService;

  beforeEach(() => {
    prisma = {
      building: {
        findFirst: jest.fn().mockResolvedValue({ id: BUILDING }),
        findUnique: jest.fn().mockResolvedValue({ id: BUILDING, name: 'Tour A', organizationId: 'org-a' }),
      },
      assemblyPoint: {
        count: jest.fn().mockResolvedValue(1),
        create: jest.fn().mockImplementation(({ data }: any) => ({ id: 'new', ...data })),
        findFirst: jest.fn().mockResolvedValue(POINT),
        findMany: jest.fn().mockResolvedValue([POINT]),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      evacuationEvent: { findFirst: jest.fn().mockResolvedValue({ id: 'evac-1', triggeredAt: new Date() }) },
      evacuationCheckIn: {
        findFirst: jest.fn().mockResolvedValue({ occupantRecordId: 'rec-1', status: 'PENDING' }),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      buildingEmployee: { findFirst: jest.fn().mockResolvedValue(null) },
      visitorInvitation: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    occupancy = { setAccountabilityStatus: jest.fn().mockResolvedValue({}) };
    presence = {
      identifyEmployeeForBuilding: jest.fn().mockResolvedValue({ id: 'emp-1', firstName: 'Julie', lastName: 'Roy' }),
    };
    service = new AssemblyPointService(prisma, occupancy, presence);
  });

  describe('réglage', () => {
    it('nettoie la liste des étages', () => {
      expect(cleanFloors(' RC, 2,2 , ,3')).toEqual(['RC', '2', '3']);
      expect(cleanFloors(['4', '4', 'Sous-sol'])).toEqual(['4', 'Sous-sol']);
    });

    it('crée un point avec ses étages', async () => {
      const created = await service.create(BUILDING, 'org-a', { name: 'Parc', floors: ['1', '2'] });
      expect(created).toEqual(expect.objectContaining({ name: 'Parc', floors: ['1', '2'] }));
    });

    it('refuse un nom vide', async () => {
      await expect(service.create(BUILDING, 'org-a', { name: ' ' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('retirer un point change aussi son QR (l’affiche cesse de fonctionner)', async () => {
      await service.remove(BUILDING, 'org-a', 'point-b');
      expect(prisma.assemblyPoint.updateMany.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ isActive: false, publicToken: expect.any(String) }),
      );
    });
  });

  describe('QR du point scanné par la personne', () => {
    it('confirme en sécurité au point, avec le téléphone reconnu', async () => {
      const result = await service.confirmAtPoint(POINT_TOKEN, { status: 'SAFE' }, 'device-token');
      expect(result).toEqual(expect.objectContaining({ recorded: true, pointName: 'Stationnement Est' }));
      expect(occupancy.setAccountabilityStatus).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'PRESENT', assemblyPointId: 'point-b', source: 'MUSTER_QR', occupantRecordId: 'rec-1' }),
        'org-a',
        expect.objectContaining({ type: 'SELF' }),
      );
    });

    it('une demande d’aide devient « blessé ou besoin d’aide »', async () => {
      await service.confirmAtPoint(POINT_TOKEN, { status: 'HELP' }, 'device-token');
      expect(occupancy.setAccountabilityStatus.mock.calls[0][0]).toEqual(
        expect.objectContaining({ status: 'INJURED', note: expect.stringMatching(/aide/) }),
      );
    });

    it('sans téléphone reconnu ni NIP, demande le NIP', async () => {
      presence.identifyEmployeeForBuilding.mockResolvedValue(null);
      await expect(service.confirmAtPoint(POINT_TOKEN, { status: 'SAFE' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('sans évacuation en cours, refuse', async () => {
      prisma.evacuationEvent.findFirst.mockResolvedValue(null);
      await expect(service.confirmAtPoint(POINT_TOKEN, { status: 'SAFE' }, 'device')).rejects.toBeInstanceOf(GoneException);
    });

    it('personne absente de la liste figée : rien n’est inscrit', async () => {
      prisma.evacuationCheckIn.findFirst.mockResolvedValue(null);
      const result = await service.confirmAtPoint(POINT_TOKEN, { status: 'SAFE' }, 'device');
      expect(result).toEqual(expect.objectContaining({ recorded: false, reason: 'NOT_IN_REGISTER' }));
      expect(occupancy.setAccountabilityStatus).not.toHaveBeenCalled();
    });

    it('refuse un QR mal formé', async () => {
      await expect(service.publicPointInfo('pas-un-qr')).rejects.toThrow('QR inconnu');
    });
  });

  describe('lien personnel', () => {
    const token = 'a'.repeat(32);
    const checkin = (overrides: any = {}) => ({
      occupantRecordId: 'rec-1',
      status: 'PENDING',
      assemblyPointId: null,
      occupantRecord: { firstName: 'Julie', lastName: 'Roy' },
      evacuationEvent: {
        id: 'evac-1',
        status: 'ACTIVE',
        triggeredAt: new Date(),
        organizationId: 'org-a',
        buildingId: BUILDING,
        building: { name: 'Tour A' },
      },
      ...overrides,
    });

    it('ne garde que l’empreinte du lien', async () => {
      prisma.evacuationCheckIn.findMany.mockResolvedValue([{ id: 'c1', occupantRecord: { employeeId: 'emp-1' } }]);
      const links = await service.issueSelfLinks('evac-1');
      expect(links).toHaveLength(1);
      const stored = prisma.evacuationCheckIn.updateMany.mock.calls[0][0].data.selfTokenHash;
      expect(stored).toBe(createHash('sha256').update(links[0].token).digest('hex'));
      expect(stored).not.toBe(links[0].token);
    });

    it('confirme en sécurité avec le point choisi', async () => {
      prisma.evacuationCheckIn.findFirst.mockResolvedValue(checkin());
      await service.confirmSelfLink(token, { status: 'SAFE', assemblyPointId: 'point-b' });
      expect(occupancy.setAccountabilityStatus.mock.calls[0][0]).toEqual(
        expect.objectContaining({ status: 'PRESENT', assemblyPointId: 'point-b', source: 'SELF_LINK' }),
      );
    });

    it('« en sécurité ailleurs » est compté sans point', async () => {
      prisma.evacuationCheckIn.findFirst.mockResolvedValue(checkin());
      await service.confirmSelfLink(token, { status: 'SAFE', elsewhere: true, assemblyPointId: 'point-b' });
      expect(occupancy.setAccountabilityStatus.mock.calls[0][0]).toEqual(
        expect.objectContaining({ status: 'SAFE_ELSEWHERE', assemblyPointId: null }),
      );
    });

    it('le lien ne sert plus une fois l’évacuation close', async () => {
      prisma.evacuationCheckIn.findFirst.mockResolvedValue(
        checkin({ evacuationEvent: { ...checkin().evacuationEvent, status: 'RESOLVED' } }),
      );
      expect((await service.selfLinkInfo(token)).active).toBe(false);
      await expect(service.confirmSelfLink(token, { status: 'SAFE' })).rejects.toBeInstanceOf(GoneException);
    });

    it('refuse une réponse inconnue', async () => {
      await expect(service.confirmSelfLink(token, { status: 'PEUT-ETRE' })).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('QR personnel scanné par le responsable', () => {
    const actor = { type: 'CLIENT_USER', id: 'u1', name: 'Agent' };

    it('employé : badge ou téléphone', async () => {
      prisma.buildingEmployee.findFirst.mockResolvedValue({ id: 'emp-1' });
      prisma.evacuationCheckIn.findFirst.mockResolvedValue({
        occupantRecordId: 'rec-1',
        occupantRecord: { firstName: 'Julie', lastName: 'Roy', type: 'EMPLOYE' },
      });
      const result = await service.wardenScan(BUILDING, 'evac-1', 'org-a', { qrToken: 'qr', assemblyPointId: 'point-b' }, actor);
      expect(result).toEqual(expect.objectContaining({ recorded: true, name: 'Julie Roy' }));
      expect(occupancy.setAccountabilityStatus.mock.calls[0][0]).toEqual(
        expect.objectContaining({ status: 'PRESENT', source: 'WARDEN_SCAN', assemblyPointId: 'point-b' }),
      );
    });

    it('visiteur : QR de son invitation', async () => {
      prisma.visitorInvitation.findFirst.mockResolvedValue({ firstName: 'Paul', lastName: 'Visiteur' });
      prisma.evacuationCheckIn.findFirst.mockResolvedValue({
        occupantRecordId: 'rec-2',
        occupantRecord: { firstName: 'Paul', lastName: 'Visiteur', type: 'VISITEUR' },
      });
      await service.wardenScan(BUILDING, 'evac-1', 'org-a', { qrToken: 'inv' }, actor);
      expect(prisma.evacuationCheckIn.findFirst.mock.calls[0][0].where.occupantRecord).toEqual(
        expect.objectContaining({ type: 'VISITEUR' }),
      );
    });

    it('code inconnu', async () => {
      prisma.evacuationCheckIn.findFirst.mockResolvedValue(null);
      expect(await service.wardenScan(BUILDING, 'evac-1', 'org-a', { qrToken: 'x' }, actor)).toEqual({
        recorded: false,
        reason: 'UNKNOWN_CODE',
      });
    });
  });

  it('équipe de sécurité : seuls superviseurs et responsables règlent les points', () => {
    const path = `/client-portal/buildings/${BUILDING}/sentinelle/assembly-points`;
    expect(isSecurityRouteAllowed('SECURITY_AGENT', 'POST', path)).toBe(false);
    expect(isSecurityRouteAllowed('SECURITY_SUPERVISOR', 'POST', path)).toBe(true);
    expect(isSecurityRouteAllowed('SECURITY_AGENT', 'GET', path)).toBe(true);
    expect(isSecurityRouteAllowed('SECURITY_AGENT', 'POST', `/client-portal/buildings/${BUILDING}/sentinelle/evacuations/${BUILDING}/scan`)).toBe(true);
  });
});
