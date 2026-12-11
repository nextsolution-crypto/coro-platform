// ============================================================
// Sections personnalisées dans le PDF
// Insérées à leur place dans chaque module, numérotées comme les autres
// (la suite est renumérotée), présentes au sommaire, en français et en
// anglais. Les renvois « voir section 3.4 » suivent la nouvelle numérotation.
// ============================================================

import {
  CustomSection,
  hasText,
  isCustomSectionId,
  parseSectionNumber,
  placeInModule,
  renumberHtml,
  updateCrossReferences,
} from '../generator/custom-sections';
import { sanitizeDocumentString } from '../generator/document-content-security';

type Segment =
  | { type: 'html'; content: string; sequentialNumber: number; subsectionId?: string; colorBar?: string }
  | { type: 'separator'; html: string; sequentialNumber: number }
  | { type: 'plans'; plans: any[]; sequentialNumber: number };

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Styles propres aux sections personnalisées (préfixe cs- : aucune collision). */
const CUSTOM_SECTION_STYLES = `
<style>
  .cs-body { font-size: 10.5pt; line-height: 1.65; color: #2C3E50; }
  .cs-body p { margin: 0 0 8px; }
  .cs-body h2, .cs-body h3 { font-size: 12pt; font-weight: 700; color: #2C3E50; margin: 16px 0 6px; }
  .cs-body h4, .cs-body h5, .cs-body h6 { font-size: 11pt; font-weight: 700; color: #495057; margin: 12px 0 4px; }
  .cs-body ul, .cs-body ol { margin: 0 0 10px; padding-left: 22px; }
  .cs-body li { margin: 2px 0; }
  .cs-body li p { margin: 0; }
  .cs-body blockquote { margin: 12px 0; padding: 10px 14px; border: 1px solid #F5B7B1; background: #FDEDEC; border-radius: 4px; color: #2C3E50; }
  .cs-body blockquote p:last-child { margin-bottom: 0; }
  .cs-body table { margin: 10px 0 14px; page-break-inside: auto; }
  .cs-body tr { page-break-inside: avoid; }
  .cs-body td p, .cs-body th p { margin: 0; }
  .cs-body td p { color: #495057; }
  /* En-têtes : texte blanc sur fond rouge, jamais le gris des paragraphes. */
  .cs-body th, .cs-body th p, .cs-body th strong, .cs-body th em, .cs-body th u, .cs-body th a, .cs-body th li { color: #FFFFFF; }
  .cs-body a { color: #C0392B; }
</style>`;

export function customSectionTitle(section: CustomSection, lang: 'fr' | 'en') {
  return lang === 'en' ? section.titleEn || section.titleFr : section.titleFr;
}

export function customSectionHtml(section: CustomSection, lang: 'fr' | 'en') {
  return lang === 'en' && hasText(section.htmlEn || '') ? section.htmlEn : section.htmlFr;
}

export function renderCustomSection(section: CustomSection, lang: 'fr' | 'en', displayNo: string | null) {
  // Contenu déjà assaini à l'enregistrement ; assaini de nouveau au rendu.
  const body = sanitizeDocumentString(customSectionHtml(section, lang) || '');
  return `${CUSTOM_SECTION_STYLES}
    <div>
      <div class="section-header">
        <span class="section-id">${displayNo ? escapeHtml(displayNo) : ''}</span>
        <span class="section-title-line2">${escapeHtml(customSectionTitle(section, lang))}</span>
        <div class="section-bar"></div>
      </div>
      <div class="cs-body">${body}</div>
    </div>`;
}

export interface OutlineItem {
  id: string;
  kind: 'base' | 'custom';
  number: string | null;
  /** Numéro avant l'insertion des sections personnalisées (sections du rendu). */
  originalNumber?: string | null;
  title: string;
}

export interface OutlineModule {
  seq: number;
  module: number;
  items: OutlineItem[];
}

/**
 * Insère les sections personnalisées dans les segments du PDF, renumérote
 * la suite de chaque module touché et reconstruit le sommaire dans l'ordre.
 * Renvoie aussi le plan (numéros et titres) pour l'éditeur.
 */
export function applyCustomSections(params: {
  segments: Segment[];
  titles: Record<string, string>;
  customs: CustomSection[];
  lang: 'fr' | 'en';
  moduleBySeq: Record<number, number>;
}): { segments: Segment[]; titles: Record<string, string>; outline: OutlineModule[]; renumbered: Map<string, string> } {
  const { customs, lang, moduleBySeq } = params;
  const titles: Record<string, string> = {};
  const renumbered = new Map<string, string>();
  const outline: OutlineModule[] = [];

  // Découpe en blocs par module (séquence du PDF).
  const blocks: Array<{ seq: number; head: Segment[]; body: Segment[] }> = [];
  const loose: Segment[] = [];
  for (const segment of params.segments) {
    const seq = segment.sequentialNumber;
    let block = blocks[blocks.length - 1];
    if (!block || block.seq !== seq) {
      if (!seq) {
        loose.push(segment);
        continue;
      }
      block = { seq, head: [], body: [] };
      blocks.push(block);
    }
    if (segment.type === 'separator' && block.body.length === 0) block.head.push(segment);
    else block.body.push(segment);
  }

  const out: Segment[] = [...loose];
  const titleKeys = Object.keys(params.titles);
  for (const block of blocks) {
    const { seq } = block;
    const module = moduleBySeq[seq];
    const moduleCustoms = customs.filter((c) => c.module === module);
    const baseItems = block.body.map((segment) => ({
      id: segment.type === 'html' && segment.subsectionId ? segment.subsectionId : null,
      item: segment,
    }));
    const placed = placeInModule(baseItems, moduleCustoms);

    let offset = 0;
    let lastMinor = 0;
    const items: OutlineItem[] = [];
    const seqTitles: Array<[string, string]> = [];
    const emittedBaseTitles = new Set<string>();
    out.push(...block.head);
    for (const entry of placed) {
      if (entry.kind === 'unanchored') {
        out.push(entry.item);
        continue;
      }
      if (entry.kind === 'custom') {
        const minor = lastMinor + 1;
        lastMinor = minor;
        offset += 1;
        const number = `${seq}.${minor}`;
        const title = customSectionTitle(entry.section, lang);
        out.push({
          type: 'html',
          content: renderCustomSection(entry.section, lang, number),
          sequentialNumber: seq,
          subsectionId: entry.section.id,
        });
        seqTitles.push([`${seq}:${entry.section.id}`, `${number} — ${title}`]);
        items.push({ id: entry.section.id, kind: 'custom', number, title });
        continue;
      }
      const segment = entry.item as Segment;
      const key = `${seq}:${entry.id}`;
      const originalTitle = params.titles[key];
      const parsed = parseSectionNumber(originalTitle, seq);
      if (parsed) {
        const from = `${seq}.${parsed.minor}`;
        const minor = parsed.minor + offset;
        const to = `${seq}.${minor}`;
        lastMinor = minor;
        if (from !== to && segment.type === 'html') {
          renumbered.set(from, to);
          // Numéro propre marqué (\uE000…\uE001) : la passe des renvois ne le
          // renumérote pas une seconde fois.
          out.push({ ...segment, content: renumberHtml(segment.content, from, `\uE000${to}\uE001`) });
        } else {
          out.push(segment);
        }
        if (!emittedBaseTitles.has(key)) {
          emittedBaseTitles.add(key);
          const title = originalTitle.replace(/^\s*\d+\.\d+/, to);
          seqTitles.push([key, title]);
          items.push({
            id: entry.id,
            kind: 'base',
            number: to,
            originalNumber: from,
            title: title.replace(/^\s*\d+\.\d+\s*(?:·\s*)?/, '').replace(/^—\s*/, ''),
          });
        }
      } else {
        out.push(segment);
        if (originalTitle !== undefined && !emittedBaseTitles.has(key)) {
          emittedBaseTitles.add(key);
          seqTitles.push([key, originalTitle]);
          items.push({ id: entry.id, kind: 'base', number: null, originalNumber: null, title: originalTitle.replace(/^.*?—\s*/, '') });
        }
      }
    }
    // Sommaire : les entrées du module dans l'ordre final (les autres clés,
    // sans segment propre, gardent leur place à la fin).
    for (const [key, value] of seqTitles) titles[key] = value;
    for (const key of titleKeys)
      if (key.startsWith(`${seq}:`) && titles[key] === undefined) titles[key] = params.titles[key];
    outline.push({ seq, module, items });
  }
  // Clés de modules sans segment (aucun bloc) : conservées.
  for (const key of titleKeys) if (titles[key] === undefined) titles[key] = params.titles[key];

  // Renvois « voir section 3.4 » mis à jour dans tout le document.
  const finalSegments = renumbered.size
    ? out.map((segment) =>
        // Les sections personnalisées sont rédigées avec la numérotation
        // finale (celle que montre l'éditeur) : leurs renvois restent tels quels.
        segment.type === 'html' && !isCustomSectionId(segment.subsectionId)
          ? {
              ...segment,
              content: updateCrossReferences(segment.content, renumbered).replace(/[\uE000\uE001]/g, ''),
            }
          : segment,
      )
    : out;
  return { segments: finalSegments, titles, outline, renumbered };
}
