import {
  PopulationDeliveryService,
  PopulationProviderError,
} from './population-delivery.service';
import {
  POPULATION_CONTROLLED_LIVE_TEST_OPERATION,
  POPULATION_CONTROLLED_LIVE_TEST_SMS_SENDER_E164,
} from './population-controlled-live-test.constants';

describe('PopulationDeliveryService', () => {
  let service: PopulationDeliveryService;

  const originalEnvironment = { ...process.env };
  const originalFetch = global.fetch;
  const originalApiKey = process.env.BREVO_API_KEY;
  const originalSmsSender = process.env.BREVO_SMS_SENDER;
  const originalSenderEmail = process.env.BREVO_SENDER_EMAIL;

  beforeEach(() => {
    service = new PopulationDeliveryService();

    process.env.BREVO_API_KEY = 'test-brevo-api-key';

    process.env.BREVO_SMS_SENDER = 'CORO';
    process.env.BREVO_SENDER_EMAIL = 'info@getcoro.io';

    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...originalEnvironment };
  });

  afterAll(() => {
    global.fetch = originalFetch;

    if (originalApiKey === undefined) {
      delete process.env.BREVO_API_KEY;
    } else {
      process.env.BREVO_API_KEY = originalApiKey;
    }

    if (originalSmsSender === undefined) {
      delete process.env.BREVO_SMS_SENDER;
    } else {
      process.env.BREVO_SMS_SENDER = originalSmsSender;
    }

    if (originalSenderEmail === undefined) {
      delete process.env.BREVO_SENDER_EMAIL;
    } else {
      process.env.BREVO_SENDER_EMAIL = originalSenderEmail;
    }
  });

  it('envoie un SMS transactionnel via Brevo', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 201,
      text: jest.fn().mockResolvedValue(
        JSON.stringify({
          messageId: 'sms-brevo-123',
        }),
      ),
    });

    const result = await service.sendSms('+15145550101', 'Alerte CORO');

    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.brevo.com/v3/transactionalSMS/send',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-key': 'test-brevo-api-key',
        },
      }),
    );

    const request = (global.fetch as jest.Mock).mock.calls[0][1];

    expect(JSON.parse(request.body)).toEqual({
      sender: 'CORO',
      recipient: '+15145550101',
      content: 'Alerte CORO',
      type: 'transactional',
    });

    expect(result).toEqual({
      provider: 'BREVO',
      providerMessageId: 'sms-brevo-123',
    });
  });

  function controlledService() {
    Object.assign(process.env, {
      POPULATION_CONTROLLED_LIVE_TEST_ENABLED: 'true',
      POPULATION_CONTROLLED_LIVE_TEST_STOP: 'false',
      POPULATION_CONTROLLED_LIVE_TEST_ORGANIZATION_ID: 'org-test',
      POPULATION_CONTROLLED_LIVE_TEST_PROGRAM_ID: 'program-test',
      POPULATION_CONTROLLED_LIVE_TEST_ALERT_ID: 'alert-test',
      POPULATION_CONTROLLED_LIVE_TEST_EXPIRES_AT: new Date(
        Date.now() + 1800000,
      ).toISOString(),
    });
    return new PopulationDeliveryService({
      evaluate: jest.fn(async () => ({ disposition: 'LIVE' })),
    } as never);
  }
  const controlledContext = {
    programId: 'program-test',
    alertId: 'alert-test',
    deliveryId: 'delivery-test',
  };

  it('transmet le TFN E.164 exact pour le test contrôlé', async () => {
    process.env.BREVO_SMS_SENDER =
      POPULATION_CONTROLLED_LIVE_TEST_SMS_SENDER_E164;
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 201,
      text: jest.fn().mockResolvedValue(JSON.stringify({ messageId: 'sms-1' })),
    });

    await controlledService().sendSms(
      '+15145550101',
      'EXERCICE / TEST CORO',
      'org-test',
      POPULATION_CONTROLLED_LIVE_TEST_OPERATION,
      'idempotency-key',
      controlledContext,
    );

    expect(
      JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).sender,
    ).toBe(POPULATION_CONTROLLED_LIVE_TEST_SMS_SENDER_E164);
  });

  it('forwards the idempotency key as the SMS correlation tag', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 201,
      text: jest.fn().mockResolvedValue(JSON.stringify({ messageId: 'sms-2' })),
    });

    await service.sendSms(
      '+15145550101',
      'Alerte CORO',
      undefined,
      'POPULATION_ALERT',
      '11111111-1111-4111-8111-111111111111',
    );

    expect(
      JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).tag,
    ).toBe('11111111-1111-4111-8111-111111111111');
  });

  it.each([
    ['absent', undefined],
    ['fallback historique', 'CORO'],
    ['différent', '+18335550123'],
  ])(
    'refuse le sender contrôlé %s avant tout appel fournisseur',
    async (_label, sender) => {
      if (sender === undefined) delete process.env.BREVO_SMS_SENDER;
      else process.env.BREVO_SMS_SENDER = sender;

      await expect(
        controlledService().sendSms(
          '+15145550101',
          'EXERCICE / TEST CORO',
          'org-test',
          POPULATION_CONTROLLED_LIVE_TEST_OPERATION,
          'idempotency-key',
          controlledContext,
        ),
      ).rejects.toMatchObject({
        code: 'CONTROLLED_TEST_SMS_SENDER_INVALID',
        outcome: 'NON_RETRYABLE',
      });
      expect(global.fetch).not.toHaveBeenCalled();
    },
  );

  it('envoie un courriel transactionnel via Brevo', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 201,
      text: jest.fn().mockResolvedValue(
        JSON.stringify({
          messageId: '<email-123@brevo>',
        }),
      ),
    });

    const result = await service.sendEmail({
      destination: 'citoyen@example.com',
      subject: 'Alerte CORO',
      html: '<p>Mettez-vous à l’abri.</p>',
      providerIdempotencyKey: '11111111-1111-4111-8111-111111111111',
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.brevo.com/v3/smtp/email',
      expect.objectContaining({
        method: 'POST',
      }),
    );

    const request = (global.fetch as jest.Mock).mock.calls[0][1];

    expect(JSON.parse(request.body)).toEqual({
      sender: {
        name: 'CORO Sentinelle',
        email: 'info@getcoro.io',
      },
      to: [
        {
          email: 'citoyen@example.com',
        },
      ],
      subject: 'Alerte CORO',
      htmlContent: '<p>Mettez-vous à l’abri.</p>',
      headers: {
        idempotencyKey: '11111111-1111-4111-8111-111111111111',
        'X-Mailin-custom':
          'coro-population=11111111-1111-4111-8111-111111111111',
      },
    });

    expect(result).toEqual({
      provider: 'BREVO',
      providerMessageId: '<email-123@brevo>',
    });
  });

  it('rejette une réponse HTTP Brevo en erreur', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 401,
      text: jest.fn().mockResolvedValue(
        JSON.stringify({
          message: 'Unauthorized',
        }),
      ),
    });

    await expect(
      service.sendSms('+15145550101', 'Alerte CORO'),
    ).rejects.toMatchObject({
      name: 'PopulationProviderError',
      code: 'BREVO_HTTP_401',
      message: 'Unauthorized',
    });
  });

  it('SMS refusé par saturation (429) : nouvel essai possible, rien n’est parti', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 429,
      text: jest.fn().mockResolvedValue(JSON.stringify({ message: 'Too many requests' })),
    });

    await expect(service.sendSms('+15145550101', 'Alerte CORO')).rejects.toMatchObject({
      code: 'BREVO_HTTP_429',
      outcome: 'RETRYABLE_CONFIRMED',
    });
  });

  it('SMS refusé pour une autre raison : échec définitif', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 400,
      text: jest.fn().mockResolvedValue(JSON.stringify({ message: 'Invalid number' })),
    });

    await expect(service.sendSms('+15145550101', 'Alerte CORO')).rejects.toMatchObject({
      code: 'BREVO_HTTP_400',
      outcome: 'NON_RETRYABLE',
    });
  });

  it('distingue une erreur réseau d’une erreur HTTP', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error('ECONNRESET'));

    await expect(
      service.sendSms('+15145550101', 'Alerte CORO'),
    ).rejects.toMatchObject({
      name: 'PopulationProviderError',
      code: 'BREVO_NETWORK_ERROR',
    });
  });

  it('refuse tout envoi si BREVO_API_KEY est absente', async () => {
    delete process.env.BREVO_API_KEY;

    await expect(
      service.sendSms('+15145550101', 'Alerte CORO'),
    ).rejects.toBeInstanceOf(PopulationProviderError);

    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('ne propage pas une réponse fournisseur arbitrairement longue', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 400,
      text: jest.fn().mockResolvedValue('X'.repeat(5000)),
    });

    try {
      await service.sendSms('+15145550101', 'Alerte CORO');

      throw new Error('Le test aurait dû lever une erreur');
    } catch (error) {
      expect(error).toBeInstanceOf(PopulationProviderError);

      expect(
        (error as PopulationProviderError).message.length,
      ).toBeLessThanOrEqual(500);
    }
  });

  it('accepte une réponse Brevo 2xx sans messageId', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 204,
      text: jest.fn().mockResolvedValue(''),
    });

    const result = await service.sendSms('+15145550101', 'Alerte CORO');

    expect(result).toEqual({
      provider: 'BREVO',
      providerMessageId: null,
    });
  });

  it('réutilise exactement la même clé fournisseur lors de deux tentatives', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 201,
      text: jest
        .fn()
        .mockResolvedValue(JSON.stringify({ messageId: '<email@brevo>' })),
    });
    const data = {
      destination: 'citoyen@example.com',
      subject: 'Alerte CORO',
      html: '<p>Alerte</p>',
      providerIdempotencyKey: '22222222-2222-4222-8222-222222222222',
    };
    await service.sendEmail(data);
    await service.sendEmail(data);
    for (const call of (global.fetch as jest.Mock).mock.calls) {
      expect(JSON.parse(call[1].body).headers.idempotencyKey).toBe(
        data.providerIdempotencyKey,
      );
    }
  });

  it.each([
    [400, 'NON_RETRYABLE'],
    [401, 'NON_RETRYABLE'],
    [403, 'NON_RETRYABLE'],
    [429, 'RETRYABLE_CONFIRMED'],
    [500, 'OUTCOME_UNKNOWN'],
    [503, 'OUTCOME_UNKNOWN'],
  ] as const)('classifie HTTP %s comme %s', async (status, outcome) => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status,
      text: jest
        .fn()
        .mockResolvedValue(JSON.stringify({ message: 'provider error' })),
    });
    await expect(
      service.sendEmail({
        destination: 'citoyen@example.com',
        subject: 'Alerte',
        html: '<p>Alerte</p>',
        providerIdempotencyKey: '33333333-3333-4333-8333-333333333333',
      }),
    ).rejects.toMatchObject({ outcome });
  });

  it('classifie une rupture réseau comme outcome unknown', async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error('ECONNRESET'));
    await expect(
      service.sendEmail({
        destination: 'citoyen@example.com',
        subject: 'Alerte',
        html: '<p>Alerte</p>',
        providerIdempotencyKey: '44444444-4444-4444-8444-444444444444',
      }),
    ).rejects.toMatchObject({
      code: 'BREVO_NETWORK_ERROR',
      outcome: 'OUTCOME_UNKNOWN',
    });
  });

  it('interrompt un fetch courriel au timeout explicite', async () => {
    process.env.POPULATION_EMAIL_TIMEOUT_MS = '10';
    (global.fetch as jest.Mock).mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () =>
            reject(new Error('aborted')),
          );
        }),
    );
    await expect(
      service.sendEmail({
        destination: 'citoyen@example.com',
        subject: 'Alerte',
        html: '<p>Alerte</p>',
        providerIdempotencyKey: '55555555-5555-4555-8555-555555555555',
      }),
    ).rejects.toMatchObject({
      code: 'BREVO_TIMEOUT',
      outcome: 'OUTCOME_UNKNOWN',
    });
    delete process.env.POPULATION_EMAIL_TIMEOUT_MS;
  });

  it('refuse un timeout susceptible de depasser la lease de livraison', async () => {
    process.env.POPULATION_EMAIL_TIMEOUT_MS = '60001';
    await expect(
      service.sendEmail({
        destination: 'citoyen@example.com',
        subject: 'Alerte',
        html: '<p>Alerte</p>',
      }),
    ).rejects.toMatchObject({
      code: 'EMAIL_TIMEOUT_INVALID',
      outcome: 'NON_RETRYABLE',
    });
    expect(global.fetch).not.toHaveBeenCalled();
    delete process.env.POPULATION_EMAIL_TIMEOUT_MS;
  });
  it('refuses a controlled provider call without canonical policy/context', async () => {
    await expect(
      service.sendSms(
        '+15145550101',
        'EXERCICE / TEST',
        undefined,
        POPULATION_CONTROLLED_LIVE_TEST_OPERATION,
      ),
    ).rejects.toMatchObject({
      code: 'CONTROLLED_TEST_PROVIDER_AUTHORITY_INVALID',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('rechecks expiry after the asynchronous canonical policy decision', async () => {
    controlledService();
    const guarded = new PopulationDeliveryService({
      evaluate: jest.fn(async () => {
        process.env.POPULATION_CONTROLLED_LIVE_TEST_EXPIRES_AT = new Date(
          0,
        ).toISOString();
        return { disposition: 'LIVE' };
      }),
    } as never);
    process.env.BREVO_SMS_SENDER =
      POPULATION_CONTROLLED_LIVE_TEST_SMS_SENDER_E164;
    await expect(
      guarded.sendSms(
        '+15145550101',
        'EXERCICE / TEST',
        'org-test',
        POPULATION_CONTROLLED_LIVE_TEST_OPERATION,
        'idempotency-key',
        controlledContext,
      ),
    ).rejects.toMatchObject({
      code: 'CONTROLLED_TEST_PROVIDER_AUTHORITY_INVALID',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('records controlled SMS network ambiguity without permitting a retry', async () => {
    const guarded = controlledService();
    process.env.BREVO_SMS_SENDER =
      POPULATION_CONTROLLED_LIVE_TEST_SMS_SENDER_E164;
    (global.fetch as jest.Mock).mockRejectedValue(
      new Error('synthetic network failure'),
    );
    await expect(
      guarded.sendSms(
        '+15145550101',
        'EXERCICE / TEST',
        'org-test',
        POPULATION_CONTROLLED_LIVE_TEST_OPERATION,
        'idempotency-key',
        controlledContext,
      ),
    ).rejects.toMatchObject({ outcome: 'OUTCOME_UNKNOWN' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
