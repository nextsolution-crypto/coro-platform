/**
 * Facturation des abonnements : périodes à facturer et lignes de facture,
 * calculées à partir du contrat signé (lignes de prix figées).
 *
 * Règles :
 * - une période = 1, 3 ou 12 mois selon la cadence du contrat, à partir de
 *   la date d'effet de l'abonnement ; facturée au début de la période ;
 * - lignes récurrentes : celles de l'abonnement qui sont actives, plus les
 *   lignes sans fonction rattachée (exclusivité, composante sur mesure) ;
 *   montant ramené à la période (prix mensuel × mois, prix annuel × mois / 12) ;
 * - lignes ponctuelles (implantation, mise en service) : seulement sur la
 *   facture de la toute première période du contrat, si elles n'ont jamais
 *   été facturées (jamais refacturées quand la facturation automatique est
 *   activée en cours de contrat).
 */

export type Cadence = 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';

export const CADENCE_MONTHS: Record<Cadence, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  ANNUAL: 12,
};

export type BillingPeriodRange = { start: string; end: string };

const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

function ymd(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** Ajoute des mois à une date (UTC) en gardant le jour, ramené à la fin du mois si besoin. */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return ymd(target);
}

function dayBefore(isoDate: string) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return ymd(date);
}

/**
 * Périodes à facturer aujourd'hui : toutes celles déjà commencées, sauf
 * celles qui ont commencé avant l'activation de la facturation automatique
 * (la période en cours à l'activation est facturée). Au plus 24 périodes.
 */
export function duePeriods(input: {
  effectiveFrom: string;
  effectiveUntil?: string | null;
  cadence: Cadence;
  today: string;
  billingEnabledOn?: string | null;
}): BillingPeriodRange[] {
  const step = CADENCE_MONTHS[input.cadence];
  const periods: BillingPeriodRange[] = [];
  let start = input.effectiveFrom;
  for (let i = 0; i < 600 && start <= input.today; i++) {
    // Date de fin de l'abonnement : dernier jour couvert (incluse).
    if (input.effectiveUntil && start > input.effectiveUntil) break;
    const next = addMonths(input.effectiveFrom, step * (i + 1));
    let end = dayBefore(next);
    if (input.effectiveUntil && end > input.effectiveUntil) end = input.effectiveUntil;
    const startedBeforeEnable = input.billingEnabledOn ? next <= input.billingEnabledOn : false;
    if (!startedBeforeEnable) periods.push({ start, end });
    start = next;
  }
  return periods.slice(-24);
}

export function periodLabel(period: BillingPeriodRange) {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return `${d === 1 ? '1er' : d} ${MONTHS_FR[m - 1]} ${y}`;
  };
  return `du ${fmt(period.start)} au ${fmt(period.end)}`;
}

export type ContractLine = {
  id: string;
  capabilityId: string | null;
  componentName: string;
  description?: string | null;
  chargeType: 'RECURRING' | 'ONE_TIME';
  billingPeriod: 'MONTH' | 'YEAR' | null;
  quantity?: string | null;
  quantityUnit?: string | null;
  amountMinor: bigint | null;
  displayOrder: number;
};

export type PlannedLine = {
  description: string;
  sourceSnapshotLineId: string;
  quantity: string;
  unitAmountMinor: string;
  taxable: boolean;
  displayOrder: number;
};

/** Montant d'une ligne récurrente pour une période de `months` mois (arrondi au cent). */
export function recurringAmountForPeriod(amountMinor: bigint, billingPeriod: 'MONTH' | 'YEAR' | null, months: number): bigint {
  if (billingPeriod === 'YEAR') {
    const scaled = amountMinor * BigInt(months);
    return (scaled * 2n + 12n) / 24n; // arrondi à l'unité la plus proche
  }
  return amountMinor * BigInt(months);
}

function quantityLabel(line: ContractLine) {
  if (!line.quantity || !line.quantityUnit) return '';
  const qty = Number(line.quantity);
  if (!Number.isFinite(qty) || qty <= 0) return '';
  return ` — ${qty.toLocaleString('fr-CA', { maximumFractionDigits: 2 })} ${line.quantityUnit}`;
}

export function planSubscriptionInvoiceLines(input: {
  lines: ContractLine[];
  activeCapabilityLineIds: Set<string>;
  alreadyInvoicedOneTimeLineIds: Set<string>;
  /** Vrai si la période facturée est la première du contrat. */
  isFirstPeriod: boolean;
  cadence: Cadence;
  period: BillingPeriodRange;
}): PlannedLine[] {
  const months = CADENCE_MONTHS[input.cadence];
  const planned: PlannedLine[] = [];
  const sorted = [...input.lines].sort((a, b) => a.displayOrder - b.displayOrder);
  for (const line of sorted) {
    if (line.amountMinor === null || line.amountMinor <= 0n) continue;
    if (line.chargeType === 'RECURRING') {
      const billable = line.capabilityId ? input.activeCapabilityLineIds.has(line.id) : true;
      if (!billable) continue;
      const amount = recurringAmountForPeriod(line.amountMinor, line.billingPeriod, months);
      if (amount <= 0n) continue;
      planned.push({
        description: truncate(`${line.componentName}${quantityLabel(line)} (${periodLabel(input.period)})`),
        sourceSnapshotLineId: line.id,
        quantity: '1',
        unitAmountMinor: amount.toString(),
        taxable: true,
        displayOrder: planned.length + 1,
      });
    } else if (input.isFirstPeriod && !input.alreadyInvoicedOneTimeLineIds.has(line.id)) {
      planned.push({
        description: truncate(`${line.componentName}${quantityLabel(line)} (frais uniques)`),
        sourceSnapshotLineId: line.id,
        quantity: '1',
        unitAmountMinor: line.amountMinor.toString(),
        taxable: true,
        displayOrder: planned.length + 1,
      });
    }
  }
  return planned;
}

function truncate(value: string) {
  return value.length > 300 ? `${value.slice(0, 297)}…` : value;
}
