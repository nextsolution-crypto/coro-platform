/**
 * Lecture d'un export de feuilles de temps (Zoho Projects ou équivalent) en CSV.
 * Colonnes reconnues en français ou en anglais ; séparateur « , » ou « ; » détecté.
 */

export type BaselineRow = {
  line: number;
  workDate: Date;
  hours: number;
  taskTitle: string;
  taskList: string | null;
  personName: string | null;
  note: string | null;
};

export type ParsedBaseline = {
  rows: BaselineRow[];
  columns: Record<string, string | null>;
  errors: string[];
};

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const COLUMN_ALIASES: Record<string, string[]> = {
  date: [
    'date',
    'log date',
    'date du journal',
    'date de saisie',
    'jour',
    'work date',
  ],
  hours: [
    'hours',
    'log hours',
    'total hours',
    'heures',
    'nombre d heures',
    'duree',
    'duration',
    'time spent',
    'temps',
  ],
  task: [
    'task',
    'task name',
    'task bug name',
    'tache',
    'nom de la tache',
    'log title',
    'titre',
    'item',
    'issue',
  ],
  taskList: [
    'task list',
    'tasklist',
    'liste de taches',
    'liste des taches',
    'milestone',
    'jalon',
  ],
  person: [
    'user',
    'owner',
    'log owner',
    'utilisateur',
    'employe',
    'employee',
    'personne',
    'proprietaire',
  ],
  note: [
    'notes',
    'note',
    'description',
    'comments',
    'commentaire',
    'commentaires',
  ],
};

/** Découpe un CSV en lignes de cellules (guillemets, retours de ligne dans les cellules). */
export function splitCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] ?? '';
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0)
      ? ';'
      : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ''));
}

/** « 2:30 », « 02:30:00 », « 2,5 », « 2.5 », « 2h30 », « 2 h » → heures décimales. */
export function parseHours(raw: string): number | null {
  const value = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (!value) return null;
  let match = /^(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?$/.exec(value);
  if (match)
    return (
      Number(match[1]) + Number(match[2]) / 60 + Number(match[3] ?? 0) / 3600
    );
  match = /^(\d{1,3})h(\d{1,2})?(?:m(?:in)?)?$/.exec(value);
  if (match) return Number(match[1]) + Number(match[2] ?? 0) / 60;
  match = /^(\d{1,3})(?:[.,](\d+))?(?:h|hrs?|heures?)?$/.exec(value);
  if (match) return Number(`${match[1]}.${match[2] ?? '0'}`);
  return null;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  janv: 1,
  janvier: 1,
  january: 1,
  feb: 2,
  fev: 2,
  fevr: 2,
  fevrier: 2,
  february: 2,
  mar: 3,
  mars: 3,
  march: 3,
  apr: 4,
  avr: 4,
  avril: 4,
  april: 4,
  may: 5,
  mai: 5,
  jun: 6,
  juin: 6,
  june: 6,
  jul: 7,
  juil: 7,
  juillet: 7,
  july: 7,
  aug: 8,
  aou: 8,
  aout: 8,
  august: 8,
  sep: 9,
  sept: 9,
  septembre: 9,
  september: 9,
  oct: 10,
  octobre: 10,
  october: 10,
  nov: 11,
  novembre: 11,
  november: 11,
  dec: 12,
  decembre: 12,
  december: 12,
};

const civil = (year: number, month: number, day: number): Date | null => {
  if (
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  )
    return null;
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  return date.getUTCMonth() === month - 1 ? date : null;
};

/** AAAA-MM-JJ, JJ/MM/AAAA (jour d'abord, usage québécois), « Dec 08, 2026 », « 8 déc. 2026 ». */
export function parseWorkDate(raw: string): Date | null {
  const value = raw.trim();
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(value);
  if (match) return civil(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(value);
  if (match) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    // Jour d'abord, sauf si c'est impossible (ex. 12/31/2026).
    return second > 12
      ? civil(Number(match[3]), first, second)
      : civil(Number(match[3]), second, first);
  }
  const words = normalize(value).split(' ');
  const monthIndex = words.findIndex((word) => MONTHS[word] !== undefined);
  if (monthIndex >= 0) {
    const numbers = words.filter((word) => /^\d+$/.test(word)).map(Number);
    const year = numbers.find((n) => n >= 2000);
    const day = numbers.find((n) => n >= 1 && n <= 31);
    if (year && day) return civil(year, MONTHS[words[monthIndex]], day);
  }
  return null;
}

export function parseBaselineCsv(text: string): ParsedBaseline {
  const table = splitCsv(text);
  const errors: string[] = [];
  if (table.length < 2)
    return {
      rows: [],
      columns: {},
      errors: ['Le fichier ne contient aucune ligne de données.'],
    };
  const header = table[0].map(normalize);
  const columns: Record<string, string | null> = {};
  const index: Record<string, number> = {};
  for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
    let found = header.findIndex((name) => aliases.includes(name));
    if (found < 0)
      found = header.findIndex((name) =>
        aliases.some((alias) => name.startsWith(alias)),
      );
    index[key] = found;
    columns[key] = found >= 0 ? table[0][found].trim() : null;
  }
  for (const required of ['date', 'hours', 'task'] as const) {
    if (index[required] < 0) {
      errors.push(
        `Colonne introuvable : ${required === 'date' ? 'date' : required === 'hours' ? 'heures' : 'tâche'}. En-têtes lus : ${table[0].join(' | ')}`,
      );
    }
  }
  if (errors.length) return { rows: [], columns, errors };

  const cell = (cells: string[], key: string) =>
    index[key] >= 0 ? (cells[index[key]] ?? '').trim() : '';
  const rows: BaselineRow[] = [];
  table.slice(1).forEach((cells, offset) => {
    const line = offset + 2;
    const workDate = parseWorkDate(cell(cells, 'date'));
    const hours = parseHours(cell(cells, 'hours'));
    const taskTitle = cell(cells, 'task');
    if (!workDate)
      errors.push(
        `Ligne ${line} : date illisible (« ${cell(cells, 'date')} »).`,
      );
    if (hours === null || hours <= 0 || hours > 24)
      errors.push(
        `Ligne ${line} : heures illisibles ou hors limites (« ${cell(cells, 'hours')} »).`,
      );
    if (!taskTitle) errors.push(`Ligne ${line} : tâche vide.`);
    if (!workDate || hours === null || hours <= 0 || hours > 24 || !taskTitle)
      return;
    rows.push({
      line,
      workDate,
      hours: Math.round(hours * 100) / 100,
      taskTitle: taskTitle.slice(0, 300),
      taskList: cell(cells, 'taskList').slice(0, 300) || null,
      personName: cell(cells, 'person').slice(0, 200) || null,
      note: cell(cells, 'note').slice(0, 1000) || null,
    });
  });
  return { rows, columns, errors };
}

export { normalize as normalizeLabel };
