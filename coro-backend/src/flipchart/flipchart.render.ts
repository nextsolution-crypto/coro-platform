import { EXCLUDED_CODES, FLIPCHART_TABS, FlipchartTab, FlipchartTabKey, tabForProcedure, tabLabel } from './flipchart.tabs';

/**
 * Flipchart du coordonnateur d'urgence — rendu HTML page par page.
 * Format : 11 po de large, onglets en escalier (chaque page un peu plus haute que la
 * précédente, l'onglet en bas de page). La couverture fait 17 po et montre tous les onglets.
 * Tout le contenu vient du PMU approuvé : procédures (section du coordonnateur),
 * liste téléphonique, point de rassemblement, adresse.
 */

type Lang = 'fr' | 'en';

export interface FlipStep {
  textFR?: string;
  textEN?: string;
  isBold?: boolean;
  isRed?: boolean;
  isList?: boolean;
  subSteps?: FlipStep[];
}

export interface FlipProcedure {
  id?: string;
  code?: string;
  titleFR?: string;
  titleEN?: string;
  roleSections?: Array<{ roleCode?: string; roleLabelFR?: string; roleLabelEN?: string; steps?: FlipStep[] }>;
}

export interface FlipPhoneSection {
  id: string;
  title: string;
  type?: string;
  entries?: Array<{ role?: string; name?: string; phone?: string }>;
  internalEmergencyNumber?: string;
}

export interface FlipchartInput {
  lang: Lang;
  buildingName: string;
  buildingAddress: string;
  clientName: string;
  clientLogo?: string | null;
  orgName?: string | null;
  orgLogo?: string | null;
  procedures: FlipProcedure[];
  phoneSections: FlipPhoneSection[];
  config: Record<string, any>;
  /** « Version approuvée v12 — 4 décembre 2026 » ou mention d'aperçu. */
  versionLabel: string;
  approved: boolean;
}

export interface FlipPage {
  html: string;
  heightIn: number;
  tab: FlipchartTabKey | 'cover';
}

export const PAGE_WIDTH_IN = 11;
export const FULL_HEIGHT_IN = 17;
export const TAB_HEIGHT_IN = 0.5;
const TOP_MARGIN_IN = 0.95; // place de la reliure spirale
const SIDE_MARGIN_IN = 0.6;
const META_HEIGHT_IN = 0.36;

// ─── Texte ───────────────────────────────────────────────────

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function placeholders(text: string, input: FlipchartInput): string {
  const c = input.config || {};
  const dea = (c.equipementsSoins || []).find((e: any) => e?.type === 'Defibrillateur (DEA)')?.lieu;
  const unknown = input.lang === 'fr' ? '[à préciser]' : '[to be confirmed]';
  return text
    .replace(/\[ADRESSE COMPLÈTE DU SITE\]|\[COMPLETE SITE ADDRESS\]|\[lieu\]/gi, input.buildingAddress)
    .replace(/\[LOCALISATION VALVE GAZ\]|\[GAS VALVE LOCATION\]/gi, c.gazNaturelLieu || unknown)
    .replace(/\[LOCALISATION DEA\]|\[DEA LOCATION\]/gi, dea || unknown);
}

/** Texte d'une étape → HTML : **gras**, 9-1-1 en rouge. */
function rich(text: string, input: FlipchartInput): string {
  return esc(placeholders(text, input))
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\b(9-1-1|911)\b/g, '<span class="n911">9-1-1</span>');
}

const plain = (s: string) => s.replace(/\*\*/g, '').trim();
const textOf = (s: FlipStep, lang: Lang) => (lang === 'fr' ? s.textFR : s.textEN || s.textFR) || '';

// ─── Procédure → phases ─────────────────────────────────────

export interface Phase {
  title: string;
  actions: Array<{ html: string; quote?: boolean; sub: string[] }>;
}

export function coordinatorSection(proc: FlipProcedure) {
  const sections = proc.roleSections || [];
  return (
    sections.find((r) => r.roleCode === 'ROLE-CU') ||
    sections.find((r) => /coordonnat|coordinator/i.test(`${r.roleLabelFR ?? ''} ${r.roleLabelEN ?? ''}`))
  );
}

/** Les étapes en gras deviennent les phases (colonne de gauche), les autres leurs consignes. */
export function phasesOf(proc: FlipProcedure, input: FlipchartInput): Phase[] {
  const section = coordinatorSection(proc);
  const phases: Phase[] = [];
  let current: Phase | null = null;
  for (const step of section?.steps || []) {
    const raw = textOf(step, input.lang);
    if (!raw.trim()) continue;
    const sub = (step.subSteps || []).map((s) => rich(textOf(s, input.lang), input)).filter(Boolean);
    if (step.isBold) {
      // « **Titre** suite » : le titre en gras devient la phase, la suite une consigne.
      const m = raw.match(/^\s*\*\*(.+?)\*\*\s*(.*)$/s);
      const title = plain(m ? m[1] : raw).replace(/^\s*\d+\s*[.)-]\s*/, '').replace(/[:：]\s*$/, '');
      const rest = m ? m[2].trim() : '';
      current = { title, actions: [] };
      phases.push(current);
      if (rest) current.actions.push({ html: rich(rest, input), sub });
      else if (sub.length) current.actions.push({ html: '', sub });
      continue;
    }
    if (!current) {
      current = { title: '', actions: [] };
      phases.push(current);
    }
    current.actions.push({ html: rich(raw, input), quote: !!step.isRed, sub });
  }
  return phases.filter((p) => p.title || p.actions.length);
}

// ─── Taille du texte : mesurée par le navigateur ────────────

/**
 * Mesure : rend un HTML et retourne le nombre de pages produites.
 * 1 = le contenu tient dans la zone prévue. Fourni par le service (Chrome).
 */
export type MeasurePages = (html: string) => Promise<number>;

export const FONT_STEPS = [18, 17, 16, 15, 14, 13, 12.5, 12, 11.5, 11, 10.5];
/** En dessous, on coupe la procédure en deux pages plutôt que de rapetisser. */
const MIN_READABLE_PT = 10.5;

const PHASE_COL_IN = 2.2;
const contentWidthIn = () => PAGE_WIDTH_IN - 2 * SIDE_MARGIN_IN;

/** Page de mesure : seulement le corps, à la largeur réelle, sur la hauteur disponible. */
function measureDoc(bodyHtml: string, heightIn: number) {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><style>${styles(heightIn).replace(/@page \{[^}]*\}/, `@page { size: ${contentWidthIn()}in ${heightIn}in; margin: 0; }`).replace(/html, body \{[^}]*\}/, `html, body { width: ${contentWidthIn()}in; }`)}</style></head><body>${bodyHtml}</body></html>`;
}

/** Plus grande taille de police (parmi FONT_STEPS) pour laquelle le corps tient en une page. */
async function largestFittingFont(render: (pt: number) => string, availableIn: number, measure: MeasurePages): Promise<number | null> {
  let lo = 0, hi = FONT_STEPS.length - 1, best: number | null = null;
  // FONT_STEPS est décroissant : on cherche le premier indice qui tient.
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const fits = (await measure(measureDoc(render(FONT_STEPS[mid]), availableIn))) <= 1;
    if (fits) { best = FONT_STEPS[mid]; hi = mid - 1; } else lo = mid + 1;
  }
  return best;
}

/** Découpe en pages (par phases entières) jusqu'à ce que chaque page tienne à une taille lisible. */
async function fitPhases(phases: Phase[], availableIn: number, color: string, measure: MeasurePages): Promise<Array<{ phases: Phase[]; font: number }>> {
  const font = await largestFittingFont((pt) => phasesHtml(phases, color, pt), availableIn, measure);
  if (font !== null && font >= MIN_READABLE_PT) return [{ phases, font }];
  if (phases.length <= 1) return [{ phases, font: font ?? FONT_STEPS[FONT_STEPS.length - 1] }];
  const half = Math.ceil(phases.length / 2);
  return [
    ...(await fitPhases(phases.slice(0, half), availableIn, color, measure)),
    ...(await fitPhases(phases.slice(half), availableIn, color, measure)),
  ];
}

// ─── Gabarit commun ─────────────────────────────────────────

function styles(heightIn: number) {
  return `
  @page { size: ${PAGE_WIDTH_IN}in ${heightIn}in; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${PAGE_WIDTH_IN}in; height: ${heightIn}in; }
  body { font-family: 'Inter', 'Helvetica Neue', Arial, sans-serif; color: #1F2933; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { position: relative; width: ${PAGE_WIDTH_IN}in; height: ${heightIn}in; overflow: hidden; background: #FFFFFF; }
  .inner { position: absolute; left: ${SIDE_MARGIN_IN}in; right: ${SIDE_MARGIN_IN}in; top: ${TOP_MARGIN_IN}in; bottom: ${TAB_HEIGHT_IN + META_HEIGHT_IN}in; display: flex; flex-direction: column; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.3in; margin-bottom: 0.18in; }
  .kicker { font-size: 11pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #6B7680; }
  .title { font-size: 23pt; line-height: 1.08; font-weight: 800; text-transform: uppercase; margin-top: 0.05in; }
  .subtitle { font-size: 12pt; color: #4B5560; margin-top: 0.08in; }
  .logo { max-width: 2.2in; max-height: 0.95in; object-fit: contain; }
  .logo-box { flex-shrink: 0; background: #F2F3F5; border-radius: 6px; padding: 0.1in 0.16in; }
  .phase { display: grid; grid-template-columns: ${PHASE_COL_IN}in 1fr; column-gap: 0.25in; padding: 0.11in 0; border-top: 1px solid #E5E8EB; break-inside: avoid; }
  .phase:first-child { border-top: none; }
  .ph-title { display: flex; gap: 0.1in; align-items: flex-start; font-weight: 800; line-height: 1.2; }
  .box { flex-shrink: 0; width: 0.2in; height: 0.2in; border: 2px solid currentColor; border-radius: 3px; margin-top: 0.02in; }
  .num { flex-shrink: 0; font-weight: 800; }
  ul { list-style: none; }
  li { position: relative; padding-left: 0.2in; line-height: 1.32; margin-bottom: 0.04in; }
  li::before { content: '•'; position: absolute; left: 0.04in; color: #8A949E; }
  .inline-sub { color: #3E4851; }
  li.quote { padding: 0.06in 0.12in; margin: 0.04in 0 0.06in; background: #FDF1EF; border-left: 3px solid #C0392B; font-style: italic; }
  li.quote::before { content: none; }
  .n911 { color: #C0392B; font-weight: 800; white-space: nowrap; }
  .meta { position: absolute; left: ${SIDE_MARGIN_IN}in; right: ${SIDE_MARGIN_IN}in; bottom: ${TAB_HEIGHT_IN + 0.1}in; display: flex; justify-content: space-between; gap: 0.3in; font-size: 8.5pt; color: #7B858F; }
  .band { position: absolute; left: 0; right: 0; bottom: 0; height: ${TAB_HEIGHT_IN}in; display: flex; align-items: center; justify-content: center; gap: 0.16in; color: #FFFFFF; font-weight: 800; font-size: 20pt; letter-spacing: 0.04em; text-transform: uppercase; }
  .band svg { width: 0.36in; height: 0.36in; }
  .preview { position: absolute; top: 0.35in; right: ${SIDE_MARGIN_IN}in; font-size: 9pt; font-weight: 800; letter-spacing: 0.1em; color: #C0392B; border: 2px solid #C0392B; border-radius: 4px; padding: 0.04in 0.1in; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 0.07in 0.08in; border-bottom: 1px solid #E5E8EB; vertical-align: top; }
  td.phone { text-align: right; font-weight: 800; white-space: nowrap; }
  .sect { font-size: 10.5pt; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: #6B7680; margin: 0.18in 0 0.04in; }
  .blank td { height: 0.36in; }
  .chk { display: inline-block; width: 0.16in; height: 0.16in; border: 1.5px solid #4B5560; border-radius: 2px; vertical-align: -0.02in; margin: 0 0.06in 0 0.14in; }
  .line { border-bottom: 1px solid #9AA3AB; height: 0.3in; }
  `;
}

function icon(key: FlipchartTabKey | 'cover', color = '#FFFFFF'): string {
  const s = `fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"`;
  switch (key) {
    case 'fire':
      return `<svg viewBox="0 0 24 24" ${s}><path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.6 1.2 2.5 2 2.5-.6-3 0-6 1-9Z"/></svg>`;
    case 'medical':
      return `<svg viewBox="0 0 24 24" ${s}><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M9 6V4h6v2M12 10v6M9 13h6"/></svg>`;
    case 'bomb':
      return `<svg viewBox="0 0 24 24" ${s}><circle cx="10" cy="14" r="7"/><path d="m15 9 2-2M18 3v2M21 6h-2M20 4l-1 1"/></svg>`;
    case 'internal':
      return `<svg viewBox="0 0 24 24" ${s}><path d="M12 3 2 20h20Z"/><path d="M12 10v4M12 17h.01"/></svg>`;
    case 'threat':
      return `<svg viewBox="0 0 24 24" ${s}><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>`;
    case 'external':
      return `<svg viewBox="0 0 24 24" ${s}><path d="M7 17a4 4 0 0 1 .5-8 5.5 5.5 0 0 1 10.5 2 3 3 0 0 1-1 6Z"/><path d="m12 14-2 4h3l-2 4"/></svg>`;
    case 'evacuation':
      return `<svg viewBox="0 0 24 24" ${s}><circle cx="13" cy="4" r="2"/><path d="m9 21 3-6 3 2v4M8 12l3-4 4 1 2 3M12 8l-1 5"/></svg>`;
    case 'phones':
      return `<svg viewBox="0 0 24 24" ${s}><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2Z"/></svg>`;
    case 'checklist':
      return `<svg viewBox="0 0 24 24" ${s}><rect x="5" y="3" width="14" height="18" rx="2"/><path d="m8 9 1.5 1.5L12 8M8 15l1.5 1.5L12 14M14 9h2M14 15h2"/></svg>`;
    default:
      return '';
  }
}

function band(tab: FlipchartTab, lang: Lang) {
  return `<div class="band" style="background:${tab.color};">${icon(tab.key)}<span>${esc(tabLabel(tab, lang))}</span></div>`;
}

function shell(heightIn: number, body: string) {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><style>${styles(heightIn)}</style></head><body><div class="page">${body}</div></body></html>`;
}

function header(input: FlipchartInput, tab: FlipchartTab, kicker: string, title: string, subtitle: string) {
  const logo = input.clientLogo
    ? `<div class="logo-box"><img class="logo" src="${esc(input.clientLogo)}" alt=""/></div>`
    : '';
  return `<div class="head"><div>
      <div class="kicker">${esc(kicker)}</div>
      <div class="title" style="color:${tab.color === '#1F1F1F' ? '#1F1F1F' : tab.color};">${esc(title)}</div>
      ${subtitle ? `<div class="subtitle">${subtitle}</div>` : ''}
    </div>${logo}</div>`;
}

function meta(input: FlipchartInput, ref: string) {
  const left = `${esc(input.buildingName)} — ${esc(input.buildingAddress)}`;
  const right = `${esc(input.versionLabel)}${ref ? ` · ${esc(ref)}` : ''}`;
  return `<div class="meta"><span>${left}</span><span>${right}</span></div>`;
}

const previewMark = (input: FlipchartInput) =>
  input.approved ? '' : `<div class="preview">${input.lang === 'fr' ? 'APERÇU — PMU NON APPROUVÉ' : 'PREVIEW — PLAN NOT APPROVED'}</div>`;

// ─── Pages ──────────────────────────────────────────────────

function phasesHtml(phases: Phase[], color: string, fontPt: number, startAt = 1): string {
  return phases
    .map((p, i) => {
      // Sous-listes sur la même ligne que leur consigne (« · ») : le flipchart reste court,
      // le détail complet reste dans le PMU.
      const items = p.actions
        .map((a) => {
          const sub = a.sub.length ? `<span class="inline-sub">${a.sub.join(' · ')}</span>` : '';
          if (!a.html) return sub ? `<li>${sub}</li>` : '';
          return `<li class="${a.quote ? 'quote' : ''}">${a.html}${sub ? ` ${sub}` : ''}</li>`;
        })
        .join('');
      return `<div class="phase" style="font-size:${fontPt}pt;">
        <div class="ph-title" style="color:${color};"><span class="box"></span><span class="num">${startAt + i}.</span><span>${esc(p.title)}</span></div>
        <ul>${items}</ul>
      </div>`;
    })
    .join('');
}

async function procedurePages(proc: FlipProcedure, tab: FlipchartTab, heightIn: number, input: FlipchartInput, measure: MeasurePages): Promise<FlipPage[]> {
  const phases = phasesOf(proc, input);
  if (!phases.length) return [];
  const isFr = input.lang === 'fr';
  const title = plain((isFr ? proc.titleFR : proc.titleEN || proc.titleFR) || '');
  const section = coordinatorSection(proc);
  const role = (isFr ? section?.roleLabelFR : section?.roleLabelEN || section?.roleLabelFR) || (isFr ? 'Coordonnateur d’urgence' : 'Emergency coordinator');
  const headerIn = 1.0;
  const available = heightIn - TOP_MARGIN_IN - TAB_HEIGHT_IN - META_HEIGHT_IN - headerIn - 0.1;
  const color = tab.color === '#E8A317' ? '#B97A05' : tab.color;
  const parts = await fitPhases(phases, available, color, measure);
  let numbered = 1;
  return parts.map((part, i) => {
    const suffix = parts.length > 1 ? ` (${i + 1}/${parts.length})` : '';
    const html = shell(
      heightIn,
      `${previewMark(input)}<div class="inner">
        ${header(input, tab, isFr ? 'En cas de' : 'In the event of', `${title}${suffix}`, `<strong>${esc(role)}</strong> · ${esc(input.buildingName)}`)}
        <div>${phasesHtml(part.phases, color, part.font, numbered)}</div>
      </div>${meta(input, `${isFr ? 'PMU' : 'Plan'} · ${proc.code ?? ''}`)}${band(tab, input.lang)}`,
    );
    numbered += part.phases.length;
    return { html, heightIn, tab: tab.key };
  });
}

async function evacuationPage(tab: FlipchartTab, heightIn: number, input: FlipchartInput, measure: MeasurePages): Promise<FlipPage> {
  const isFr = input.lang === 'fr';
  const c = input.config || {};
  const point = c.pointRassemblement || (isFr ? 'Point de rassemblement indiqué au PMU' : 'Assembly point shown in the plan');
  const t = (fr: string, en: string) => (isFr ? fr : en);
  const phases: Phase[] = [
    { title: t('Rester calme', 'Remain calm'), actions: [{ html: t('Prendre le contrôle de la situation : une seule voix donne les consignes.', 'Take control of the situation: one voice gives the instructions.'), sub: [] }] },
    {
      title: t('Alerter', 'Alert'),
      actions: [
        { html: t('S’assurer que le <span class="n911">9-1-1</span> a été appelé et que l’alarme est déclenchée.', 'Make sure <span class="n911">9-1-1</span> has been called and the alarm is activated.'), sub: [] },
        { html: t('Mobiliser l’équipe d’urgence (responsables d’étage, surveillants de sortie, accompagnateurs).', 'Mobilize the emergency team (floor wardens, exit monitors, assistants).'), sub: [] },
      ],
    },
    {
      title: t('Point de rassemblement', 'Assembly point'),
      actions: [{ html: `<strong>${esc(point)}</strong>`, sub: [t('Annoncer le point de rassemblement à utiliser, ou le point de remplacement si le premier est compromis.', 'Announce which assembly point to use, or the alternate point if the first is compromised.')] }],
    },
    {
      title: t('Évacuer par étapes', 'Evacuate in stages'),
      actions: [
        { html: t('Sortir du danger immédiat, puis du compartiment (portes coupe-feu, un étage plus bas), puis du bâtiment.', 'Out of immediate danger, then out of the compartment (fire doors, one floor down), then out of the building.'), sub: [] },
        { html: t('Priorité aux personnes en danger immédiat, puis aux personnes autonomes, puis aux personnes ayant besoin d’aide (accompagnateurs désignés).', 'Priority to people in immediate danger, then ambulatory people, then people needing assistance (designated assistants).'), sub: [] },
        { html: t('Une personne refuse d’évacuer : le demander deux fois, puis noter son nom, l’endroit et l’heure et le signaler aux pompiers.', 'Someone refuses to leave: ask twice, then note their name, location and time and report it to firefighters.'), sub: [] },
      ],
    },
    {
      title: t('Vérifier', 'Check'),
      actions: [{ html: t('Les responsables vérifient leur secteur (toilettes, salles fermées, aires communes) et confirment « secteur évacué ».', 'Wardens check their area (washrooms, closed rooms, common areas) and confirm “area clear”.'), sub: [] }],
    },
    {
      title: t('Dénombrer', 'Account'),
      actions: [{ html: t('Recueillir le compte rendu du responsable du point de rassemblement et remplir le registre d’évacuation des secteurs du PMU.', 'Collect the assembly point lead’s report and complete the plan’s area evacuation register.'), sub: [] }],
    },
    {
      title: t('Transmettre aux pompiers', 'Brief firefighters'),
      actions: [
        { html: t('Personnes manquantes ou restées à l’intérieur et leur emplacement probable.', 'Missing people or people still inside, and their likely location.'), sub: [] },
        { html: t('Remettre le PMU, les clés et les cartes d’accès. Ne jamais autoriser le retour sans leur accord.', 'Hand over the plan, keys and access cards. Never allow re-entry without their approval.'), sub: [] },
      ],
    },
  ];
  const available = heightIn - TOP_MARGIN_IN - TAB_HEIGHT_IN - META_HEIGHT_IN - 1.1;
  const font = (await largestFittingFont((pt) => phasesHtml(phases, tab.color, pt), available, measure)) ?? MIN_READABLE_PT;
  const html = shell(
    heightIn,
    `${previewMark(input)}<div class="inner">
      ${header(input, tab, t('En cas de', 'In the event of'), t('Évacuation', 'Evacuation'), `<strong>${t('Coordonnateur d’urgence', 'Emergency coordinator')}</strong> · ${esc(input.buildingName)}`)}
      <div>${phasesHtml(phases, tab.color, font)}</div>
    </div>${meta(input, t('Consignes générales CORO', 'CORO general instructions'))}${band(tab, input.lang)}`,
  );
  return { html, heightIn, tab: tab.key };
}

async function phonesPage(tab: FlipchartTab, heightIn: number, input: FlipchartInput, measure: MeasurePages): Promise<FlipPage> {
  const isFr = input.lang === 'fr';
  const rows: string[] = [];
  for (const s of input.phoneSections) {
    const entries = (s.entries || []).filter((e) => (e.role || e.name || e.phone || '').toString().trim());
    if (!entries.length && !s.internalEmergencyNumber) continue;
    rows.push(`<tr><td colspan="3"><div class="sect">${esc(s.title)}</div></td></tr>`);
    if (s.id === '2.1') {
      const n911 = entries.filter((e) => !e.phone || /^9-?1-?1$/.test(String(e.phone).trim()));
      const others = entries.filter((e) => !n911.includes(e));
      if (n911.length)
        rows.push(`<tr><td colspan="2">${n911.map((e) => esc(e.role)).join(' · ')}</td><td class="phone"><span class="n911" style="font-size:1.5em;">9-1-1</span></td></tr>`);
      for (const e of others) rows.push(`<tr><td colspan="2">${esc(e.role)}</td><td class="phone">${esc(e.phone)}</td></tr>`);
      if (s.internalEmergencyNumber)
        rows.push(`<tr><td colspan="2"><strong>${isFr ? 'Urgence interne' : 'Internal emergency'}</strong></td><td class="phone" style="color:#C0392B;">${esc(s.internalEmergencyNumber)}</td></tr>`);
      continue;
    }
    for (const e of entries)
      rows.push(`<tr><td>${esc(e.role)}</td><td>${esc(e.name)}</td><td class="phone">${esc(e.phone)}</td></tr>`);
  }
  const blanks = Array.from({ length: 3 }, () => '<tr class="blank"><td></td><td></td><td class="phone"></td></tr>').join('');
  const available = heightIn - TOP_MARGIN_IN - TAB_HEIGHT_IN - META_HEIGHT_IN - 1.1;
  const table = (pt: number) => `<table style="font-size:${pt}pt;"><colgroup><col style="width:42%"/><col style="width:33%"/><col style="width:25%"/></colgroup>
        <tbody>${rows.join('')}<tr><td colspan="3"><div class="sect">${isFr ? 'Autres numéros' : 'Other numbers'}</div></td></tr>${blanks}</tbody>
      </table>`;
  let font = 9;
  for (const pt of [20, 18, 16, 15, 14, 13, 12, 11, 10, 9.5, 9]) {
    if ((await measure(measureDoc(table(pt), available))) <= 1) { font = pt; break; }
  }
  const html = shell(
    heightIn,
    `${previewMark(input)}<div class="inner">
      ${header(input, tab, isFr ? 'Liste téléphonique du PMU' : 'Plan phone list', isFr ? 'Numéros d’urgence' : 'Emergency numbers', esc(input.buildingName))}
      ${table(font)}
    </div>${meta(input, isFr ? 'PMU · module 2' : 'Plan · module 2')}${band(tab, input.lang)}`,
  );
  return { html, heightIn, tab: tab.key };
}

function checklistPage(tab: FlipchartTab, heightIn: number, input: FlipchartInput): FlipPage {
  const isFr = input.lang === 'fr';
  const t = (fr: string, en: string) => (isFr ? fr : en);
  const box = (label: string) => `<span class="chk"></span>${esc(label)}`;
  const lineRow = (label: string) => `<div style="display:flex;gap:0.12in;align-items:flex-end;margin-top:0.1in;"><span style="white-space:nowrap;">${esc(label)}</span><div class="line" style="flex:1;"></div></div>`;
  const questions = isFr
    ? ['Quand la bombe va-t-elle exploser ?', 'Où est-elle placée ?', 'À quoi ressemble-t-elle ?', 'Quel type de bombe est-ce ?', 'Qu’est-ce qui la fera exploser ?', 'Pourquoi l’avez-vous placée ?', 'Quel est votre nom ? D’où appelez-vous ?']
    : ['When will the bomb explode?', 'Where is it?', 'What does it look like?', 'What kind of bomb is it?', 'What will make it explode?', 'Why did you place it?', 'What is your name? Where are you calling from?'];
  const html = shell(
    heightIn,
    `${previewMark(input)}<div class="inner" style="font-size:11pt;">
      ${header(input, tab, t('Garder cette page près du téléphone', 'Keep this page near the phone'), t('Checklist menace téléphonique', 'Phone threat checklist'), t('Rester calme, ne pas raccrocher, prolonger l’appel. Faire composer le <span class="n911">9-1-1</span> par une autre personne.', 'Stay calm, do not hang up, keep the caller talking. Have someone else dial <span class="n911">9-1-1</span>.'))}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.35in;">
        <div>
          <div class="sect" style="margin-top:0;">${t('Mots exacts de la menace', 'Exact wording of the threat')}</div>
          <div class="line"></div><div class="line"></div><div class="line"></div>
          <div class="sect">${t('Questions à poser', 'Questions to ask')}</div>
          ${questions.map((q) => `<div style="margin-top:0.08in;">${esc(q)}</div><div class="line" style="height:0.24in;"></div>`).join('')}
          <div class="sect">${t('Menace chimique, biologique ou radiologique', 'Chemical, biological or radiological threat')}</div>
          ${lineRow(t('Quelle substance ?', 'What substance?'))}${lineRow(t('Quelle quantité ?', 'How much?'))}${lineRow(t('Sous quelle forme (liquide, poudre, gaz) ?', 'In what form (liquid, powder, gas)?'))}
        </div>
        <div>
          <div class="sect" style="margin-top:0;">${t('Voix de l’appelant', 'Caller’s voice')}</div>
          <div style="line-height:2;">${[t('Homme', 'Male'), t('Femme', 'Female'), t('Enfant', 'Child')].map(box).join('')}<br/>
            ${[t('Calme', 'Calm'), t('Nerveux', 'Nervous'), t('En colère', 'Angry'), t('Rieur', 'Laughing')].map(box).join('')}<br/>
            ${[t('Fort', 'Loud'), t('Bas', 'Soft'), t('Bégaiement', 'Stutter'), t('Accent', 'Accent')].map(box).join('')}<br/>
            ${[t('Voix connue', 'Familiar voice'), t('Message lu', 'Message read'), t('Enregistré', 'Recorded')].map(box).join('')}</div>
          ${lineRow(t('Langue / accent', 'Language / accent'))}
          <div class="sect">${t('Bruits de fond', 'Background noise')}</div>
          <div style="line-height:2;">${[t('Rue', 'Street'), t('Musique', 'Music'), t('Voix', 'Voices'), t('Machines', 'Machinery')].map(box).join('')}<br/>
            ${[t('Bureau', 'Office'), t('Véhicule', 'Vehicle'), t('Silence', 'Quiet'), t('Autre', 'Other')].map(box).join('')}</div>
          <div class="sect">${t('L’appelant connaît-il le bâtiment ?', 'Does the caller know the building?')}</div>
          <div>${box(t('Oui', 'Yes'))}${box(t('Non', 'No'))}</div>
          <div class="sect">${t('Appel reçu', 'Call received')}</div>
          ${lineRow(t('Date et heure', 'Date and time'))}${lineRow(t('Durée de l’appel', 'Call duration'))}${lineRow(t('Numéro affiché', 'Caller ID'))}${lineRow(t('Ligne qui a reçu l’appel', 'Line that received the call'))}
          <div class="sect">${t('Reçu par', 'Received by')}</div>
          ${lineRow(t('Nom', 'Name'))}${lineRow(t('Téléphone', 'Phone'))}${lineRow(t('Signature', 'Signature'))}
          <div style="margin-top:0.18in;padding:0.1in 0.14in;background:#FDF1EF;border-left:3px solid #C0392B;"><strong>${t('Aviser immédiatement le coordonnateur d’urgence.', 'Notify the emergency coordinator immediately.')}</strong></div>
        </div>
      </div>
    </div>${meta(input, t('Formulaire CORO', 'CORO form'))}${band(tab, input.lang)}`,
  );
  return { html, heightIn, tab: tab.key };
}

function coverPage(tabs: FlipchartTab[], input: FlipchartInput): FlipPage {
  const isFr = input.lang === 'fr';
  const tiles = (['fire', 'medical', 'bomb', 'external'] as FlipchartTabKey[])
    .map((k) => {
      const tab = FLIPCHART_TABS.find((t) => t.key === k)!;
      return `<div style="background:${tab.color};display:flex;align-items:center;justify-content:center;">${icon(k).replace('<svg ', '<svg style="width:1.05in;height:1.05in;" ')}</div>`;
    })
    .join('');
  const bandsIn = tabs.length * TAB_HEIGHT_IN;
  const logos = [input.clientLogo, input.orgLogo]
    .filter(Boolean)
    .map((l) => `<div style="background:#FFFFFF;border-radius:6px;padding:0.12in 0.2in;"><img src="${esc(l)}" style="max-height:0.8in;max-width:2.4in;object-fit:contain;" alt=""/></div>`)
    .join('');
  const bands = tabs
    .map((t) => `<div style="height:${TAB_HEIGHT_IN}in;background:${t.color};display:flex;align-items:center;justify-content:center;gap:0.18in;color:#FFFFFF;font-weight:800;font-size:20pt;letter-spacing:0.04em;text-transform:uppercase;">${icon(t.key)}<span>${esc(tabLabel(t, input.lang))}</span></div>`)
    .join('')
    .replace(/<svg /g, '<svg style="width:0.36in;height:0.36in;" ');
  const html = shell(
    FULL_HEIGHT_IN,
    `<div style="position:absolute;inset:0;background:#141618;"></div>
     ${previewMark(input)}
     <div style="position:absolute;left:0;right:0;top:${TOP_MARGIN_IN + 0.2}in;bottom:${bandsIn + 0.3}in;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0.32in;color:#FFFFFF;text-align:center;">
       <div style="display:grid;grid-template-columns:1.9in 1.9in;grid-template-rows:1.9in 1.9in;gap:0.08in;">${tiles}</div>
       <div style="font-size:34pt;font-weight:900;letter-spacing:0.02em;line-height:1.05;">${isFr ? 'GUIDE DE PROCÉDURES<br/>D’URGENCE' : 'EMERGENCY<br/>PROCEDURES GUIDE'}</div>
       <div style="font-size:14pt;font-weight:700;letter-spacing:0.14em;color:#F2B8B0;text-transform:uppercase;">${isFr ? 'Coordonnateur d’urgence' : 'Emergency coordinator'}</div>
       <div style="font-size:16pt;font-weight:700;">${esc(input.buildingName)}</div>
       <div style="font-size:11.5pt;color:#C9CED3;">${esc(input.buildingAddress)}</div>
       <div style="display:flex;gap:0.3in;align-items:center;">${logos}</div>
       <div style="font-size:9pt;color:#9AA3AB;">${esc(input.versionLabel)}</div>
     </div>
     <div style="position:absolute;left:0;right:0;bottom:0;">${bands}</div>`,
  );
  return { html, heightIn: FULL_HEIGHT_IN, tab: 'cover' };
}

// ─── Assemblage ─────────────────────────────────────────────

/**
 * Pages du flipchart, dans l'ordre d'impression. L'onglet n de N est sur une page
 * de hauteur 17 − (N − n) × hauteur d'onglet : la dernière page fait 17 po.
 */
export async function buildFlipchartPages(input: FlipchartInput, measure: MeasurePages): Promise<FlipPage[]> {
  const byTab = new Map<FlipchartTabKey, FlipProcedure[]>();
  for (const proc of input.procedures) {
    if (!proc?.code || EXCLUDED_CODES.has(proc.code)) continue;
    if (!coordinatorSection(proc) || !phasesOf(proc, input).length) continue;
    const key = tabForProcedure(proc.code);
    byTab.set(key, [...(byTab.get(key) || []), proc]);
  }
  // Ordre des procédures dans un onglet : ordre de la bibliothèque de l'onglet.
  for (const [key, list] of byTab) {
    const order = FLIPCHART_TABS.find((t) => t.key === key)!.codes;
    list.sort((a, b) => {
      const ia = order.indexOf(a.code || ''), ib = order.indexOf(b.code || '');
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  }
  const tabs = FLIPCHART_TABS.filter((t) => !t.codes.length || byTab.has(t.key));
  const n = tabs.length;
  const pages: FlipPage[] = [coverPage(tabs, input)];
  for (const [i, tab] of tabs.entries()) {
    const heightIn = +(FULL_HEIGHT_IN - (n - 1 - i) * TAB_HEIGHT_IN).toFixed(3);
    if (tab.key === 'evacuation') pages.push(await evacuationPage(tab, heightIn, input, measure));
    else if (tab.key === 'phones') pages.push(await phonesPage(tab, heightIn, input, measure));
    else if (tab.key === 'checklist') pages.push(checklistPage(tab, heightIn, input));
    else for (const proc of byTab.get(tab.key) || []) pages.push(...(await procedurePages(proc, tab, heightIn, input, measure)));
  }
  return pages;
}
