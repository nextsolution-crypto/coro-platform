// Liste des présents imprimable (mode dégradé Sentinelle, 8 déc. 2026) :
// une copie papier au poste de sécurité ou dans la trousse du responsable
// d'évacuation, utilisable même si tout le réseau tombe.

const TYPE_LABELS: Record<string, string> = {
  EMPLOYE: 'Employé',
  VISITEUR: 'Visiteur',
  CONTRACTEUR: 'Entrepreneur',
};

const escapeHtml = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

type PresentRecord = {
  firstName?: string | null;
  lastName?: string | null;
  type?: string | null;
  floor?: string | null;
  company?: string | null;
  checkedInAt?: string | null;
  identityUnverified?: boolean | null;
  recordedOffline?: boolean | null;
};

const floorKey = (r: PresentRecord) => String(r.floor ?? '').trim();

export function buildPresentListHtml(records: PresentRecord[], title: string, printedAt: Date = new Date()): string {
  const sorted = [...records].sort(
    (a, b) =>
      floorKey(a).localeCompare(floorKey(b), 'fr-CA', { numeric: true }) ||
      String(a.lastName ?? '').localeCompare(String(b.lastName ?? ''), 'fr-CA'),
  );
  const stamp = printedAt.toLocaleString('fr-CA', { dateStyle: 'long', timeStyle: 'short' });
  const rows = sorted
    .map((r) => {
      const notes = [
        r.identityUnverified ? 'Pointage non vérifié' : '',
        r.recordedOffline && !r.identityUnverified ? 'Pointé hors ligne' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const arrival = r.checkedInAt
        ? new Date(r.checkedInAt).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })
        : '';
      return `<tr><td class="box"></td><td>${escapeHtml(r.lastName)}, ${escapeHtml(r.firstName)}</td><td>${escapeHtml(
        TYPE_LABELS[r.type ?? ''] ?? r.type,
      )}</td><td>${escapeHtml(r.floor)}</td><td>${escapeHtml(r.company)}</td><td>${arrival}</td><td>${escapeHtml(notes)}</td></tr>`;
    })
    .join('');
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
body{font-family:Arial,Helvetica,sans-serif;color:#2C3E50;margin:24px;font-size:12px}
h1{font-size:18px;margin:0 0 4px}p{margin:0 0 12px;color:#6C757D}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #ADB5BD;padding:6px 8px;text-align:left}
th{background:#F1F3F5}td.box{width:22px}tr{page-break-inside:avoid}
.legend{margin-top:12px;font-size:11px;color:#6C757D}
</style></head><body>
<h1>${escapeHtml(title)}</h1>
<p>Liste des présents au registre — imprimée le ${escapeHtml(stamp)} — ${sorted.length} personne(s).<br><span lang="en">Present occupants at printing time — ${sorted.length} person(s).</span></p>
<table><thead><tr><th>✓</th><th>Nom / Name</th><th>Type</th><th>Étage / Floor</th><th>Entreprise / Company</th><th>Arrivée / In</th><th>Mention / Note</th></tr></thead><tbody>${rows}</tbody></table>
<p class="legend">Registre de pointage, pas un décompte physique : les personnes arrivées après l’impression ou qui n’ont pas pointé n’y figurent pas. Cochez chaque personne retrouvée au point de rassemblement.<br><span lang="en">Check-in register, not a physical count. Tick each person found at the assembly point.</span></p>
</body></html>`;
}

export function printPresentList(records: PresentRecord[], title: string) {
  const win = window.open('', '_blank', 'noopener=no,width=900,height=700');
  if (!win) return false;
  win.document.open();
  win.document.write(buildPresentListHtml(records, title));
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 300);
  return true;
}
