import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';
import type { TimeReport } from './time-comparison.service';

const safe = (value: string) =>
  value
    .replace(/[‘’]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/→/g, '->')
    .replace(/[^\x20-\x7E -ÿ]/g, '?');

const hours = (value: number) =>
  `${value.toLocaleString('fr-CA', { maximumFractionDigits: 2 })} h`;
const percent = (value: number | null) =>
  value === null
    ? '-'
    : `${value.toLocaleString('fr-CA', { maximumFractionDigits: 1 })} %`;

/** Rapport de mesure du gain de temps, prêt à remettre au client (FR, titres bilingues). */
export async function renderTimeComparisonPdf(input: {
  report: TimeReport;
  organizationName: string;
  frozenAt: Date | null;
  sha256: string | null;
}) {
  const { report } = input;
  const pdf = await PDFDocument.create();
  pdf.setTitle(safe(`Mesure du gain de temps - ${report.label}`));
  pdf.setProducer('CORO');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const margin = 50;
  const width = 612 - margin * 2;
  let page = pdf.addPage([612, 792]);
  let y = 792 - margin;
  const ink = rgb(0.17, 0.24, 0.31);
  const muted = rgb(0.42, 0.46, 0.49);

  const ensure = (height: number) => {
    if (y - height < margin) {
      page = pdf.addPage([612, 792]);
      y = 792 - margin;
    }
  };
  const write = (
    text: string,
    font: PDFFont = regular,
    size = 10,
    color = ink,
  ) => {
    const words = safe(text).split(/\s+/);
    let line = '';
    const lines: string[] = [];
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > width && line) {
        lines.push(line);
        line = word;
      } else line = candidate;
    }
    if (line) lines.push(line);
    for (const item of lines) {
      ensure(size + 4);
      page.drawText(item, { x: margin, y, size, font, color });
      y -= size + 4;
    }
  };
  const row = (
    cells: string[],
    widths: number[],
    font: PDFFont = regular,
    size = 9,
  ) => {
    ensure(size + 6);
    let x = margin;
    cells.forEach((cell, index) => {
      let text = safe(cell);
      while (
        text.length > 1 &&
        font.widthOfTextAtSize(text, size) > widths[index] - 6
      )
        text = `${text.slice(0, -2)}…`;
      page.drawText(safe(text), { x, y, size, font, color: ink });
      x += widths[index];
    });
    y -= size + 6;
  };
  const gap = (height = 8) => {
    y -= height;
  };

  write('CORO', bold, 18, rgb(0.75, 0.22, 0.17));
  gap(2);
  write('Mesure du gain de temps / Time savings measurement', bold, 15);
  write(`${report.label} - ${input.organizationName}`, regular, 11, muted);
  gap(8);

  const gain = report.comparison.gainPct;
  write(
    gain === null
      ? 'Résultat : comparaison incomplète.'
      : `Résultat : ${hours(report.coro.totalHours)} avec CORO contre ${hours(report.baseline.totalHours)} avec la ${report.baselineLabel.toLowerCase()}, soit ${hours(report.comparison.gainHours)} de moins (${percent(gain)} de gain).`,
    bold,
    12,
  );
  write(
    `Result: ${hours(report.coro.totalHours)} with CORO vs ${hours(report.baseline.totalHours)} with the usual method (${percent(gain)} time saved).`,
    regular,
    10,
    muted,
  );
  write(
    `Période : ${report.period.from ?? '-'} au ${report.period.to ?? '-'}.`,
    regular,
    10,
    muted,
  );
  gap(10);

  write('Comparaison par étape / By stage', bold, 12);
  const widths = [190, 90, 110, 70, 52];
  row(['Étape', 'CORO', report.baselineLabel, 'Écart', 'Gain'], widths, bold);
  for (const item of report.comparison.categories) {
    row(
      [
        item.category,
        hours(item.coro),
        hours(item.baseline),
        hours(item.deltaHours),
        percent(item.deltaPct),
      ],
      widths,
    );
  }
  row(
    [
      'TOTAL',
      hours(report.coro.totalHours),
      hours(report.baseline.totalHours),
      hours(report.comparison.gainHours),
      percent(gain),
    ],
    widths,
    bold,
  );
  gap(10);

  write('Fiabilité des heures CORO / Reliability of CORO hours', bold, 12);
  const integrity = report.coro.integrity;
  write(
    `${report.coro.entries} saisie(s) par ${report.coro.people} personne(s). Heures saisies le jour même : ${percent(integrity.sameDayPct)} ; le lendemain : ${percent(integrity.nextDayPct)} ; plus tard : ${percent(integrity.laterPct)}.`,
  );
  write(
    `Chaque saisie, modification ou suppression est consignée dans un journal à écriture unique${integrity.journalSince ? ` (actif depuis le ${integrity.journalSince.slice(0, 10)})` : ''} : ${integrity.edits} modification(s) et ${integrity.deletions} suppression(s) d'heures après coup.`,
  );
  write(
    `Temps actif mesuré automatiquement dans CORO sur ce projet : ${hours(report.coro.activeHours)} sur ${report.coro.activeDays} jour(s). Ce temps compte les minutes où le conseiller travaillait réellement dans CORO ; il n'inclut pas le travail hors de l'application (visite, appels, courriels).`,
  );
  gap(10);

  write(`Heures témoins / Baseline hours (${report.baselineLabel})`, bold, 12);
  write(
    `${report.baseline.entries} ligne(s) importée(s) de l'export de feuilles de temps${report.baseline.importedAt ? ` le ${report.baseline.importedAt.slice(0, 10)}` : ''}, ${report.baseline.people} personne(s). Chaque tâche a été classée dans l'étape CORO correspondante${report.baseline.unclassifiedHours ? ` ; ${hours(report.baseline.unclassifiedHours)} n'ont pu être classées` : ''}.`,
  );
  gap(10);

  write('Méthode et limites / Method and limits', bold, 12);
  for (const line of [
    'Un même type de mandat a été confié à deux conseillers : l’un avec CORO, l’autre avec la méthode habituelle. Les heures sont celles que chacun a saisies au fil du mandat, tâche par tâche, dans les mêmes étapes.',
    'Le résultat porte sur un mandat de chaque côté : il donne un ordre de grandeur, pas une moyenne. L’expérience des conseillers et la complexité du bâtiment influencent les heures.',
    'Les heures témoins proviennent de l’outil de feuilles de temps habituel et n’ont pas de journal de modification dans CORO.',
    'Ce rapport ne contient aucune donnée du client ni du bâtiment.',
  ])
    write(`- ${line}`, regular, 9);
  gap(10);

  write('Détail des tâches CORO / CORO tasks', bold, 11);
  for (const task of report.coro.byTask)
    row([task.category, task.taskTitle, hours(task.hours)], [150, 300, 62]);
  gap(6);
  write(`Détail des tâches témoins / Baseline tasks`, bold, 11);
  for (const task of report.baseline.byTask)
    row([task.category, task.taskTitle, hours(task.hours)], [150, 300, 62]);
  gap(10);

  write(
    input.frozenAt
      ? `Rapport figé le ${input.frozenAt.toISOString().slice(0, 10)}. Empreinte SHA-256 : ${input.sha256}`
      : 'Rapport provisoire (non figé) : les chiffres peuvent encore changer.',
    regular,
    8,
    muted,
  );
  return Buffer.from(await pdf.save());
}
