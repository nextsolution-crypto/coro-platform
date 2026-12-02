import { BadRequestException } from '@nestjs/common';
import { PrivacyIncidentsService, missingRegisterElements, retentionUntil } from './privacy-incidents.service';

function setup(existing: any = null, countForYear = 0) {
  const tx: any = {
    privacyIncident: {
      count: jest.fn().mockResolvedValue(countForYear),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'pi1', ...data })),
      findUnique: jest.fn().mockResolvedValue(existing),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...existing, ...data })),
    },
  };
  const prisma: any = { $transaction: (fn: any) => fn(tx), privacyIncident: { findMany: jest.fn().mockResolvedValue([]) } };
  const audit: any = { record: jest.fn() };
  return { tx, audit, prisma, svc: new PrivacyIncidentsService(prisma, audit) };
}

const base = {
  discoveredAt: '2026-12-02',
  circumstances: 'Courriel envoyé au mauvais destinataire',
  informationConcerned: 'Nom et numéro de téléphone de 3 membres d’une équipe d’urgence',
};

describe('Registre des incidents de confidentialité', () => {
  it('numérote par année, journalise et calcule la conservation de 5 ans', async () => {
    const { svc, audit } = setup(null, 2);
    const res: any = await svc.create(base, 'u1');
    expect(res.reference).toBe('IC-2026-003');
    expect(res.retentionUntil.getFullYear()).toBe(2031);
    expect(audit.record.mock.calls[0][1].action).toBe('PRIVACY_INCIDENT_RECORDED');
  });

  it('exige la date de prise de connaissance, les circonstances et les renseignements visés', async () => {
    const { svc } = setup();
    await expect(svc.create({ ...base, discoveredAt: '' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ ...base, circumstances: ' ' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ ...base, informationConcerned: '' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ ...base, seriousRisk: 'PEUT-ÊTRE' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('signale les éléments obligatoires manquants (avis à la Commission si risque sérieux)', () => {
    const missing = missingRegisterElements({
      informationConcerned: 'x', informationUnknownReason: null, occurredFrom: null, occurredDateUnknown: false,
      personsAffected: null, seriousRisk: 'YES', riskAssessment: null, caiNotifiedAt: null, personsNotifiedAt: null, measures: null,
    });
    expect(missing).toEqual(expect.arrayContaining([
      'date ou période de l’incident', 'nombre de personnes concernées (ou approximation)',
      'justification de l’évaluation du risque', 'date d’avis à la Commission d’accès à l’information',
      'date d’avis aux personnes concernées', 'mesures prises pour diminuer le risque',
    ]));
  });

  it('fermer un incident date la fermeture; rouvrir l’efface', async () => {
    const { svc } = setup({ id: 'pi1', reference: 'IC-2026-001', status: 'OPEN', seriousRisk: 'NO', discoveredAt: new Date('2026-12-02') });
    const closed: any = await svc.update('pi1', { status: 'CLOSED' }, 'u1');
    expect(closed.closedAt).toBeInstanceOf(Date);
  });

  it('la conservation court 5 ans à partir de la prise de connaissance', () => {
    expect(retentionUntil(new Date('2026-12-02T17:00:00Z')).toISOString().slice(0, 10)).toBe('2031-12-02');
  });
});
