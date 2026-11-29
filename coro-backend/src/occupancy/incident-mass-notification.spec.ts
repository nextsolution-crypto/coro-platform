import { IncidentNotificationDispatcherService } from './incident-notification-dispatcher.service';

// Avis aux occupants en masse (2 000 à 3 000 personnes) : insertion groupée
// dans la file d'envoi, par tranches, idempotente.
describe('mise en file groupée des avis aux occupants', () => {
  beforeAll(() => {
    process.env.INCIDENT_OUTBOX_KEY_BASE64 = Buffer.alloc(32, 7).toString('base64');
  });

  it('met 6 000 avis en file en 6 insertions, chiffrés, sans doublon', async () => {
    const calls: any[] = [];
    const tx: any = {
      incidentNotificationDelivery: {
        createMany: jest.fn(async (args: any) => {
          calls.push(args);
          return { count: args.data.length };
        }),
      },
    };
    const service = new IncidentNotificationDispatcherService({} as any, {} as any);
    const inputs = Array.from({ length: 6000 }, (_, i) => ({
      organizationId: 'org',
      incidentEventId: 'inc',
      channel: (i % 2 ? 'SMS' : 'EMAIL') as 'SMS' | 'EMAIL',
      purpose: 'OCCUPANT_ALERT',
      idempotencyKey: `inc:occupant:${i}`,
      envelope: { destination: `p${i}@exemple.ca`, subject: 'Avis', html: '<p>Évacuez</p>', message: 'Évacuez' },
    }));
    const started = Date.now();
    await expect(service.enqueueMany(inputs, tx)).resolves.toEqual({ created: 6000 });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(calls).toHaveLength(6);
    expect(calls.every((c) => c.skipDuplicates === true && c.data.length === 1000)).toBe(true);
    const row = calls[0].data[0];
    expect(row.encryptedEnvelope).toBeDefined();
    expect(JSON.stringify(row)).not.toContain('p0@exemple.ca');
    expect(row.recipientHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
