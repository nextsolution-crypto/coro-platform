/**
 * Mise en page officielle du rapport d'exercice (HTML → PDF par Chromium durci).
 * Reprend la structure du gabarit de référence : informations générales,
 * participants, intrants et réponses, points positifs, lacunes et recommandations,
 * plan d'action correctif, conclusion et cote globale.
 *
 * Identité visuelle : logo et nom de l'organisation qui produit le rapport
 * (réglages de l'organisation) — aucun nom de firme n'est écrit dans le code.
 */

export interface ExerciseReportBranding {
  organizationName: string;
  logoDataUri: string | null;
  clientName: string | null;
}

const TZ = 'America/Toronto';
const NAVY = '#1F3864';
const BLUE = '#2F5496';
const RED = '#C00000';
const LABEL_BG = '#E8EEF7';
const GRID = '#C9D3E3';

export const esc = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const multiline = (value: unknown) => esc(value).replace(/\r?\n/g, '<br>');

/** Accepte un logo en data URI ou en base64 brut (PNG, JPEG, SVG) ; refuse tout le reste. */
export function logoDataUri(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const value = raw.trim();
  if (/^data:image\/(png|jpe?g|svg\+xml|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(value)) return value;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(value) || value.length < 16) return null;
  const mime = value.startsWith('/9j/') ? 'image/jpeg' : value.startsWith('PHN2Zy') ? 'image/svg+xml' : 'image/png';
  return `data:${mime};base64,${value.replace(/\s+/g, '')}`;
}

export function frDate(value: unknown): string {
  if (!value) return '';
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('fr-CA', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

export function frTime(value: unknown): string {
  if (!value) return '';
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('fr-CA', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('hour')} h ${get('minute')}`;
}

/** « 8 min 36 s », « 33 min », « 45 s ». */
export function evacuationTime(seconds: unknown): string {
  const total = Number(seconds);
  if (seconds === null || seconds === undefined || !Number.isFinite(total) || total < 0) return '';
  const m = Math.floor(total / 60);
  const s = Math.round(total % 60);
  if (!m) return `${s} s`;
  return s ? `${m} min ${String(s).padStart(2, '0')} s` : `${m} min`;
}

export function occupants(count: unknown, note: unknown): string {
  const n = Number(count);
  if (count !== null && count !== undefined && Number.isFinite(n))
    return n.toLocaleString('fr-CA');
  return typeof note === 'string' ? note : '';
}

function duration(minutes: unknown): string {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return '';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}

/** « L1 · Thème : Titre » → { theme, title } (préfixe Lx retiré : la numérotation est recalculée). */
export function splitTitle(raw: unknown): { theme: string | null; title: string } {
  const text = String(raw ?? '').replace(/^L\d+\s*[·.\-–—:]\s*/i, '').trim();
  const index = text.indexOf(' : ');
  if (index > 0 && index < 80) return { theme: text.slice(0, index).trim(), title: text.slice(index + 3).trim() };
  return { theme: null, title: text };
}

const TYPE_LABEL: Record<string, string> = {
  EVACUATION: "Exercice d'évacuation",
  TABLETOP: 'Exercice de table (simulation)',
};

const RATING_COLOR: Record<string, string> = {
  Excellent: '#2E7D32',
  Satisfaisant: '#2E7D32',
  'À améliorer': '#E08E0B',
  Insatisfaisant: RED,
};

const sectionBar = (title: string) => `<div class="bar">${esc(title)}</div>`;

export function buildExerciseReportDocument(
  report: any,
  branding: ExerciseReportBranding,
  options: { preview?: boolean; versionNumber?: number } = {},
) {
  const typeLabel = TYPE_LABEL[report.type] ?? 'Exercice';
  const address = [report.buildingName, report.buildingAddress].filter(Boolean).join(' — ');
  const start = report.startedAt ?? report.occurredAt ?? report.scheduledAt;
  const org = branding.organizationName || 'CORO';
  const findings: any[] = report.findings ?? [];
  const positives = findings.filter((f) => f.type === 'POSITIVE');
  const gaps = findings.filter((f) => f.type === 'GAP');
  const recByFinding = new Map<string, any[]>();
  for (const rec of report.recommendations ?? []) {
    const list = recByFinding.get(rec.findingId) ?? [];
    list.push(rec);
    recByFinding.set(rec.findingId, list);
  }
  const gapNumber = new Map(gaps.map((g, i) => [g.id, i + 1]));
  const participants: any[] = report.participants ?? [];
  const aiAssisted = [
    ...participants,
    ...(report.timelineEntries ?? []),
    ...findings,
    ...(report.recommendations ?? []),
    ...(report.actionItems ?? []),
  ].some((item) => item?.source === 'AI_INFERRED');

  const info: Array<[string, string, string, string]> = [
    ["Type d'exercice", typeLabel, 'Bâtiment', report.buildingName ?? ''],
    ['Date', frDate(start), 'Étages / zones visés', (report.zones ?? []).join(', ')],
    ['Heure de début', report.startedAt || report.occurredAt ? frTime(start) : '', 'Mandant', branding.clientName ?? report.mandateName ?? ''],
    ['Durée totale', duration(report.durationMinutes), 'Prestataire', report.providerName || org],
    ['Conseiller', report.adviserName ?? '', 'Participants', participants.length ? String(participants.length) : ''],
    ['Niveau', report.level ?? '', 'Difficulté', report.difficulty ?? ''],
    ...(report.type === 'EVACUATION'
      ? ([[
          "Temps d'évacuation",
          evacuationTime(report.evacuationSeconds),
          'Occupants évacués',
          occupants(report.occupantCount, report.occupantCountNote),
        ]] as Array<[string, string, string, string]>)
      : []),
  ];

  const note =
    report.type === 'TABLETOP'
      ? "Il s'agit d'un exercice de table. Les événements présentés ci-après constituent des intrants soumis par le conseiller aux participants. Les réactions, décisions et communications observées sont celles des participants dans le cadre simulé."
      : "Il s'agit d'un exercice d'évacuation. Les événements présentés ci-après constituent des intrants soumis par le conseiller aux participants. Les réactions, décisions et communications observées sont celles des participants dans le cadre simulé.";

  const emptyRow = (cols: number, text: string) => `<tr><td colspan="${cols}" class="empty">${esc(text)}</td></tr>`;

  const participantRows = participants.length
    ? participants
        .map(
          (p) => `<tr><td>${esc(p.status)}</td><td>${esc(p.simulatedRole)}</td><td>${esc([p.name, p.teamFunction].filter(Boolean).join(' — '))}</td><td>${multiline(p.observations)}</td></tr>`,
        )
        .join('')
    : emptyRow(4, 'Aucun participant consigné.');

  const timeline: any[] = report.timelineEntries ?? [];
  const timelineRows = timeline.length
    ? timeline
        .map(
          (t) => `<tr><td class="nowrap">${esc(frTime(t.occurredAt))}</td><td class="nowrap ${t.type === 'INPUT' ? 'in' : 'out'}">${t.type === 'INPUT' ? 'Intrant' : 'Réponse'}</td><td>${esc(t.event)}</td><td>${multiline(t.description)}</td></tr>`,
        )
        .join('')
    : emptyRow(4, 'Aucun événement consigné.');

  const themes = new Map<string, Array<{ title: string; description: string }>>();
  for (const p of positives) {
    const { theme, title } = splitTitle(p.title);
    const key = theme ?? '';
    const list = themes.get(key) ?? [];
    list.push({ title, description: p.description });
    themes.set(key, list);
  }
  const positivesHtml = positives.length
    ? [...themes.entries()]
        .map(
          ([theme, items]) =>
            `${theme ? `<h3>${esc(theme)}</h3>` : ''}<ul>${items
              .map((i) => `<li><strong>${esc(i.title)}</strong>${i.description ? ` — ${multiline(i.description)}` : ''}</li>`)
              .join('')}</ul>`,
        )
        .join('')
    : '<p class="muted">Aucun point positif consigné.</p>';

  const gapsHtml = gaps.length
    ? gaps
        .map((g, i) => {
          const { theme, title } = splitTitle(g.title);
          const recs = (recByFinding.get(g.id) ?? []).map((r) => multiline(r.text)).join('<br>');
          return `<table class="gap"><tr><th colspan="3" class="gapHead">L${i + 1} — ${esc(theme ? `${theme} : ${title}` : title)}</th></tr>
<tr class="sub"><td style="width:60%">DESCRIPTION DE LA LACUNE</td><td style="width:14%">PRIORITÉ</td><td>IMPACT</td></tr>
<tr><td>${multiline(g.description)}</td><td class="center">${esc(g.priority)}</td><td>${multiline(g.impact)}</td></tr>
<tr><td colspan="3" class="reco"><span class="recoLabel">RECOMMANDATION</span><br>${recs || '<span class="muted">À préciser.</span>'}</td></tr></table>`;
        })
        .join('')
    : '<p class="muted">Aucune lacune consignée.</p>';

  const actions: any[] = report.actionItems ?? [];
  const actionRows = actions.length
    ? actions
        .map((a, i) => {
          const link = a.findingId && gapNumber.has(a.findingId) ? ` <span class="muted">(L${gapNumber.get(a.findingId)})</span>` : '';
          return `<tr><td class="label center">A${i + 1}</td><td>${esc(a.title)}${link}${a.description ? `<br><span class="muted">${multiline(a.description)}</span>` : ''}</td><td>${esc(a.assignedTo)}</td><td class="nowrap">${esc(frDate(a.dueDate))}</td><td class="center">${esc(a.priority)}</td></tr>`;
        })
        .join('')
    : emptyRow(5, 'Aucune action corrective consignée.');

  const rating = report.globalRating ? String(report.globalRating) : '';
  const ratingHtml = rating
    ? `<span style="color:${RATING_COLOR[rating] ?? NAVY}">${esc(rating.toUpperCase())}</span>`
    : '<span class="muted">À déterminer</span>';

  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;color:#1d1d1d;font-size:9.5pt;line-height:1.35;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.title{background:${NAVY};color:#fff;text-align:center;padding:16px 12px 14px;margin:4px 0 10px}
.title h1{margin:0;font-size:19pt;letter-spacing:.3px}
.title .t2{font-size:12pt;margin-top:4px;color:#dfe6f3}
.title .t3{font-size:10pt;margin-top:3px;font-style:italic;color:#dfe6f3}
.conf{text-align:center;font-size:7.5pt;color:#777;font-style:italic;margin:6px 0 16px}
.bar{background:${BLUE};color:#fff;font-weight:bold;text-transform:uppercase;font-size:10pt;padding:6px 10px;margin:18px 0 10px;break-after:avoid;page-break-after:avoid}
table{width:100%;border-collapse:collapse;margin:0 0 8px;break-inside:auto}
tr{break-inside:avoid;page-break-inside:avoid}
th,td{border:1px solid ${GRID};padding:5px 7px;vertical-align:top;text-align:left;overflow-wrap:anywhere}
thead th{background:${BLUE};color:#fff;font-size:8pt;text-transform:uppercase}
thead{display:table-header-group}
td.label{background:${LABEL_BG};font-weight:bold;width:18%}
.info td{width:32%}.info td.label{width:18%}
.note{font-size:8.5pt;margin:6px 0 0}
.legend{font-size:8.5pt;font-style:italic;color:#444;margin:0 0 8px}
.nowrap{white-space:nowrap}.center{text-align:center}
td.in{color:${BLUE};font-weight:bold}td.out{color:#2E7D32;font-weight:bold}
.empty{color:#888;font-style:italic;text-align:center}
.muted{color:#777}
h3{font-size:10pt;color:${BLUE};margin:10px 0 4px}
ul{margin:0 0 6px 18px;padding:0}li{margin:0 0 4px}
.gap{margin:0 0 14px;break-inside:avoid;page-break-inside:avoid}
.gapHead{background:${RED};color:#fff;font-size:9.5pt;border-color:${RED}}
tr.sub td{background:#F2F2F2;font-weight:bold;font-size:8pt}
.reco{background:${LABEL_BG}}.recoLabel{color:${BLUE};font-weight:bold;font-size:8pt}
.rating{border:1.5px solid ${BLUE};background:${LABEL_BG};text-align:center;padding:10px;margin:4px 0 12px;break-inside:avoid}
.rating .k{color:${BLUE};font-weight:bold;font-size:9pt}
.rating .v{font-size:15pt;font-weight:bold;font-style:italic;margin:4px 0}
.rating .s{font-size:8.5pt;font-style:italic;color:#555}
.sign td{width:33%}
.ai{font-size:7.5pt;color:#777;font-style:italic;margin-top:8px}
.wm{position:fixed;top:42%;left:0;right:0;text-align:center;font-size:44pt;font-weight:bold;color:rgba(192,0,0,.12);transform:rotate(-24deg);z-index:0}
</style></head><body>
${options.preview ? '<div class="wm">APERÇU — NON OFFICIEL</div>' : ''}
<div class="title"><h1>RAPPORT D'EXERCICE OFFICIEL</h1><div class="t2">${esc(typeLabel)}</div><div class="t3">${esc(address)}</div></div>
<div class="conf">Préparé par ${esc(org)} | CONFIDENTIEL<br>Ce document est confidentiel. Distribution autorisée aux gestionnaires et responsables des mesures d'urgence seulement.</div>

${sectionBar('1. Informations générales')}
<table class="info">${info.map(([a, b, c, d]) => `<tr><td class="label">${esc(a)}</td><td>${esc(b)}</td><td class="label">${esc(c)}</td><td>${esc(d)}</td></tr>`).join('')}</table>
<p class="note"><strong>Note :</strong> ${esc(note)}</p>
${report.scenario ? `<p class="note"><strong>Contexte et scénario :</strong> ${multiline(report.scenario)}</p>` : ''}

${sectionBar("2. Participants à l'exercice")}
<table><thead><tr><th style="width:16%">Statut</th><th style="width:22%">Rôle simulé</th><th style="width:26%">Équipe / fonction</th><th>Observations</th></tr></thead><tbody>${participantRows}</tbody></table>

${sectionBar('3. Déroulement du scénario — intrants et réponses')}
<p class="legend">Légende : les lignes « Intrant » représentent les informations introduites par le conseiller. Les lignes « Réponse » documentent les décisions ou actions prises par les participants en réaction à ces intrants.</p>
<table><thead><tr><th style="width:10%">Heure</th><th style="width:11%">Type</th><th style="width:31%">Intrant / événement</th><th>Description et observations</th></tr></thead><tbody>${timelineRows}</tbody></table>

${sectionBar('4. Points positifs observés')}
${report.positiveIntro ? `<p>${multiline(report.positiveIntro)}</p>` : ''}
${positivesHtml}

${sectionBar('5. Lacunes identifiées et recommandations')}
${gapsHtml}

${sectionBar('6. Plan d’action correctif')}
<table><thead><tr><th style="width:6%">#</th><th>Action corrective</th><th style="width:18%">Responsable</th><th style="width:15%">Échéance</th><th style="width:11%">Priorité</th></tr></thead><tbody>${actionRows}</tbody></table>

${sectionBar('7. Conclusion et cote globale')}
<div class="rating"><div class="k">COTE GLOBALE DE L'EXERCICE</div><div class="v">${ratingHtml}</div>${report.summaryTitle ? `<div class="s">${esc(report.summaryTitle)}</div>` : ''}</div>
${report.conclusion ? `<p>${multiline(report.conclusion)}</p>` : ''}
<table class="sign"><thead><tr><th>Préparé par</th><th>Destinataire</th><th>Date</th></tr></thead><tbody><tr><td>${esc([org, report.preparedBy || report.adviserName].filter(Boolean).join(' – '))}</td><td>${esc(report.recipient)}</td><td>${esc(frDate(report.conclusionDate) || frDate(new Date()))}</td></tr></tbody></table>
${aiAssisted ? '<p class="ai">Certains éléments de ce rapport ont été préparés avec l’aide de CORO AI à partir des notes du conseiller, puis relus et validés par celui-ci.</p>' : ''}
</body></html>`;

  const logo = branding.logoDataUri
    ? `<img src="${branding.logoDataUri}" style="height:22px;max-width:150px;object-fit:contain;vertical-align:middle">`
    : `<span style="font-weight:bold;font-size:12px;color:${NAVY}">${esc(org)}</span>`;
  const headerTemplate = `<div style="width:100%;margin:0 18mm;font-family:Arial,Helvetica,sans-serif;font-size:8px;color:#555;border-bottom:1.5px solid ${BLUE};padding-bottom:4px;display:flex;align-items:center;gap:10px;-webkit-print-color-adjust:exact">
${logo}<span style="color:#999">|</span><span>Rapport d'exercice — ${esc(address)}</span><span style="color:#999">|</span><span style="color:${RED};font-weight:bold">${options.preview ? 'APERÇU NON OFFICIEL' : 'CONFIDENTIEL'}</span></div>`;
  const footerTemplate = `<div style="width:100%;margin:0 18mm;font-family:Arial,Helvetica,sans-serif;font-size:7.5px;color:#555;border-top:1.5px solid ${BLUE};padding-top:4px;display:flex;justify-content:space-between;-webkit-print-color-adjust:exact">
<span>${esc(org)}${options.versionNumber ? ` · Version ${options.versionNumber}` : ''}</span><span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;

  return { html, headerTemplate, footerTemplate };
}
