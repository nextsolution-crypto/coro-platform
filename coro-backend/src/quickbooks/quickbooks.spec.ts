jest.mock('@prisma/client', () => ({ Prisma: {} }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));

import { customerDisplayName, invoicePayload, paymentPayload, qbString, retryDelayMs, totalGapMinor, authorizeUrl } from './quickbooks-mapping';
import { QuickBooksService } from './quickbooks.service';

process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'x'.repeat(64);

describe('QuickBooks — correspondance', () => {
  it('construit une facture QuickBooks fidèle à la facture CORO', () => {
    const payload = invoicePayload(
      {
        number: 'CORO-2027-0001',
        issuedAt: new Date('2027-01-02T15:00:00Z'),
        dueDate: new Date('2027-02-01T15:00:00Z'),
        periodStart: new Date('2027-01-01T00:00:00Z'),
        periodEnd: new Date('2027-03-31T00:00:00Z'),
        totalMinor: 114_975n,
        lines: [
          { description: 'Sentinelle', subtotalMinor: 30_000n, taxable: true, displayOrder: 2 },
          { description: 'CORO Professional', subtotalMinor: 70_000n, taxable: true, displayOrder: 1 },
        ],
      },
      { customerId: '58', itemId: '7', taxCodeId: '12' },
    );
    expect(payload).toMatchObject({ CustomerRef: { value: '58' }, DocNumber: 'CORO-2027-0001', TxnDate: '2027-01-02', DueDate: '2027-02-01', GlobalTaxCalculation: 'TaxExcluded' });
    expect(payload.Line.map((l) => [l.Description, l.Amount, l.SalesItemLineDetail.TaxCodeRef.value, l.SalesItemLineDetail.ItemRef.value])).toEqual([
      ['CORO Professional', 700, '12', '7'],
      ['Sentinelle', 300, '12', '7'],
    ]);
  });

  it('applique le paiement à la facture QuickBooks', () => {
    expect(paymentPayload({ id: 'p1', amountMinor: 50_000n, paidAt: new Date('2027-01-20T12:00:00Z'), evidenceReference: 'Virement 123456789012345678901234' }, { customerId: '58', invoiceId: '130' })).toMatchObject({
      TotalAmt: 500,
      TxnDate: '2027-01-20',
      PaymentRefNum: 'Virement 123456789012',
      Line: [{ Amount: 500, LinkedTxn: [{ TxnId: '130', TxnType: 'Invoice' }] }],
    });
  });

  it('nomme le client sans homonyme et échappe les requêtes', () => {
    expect(customerDisplayName({ organizationId: 'abcdef12-3456', name: 'Org', companyName: 'Firme: Inc.' })).toBe('Firme  Inc. (CORO abcdef12)');
    expect(qbString("L'Équipe")).toBe("L\\'Équipe");
  });

  it('mesure l’écart de total et espace les nouveaux essais', () => {
    expect(totalGapMinor(114_975n, 1149.75)).toBe(0);
    expect(totalGapMinor('114975', 1149.76)).toBe(-1);
    expect(totalGapMinor(1n, undefined)).toBeNull();
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(9)).toBe(7_200_000);
  });

  it('demande l’autorisation comptable avec l’adresse de retour CORO', () => {
    const url = new URL(authorizeUrl('client-1', 'etat'));
    expect(url.searchParams.get('scope')).toBe('com.intuit.quickbooks.accounting');
    expect(url.searchParams.get('redirect_uri')).toBe('https://api.getcoro.io/api/admin/v1/quickbooks/callback');
    expect(url.searchParams.get('state')).toBe('etat');
  });
});

describe('QuickBooks — synchronisation', () => {
  function harness() {
    const records: Record<string, Record<string, unknown>> = {};
    let seq = 0;
    const key = (w: { realmId: string; entityType: string; coroId: string }) => `${w.entityType}:${w.coroId}`;
    const connection: Record<string, unknown> = {
      id: 'platform',
      environment: 'SANDBOX',
      clientId: 'cid',
      realmId: '999',
      syncEnabled: true,
      syncFrom: new Date('2027-01-01T00:00:00Z'),
      itemId: '7',
      taxCodeId: '12',
      accessExpiresAt: new Date(Date.now() + 3_600_000),
    };
    const prisma = {
      quickBooksConnection: {
        findUnique: jest.fn().mockImplementation(() => Promise.resolve(connection)),
        update: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => Promise.resolve(Object.assign(connection, data))),
      },
      quickBooksSyncRecord: {
        findMany: jest.fn().mockImplementation(({ where }: { where: { status?: string } }) =>
          Promise.resolve(Object.values(records).filter((r) => !where.status || r.status === where.status))),
        createMany: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown>[] }) => {
          for (const row of data) records[`${row.entityType as string}:${row.coroId as string}`] = { id: `r${++seq}`, status: 'PENDING', attempts: 0, quickbooksId: null, createdAt: new Date(seq), nextAttemptAt: new Date(0), ...row };
          return Promise.resolve({ count: data.length });
        }),
        findUnique: jest.fn().mockImplementation(({ where }: { where: { realmId_entityType_coroId: { realmId: string; entityType: string; coroId: string } } }) =>
          Promise.resolve(records[key(where.realmId_entityType_coroId)] ?? null)),
        update: jest.fn().mockImplementation(({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const r = Object.values(records).find((x) => x.id === where.id)!;
          Object.assign(r, data);
          return Promise.resolve(r);
        }),
        upsert: jest.fn().mockImplementation(({ where, create }: { where: { realmId_entityType_coroId: { realmId: string; entityType: string; coroId: string } }; create: Record<string, unknown> }) => {
          records[key(where.realmId_entityType_coroId)] = { id: `r${++seq}`, ...create };
          return Promise.resolve(records[key(where.realmId_entityType_coroId)]);
        }),
      },
      commercialInvoice: {
        findMany: jest.fn().mockResolvedValue([{ id: 'inv1', organizationId: 'org1', status: 'PARTIAL', payments: [{ id: 'pay1' }] }]),
        findUnique: jest.fn().mockResolvedValue({
          id: 'inv1', organizationId: 'org1', number: 'CORO-2027-0001', status: 'PARTIAL', issuedAt: new Date('2027-01-02T00:00:00Z'), dueDate: new Date('2027-02-01T00:00:00Z'),
          periodStart: new Date('2027-01-01T00:00:00Z'), periodEnd: new Date('2027-03-31T00:00:00Z'), totalMinor: 114_975n,
          lines: [{ description: 'CORO Professional', subtotalMinor: 100_000n, taxable: true, displayOrder: 1 }],
        }),
      },
      commercialPayment: {
        findUnique: jest.fn().mockResolvedValue({ id: 'pay1', invoiceId: 'inv1', amountMinor: 50_000n, paidAt: new Date('2027-01-20T00:00:00Z'), evidenceReference: 'VIR-1', invoice: { id: 'inv1', organizationId: 'org1' } }),
      },
      organization: { findUnique: jest.fn().mockResolvedValue({ id: 'org1', name: 'Firme', companyName: 'Firme Inc.', companyEmail: 'a@b.ca' }) },
    };
    const service = new QuickBooksService(prisma as never, { normalizeReason: (r: string) => r, record: jest.fn() } as never);
    connection.accessTokenCipher = service.encrypt('access');
    connection.refreshTokenCipher = service.encrypt('refresh');
    connection.clientSecretCipher = service.encrypt('secret');
    const calls: { method: string; url: string; body?: unknown }[] = [];
    const responses: ((url: string, method: string) => unknown)[] = [];
    service.fetcher = jest.fn().mockImplementation((url: string, init?: { method?: string; body?: string }) => {
      calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(init.body) : undefined });
      const handler = responses.shift();
      const body = handler ? handler(url, init?.method ?? 'GET') : {};
      const status = (body as { __status?: number }).__status ?? 200;
      return Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
    });
    return { service, records, calls, responses };
  }

  it('crée le client, la facture puis le paiement, et note chaque envoi', async () => {
    const { service, records, calls, responses } = harness();
    responses.push(
      () => ({ QueryResponse: {} }), // client recherché par nom
      () => ({ Customer: { Id: '58' } }),
      () => ({ QueryResponse: {} }), // facture recherchée par numéro
      () => ({ Invoice: { Id: '130', TotalAmt: 1149.75 } }),
      () => ({ Payment: { Id: '140' } }),
    );
    const out = await service.sync(new Date('2027-01-21T00:00:00Z'));
    expect(out.processed).toBe(2);
    expect(records['INVOICE:inv1']).toMatchObject({ status: 'SYNCED', quickbooksId: '130' });
    expect(records['PAYMENT:pay1']).toMatchObject({ status: 'SYNCED', quickbooksId: '140' });
    expect(records['CUSTOMER:org1']).toMatchObject({ quickbooksId: '58' });
    expect(calls.every((c) => c.url.startsWith('https://sandbox-quickbooks.api.intuit.com/v3/company/999/'))).toBe(true);
    expect(calls[3].body).toMatchObject({ DocNumber: 'CORO-2027-0001', CustomerRef: { value: '58' } });
    expect(calls[4].body).toMatchObject({ Line: [{ LinkedTxn: [{ TxnId: '130' }] }] });
  });

  it('signale un total différent et ne recrée pas une facture déjà présente', async () => {
    const { service, records, calls, responses } = harness();
    responses.push(
      () => ({ QueryResponse: { Customer: [{ Id: '58' }] } }),
      () => ({ QueryResponse: { Invoice: [{ Id: '130', TotalAmt: 1149.76 }] } }),
      () => ({ Payment: { Id: '140' } }),
    );
    await service.sync(new Date('2027-01-21T00:00:00Z'));
    expect(records['INVOICE:inv1']).toMatchObject({ status: 'MISMATCH', quickbooksId: '130', detail: { gapMinor: -1 } });
    expect(calls.filter((c) => c.method === 'POST' && c.url.includes('/invoice?'))).toHaveLength(0);
  });

  it('reprend plus tard après une erreur QuickBooks', async () => {
    const { service, records, responses } = harness();
    responses.push(() => ({ __status: 500, Fault: { Error: [{ Message: 'Service indisponible', code: '500' }] } }));
    await service.sync(new Date('2027-01-21T00:00:00Z'));
    expect(records['INVOICE:inv1']).toMatchObject({ status: 'PENDING', attempts: 1 });
    expect(String(records['INVOICE:inv1'].lastError)).toContain('Service indisponible');
    expect((records['INVOICE:inv1'].nextAttemptAt as Date).getTime()).toBe(new Date('2027-01-21T00:01:00Z').getTime());
  });

  it('ne fait rien tant que la synchronisation n’est pas activée', async () => {
    const { service, calls } = harness();
    (await (service as unknown as { prisma: { quickBooksConnection: { update: (a: unknown) => Promise<unknown> } } }).prisma.quickBooksConnection.update({ data: { syncEnabled: false } }));
    expect((await service.sync()).processed).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('chiffre les jetons', () => {
    const { service } = harness();
    const cipher = service.encrypt('jeton-secret');
    expect(cipher).not.toContain('jeton-secret');
    expect(service.decrypt(cipher)).toBe('jeton-secret');
  });
});
