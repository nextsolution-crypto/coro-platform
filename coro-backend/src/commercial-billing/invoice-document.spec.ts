import { balanceMinor, billToSnapshotFrom, moneyFr, renderInvoiceHtml } from './invoice-document';

describe('facture CORO — document', () => {
  const invoice = {
    number: 'CORO-2027-0001',
    status: 'PARTIAL',
    periodStart: '2027-01-01',
    periodEnd: '2027-03-31',
    issuedAt: new Date('2027-01-02T15:00:00Z'),
    dueDate: new Date('2027-02-01T15:00:00Z'),
    currency: 'CAD',
    subtotalMinor: 100_000n,
    federalTaxMinor: 5_000n,
    provincialTaxMinor: 9_975n,
    totalMinor: 114_975n,
    paidMinor: 50_000n,
    issuerSnapshot: {
      legalName: 'CORO Inc.',
      addressLine1: '1 rue Principale',
      city: 'Rougemont',
      subdivision: 'QC',
      federalTaxNumber: '123456789RT0001',
      provincialTaxNumber: '1234567890TQ0001',
      paymentInstructions: 'Virement Interac à factures@getcoro.io',
    },
    billToSnapshot: { name: 'Firme <Test> & fils', address: '10 boul. X', email: 'compta@test.ca' },
    subscription: { reference: 'SUB-001' },
    taxConfiguration: { federalRatePartsPerMillion: 50_000, provincialRatePartsPerMillion: 99_750 },
    lines: [{ description: 'CORO Professional (du 1er janvier 2027 au 31 mars 2027)', quantity: '1', unitAmountMinor: 100_000n, subtotalMinor: 100_000n, adjustmentMinor: 0n, displayOrder: 1 }],
    payments: [{ amountMinor: 50_000n, paidAt: new Date('2027-01-20T00:00:00Z'), status: 'RECORDED' }],
    creditNotes: [],
  };

  it('formate les montants à la québécoise', () => {
    expect(moneyFr(123_456_78n)).toBe('123 456,78 $');
    expect(moneyFr('5')).toBe('0,05 $');
  });

  it('rend une facture bilingue avec taxes, paiements, solde et modalités', () => {
    const html = renderInvoiceHtml(invoice);
    expect(html).toContain('Facture');
    expect(html).toContain('Invoice');
    expect(html).toContain('CORO-2027-0001');
    expect(html).toContain('TPS / GST : 123456789RT0001');
    expect(html).toContain('TVQ / QST : 1234567890TQ0001');
    expect(html).toContain('9,975');
    expect(html).toContain('Solde à payer / Balance due');
    expect(html).toContain(moneyFr(64_975n));
    expect(html).toContain('Virement Interac');
    expect(html).toContain('Firme &lt;Test&gt; &amp; fils');
    expect(html).not.toContain('<Test>');
  });

  it('déduit les notes de crédit émises du solde', () => {
    expect(balanceMinor({ totalMinor: 1000n, paidMinor: 200n, creditNotes: [{ number: 'NC-1', amountMinor: 300n, status: 'ISSUED' }, { number: null, amountMinor: 999n, status: 'DRAFT' }] })).toBe(500n);
    expect(balanceMinor({ totalMinor: 1000n, paidMinor: 1000n, creditNotes: [] })).toBe(0n);
  });

  it('prend le nom d’entreprise de l’organisation, sinon son nom', () => {
    expect(billToSnapshotFrom({ name: 'Org', companyName: '  Firme Inc. ', companyEmail: '' })).toEqual({ name: 'Firme Inc.', address: null, email: null, phone: null });
    expect(billToSnapshotFrom({ name: 'Org' }).name).toBe('Org');
  });
});
