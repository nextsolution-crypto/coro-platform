/**
 * Mise en page du bilan annuel (HTML → PDF par Chromium durci), sur le modèle
 * des bilans d'exercices remis aux directions immobilières : sommaire, avancement,
 * exercices, bons coups, lacunes récurrentes, correctifs techniques, fiches par
 * bâtiment, évolution et points de discussion.
 *
 * Deux documents à partir de la même version figée :
 * - le bilan global (responsables corporatifs) ;
 * - le bilan d'un bâtiment (tous les responsables du bâtiment).
 * Aucun classement des bâtiments : l'ordre reste alphabétique ou chronologique.
 * Identité visuelle : logo et nom de l'organisation (réglages), jamais écrits ici.
 */
import { esc, frDate } from '../exercise-reports/exercise-report.html';
import { evacuationTime } from '../exercise-reports/exercise-report.html';
import type { ReviewComputed, ReviewContent } from './annual-review.content';

export interface AnnualReviewBranding {
  organizationName: string;
  logoDataUri: string | null;
}

const NAVY = '#1F3864';
const BLUE = '#2F5496';
const RED = '#C00000';
const LABEL_BG = '#E8EEF7';
const GRID = '#C9D3E3';
const STATE: Record<string, string> = { DONE: 'Réalisée', PLANNED: 'Planifiée', LATE: 'En retard', UNSCHEDULED: 'À planifier' };
const TREND: Record<string, string> = { RECURRING: 'Récurrente', NEW: 'Nouvelle', RESOLVED: 'Réglée', PAST: 'Années antérieures' };

const bar = (title: string) => `<div class="bar">${esc(title)}</div>`;
const ul = (items: string[], empty = 'Rien à signaler.') =>
  items.length ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : `<p class="muted">${esc(empty)}</p>`;
const typeLabel = (t: string) => (t === 'EVACUATION' ? 'Évacuation' : t === 'TABLETOP' ? 'Exercice sur table' : t);
const shortDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Toronto', day: 'numeric', month: 'short' }).format(new Date(iso)) : '';

const STYLE = `*{box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;color:#1d1d1d;font-size:9.5pt;line-height:1.38;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.title{background:${NAVY};color:#fff;text-align:center;padding:18px 12px 16px;margin:4px 0 10px}
.title h1{margin:0;font-size:19pt}.title .t2{font-size:12pt;margin-top:5px;color:#dfe6f3}.title .t3{font-size:9.5pt;margin-top:4px;font-style:italic;color:#dfe6f3}
.conf{text-align:center;font-size:7.5pt;color:#777;font-style:italic;margin:6px 0 14px}
.bar{background:${BLUE};color:#fff;font-weight:bold;text-transform:uppercase;font-size:10pt;padding:6px 10px;margin:18px 0 10px;break-after:avoid;page-break-after:avoid}
.lead{font-size:10.5pt;line-height:1.45;margin:0 0 8px}
table{width:100%;border-collapse:collapse;margin:0 0 8px}
tr{break-inside:avoid;page-break-inside:avoid}
th,td{border:1px solid ${GRID};padding:5px 7px;vertical-align:top;text-align:left;overflow-wrap:anywhere}
thead th{background:${BLUE};color:#fff;font-size:8pt;text-transform:uppercase}
thead{display:table-header-group}
.kpis{display:flex;gap:8px;margin:6px 0 10px}.kpi{flex:1;border:1px solid ${GRID};background:${LABEL_BG};padding:8px;text-align:center}
.kpi b{display:block;font-size:15pt;color:${NAVY}}.kpi span{font-size:8pt;color:#444}
h3{font-size:10.5pt;color:${BLUE};margin:12px 0 4px;break-after:avoid}
h4{font-size:9.5pt;margin:8px 0 3px;break-after:avoid}
ul{margin:0 0 6px 18px;padding:0}li{margin:0 0 4px}
ol{margin:0 0 6px 18px;padding:0}ol li{margin:0 0 6px}
.muted{color:#777;font-style:italic}
.urgent{color:${RED};font-weight:bold}
.fiche{border-top:2px solid ${BLUE};padding-top:4px;margin:14px 0 6px;break-inside:avoid-page}
.fiche h3{margin-top:4px}
.small{font-size:8pt;color:#555}
.callout{border-left:4px solid ${RED};background:#FDF2F2;padding:8px 10px;margin:6px 0 10px}
.check li{list-style:none;margin-left:-14px}.check li:before{content:'✓ ';color:${BLUE};font-weight:bold}
.wm{position:fixed;top:42%;left:0;right:0;text-align:center;font-size:44pt;font-weight:bold;color:rgba(192,0,0,.12);transform:rotate(-24deg)}`;

function chrome(branding: AnnualReviewBranding, label: string, options: { preview?: boolean; versionNumber?: number }) {
  const org = branding.organizationName || 'CORO';
  const logo = branding.logoDataUri
    ? `<img src="${branding.logoDataUri}" style="height:22px;max-width:150px;object-fit:contain;vertical-align:middle">`
    : `<span style="font-weight:bold;font-size:12px;color:${NAVY}">${esc(org)}</span>`;
  return {
    headerTemplate: `<div style="width:100%;margin:0 18mm;font-family:Arial,Helvetica,sans-serif;font-size:8px;color:#555;border-bottom:1.5px solid ${BLUE};padding-bottom:4px;display:flex;align-items:center;gap:10px;-webkit-print-color-adjust:exact">${logo}<span style="color:#999">|</span><span>${esc(label)}</span><span style="color:#999">|</span><span style="color:${RED};font-weight:bold">${options.preview ? 'APERÇU NON OFFICIEL' : 'CONFIDENTIEL'}</span></div>`,
    footerTemplate: `<div style="width:100%;margin:0 18mm;font-family:Arial,Helvetica,sans-serif;font-size:7.5px;color:#555;border-top:1.5px solid ${BLUE};padding-top:4px;display:flex;justify-content:space-between;-webkit-print-color-adjust:exact"><span>${esc(org)}${options.versionNumber ? ` · Version ${options.versionNumber}` : ''}</span><span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
  };
}

function exerciseTables(c: ReviewComputed, buildingId?: string) {
  const name = new Map(c.buildings.map((b) => [b.id, b.name]));
  const reports = c.reports.filter((r) => !buildingId || r.buildingId === buildingId);
  const evac = reports.filter((r) => r.type === 'EVACUATION');
  const table = reports.filter((r) => r.type !== 'EVACUATION');
  const evacRows = evac.map((r) => `<tr>${buildingId ? '' : `<td>${esc(name.get(r.buildingId))}</td>`}<td>${esc(shortDate(r.date))}</td><td>${esc(r.occupants ?? 'Non précisé')}</td><td>${esc(r.evacuationSeconds !== null ? evacuationTime(r.evacuationSeconds) : 'Non consigné')}</td><td>${esc(r.rating ?? '')}</td></tr>`).join('');
  const tableRows = table.map((r) => `<tr>${buildingId ? '' : `<td>${esc(name.get(r.buildingId))}</td>`}<td>${esc(shortDate(r.date))}</td><td>${esc(r.rating ?? '')}</td></tr>`).join('');
  return `${evac.length ? `<h3>Exercices d’évacuation</h3><table><thead><tr>${buildingId ? '' : '<th>Bâtiment</th>'}<th style="width:14%">Date</th><th style="width:17%">Occupants</th><th style="width:19%">Temps d’évacuation</th><th style="width:19%">Cote au rapport</th></tr></thead><tbody>${evacRows}</tbody></table>` : ''}
${table.length ? `<h3>Exercices sur table</h3><table><thead><tr>${buildingId ? '' : '<th>Site</th>'}<th style="width:18%">Date</th><th style="width:24%">Cote au rapport</th></tr></thead><tbody>${tableRows}</tbody></table>` : ''}
${!reports.length ? '<p class="muted">Aucun rapport d’exercice publié pour cette année.</p>' : ''}`;
}

function fixesTable(fixes: ReviewComputed['technicalFixes'], withBuilding: boolean) {
  if (!fixes.length) return '<p class="muted">Aucun correctif technique relevé.</p>';
  return `<table><thead><tr>${withBuilding ? '<th style="width:22%">Bâtiment</th>' : ''}<th>Problème constaté</th><th style="width:24%">À faire vérifier par</th></tr></thead><tbody>${fixes
    .map((f) => `<tr>${withBuilding ? `<td>${esc(f.buildingName)}</td>` : ''}<td>${f.urgent ? '<span class="urgent">URGENT — </span>' : ''}<strong>${esc(f.label)}</strong> : ${esc(f.description)}</td><td>${esc(f.verifyBy ?? 'Gestionnaire')}</td></tr>`)
    .join('')}</tbody></table><p class="small">Les rapports ne sont pas des avis de conformité : chaque point doit être confirmé par l’entreprise spécialisée.</p>`;
}

function evolutionBlock(c: ReviewComputed, buildingId: string) {
  const e = c.evolution[buildingId];
  if (!e || e.years.length < 2) return '';
  const rows = e.years.map((y) => `<tr><td>${y.year}</td><td>${y.percent !== null ? `${y.percent} %` : '—'}</td><td>${esc(y.exercises.map((x) => `${shortDate(x.date)} ${typeLabel(x.type)}${x.rating ? ` (${x.rating})` : ''}${x.evacuationSeconds !== null ? ` ${evacuationTime(x.evacuationSeconds)}` : ''}`).join(' ; ') || '—')}</td></tr>`).join('');
  const trends = e.gapTrends.length ? `<p>${e.gapTrends.map((t) => `<strong>${esc(t.label)}</strong> : ${esc(TREND[t.trend] ?? t.trend)}`).join(' · ')}</p>` : '';
  return `<h4>Évolution d’une année à l’autre</h4><table><thead><tr><th style="width:12%">Année</th><th style="width:16%">Avancement</th><th>Exercices</th></tr></thead><tbody>${rows}</tbody></table>${trends}`;
}

function buildingFiche(c: ReviewComputed, content: ReviewContent, b: ReviewComputed['buildings'][number], full: boolean) {
  const text = content.buildings[b.id] ?? { strengths: [], weaknesses: [], recommendations: [] };
  const fixes = c.technicalFixes.filter((f) => f.buildingId === b.id);
  const reports = c.reports.filter((r) => r.buildingId === b.id);
  const head = reports.map((r) => `${typeLabel(r.type)} du ${shortDate(r.date)}${r.rating ? ` — ${r.rating}` : ''}`).join(' · ');
  return `<div class="fiche"><h3>${esc(b.name)}${head ? ` <span class="small">— ${esc(head)}</span>` : ''}</h3>
<p class="small">Avancement du mandat : ${b.progress.done} activité${b.progress.done > 1 ? 's' : ''} réalisée${b.progress.done > 1 ? 's' : ''} sur ${b.progress.total}${b.progress.late ? ` · ${b.progress.late} en retard` : ''}</p>
<h4>Bons coups</h4>${ul(text.strengths, 'Aucun bon coup inscrit aux rapports.')}
<h4>Lacunes</h4>${ul(text.weaknesses, 'Aucune lacune inscrite aux rapports.')}
<h4>Recommandations</h4>${ul(text.recommendations, 'Aucune recommandation.')}
${full && fixes.length ? `<h4>Correctifs techniques</h4>${fixesTable(fixes, false)}` : ''}
${full ? evolutionBlock(c, b.id) : ''}
${full && b.assessment?.comment ? `<h4>Appréciation du conseiller</h4><p>${b.assessment.rating ? `<strong>${b.assessment.rating} sur 5.</strong> ` : ''}${esc(b.assessment.comment)}</p>` : ''}</div>`;
}

export function buildGlobalReviewDocument(
  c: ReviewComputed,
  content: ReviewContent,
  branding: AnnualReviewBranding,
  options: { preview?: boolean; versionNumber?: number } = {},
) {
  const org = branding.organizationName || 'CORO';
  const s = c.summary;
  const g = content.global;
  const progressRows = c.buildings.map((b) => `<tr><td>${esc(b.name)}</td><td>${b.progress.done} / ${b.progress.total}</td><td>${b.progress.late || ''}</td><td>${esc(b.activities.filter((a) => a.state !== 'DONE').map((a) => `${a.label} (${STATE[a.state].toLowerCase()})`).join(' ; '))}</td></tr>`).join('');
  const recurringRows = c.recurringGaps.filter((r) => !r.technical).map((r) => `<tr><td><strong>${esc(r.label)}</strong></td><td>${esc(r.buildings.join(', '))}</td><td style="text-align:center">${r.buildings.length}</td></tr>`).join('');
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${STYLE}</style></head><body>
${options.preview ? '<div class="wm">APERÇU — NON OFFICIEL</div>' : ''}
<div class="title"><h1>${esc(c.clientName)} — BILAN ${c.year}</h1><div class="t2">Exercices, formations et préparation aux mesures d’urgence</div><div class="t3">Réalisé par ${esc(org)}</div></div>
<div class="conf">CONFIDENTIEL — Distribution autorisée à la direction et aux responsables des mesures d’urgence du client.</div>
${bar('Sommaire')}
<p class="lead">${esc(g.summary)}</p>
<div class="kpis"><div class="kpi"><b>${s.progress.percent ?? '—'}${s.progress.percent !== null ? ' %' : ''}</b><span>des activités du mandat réalisées (${s.progress.done} sur ${s.progress.total})</span></div><div class="kpi"><b>${s.exercises}</b><span>exercices (${s.evacuations} évacuations, ${s.tabletops} sur table)</span></div><div class="kpi"><b>${s.evacuationsUnder10Min} / ${s.evacuations}</b><span>évacuations en 10 minutes ou moins</span></div><div class="kpi"><b>${s.urgentFixes}</b><span>correctif${s.urgentFixes > 1 ? 's' : ''} technique${s.urgentFixes > 1 ? 's' : ''} urgent${s.urgentFixes > 1 ? 's' : ''}</span></div></div>
<p class="small">Source : ${s.exercises} rapport${s.exercises > 1 ? 's' : ''} d’exercice publié${s.exercises > 1 ? 's' : ''} en ${c.year} et les activités du mandat de ${s.buildings} bâtiment${s.buildings > 1 ? 's' : ''}.</p>
${bar('Avancement du mandat')}
<table><thead><tr><th style="width:30%">Bâtiment</th><th style="width:12%">Réalisées</th><th style="width:10%">En retard</th><th>Activités à faire</th></tr></thead><tbody>${progressRows}</tbody></table>
${bar('Exercices de l’année')}
${exerciseTables(c)}
${bar('Bons coups à souligner')}
${ul(g.strengths)}
${bar('Lacunes récurrentes')}
${g.weaknesses.length ? ul(g.weaknesses) : ''}
${recurringRows ? `<table><thead><tr><th style="width:32%">Lacune</th><th>Bâtiments visés</th><th style="width:10%">Nombre</th></tr></thead><tbody>${recurringRows}</tbody></table>` : '<p class="muted">Aucune lacune récurrente.</p>'}
${g.rootCause ? `<div class="callout"><strong>Enjeu de fond.</strong> ${esc(g.rootCause)}</div>` : ''}
${bar('Correctifs techniques à faire suivre')}
${fixesTable(c.technicalFixes, true)}
${bar('Fiches par bâtiment')}
${c.buildings.map((b) => buildingFiche(c, content, b, true)).join('')}
${bar('Points de discussion')}
${g.keyMessages.length ? `<h3>Messages clés</h3><ol>${g.keyMessages.map((m) => `<li>${esc(m)}</li>`).join('')}</ol>` : ''}
${g.proposals.length ? `<h3>Propositions pour ${c.year + 1}</h3><ul class="check">${g.proposals.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
<p class="small" style="margin-top:14px">Document préparé le ${esc(frDate(c.generatedAt))} avec l’aide de CORO AI à partir des rapports publiés, relu et validé par le conseiller, puis révisé par un collègue.</p>
</body></html>`;
  return { html, ...chrome(branding, `Bilan ${c.year} — ${c.clientName}`, options) };
}

export function buildBuildingReviewDocument(
  c: ReviewComputed,
  content: ReviewContent,
  buildingId: string,
  branding: AnnualReviewBranding,
  options: { preview?: boolean; versionNumber?: number } = {},
) {
  const b = c.buildings.find((x) => x.id === buildingId);
  if (!b) throw new Error('BUILDING_NOT_IN_REVIEW');
  const org = branding.organizationName || 'CORO';
  const activities = b.activities.map((a) => `<tr><td>${esc(a.label)}</td><td>${esc(a.date ? shortDate(a.date) : '')}</td><td>${esc(STATE[a.state])}</td></tr>`).join('');
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${STYLE}</style></head><body>
${options.preview ? '<div class="wm">APERÇU — NON OFFICIEL</div>' : ''}
<div class="title"><h1>BILAN ${c.year}</h1><div class="t2">${esc(b.name)}</div><div class="t3">${esc([b.address, b.city].filter(Boolean).join(', '))} — ${esc(c.clientName)}</div></div>
<div class="conf">Préparé par ${esc(org)} | CONFIDENTIEL</div>
${bar('Avancement du mandat')}
<p>${b.progress.done} activité${b.progress.done > 1 ? 's' : ''} réalisée${b.progress.done > 1 ? 's' : ''} sur ${b.progress.total}${b.progress.late ? `, dont ${b.progress.late} en retard` : ''}.</p>
${activities ? `<table><thead><tr><th>Activité</th><th style="width:18%">Date</th><th style="width:18%">État</th></tr></thead><tbody>${activities}</tbody></table>` : ''}
${bar('Exercices de l’année')}
${exerciseTables(c, b.id)}
${bar('Constats et recommandations')}
${buildingFiche(c, content, b, true)}
<p class="small" style="margin-top:14px">Extrait du bilan ${c.year} du client. Les rapports ne sont pas des avis de conformité : chaque correctif technique doit être confirmé par l’entreprise spécialisée.</p>
</body></html>`;
  return { html, ...chrome(branding, `Bilan ${c.year} — ${b.name}`, options) };
}
