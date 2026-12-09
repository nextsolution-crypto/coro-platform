import { IncidentService } from './incident.service';

describe('Lien personnel « Je suis en sécurité » à l’ouverture d’une évacuation', () => {
  const build = () => {
    const service: any = Object.create(IncidentService.prototype);
    service.prisma = {
      building: { findUnique: jest.fn().mockResolvedValue({ name: 'Tour A' }) },
      buildingEmployee: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'e1', firstName: 'Julie', email: 'julie@example.com', phone: '+15145550101', smsConsent: true },
          { id: 'e2', firstName: 'Paul', email: 'paul@example.com', phone: null, smsConsent: false },
        ]),
      },
    };
    service.assemblyPoints = {
      issueSelfLinks: jest.fn().mockResolvedValue([
        { employeeId: 'e1', token: 'tok1' },
        { employeeId: 'e2', token: 'tok2' },
      ]),
    };
    service.dispatcher = { enqueueMany: jest.fn().mockResolvedValue(undefined) };
    service.kickIncidentDispatch = jest.fn();
    return service;
  };

  it('SMS si consentement, sinon courriel', async () => {
    const service = build();
    const sent = await service.sendSelfConfirmationLinks({ id: 'inc', buildingId: 'b', organizationId: 'o' }, 'evac');
    expect(sent).toBe(2);
    const queue = service.dispatcher.enqueueMany.mock.calls[0][0];
    expect(queue.map((m: any) => m.channel)).toEqual(['SMS', 'EMAIL']);
    expect(queue[0].envelope.message).toMatch(/\/securite\/tok1/);
    expect(queue[0].envelope.message).not.toMatch(/EXERCICE/);
    expect(queue[1].idempotencyKey).toBe('inc:selflink:e2:email');
  });

  it('en exercice, le message porte la mention [EXERCICE]', async () => {
    const service = build();
    await service.sendSelfConfirmationLinks({ id: 'inc', buildingId: 'b', organizationId: 'o', isExercise: true }, 'evac');
    const queue = service.dispatcher.enqueueMany.mock.calls[0][0];
    expect(queue[0].envelope.message.startsWith('[EXERCICE / DRILL]')).toBe(true);
    expect(queue[1].envelope.subject.startsWith('[EXERCICE / DRILL]')).toBe(true);
    expect(queue[1].envelope.html).toMatch(/ceci est un exercice/);
  });
});
