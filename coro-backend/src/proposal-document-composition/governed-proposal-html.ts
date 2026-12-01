import type {
  CompositionDiagnostic,
  ProposalDocumentCompositionContent,
} from './proposal-document-composition.types';
import { CORO_LOGO_PNG_DATA_URI } from './coro-logo.asset';
import type { ProposalDocumentCompositionReadiness } from '@prisma/client';

/**
 * Gabarit de l'offre de service (ODS) CORO — version 3.
 * Couverture avec logo et identité légale de l'émetteur, sommaire,
 * contexte, solution, « comprend / ne comprend pas », mise en œuvre,
 * investissement avec taxes estimées (TPS/TVQ), conditions approuvées
 * numérotées et double bloc de signature. Couleurs de la charte CORO.
 * Le moteur PDF bloque le réseau : le logo est intégré en data URI.
 */

const scalarText = (value: unknown) => {
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
  )
    return value.toString();
  if (value instanceof Date) return value.toISOString();
  return '';
};

export const escapeHtml = (value: unknown) =>
  scalarText(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]!,
  );

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const list = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

const toMinor = (value: unknown): bigint | null => {
  if (value === null || value === undefined || value === '') return null;
  try {
    return BigInt(scalarText(value));
  } catch {
    return null;
  }
};

const formatMinor = (minor: bigint, currency: unknown) => {
  const absolute = minor < 0n ? -minor : minor;
  const major = (absolute / 100n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${minor < 0n ? '-' : ''}${major},${(absolute % 100n)
    .toString()
    .padStart(2, '0')} $ ${escapeHtml(currency)}`;
};

const money = (value: unknown, currency: unknown) => {
  const minor = toMinor(value);
  return minor === null ? null : formatMinor(minor, currency);
};

const nonZeroMoney = (value: unknown, currency: unknown) => {
  const minor = toMinor(value);
  return minor !== null && minor !== 0n ? formatMinor(minor, currency) : null;
};

const text = (source: Record<string, unknown>, key: string) =>
  typeof source[key] === 'string' ? source[key] : '';

/** Taxes du Québec (estimation affichée ; la facture fait foi). */
const GST_PPM = 50_000n; // 5 %
const QST_PPM = 99_750n; // 9,975 %
const tax = (base: bigint, ppm: bigint) => (base * ppm + 500_000n) / 1_000_000n;

const dateLabel = (value: unknown, fr: boolean) => {
  const raw = scalarText(value);
  if (!raw) return '';
  const date = new Date(raw.length === 10 ? `${raw}T12:00:00Z` : raw);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(fr ? 'fr-CA' : 'en-CA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'America/Toronto',
  });
};

/** 5147917871 → 514 791-7871 (numéros nord-américains à 10 chiffres). */
const phone = (value: unknown) => {
  const raw = scalarText(value);
  const digits = raw.replace(/\D/g, '');
  const ten =
    digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return ten.length === 10
    ? `${ten.slice(0, 3)} ${ten.slice(3, 6)}-${ten.slice(6)}`
    : raw;
};

const paragraphs = (value: unknown) =>
  scalarText(value)
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p>${escapeHtml(part)}</p>`)
    .join('');

const TEMPLATE_NAMES: Record<string, { fr: string; en: string }> = {
  CORO_PROFESSIONAL: { fr: 'CORO Professional', en: 'CORO Professional' },
  SENTINELLE_POPULATION_STANDALONE: {
    fr: 'CORO Sentinelle Population',
    en: 'CORO Sentinelle Population',
  },
  PROFESSIONAL_SERVICES: {
    fr: 'Services professionnels',
    en: 'Professional services',
  },
  COMBINED_OFFER: { fr: 'Offre combinée', en: 'Combined offer' },
};

export function renderGovernedProposalHtml(
  content: ProposalDocumentCompositionContent,
  diagnostics: readonly CompositionDiagnostic[],
  readiness: ProposalDocumentCompositionReadiness,
) {
  const fr = content.language === 'FR';
  const ready = readiness === 'ISSUANCE_READY';
  const economics = record(content.economics);
  const totals = record(economics.totals);
  const currency = economics.currency ?? 'CAD';
  const recipient = record(content.recipient);
  const issuer = ready ? record(content.issuer) : {};
  const temporal = record(content.temporal);
  const validity = record(economics.validity);
  const L = fr
    ? {
        title: 'Offre de service',
        preparedFor: 'Préparée pour',
        issuedBy: 'Émise par',
        attention: 'À l’attention de',
        issued: 'Date d’émission',
        validUntil: 'Valide jusqu’au',
        validityDays: (days: string) => `Valide ${days} jours`,
        summary: 'Sommaire',
        context: 'Votre contexte et vos objectifs',
        solution: 'Solution proposée',
        included: 'Ce qui est compris',
        excluded: 'Ce qui n’est pas compris',
        limited: 'Déploiement progressif',
        implementation: 'Mise en œuvre et services',
        investment: 'Investissement',
        component: 'Composant',
        quantity: 'Quantité',
        cadence: 'Cadence',
        amount: 'Montant',
        oneTime: 'Frais ponctuels',
        annual: 'Récurrent annuel',
        firstYear: 'Engagement première année (avant taxes)',
        gst: 'TPS (5 %) — estimation',
        qst: 'TVQ (9,975 %) — estimation',
        withTaxes: 'Total première année, taxes incluses (estimation)',
        taxNote:
          'Montants en dollars canadiens. Les taxes applicables s’ajoutent aux montants indiqués ; la facture fait foi. Les SMS sont facturés en sus selon l’usage, ventilés par bâtiment.',
        terms: 'Conditions commerciales',
        acceptance: 'Acceptation de l’offre',
        acceptanceText:
          'En signant ci-dessous, les parties acceptent la présente offre de service, y compris les conditions commerciales qui précèdent. La version française a été remise au Client avant son acceptation.',
        forClient: 'Pour le Client',
        forIssuer: 'Pour CORO',
        name: 'Nom',
        role: 'Titre',
        date: 'Date',
        diagnostic: 'Diagnostics de préparation',
        draft: 'BROUILLON INTERNE — NON APPROUVÉ — NE PAS TRANSMETTRE',
        noClauses:
          'Les clauses juridiques et la signature sont volontairement exclues de ce brouillon interne.',
        neq: 'NEQ',
        gstNo: 'TPS',
        qstNo: 'TVQ',
        reference: 'Référence',
        version: 'version',
      }
    : {
        title: 'Service proposal',
        preparedFor: 'Prepared for',
        issuedBy: 'Issued by',
        attention: 'Attention',
        issued: 'Issue date',
        validUntil: 'Valid until',
        validityDays: (days: string) => `Valid for ${days} days`,
        summary: 'Contents',
        context: 'Your context and objectives',
        solution: 'Proposed solution',
        included: 'What is included',
        excluded: 'What is not included',
        limited: 'Phased rollout',
        implementation: 'Implementation and services',
        investment: 'Investment',
        component: 'Component',
        quantity: 'Quantity',
        cadence: 'Cadence',
        amount: 'Amount',
        oneTime: 'One-time fees',
        annual: 'Annual recurring',
        firstYear: 'First-year commitment (before taxes)',
        gst: 'GST (5%) — estimate',
        qst: 'QST (9.975%) — estimate',
        withTaxes: 'First-year total including taxes (estimate)',
        taxNote:
          'Amounts in Canadian dollars. Applicable taxes are added to the stated amounts; the invoice prevails. SMS are billed in addition based on usage, itemized by building.',
        terms: 'Commercial terms',
        acceptance: 'Acceptance of the proposal',
        acceptanceText:
          'By signing below, the parties accept this service proposal, including the commercial terms above. The French version was provided to the Customer before acceptance.',
        forClient: 'For the Customer',
        forIssuer: 'For CORO',
        name: 'Name',
        role: 'Title',
        date: 'Date',
        diagnostic: 'Readiness diagnostics',
        draft: 'INTERNAL DRAFT — NOT APPROVED — DO NOT DISTRIBUTE',
        noClauses:
          'Legal clauses and signature are intentionally excluded from this internal draft.',
        neq: 'NEQ',
        gstNo: 'GST',
        qstNo: 'QST',
        reference: 'Reference',
        version: 'version',
      };

  const sectionMap = new Map(
    content.sections.map((section) => [section.code, section.content]),
  );
  const templateName =
    TEMPLATE_NAMES[content.template.code]?.[fr ? 'fr' : 'en'] ??
    content.template.code;

  // ── Couverture ─────────────────────────────────────────────────────────
  const issuedOn = dateLabel(validity.validFrom, fr);
  const validUntil = dateLabel(validity.validUntil, fr);
  const validityDays = scalarText(temporal.offerValidityDays);
  const coverMeta = [
    `<div><small>${L.reference}</small><strong>${escapeHtml(content.proposalReference)} · ${L.version} ${escapeHtml(content.proposalRevisionNumber)}</strong></div>`,
    issuedOn
      ? `<div><small>${L.issued}</small><strong>${escapeHtml(issuedOn)}</strong></div>`
      : '',
    validUntil
      ? `<div><small>${L.validUntil}</small><strong>${escapeHtml(validUntil)}</strong></div>`
      : validityDays
        ? `<div><small>${L.validUntil}</small><strong>${escapeHtml(L.validityDays(validityDays))}</strong></div>`
        : '',
  ].join('');
  const contact = [text(recipient, 'contactName'), text(recipient, 'email')]
    .filter(Boolean)
    .map(escapeHtml)
    .join(' · ');
  const issuerAddress = [
    issuer.addressLine1,
    issuer.addressLine2,
    issuer.city,
    issuer.subdivision,
    issuer.postalCode,
  ]
    .map(scalarText)
    .filter(Boolean)
    .join(', ');
  const issuerIds = [
    issuer.businessNumber
      ? `${L.neq} ${escapeHtml(issuer.businessNumber)}`
      : '',
    issuer.federalTaxNumber
      ? `${L.gstNo} ${escapeHtml(issuer.federalTaxNumber)}`
      : '',
    issuer.provincialTaxNumber
      ? `${L.qstNo} ${escapeHtml(issuer.provincialTaxNumber)}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const issuerBlock = ready
    ? `<div class="party"><small>${L.issuedBy}</small><strong>${escapeHtml(issuer.tradeName || issuer.legalName)}</strong><span>${escapeHtml(issuer.legalName)}</span>${issuerAddress ? `<span>${escapeHtml(issuerAddress)}</span>` : ''}<span>${[issuer.officialEmail, phone(issuer.officialPhone), issuer.website].map(scalarText).filter(Boolean).map(escapeHtml).join(' · ')}</span>${issuerIds ? `<span class="ids">${issuerIds}</span>` : ''}</div>`
    : '';
  const cover = `<section class="cover">
    <div class="cover-top"><img class="logo" src="${CORO_LOGO_PNG_DATA_URI}" alt="CORO"><span class="tagline">${fr ? 'Bâtiments plus sûrs. Organisations plus résilientes.' : 'Safer buildings. More resilient organizations.'}</span></div>
    <div class="cover-title"><p class="eyebrow">${escapeHtml(templateName)}</p><h1>${L.title}</h1><div class="cover-meta">${coverMeta}</div></div>
    <div class="parties"><div class="party recipient"><small>${L.preparedFor}</small><strong>${escapeHtml(recipient.displayName || recipient.legalName)}</strong>${recipient.displayName && recipient.legalName !== recipient.displayName ? `<span>${escapeHtml(recipient.legalName)}</span>` : ''}${contact ? `<span>${L.attention} : ${contact}</span>` : ''}</div>${issuerBlock}</div>
  </section>`;

  // ── Corps ──────────────────────────────────────────────────────────────
  const blocks: { id: string; title: string; html: string }[] = [];
  const context = sectionMap.get('CLIENT_CONTEXT_OBJECTIVES');
  if (scalarText(context).trim())
    blocks.push({ id: 'context', title: L.context, html: paragraphs(context) });

  const solutions = list(sectionMap.get('PROPOSED_SOLUTION'))
    .map((value) => record(value))
    .map(
      (item) =>
        `<article class="feature"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p></article>`,
    )
    .join('');
  if (solutions)
    blocks.push({ id: 'solution', title: L.solution, html: solutions });

  const featureItems = list(sectionMap.get('INCLUDED_FEATURES_EXCLUSIONS')).map(
    (value) => record(value),
  );
  const featureList = (status: 'INCLUDED' | 'NOT_INCLUDED') =>
    featureItems
      .filter((item) => (item.status ?? 'INCLUDED') === status)
      .map(
        (item) =>
          `<li><span>${escapeHtml(item.label)}</span>${
            status === 'INCLUDED' && item.deliveryMaturity === 'LIMITED'
              ? `<small>${L.limited}</small>`
              : ''
          }</li>`,
      )
      .join('');
  const includedItems = featureList('INCLUDED');
  const excludedItems = featureList('NOT_INCLUDED');
  if (includedItems)
    blocks.push({
      id: 'scope',
      title: L.included,
      html: `<ul class="features check">${includedItems}</ul>${
        excludedItems
          ? `<h3 class="sub">${L.excluded}</h3><ul class="features cross">${excludedItems}</ul>`
          : ''
      }`,
    });

  const lineLabel = (line: Record<string, unknown>) =>
    fr ? text(line, 'labelFr') : text(line, 'labelEn') || text(line, 'labelFr');
  const serviceLines = [
    ...list(sectionMap.get('IMPLEMENTATION')),
    ...list(sectionMap.get('PROFESSIONAL_SERVICES')),
  ].map((value) => record(value));
  if (serviceLines.length)
    blocks.push({
      id: 'implementation',
      title: L.implementation,
      html: `<ul class="plain">${serviceLines.map((line) => `<li><strong>${escapeHtml(lineLabel(line))}</strong>${text(line, fr ? 'descriptionFr' : 'descriptionEn') ? ` — ${escapeHtml(text(line, fr ? 'descriptionFr' : 'descriptionEn'))}` : ''}</li>`).join('')}</ul>`,
    });

  const lineRows = list(economics.lines)
    .map((value) => record(value))
    .map((line) => {
      const quantityLabel = fr
        ? text(line, 'quantityLabelFr')
        : text(line, 'quantityLabelEn') || text(line, 'quantityLabelFr');
      return `<tr><td><strong>${escapeHtml(lineLabel(line))}</strong></td><td>${escapeHtml(line.quantity)} ${escapeHtml(quantityLabel)}</td><td>${escapeHtml(fr ? line.cadenceFr : line.cadenceEn)}</td><td class="money">${escapeHtml(money(line.offeredExtendedAmountMinor, currency) ?? '—')}</td></tr>`;
    })
    .join('');
  const firstYear = toMinor(totals.firstYearMinor);
  const totalRows = [
    [L.oneTime, nonZeroMoney(totals.oneTimeMinor, currency), ''],
    [L.annual, nonZeroMoney(totals.annualRecurringMinor, currency), ''],
    [L.firstYear, money(totals.firstYearMinor, currency), 'strong'],
    ...(ready && firstYear !== null && firstYear > 0n
      ? [
          [L.gst, formatMinor(tax(firstYear, GST_PPM), currency), 'tax'],
          [L.qst, formatMinor(tax(firstYear, QST_PPM), currency), 'tax'],
          [
            L.withTaxes,
            formatMinor(
              firstYear + tax(firstYear, GST_PPM) + tax(firstYear, QST_PPM),
              currency,
            ),
            'grand',
          ],
        ]
      : []),
  ]
    .filter(([, value]) => value)
    .map(
      ([label, value, kind], index, rows) =>
        `<div class="total ${kind} ${index === rows.length - 1 ? 'grand' : ''}"><span>${escapeHtml(label)}</span><strong>${value}</strong></div>`,
    )
    .join('');
  blocks.push({
    id: 'investment',
    title: L.investment,
    html: `<table><thead><tr><th>${L.component}</th><th>${L.quantity}</th><th>${L.cadence}</th><th class="money">${L.amount}</th></tr></thead><tbody>${lineRows}</tbody></table><div class="totals">${totalRows}</div><p class="note">${L.taxNote}</p>`,
  });

  const clauses = ready
    ? content.clauses
        .map((value) => record(value))
        .map(
          (clause, index) =>
            `<article class="clause"><h3><span class="num">${index + 1}.</span> ${escapeHtml(clause.title)}</h3><p>${escapeHtml(clause.text)}</p></article>`,
        )
        .join('')
    : '';
  if (ready && clauses)
    blocks.push({
      id: 'terms',
      title: L.terms,
      html: `<div class="clauses">${clauses}</div>`,
    });

  const terms = record(economics.commercialTerms);
  const termsText = fr ? terms.termsFr : terms.termsEn;
  if (ready)
    blocks.push({
      id: 'acceptance',
      title: L.acceptance,
      html: `${scalarText(termsText).trim() ? `<p>${escapeHtml(termsText)}</p>` : ''}<p>${L.acceptanceText}</p><div class="sign-grid"><div class="sign"><h3>${L.forClient}</h3><p class="org">${escapeHtml(recipient.legalName || recipient.displayName)}</p><div class="line">${L.name}<br><span></span></div><div class="line">${L.role}<br><span></span></div><div class="line">Signature<br><span></span></div><div class="line">${L.date}<br><span></span></div></div><div class="sign"><h3>${L.forIssuer}</h3><p class="org">${escapeHtml(issuer.legalName || 'CORO')}</p><div class="line">${L.name}<br><span>${escapeHtml(issuer.authorizedSignatoryName)}</span></div><div class="line">${L.role}<br><span>${escapeHtml(issuer.authorizedSignatoryTitle)}</span></div><div class="line">Signature<br><span></span></div><div class="line">${L.date}<br><span></span></div></div></div>`,
    });

  const diagnosticList = diagnostics
    .map(
      (item) =>
        `<li><strong>${escapeHtml(item.severity)}</strong> · ${escapeHtml(item.code)}${item.subject ? ` · ${escapeHtml(item.subject)}` : ''}</li>`,
    )
    .join('');
  const draftPanel = ready
    ? ''
    : `<section class="draft-panel"><h2>${L.diagnostic}</h2><p>${L.noClauses}</p><ul>${diagnosticList || '<li>INTERNAL_DRAFT</li>'}</ul></section>`;

  const toc = `<section class="toc page-break"><h2>${L.summary}</h2><ol>${blocks.map((block) => `<li>${escapeHtml(block.title)}</li>`).join('')}</ol></section>`;
  const body = blocks
    .map(
      (block, index) =>
        `<section class="block ${['scope', 'terms', 'acceptance'].includes(block.id) ? 'page-break' : ''} ${['investment', 'implementation'].includes(block.id) ? 'keep' : ''}" id="${block.id}"><h2><span class="num">${index + 1}</span>${escapeHtml(block.title)}</h2>${block.html}</section>`,
    )
    .join('');

  const css = `*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#2C3E50;font-size:10.5pt;line-height:1.5;margin:0}
h1{font-size:34pt;line-height:1.05;margin:4px 0 18px;color:#2C3E50;letter-spacing:-.5px}
h2{break-after:avoid;font-size:16pt;color:#2C3E50;margin:0 0 12px;padding-bottom:6px;border-bottom:2px solid #C0392B;display:flex;gap:10px;align-items:baseline}
h2 .num{color:#C0392B;font-size:13pt}h3{font-size:11pt;margin:0 0 4px;color:#2C3E50}h3.sub{margin-top:14px;color:#6C757D}
p{white-space:pre-wrap;margin:0 0 9px}small{display:block;color:#6C757D;font-size:8pt;text-transform:uppercase;letter-spacing:.8px;margin-bottom:2px}
.cover{height:235mm;display:flex;flex-direction:column;justify-content:space-between}
.cover-top{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #DEE2E6;padding-bottom:10px}.logo{height:46px}.tagline{color:#6C757D;font-size:9pt}
.cover-title{padding-top:40mm}.eyebrow{color:#C0392B;text-transform:uppercase;letter-spacing:2px;font-weight:700;font-size:10pt;margin:0}
.cover-meta{display:flex;gap:28px;border-left:4px solid #C0392B;padding:6px 0 6px 14px}.cover-meta strong{font-size:10.5pt}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:16px}.party{background:#F8F9FA;border:1px solid #DEE2E6;border-radius:6px;padding:14px 16px;display:flex;flex-direction:column;gap:2px;font-size:9.5pt;overflow-wrap:anywhere}
.party strong{font-size:12pt}.party.recipient{border-top:3px solid #C0392B}.party .ids{color:#6C757D;font-size:8.5pt;margin-top:4px}
.page-break{break-before:page}.toc ol{font-size:12pt;line-height:2;padding-left:22px}.block{margin-bottom:22px}.keep{break-inside:avoid}
.feature{break-inside:avoid;margin-bottom:12px;padding:12px 14px;background:#F8F9FA;border-left:3px solid #C0392B;border-radius:0 6px 6px 0}
.features{columns:2;column-gap:20px;padding:0;margin:0;list-style:none}.features li{break-inside:avoid;margin-bottom:7px;padding-left:20px;position:relative}
.features.check li:before{content:'✓';position:absolute;left:0;color:#1E7A46;font-weight:700}.features.cross li:before{content:'–';position:absolute;left:2px;color:#ADB5BD;font-weight:700}
.features small{text-transform:none;letter-spacing:0;font-size:8pt;color:#B9770E}.plain{padding-left:18px}
table{width:100%;border-collapse:collapse;margin:6px 0 14px}th{background:#2C3E50;color:#fff;text-align:left;font-size:9pt}th,td{padding:8px;border:1px solid #DEE2E6;vertical-align:top}tbody tr:nth-child(even) td{background:#F8F9FA}
.money{text-align:right;white-space:nowrap}.totals{margin-left:auto;width:62%}.total{display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #DEE2E6}
.total.tax{color:#6C757D;font-size:9.5pt}.total.strong{font-weight:700}.total.grand{background:#2C3E50;color:#fff;border-radius:4px;font-size:11.5pt;margin-top:4px}
.note{color:#6C757D;font-size:8.5pt;margin-top:10px}.clauses{columns:2;column-gap:22px;font-size:9pt}.clause{break-inside:avoid;margin-bottom:11px}.clause h3{font-size:9.5pt}.clause .num{color:#C0392B}
.sign-grid{display:grid;grid-template-columns:1fr 1fr;gap:22px;margin-top:22px}.sign{border:1px solid #DEE2E6;border-radius:6px;padding:14px}.sign .org{font-weight:700}
.line{font-size:8.5pt;color:#6C757D;margin-top:12px}.line span{display:block;border-bottom:1px solid #2C3E50;min-height:26px;color:#2C3E50;font-size:10pt;padding-top:8px}
.draft-mark{position:fixed;inset:43% -18% auto;transform:rotate(-28deg);font-size:31pt;font-weight:800;color:rgba(192,57,43,.13);text-align:center;z-index:-1}.draft-banner{background:#A93226;color:#fff;padding:10px;text-align:center;font-weight:800;margin-bottom:16px}.draft-panel{border:3px solid #A93226;padding:16px;background:#FDEDEC;margin-top:18px}`;

  return `<!doctype html><html lang="${fr ? 'fr' : 'en'}"><head><meta charset="utf-8"><title>${escapeHtml(L.title)} ${escapeHtml(content.proposalReference)}</title><style>${css}</style></head><body>${ready ? '' : `<div class="draft-mark">${L.draft}</div><div class="draft-banner">${L.draft}</div>`}${cover}${toc}${body}${draftPanel}</body></html>`;
}
