// Lecture de l'annexe 1 du Règlement sur les urgences environnementales (2019)
// (DORS/2019-51), à partir du fichier XML officiel publié par Justice Canada.
//
// Le fichier contient un tableau par partie (« PART 1 » / « PARTIE 1 ») ; une
// ligne de données compte six cellules : article, numéro CAS, nom,
// concentration (% m/m), quantité minimale (tonnes), catégorie de danger.

export type ScheduleRow = {
  part: number;
  item: number;
  cas: string;
  name: string;
  concentrationPercent: number;
  minimumQuantityTonnes: number;
  hazardCategory: string;
};

const CAS = /^\d{2,7}-\d{2}-\d$/;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function cellText(raw: string): string {
  return raw
    .replace(/<FootnoteRef[\s\S]*?<\/FootnoteRef>/g, '')
    .replace(/<LineBreak\s*\/>/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&(\w+);/g, (m, name) => ENTITIES[name] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

/** Nombre au format anglais (4.50) ou français (4,50). */
export function parseNumber(value: string): number | null {
  const cleaned = value.replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

/** Extrait le bloc de l'annexe 1 (premier <Schedule> dont l'étiquette est « SCHEDULE 1 » / « ANNEXE 1 »). */
function scheduleOneBlock(xml: string): string {
  const schedules = xml.match(/<Schedule[\s>][\s\S]*?<\/Schedule>/g) ?? [];
  const found = schedules.find((block) => /<Label>\s*(SCHEDULE|ANNEXE)\s+1\s*<\/Label>/i.test(block));
  if (!found) throw new Error('ANNEXE_1_INTROUVABLE');
  return found;
}

export function parseScheduleOne(xml: string): ScheduleRow[] {
  const block = scheduleOneBlock(xml);
  const groups = block.match(/<TableGroup[\s>][\s\S]*?<\/TableGroup>/g) ?? [];
  const rows: ScheduleRow[] = [];
  for (const group of groups) {
    const caption = cellText(group.match(/<Caption[\s\S]*?<\/Caption>/)?.[0] ?? '');
    const partMatch = caption.match(/PART(?:IE)?\s+(\d+)/i);
    if (!partMatch) continue;
    const part = Number(partMatch[1]);
    const body = group.match(/<tbody[\s>][\s\S]*?<\/tbody>/)?.[0] ?? '';
    for (const row of body.match(/<row[\s>][\s\S]*?<\/row>/g) ?? []) {
      const cells = (row.match(/<entry[\s\S]*?<\/entry>|<entry[^>]*\/>/g) ?? []).map(cellText);
      if (cells.length < 6) continue;
      const [itemText, cas, name, concentrationText, quantityText, hazard] = cells;
      const item = Number(itemText);
      const concentration = parseNumber(concentrationText);
      const quantity = parseNumber(quantityText);
      if (!Number.isInteger(item) || !CAS.test(cas) || !name || concentration === null || quantity === null) continue;
      rows.push({
        part,
        item,
        cas,
        name,
        concentrationPercent: concentration,
        minimumQuantityTonnes: quantity,
        hazardCategory: hazard.toUpperCase(),
      });
    }
  }
  if (!rows.length) throw new Error('ANNEXE_1_VIDE');
  return rows;
}

/** Date de consolidation du fichier (version du règlement). */
export function consolidationDate(xml: string): string | null {
  const block = xml.match(/<ConsolidationDate>[\s\S]*?<\/ConsolidationDate>/)?.[0];
  if (!block) return null;
  const y = block.match(/<YYYY>(\d{4})<\/YYYY>/)?.[1];
  const m = block.match(/<MM>(\d{1,2})<\/MM>/)?.[1];
  const d = block.match(/<DD>(\d{1,2})<\/DD>/)?.[1];
  return y && m && d ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : null;
}

export type MergedSubstance = ScheduleRow & { nameFR: string; nameEN: string };

/**
 * Associe les versions française et anglaise par partie et article ; le
 * numéro CAS et les seuils doivent concorder, sinon la liste est refusée.
 */
export function mergeLanguages(english: ScheduleRow[], french: ScheduleRow[]): MergedSubstance[] {
  const fr = new Map(french.map((row) => [`${row.part}:${row.item}`, row]));
  const merged: MergedSubstance[] = [];
  const problems: string[] = [];
  for (const row of english) {
    const match = fr.get(`${row.part}:${row.item}`);
    if (!match) {
      problems.push(`partie ${row.part} article ${row.item} absent en français`);
      continue;
    }
    if (
      match.cas !== row.cas ||
      match.concentrationPercent !== row.concentrationPercent ||
      match.minimumQuantityTonnes !== row.minimumQuantityTonnes
    ) {
      problems.push(`partie ${row.part} article ${row.item} : versions FR/EN différentes`);
      continue;
    }
    merged.push({ ...row, nameEN: row.name, nameFR: match.name });
  }
  if (french.length !== english.length) problems.push(`${english.length} lignes EN, ${french.length} lignes FR`);
  if (problems.length) throw new Error(`ANNEXE_1_INCOHERENTE: ${problems.slice(0, 5).join(' ; ')}`);
  return merged;
}
