/**
 * Facture CORO : données figées à l'émission et rendu HTML bilingue (FR/EN)
 * pour le PDF. Le rendu ne lit que la facture et ses instantanés : le même
 * PDF est produit à chaque téléchargement.
 */

export type IssuerSnapshot = {
  legalName: string;
  tradeName?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  subdivision?: string | null;
  postalCode?: string | null;
  officialEmail?: string | null;
  officialPhone?: string | null;
  website?: string | null;
  businessNumber?: string | null;
  federalTaxNumber?: string | null;
  provincialTaxNumber?: string | null;
  versionNumber?: number;
  /** Modalités de paiement au moment de l'émission. */
  paymentInstructions?: string | null;
};

export type BillToSnapshot = {
  name: string;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
};

type IssuerVersionLike = IssuerSnapshot & { [key: string]: unknown };

export function issuerSnapshotFrom(version: IssuerVersionLike): IssuerSnapshot {
  return {
    legalName: version.legalName,
    tradeName: version.tradeName ?? null,
    addressLine1: version.addressLine1 ?? null,
    addressLine2: version.addressLine2 ?? null,
    city: version.city ?? null,
    subdivision: version.subdivision ?? null,
    postalCode: version.postalCode ?? null,
    officialEmail: version.officialEmail ?? null,
    officialPhone: version.officialPhone ?? null,
    website: version.website ?? null,
    businessNumber: version.businessNumber ?? null,
    federalTaxNumber: version.federalTaxNumber ?? null,
    provincialTaxNumber: version.provincialTaxNumber ?? null,
    versionNumber: typeof version.versionNumber === 'number' ? version.versionNumber : undefined,
  };
}

export function billToSnapshotFrom(org: {
  name: string;
  companyName?: string | null;
  companyAddress?: string | null;
  companyEmail?: string | null;
  companyPhone?: string | null;
}): BillToSnapshot {
  return {
    name: org.companyName?.trim() || org.name,
    address: org.companyAddress?.trim() || null,
    email: org.companyEmail?.trim() || null,
    phone: org.companyPhone?.trim() || null,
  };
}

export type InvoiceForDocument = {
  number: string | null;
  status: string;
  periodStart: string | Date;
  periodEnd: string | Date;
  issuedAt: string | Date | null;
  dueDate: string | Date | null;
  currency: string;
  subtotalMinor: bigint | string;
  federalTaxMinor: bigint | string;
  provincialTaxMinor: bigint | string;
  totalMinor: bigint | string;
  paidMinor: bigint | string;
  issuerSnapshot: unknown;
  billToSnapshot: unknown;
  subscription?: { reference: string } | null;
  taxConfiguration?: { federalRatePartsPerMillion: number; provincialRatePartsPerMillion: number } | null;
  lines: {
    description: string;
    quantity: unknown;
    unitAmountMinor: bigint | string;
    subtotalMinor: bigint | string;
    adjustmentMinor: bigint | string;
    displayOrder: number;
  }[];
  payments?: { amountMinor: bigint | string; paidAt: string | Date; status: string }[];
  creditNotes?: { number: string | null; amountMinor: bigint | string; status: string }[];
};

export const esc = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

function big(value: bigint | string | number) {
  return typeof value === 'bigint' ? value : BigInt(String(value));
}

/** 1 234,56 $ */
export function moneyFr(value: bigint | string | number) {
  const v = big(value);
  const sign = v < 0n ? '-' : '';
  const abs = v < 0n ? -v : v;
  const dollars = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${dollars},${(abs % 100n).toString().padStart(2, '0')} $`;
}

function isoDay(value: string | Date | null | undefined) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? String(value).slice(0, 10) : d.toISOString().slice(0, 10);
}

function rate(ppm: number | undefined) {
  if (ppm === undefined) return '';
  return `${(ppm / 10_000).toLocaleString('fr-CA', { maximumFractionDigits: 3 })} %`;
}

export function balanceMinor(invoice: Pick<InvoiceForDocument, 'totalMinor' | 'paidMinor' | 'creditNotes'>) {
  const credited = (invoice.creditNotes ?? [])
    .filter((c) => c.status === 'ISSUED')
    .reduce((sum, c) => sum + big(c.amountMinor), 0n);
  const balance = big(invoice.totalMinor) - big(invoice.paidMinor) - credited;
  return balance > 0n ? balance : 0n;
}

export function renderInvoiceHtml(invoice: InvoiceForDocument): string {
  const issuer = (invoice.issuerSnapshot ?? {}) as Partial<IssuerSnapshot>;
  const billTo = (invoice.billToSnapshot ?? {}) as Partial<BillToSnapshot>;
  const lines = [...invoice.lines].sort((a, b) => a.displayOrder - b.displayOrder);
  const statusLabel: Record<string, string> = {
    ISSUED: 'À payer / Due',
    PARTIAL: 'Partiellement payée / Partially paid',
    PAID: 'Payée / Paid',
    PAST_DUE: 'En retard / Past due',
    CANCELLED: 'Annulée / Cancelled',
  };
  const issuerAddress = [
    issuer.addressLine1,
    issuer.addressLine2,
    [issuer.city, issuer.subdivision, issuer.postalCode].filter(Boolean).join(' '),
  ].filter(Boolean);
  const taxIds = [
    issuer.federalTaxNumber ? `TPS / GST : ${esc(issuer.federalTaxNumber)}` : '',
    issuer.provincialTaxNumber ? `TVQ / QST : ${esc(issuer.provincialTaxNumber)}` : '',
    issuer.businessNumber ? `NE / BN : ${esc(issuer.businessNumber)}` : '',
  ].filter(Boolean);
  const credited = (invoice.creditNotes ?? []).filter((c) => c.status === 'ISSUED');
  const payments = (invoice.payments ?? []).filter((p) => p.status === 'RECORDED');
  const rows = lines
    .map((line) => {
      const qty = Number(String(line.quantity ?? '1'));
      const showQty = Number.isFinite(qty) && qty !== 1;
      return `<tr>
        <td>${esc(line.description)}${showQty ? `<div class="muted">${qty.toLocaleString('fr-CA')} × ${moneyFr(line.unitAmountMinor)}</div>` : ''}</td>
        <td class="num">${moneyFr(line.subtotalMinor)}</td>
      </tr>`;
    })
    .join('');
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"/><style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; color: #2C3E50; font-size: 11pt; margin: 0; }
    .inv-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #C0392B; padding-bottom: 16px; }
    .inv-brand { font-size: 26pt; font-weight: 900; letter-spacing: -0.5px; }
    .inv-brand span { color: #C0392B; }
    .inv-title { text-align: right; }
    .inv-title h1 { margin: 0; font-size: 20pt; }
    .inv-title .sub { color: #6C757D; font-size: 10pt; }
    .inv-meta { display: flex; justify-content: space-between; gap: 24px; margin-top: 20px; }
    .inv-box { flex: 1; }
    .inv-box h2 { font-size: 8.5pt; text-transform: uppercase; letter-spacing: 1px; color: #6C757D; margin: 0 0 6px; }
    .inv-box p { margin: 2px 0; }
    .inv-facts { width: 100%; border-collapse: collapse; margin-top: 18px; background: #F8F9FA; }
    .inv-facts td { padding: 8px 10px; font-size: 10pt; }
    .inv-facts td b { display: block; color: #6C757D; font-size: 8pt; text-transform: uppercase; letter-spacing: .5px; font-weight: 600; }
    .inv-lines { width: 100%; border-collapse: collapse; margin-top: 22px; }
    .inv-lines th { background: #2C3E50; color: #FFFFFF; text-align: left; padding: 8px 10px; font-size: 9pt; }
    .inv-lines td { border-bottom: 1px solid #E9ECEF; padding: 9px 10px; vertical-align: top; }
    .num { text-align: right; white-space: nowrap; }
    .muted { color: #6C757D; font-size: 9pt; }
    .inv-totals { margin-left: auto; margin-top: 12px; width: 55%; border-collapse: collapse; }
    .inv-totals td { padding: 5px 10px; }
    .inv-totals .grand td { border-top: 2px solid #2C3E50; font-weight: 700; font-size: 12pt; }
    .inv-totals .due td { color: #C0392B; font-weight: 700; }
    .inv-foot { margin-top: 30px; font-size: 9pt; color: #6C757D; border-top: 1px solid #E9ECEF; padding-top: 12px; }
    .inv-status { display: inline-block; margin-top: 6px; padding: 3px 10px; border-radius: 4px; background: #FDEDEC; color: #A93226; font-weight: 600; font-size: 9pt; }
  </style></head><body>
  <div class="inv-head">
    <div>
      <div class="inv-brand">CO<span>RO</span></div>
      <p style="margin:6px 0 0;font-weight:600;">${esc(issuer.legalName ?? 'CORO')}</p>
      ${issuerAddress.map((l) => `<p style="margin:1px 0;">${esc(l)}</p>`).join('')}
      ${issuer.officialEmail ? `<p style="margin:1px 0;">${esc(issuer.officialEmail)}${issuer.officialPhone ? ` · ${esc(issuer.officialPhone)}` : ''}</p>` : ''}
    </div>
    <div class="inv-title">
      <h1>Facture</h1>
      <div class="sub">Invoice</div>
      <p style="margin:8px 0 0;font-size:13pt;font-weight:700;">${esc(invoice.number ?? '')}</p>
      ${statusLabel[invoice.status] ? `<span class="inv-status">${statusLabel[invoice.status]}</span>` : ''}
    </div>
  </div>

  <div class="inv-meta">
    <div class="inv-box">
      <h2>Facturé à / Bill to</h2>
      <p style="font-weight:600;">${esc(billTo.name ?? '')}</p>
      ${billTo.address ? `<p>${esc(billTo.address)}</p>` : ''}
      ${billTo.email ? `<p>${esc(billTo.email)}</p>` : ''}
      ${billTo.phone ? `<p>${esc(billTo.phone)}</p>` : ''}
    </div>
    <div class="inv-box">
      <h2>Numéros de taxes / Tax numbers</h2>
      ${taxIds.length ? taxIds.map((t) => `<p>${t}</p>`).join('') : '<p class="muted">—</p>'}
    </div>
  </div>

  <table class="inv-facts"><tr>
    <td><b>Date de facture / Invoice date</b>${isoDay(invoice.issuedAt)}</td>
    <td><b>Échéance / Due date</b>${isoDay(invoice.dueDate)}</td>
    <td><b>Période / Period</b>${isoDay(invoice.periodStart)} → ${isoDay(invoice.periodEnd)}</td>
    ${invoice.subscription?.reference ? `<td><b>Contrat / Contract</b>${esc(invoice.subscription.reference)}</td>` : ''}
  </tr></table>

  <table class="inv-lines">
    <thead><tr><th>Description</th><th class="num" style="text-align:right;">Montant / Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <table class="inv-totals">
    <tr><td>Sous-total / Subtotal</td><td class="num">${moneyFr(invoice.subtotalMinor)}</td></tr>
    <tr><td>TPS / GST ${rate(invoice.taxConfiguration?.federalRatePartsPerMillion)}</td><td class="num">${moneyFr(invoice.federalTaxMinor)}</td></tr>
    <tr><td>TVQ / QST ${rate(invoice.taxConfiguration?.provincialRatePartsPerMillion)}</td><td class="num">${moneyFr(invoice.provincialTaxMinor)}</td></tr>
    <tr class="grand"><td>Total (${esc(invoice.currency)})</td><td class="num">${moneyFr(invoice.totalMinor)}</td></tr>
    ${payments.map((p) => `<tr><td>Paiement reçu / Payment received ${isoDay(p.paidAt)}</td><td class="num">-${moneyFr(p.amountMinor)}</td></tr>`).join('')}
    ${credited.map((c) => `<tr><td>Note de crédit / Credit note ${esc(c.number ?? '')}</td><td class="num">-${moneyFr(c.amountMinor)}</td></tr>`).join('')}
    <tr class="due"><td>Solde à payer / Balance due</td><td class="num">${moneyFr(balanceMinor(invoice))}</td></tr>
  </table>

  <div class="inv-foot">
    ${issuer.paymentInstructions ? `<p style="color:#2C3E50;"><b>Modalités de paiement / Payment instructions</b><br/>${esc(issuer.paymentInstructions).replace(/\n/g, '<br/>')}</p>` : ''}
    <p>Paiement exigible dans les délais indiqués. Merci de mentionner le numéro de facture avec votre paiement.<br/>
    <span lang="en">Payment due by the date shown. Please include the invoice number with your payment.</span></p>
    ${issuer.website ? `<p>${esc(issuer.website)}</p>` : ''}
  </div>
  </body></html>`;
}
