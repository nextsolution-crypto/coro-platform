import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';

export type AttestationPdfInput = {
  id: string;
  organizationName: string;
  scope: 'PROJECT' | 'CLIENT';
  clientName: string;
  clientId: string;
  projectId: string | null;
  projectName: string | null;
  requestedByName: string;
  reason: string;
  status: string;
  tableCounts: Record<string, number>;
  totalRows: number;
  protectedTables: string[];
  storageReferences: number;
  storageDeleted: number;
  storageAbsent: number;
  backupsExpireBy: Date;
  createdAt: Date;
  sealedAt: Date | null;
  sha256: string | null;
};

const dateFr = (value: Date) =>
  new Intl.DateTimeFormat('fr-CA', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'America/Toronto',
  }).format(value);

/** Les polices standard PDF n'acceptent que le jeu WinAnsi. */
const safe = (value: string) =>
  value
    .replace(/[‘’]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?');

/** Attestation de suppression bilingue (FR puis EN), une page par langue au besoin. */
export async function renderClientPurgeAttestationPdf(
  input: AttestationPdfInput,
) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(
    `Attestation de suppression - ${safe(input.projectName ?? input.clientName)}`,
  );
  pdf.setProducer('CORO');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const margin = 56;
  let page = pdf.addPage([612, 792]);
  let y = 792 - margin;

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
    color = rgb(0.17, 0.24, 0.31),
  ) => {
    const words = safe(text).split(/\s+/);
    let line = '';
    const lines: string[] = [];
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > 612 - margin * 2 && line) {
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
  const gap = (height = 8) => {
    y -= height;
  };

  const sealed = input.status === 'SEALED';
  const tables = Object.entries(input.tableCounts).sort(([a], [b]) =>
    a.localeCompare(b),
  );

  write('CORO', bold, 18, rgb(0.75, 0.22, 0.17));
  gap(4);
  write(
    'Attestation de suppression de données / Data deletion certificate',
    bold,
    14,
  );
  gap(10);
  write(`Organisation / Organization : ${input.organizationName}`);
  if (input.scope === 'PROJECT') {
    write(
      `Projet supprimé / Deleted project : ${input.projectName ?? ''} (${input.projectId ?? ''})`,
    );
    write(
      `Fiche client (conservée) / Client record (kept) : ${input.clientName}`,
    );
  } else {
    write(
      `Fiche client supprimée / Deleted client record : ${input.clientName} (${input.clientId})`,
    );
  }

  write(`Demandée par / Requested by : ${input.requestedByName}`);
  write(`Motif / Reason : ${input.reason}`);
  write(`Date de la suppression / Deletion date : ${dateFr(input.createdAt)}`);
  write(
    `Statut / Status : ${sealed ? `scellée le ${dateFr(input.sealedAt!)} / sealed` : 'suppression du stockage en cours / storage deletion pending'}`,
  );
  write(`Référence / Reference : ${input.id}`);
  gap(10);

  write('Ce qui a été supprimé / What was deleted', bold, 12);
  write(
    `${input.scope === 'PROJECT' ? 'Le projet' : 'La fiche client'} et toutes les données qui en dépendent ont été supprimé(e)s définitivement de la base de production, en une seule transaction : ${input.totalRows} enregistrement(s) dans ${tables.length} table(s). Les fichiers stockés qui y étaient rattachés ont été supprimés : ${input.storageDeleted} supprimé(s), ${input.storageAbsent} déjà absent(s), sur ${input.storageReferences} référence(s).`,
  );
  write(
    `${input.scope === 'PROJECT' ? 'The project' : 'The client record'} and all dependent data were permanently deleted from the production database in a single transaction: ${input.totalRows} record(s) across ${tables.length} table(s). Linked stored files were deleted: ${input.storageDeleted} deleted, ${input.storageAbsent} already absent, out of ${input.storageReferences} reference(s).`,
  );
  gap(6);
  for (const [table, count] of tables)
    write(`- ${table} : ${count}`, regular, 9);
  if (input.protectedTables.length) {
    gap(4);
    write(
      `Journaux de preuve purgés sous contrôle / Evidence logs purged under control : ${input.protectedTables.join(', ')}`,
      regular,
      9,
    );
  }
  gap(10);

  write('Copies de sauvegarde / Backups', bold, 12);
  write(
    `Les sauvegardes automatiques de la base contiennent encore ces données jusqu'à leur rotation. Elles auront toutes expiré au plus tard le ${dateFr(input.backupsExpireBy)} ; aucune restauration de ces données n'est faite entre-temps, sauf obligation légale.`,
  );
  write(
    `Automatic database backups still hold this data until they rotate out. All of them will have expired by ${dateFr(input.backupsExpireBy)}; this data is not restored in the meantime unless legally required.`,
  );
  gap(10);

  write('Ce qui est conservé / What is kept', bold, 12);
  write(
    "Cette attestation et une entrée au journal d'administration (nom du projet ou de la fiche client, comptes par table, opérateur, date). Aucun contenu documentaire n'est conservé.",
  );
  write(
    'This certificate and one administrative log entry (project or client record name, per-table counts, operator, date). No document content is kept.',
  );
  gap(10);
  if (input.sha256) {
    write('Empreinte / Fingerprint (SHA-256)', bold, 10);
    write(input.sha256, regular, 9);
  }
  return Buffer.from(await pdf.save());
}
