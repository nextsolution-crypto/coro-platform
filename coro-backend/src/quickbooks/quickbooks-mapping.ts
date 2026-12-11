/**
 * Correspondance CORO → QuickBooks en ligne (Canada). Fonctions pures :
 * aucun appel réseau, testables sans Intuit.
 */

export type QuickBooksEnvironment = 'SANDBOX' | 'PRODUCTION';

export const INTUIT_AUTHORIZE_URL = 'https://appcenter.intuit.com/connect/oauth2';
export const INTUIT_TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
export const INTUIT_REVOKE_URL = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke';
export const INTUIT_SCOPE = 'com.intuit.quickbooks.accounting';
export const QUICKBOOKS_MINOR_VERSION = '75';

export function apiBaseUrl(environment: QuickBooksEnvironment) {
  return environment === 'PRODUCTION' ? 'https://quickbooks.api.intuit.com' : 'https://sandbox-quickbooks.api.intuit.com';
}

/** Adresse de retour OAuth à enregistrer dans l'application Intuit. */
export function redirectUri() {
  const base = (process.env.PUBLIC_API_URL?.trim() || 'https://api.getcoro.io/api').replace(/\/$/, '');
  return `${base}/admin/v1/quickbooks/callback`;
}

export function authorizeUrl(clientId: string, state: string) {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    scope: INTUIT_SCOPE,
    redirect_uri: redirectUri(),
    state,
  });
  return `${INTUIT_AUTHORIZE_URL}?${params.toString()}`;
}

/** Chaîne pour une requête QuickBooks (apostrophes échappées). */
export function qbString(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

const amount = (minor: bigint | string | number) => Number(BigInt(String(minor))) / 100;
const day = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString().slice(0, 10) : undefined);
const cut = (value: string | null | undefined, max: number) => (value ? value.slice(0, max) : undefined);

export type CustomerSource = {
  organizationId: string;
  name: string;
  companyName?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
};

/**
 * Nom d'affichage unique dans QuickBooks : le nom de l'entreprise, suivi
 * d'un court identifiant CORO pour éviter les homonymes.
 */
export function customerDisplayName(source: CustomerSource) {
  const base = (source.companyName?.trim() || source.name).replace(/[:\t\n]/g, ' ').trim();
  return `${base.slice(0, 80)} (CORO ${source.organizationId.slice(0, 8)})`;
}

export function customerPayload(source: CustomerSource) {
  const email = source.email?.trim();
  return {
    DisplayName: customerDisplayName(source),
    CompanyName: cut(source.companyName?.trim() || source.name, 100),
    ...(email && /.+@.+\..+/.test(email) ? { PrimaryEmailAddr: { Address: email.slice(0, 100) } } : {}),
    ...(source.phone?.trim() ? { PrimaryPhone: { FreeFormNumber: source.phone.trim().slice(0, 30) } } : {}),
    ...(source.address?.trim() ? { BillAddr: { Line1: source.address.trim().slice(0, 500) } } : {}),
    Notes: `Organisation CORO ${source.organizationId}`,
  };
}

export type InvoiceSource = {
  number: string | null;
  issuedAt: Date | string | null;
  dueDate: Date | string | null;
  periodStart: Date | string;
  periodEnd: Date | string;
  totalMinor: bigint | string;
  lines: { description: string; subtotalMinor: bigint | string; taxable: boolean; displayOrder: number }[];
};

/**
 * Facture QuickBooks : une ligne par ligne CORO (même description, même
 * montant avant taxes), le produit/service et le code de taxe choisis par
 * le fondateur ; QuickBooks calcule la TPS/TVQ. Le numéro CORO est repris.
 */
export function invoicePayload(
  invoice: InvoiceSource,
  refs: { customerId: string; itemId: string; taxCodeId: string; exemptTaxCodeId?: string | null },
) {
  const lines = [...invoice.lines]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((line) => {
      const value = amount(line.subtotalMinor);
      return {
        DetailType: 'SalesItemLineDetail',
        Amount: value,
        Description: line.description.slice(0, 4000),
        SalesItemLineDetail: {
          ItemRef: { value: refs.itemId },
          Qty: 1,
          UnitPrice: value,
          TaxCodeRef: { value: line.taxable || !refs.exemptTaxCodeId ? refs.taxCodeId : refs.exemptTaxCodeId },
          ServiceDate: day(invoice.periodStart),
        },
      };
    });
  return {
    CustomerRef: { value: refs.customerId },
    DocNumber: cut(invoice.number, 21),
    TxnDate: day(invoice.issuedAt),
    DueDate: day(invoice.dueDate),
    GlobalTaxCalculation: 'TaxExcluded',
    PrivateNote: `Facture CORO ${invoice.number ?? ''} — période du ${day(invoice.periodStart)} au ${day(invoice.periodEnd)}`.slice(0, 4000),
    Line: lines,
  };
}

export type PaymentSource = {
  id: string;
  amountMinor: bigint | string;
  paidAt: Date | string;
  evidenceReference: string;
};

export function paymentPayload(payment: PaymentSource, refs: { customerId: string; invoiceId: string }) {
  const value = amount(payment.amountMinor);
  return {
    CustomerRef: { value: refs.customerId },
    TotalAmt: value,
    TxnDate: day(payment.paidAt),
    PaymentRefNum: payment.evidenceReference.slice(0, 21),
    PrivateNote: `Paiement CORO ${payment.id} — ${payment.evidenceReference}`.slice(0, 4000),
    Line: [{ Amount: value, LinkedTxn: [{ TxnId: refs.invoiceId, TxnType: 'Invoice' }] }],
  };
}

/** Écart entre le total CORO et le total calculé par QuickBooks (en cents). */
export function totalGapMinor(coroTotalMinor: bigint | string, quickbooksTotal: number | undefined) {
  if (quickbooksTotal === undefined || quickbooksTotal === null) return null;
  return Number(BigInt(String(coroTotalMinor))) - Math.round(quickbooksTotal * 100);
}

/** Délai avant le prochain essai : 1 min, 5 min, 30 min, 2 h, puis 6 h. */
export function retryDelayMs(attempts: number) {
  const steps = [60_000, 300_000, 1_800_000, 7_200_000];
  return steps[Math.min(attempts - 1, steps.length - 1)] ?? 21_600_000;
}

export const MAX_SYNC_ATTEMPTS = 8;

/** Message d'erreur QuickBooks lisible (Fault.Error[0]). */
export function quickbooksErrorMessage(body: unknown, status: number) {
  const fault = (body as { Fault?: { Error?: { Message?: string; Detail?: string; code?: string }[] } })?.Fault?.Error?.[0];
  if (fault) return `QuickBooks ${status} ${fault.code ?? ''} : ${fault.Message ?? ''}${fault.Detail ? ` — ${fault.Detail}` : ''}`.slice(0, 500);
  const oauth = (body as { error?: string; error_description?: string }) ?? {};
  if (oauth.error) return `Intuit ${status} : ${oauth.error}${oauth.error_description ? ` — ${oauth.error_description}` : ''}`.slice(0, 500);
  return `QuickBooks ${status}`;
}
