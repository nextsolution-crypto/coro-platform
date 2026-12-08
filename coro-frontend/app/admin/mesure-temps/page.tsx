'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';

/**
 * Mesure du pilote : heures du projet CORO comparées à la méthode habituelle
 * (export Zoho), par étape, avec gel du rapport et PDF à remettre au client.
 */

interface ProjectOption {
  id: string;
  name: string;
  documentType: string;
  year: number;
  client: { name: string } | null;
  building: { name: string } | null;
}
interface ComparisonRow {
  id: string;
  label: string;
  baselineLabel: string;
  status: 'OPEN' | 'FROZEN';
  createdAt: string;
  frozenAt: string | null;
}
interface CategoryLine {
  category: string;
  coro: number;
  baseline: number;
  deltaHours: number;
  deltaPct: number | null;
}
interface Report {
  label: string;
  baselineLabel: string;
  period: { from: string | null; to: string | null };
  coro: {
    totalHours: number;
    entries: number;
    people: number;
    integrity: {
      sameDayPct: number;
      nextDayPct: number;
      laterPct: number;
      edits: number;
      deletions: number;
      journalSince: string | null;
    };
    activeHours: number;
    activeDays: number;
  };
  baseline: { totalHours: number; entries: number; people: number; unclassifiedHours: number; importedAt: string | null };
  comparison: { categories: CategoryLine[]; gainHours: number; gainPct: number | null };
}
interface ComparisonDetail extends ComparisonRow {
  sha256: string | null;
  project: { id: string; name: string; client: { name: string } | null } | null;
  report: Report;
}
interface PreviewGroup {
  key: string;
  taskList: string | null;
  taskTitle: string;
  hours: number;
  lines: number;
  suggestedCategory: string;
}
interface BaselinePreview {
  columns: Record<string, string | null>;
  errors: string[];
  rows: number;
  totalHours: number;
  people: string[];
  categories: string[];
  groups: PreviewGroup[];
}

const C = {
  text: '#2C3E50',
  muted: '#6C757D',
  faint: '#ADB5BD',
  border: '#DEE2E6',
  red: '#C0392B',
  redBg: '#FDEDEC',
  redBorder: '#F1948A',
  green: '#1E8449',
  greenBg: '#EAFAF1',
  greenBorder: '#A9DFBF',
  amber: '#B9770E',
  amberBg: '#FEF9E7',
  amberBorder: '#FAD7A0',
};
const UNCLASSIFIED = 'NON CLASSÉ';

const h = (value: number) => `${value.toLocaleString('fr-CA', { maximumFractionDigits: 2 })} h`;
const pct = (value: number | null) =>
  value === null ? '—' : `${value.toLocaleString('fr-CA', { maximumFractionDigits: 1 })} %`;

type ApiErrorBody = { message?: string | string[]; errors?: string[] };
const apiError = (error: unknown, fallback: string) => {
  const data = (error as { response?: { data?: ApiErrorBody } })?.response?.data;
  const message = Array.isArray(data?.message) ? data?.message.join(' ') : data?.message;
  return [message || fallback, ...(data?.errors ?? []).slice(0, 5)].join(' — ');
};

export default function TimeMeasurementPage() {
  const router = useRouter();
  const { user, isAuthenticated, isInitialized, initAuth } = useAuthStore();
  const [organizations, setOrganizations] = useState<Array<{ id: string; name: string }>>([]);
  const [organizationId, setOrganizationId] = useState('');
  const [comparisons, setComparisons] = useState<ComparisonRow[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selected, setSelected] = useState<ComparisonDetail | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [newLabel, setNewLabel] = useState('');
  const [newProject, setNewProject] = useState('');
  const [newBaseline, setNewBaseline] = useState('Méthode habituelle (Zoho)');

  const [csv, setCsv] = useState('');
  const [csvName, setCsvName] = useState('');
  const [preview, setPreview] = useState<BaselinePreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [freezeLabel, setFreezeLabel] = useState('');

  const isSuper = user?.role === 'SUPER_ADMIN';
  const scope = useMemo(
    () => (isSuper && organizationId ? { organizationId } : {}),
    [isSuper, organizationId],
  );

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (!isInitialized) return;
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }
    if (!['ADMIN', 'SUPER_ADMIN'].includes(user?.role ?? '')) {
      router.push('/dashboard');
      return;
    }
    if (user?.role === 'SUPER_ADMIN') {
      api
        .get('/organizations')
        .then((res) =>
          setOrganizations(
            [...(res.data || [])].sort((a: { name: string }, b: { name: string }) =>
              a.name.localeCompare(b.name, 'fr'),
            ),
          ),
        )
        .catch(() => undefined);
    }
  }, [isInitialized, isAuthenticated, user, router]);

  useEffect(() => {
    if (!isInitialized || !isAuthenticated) return;
    if (isSuper && !organizationId) return;
    Promise.all([
      api.get('/time-comparisons', { params: scope }),
      api.get('/time-comparisons/projects', { params: scope }),
    ])
      .then(([list, options]) => {
        setComparisons(list.data || []);
        setProjects(options.data || []);
      })
      .catch((err: unknown) => setError(apiError(err, 'Chargement impossible.')));
  }, [isInitialized, isAuthenticated, isSuper, organizationId, scope]);

  const reloadList = async () => {
    const list = await api.get('/time-comparisons', { params: scope });
    setComparisons(list.data || []);
  };

  const open = async (id: string) => {
    setError('');
    setNotice('');
    setPreview(null);
    setCsv('');
    setCsvName('');
    setFreezeLabel('');
    try {
      const res = await api.get(`/time-comparisons/${id}`, { params: scope });
      setSelected(res.data);
    } catch (err) {
      setError(apiError(err, 'Ouverture impossible.'));
    }
  };

  const create = async () => {
    setError('');
    try {
      const res = await api.post(
        '/time-comparisons',
        { label: newLabel.trim(), coroProjectId: newProject, baselineLabel: newBaseline.trim() },
        { params: scope },
      );
      setNewLabel('');
      setNewProject('');
      await reloadList();
      await open(res.data.id);
    } catch (err) {
      setError(apiError(err, 'Création impossible.'));
    }
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setPreview(null);
    setCsvName(file.name);
    setCsv(await file.text());
  };

  const analyse = async () => {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.post(`/time-comparisons/${selected.id}/baseline/preview`, { csv }, { params: scope });
      setPreview(res.data);
      setMapping(Object.fromEntries(res.data.groups.map((g: PreviewGroup) => [g.key, g.suggestedCategory])));
    } catch (err) {
      setError(apiError(err, 'Lecture du fichier impossible.'));
    } finally {
      setBusy(false);
    }
  };

  const importCsv = async () => {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.post(
        `/time-comparisons/${selected.id}/baseline/import`,
        { csv, mapping },
        { params: scope },
      );
      setNotice(`${res.data.imported} ligne(s) importée(s), ${h(res.data.totalHours)}.`);
      setPreview(null);
      await open(selected.id);
    } catch (err) {
      setError(apiError(err, 'Import impossible.'));
    } finally {
      setBusy(false);
    }
  };

  const freeze = async () => {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      await api.post(`/time-comparisons/${selected.id}/freeze`, { confirmLabel: freezeLabel.trim() }, { params: scope });
      await reloadList();
      await open(selected.id);
      setNotice('Rapport figé et scellé.');
    } catch (err) {
      setError(apiError(err, 'Gel impossible.'));
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = async () => {
    if (!selected) return;
    try {
      const res = await api.get(`/time-comparisons/${selected.id}/report.pdf`, {
        params: scope,
        responseType: 'blob',
      });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `mesure-gain-de-temps-${selected.label.normalize('NFD').replace(/[^A-Za-z0-9 _-]/g, '')}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setError(apiError(err, 'Téléchargement impossible.'));
    }
  };

  const field = { border: '1px solid #CED4DA', color: C.text, backgroundColor: '#FFFFFF' };
  const card = { backgroundColor: '#FFFFFF', border: `1px solid ${C.border}` };
  const report = selected?.report;
  const frozen = selected?.status === 'FROZEN';
  const unclassifiedInPreview = preview
    ? preview.groups.filter((g) => mapping[g.key] === UNCLASSIFIED).reduce((sum, g) => sum + g.hours, 0)
    : 0;

  return (
    <AppLayout>
      <div className="mb-5">
        <h2 className="text-2xl font-semibold" style={{ color: C.text }}>
          Mesure du pilote — gain de temps
        </h2>
        <p className="text-sm mt-1" style={{ color: C.muted }}>
          Compare les heures saisies sur un projet CORO aux heures de la méthode habituelle (export
          Zoho), étape par étape. Une fois figé, le rapport est scellé et se télécharge en PDF ; il ne
          contient aucune donnée du client et reste disponible après la purge du projet.
        </p>
      </div>

      {error && (
        <div className="mb-4 px-4 py-3 rounded text-sm" role="alert"
          style={{ backgroundColor: C.redBg, color: C.red, border: `1px solid ${C.redBorder}` }}>
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 px-4 py-3 rounded text-sm"
          style={{ backgroundColor: C.greenBg, color: C.green, border: `1px solid ${C.greenBorder}` }}>
          {notice}
        </div>
      )}

      {isSuper && (
        <label className="block text-sm mb-4" style={{ color: C.muted }}>
          Organisation
          <select value={organizationId} onChange={(e) => { setOrganizationId(e.target.value); setSelected(null); }}
            className="mt-1 block w-full md:w-1/2 rounded px-3 py-2 text-sm" style={field}>
            <option value="">— Choisir —</option>
            {organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="rounded-md p-5" style={card}>
          <h3 className="text-base font-semibold mb-3" style={{ color: C.text }}>Mesures</h3>
          {comparisons.length === 0 && (
            <p className="text-sm mb-3" style={{ color: C.faint }}>Aucune mesure pour l’instant.</p>
          )}
          <ul className="mb-4">
            {comparisons.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => open(c.id)}
                  className="w-full text-left rounded px-3 py-2 mb-1 text-sm"
                  style={{ border: `1px solid ${selected?.id === c.id ? C.text : C.border}`, color: C.text }}>
                  <span className="font-medium">{c.label}</span>
                  <span className="block text-xs" style={{ color: c.status === 'FROZEN' ? C.green : C.amber }}>
                    {c.status === 'FROZEN' ? `Figée le ${c.frozenAt?.slice(0, 10)}` : 'En cours'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <h4 className="text-sm font-semibold mb-2" style={{ color: C.text }}>Nouvelle mesure</h4>
          <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} maxLength={120}
            placeholder="Nom (ex. Mandat type A — PMU)" className="w-full rounded px-3 py-2 text-sm mb-2" style={field} />
          <select value={newProject} onChange={(e) => setNewProject(e.target.value)}
            className="w-full rounded px-3 py-2 text-sm mb-2" style={field} aria-label="Projet CORO">
            <option value="">— Projet CORO du pilote —</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}{p.client ? ` — ${p.client.name}` : ''} — {p.documentType} {p.year}
              </option>
            ))}
          </select>
          <input value={newBaseline} onChange={(e) => setNewBaseline(e.target.value)} maxLength={120}
            className="w-full rounded px-3 py-2 text-sm mb-2" style={field} aria-label="Nom de la méthode témoin" />
          <button type="button" onClick={create} disabled={!newLabel.trim() || !newProject}
            className="px-4 py-2 rounded text-sm font-medium"
            style={{ backgroundColor: newLabel.trim() && newProject ? C.text : '#E9ECEF', color: newLabel.trim() && newProject ? '#FFFFFF' : C.faint }}>
            Créer la mesure
          </button>
        </section>

        <div className="lg:col-span-2">
          {!selected && (
            <section className="rounded-md p-5" style={card}>
              <p className="text-sm" style={{ color: C.muted }}>
                Choisissez ou créez une mesure. Le conseiller CORO saisit ses heures dans la liste de
                tâches du projet ; à la fin, importez ici l’export CSV de Zoho du conseiller témoin.
              </p>
            </section>
          )}

          {selected && report && (
            <>
              <section className="rounded-md p-5 mb-5" style={card}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold" style={{ color: C.text }}>{selected.label}</h3>
                    <p className="text-xs" style={{ color: C.muted }}>
                      {selected.project
                        ? `Projet CORO : ${selected.project.name}`
                        : 'Projet CORO purgé — le rapport figé reste disponible'}
                      {report.period.from ? ` · ${report.period.from} → ${report.period.to}` : ''}
                    </p>
                  </div>
                  <button type="button" onClick={downloadPdf} className="px-4 py-2 rounded text-sm font-medium"
                    style={{ backgroundColor: C.text, color: '#FFFFFF' }}>
                    {frozen ? 'Télécharger le rapport (PDF)' : 'Aperçu PDF (provisoire)'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-3 mt-4">
                  {[
                    ['Avec CORO', h(report.coro.totalHours), C.text],
                    [report.baselineLabel, h(report.baseline.totalHours), C.text],
                    ['Temps gagné', h(report.comparison.gainHours), C.green],
                    ['Gain', pct(report.comparison.gainPct), (report.comparison.gainPct ?? 0) >= 30 ? C.green : C.amber],
                  ].map(([label, value, color]) => (
                    <div key={label} className="rounded-md px-4 py-3" style={{ border: `1px solid ${C.border}`, minWidth: 140 }}>
                      <div className="text-2xl font-semibold" style={{ color }}>{value}</div>
                      <div className="text-xs" style={{ color: C.muted }}>{label}</div>
                    </div>
                  ))}
                </div>

                <table className="w-full text-sm mt-5" style={{ color: C.text }}>
                  <thead>
                    <tr style={{ color: C.muted, borderBottom: `1px solid ${C.border}` }}>
                      {['Étape', 'CORO', report.baselineLabel, 'Écart', 'Gain'].map((t) => (
                        <th key={t} className="text-left font-medium py-2 pr-3">{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.comparison.categories.map((c) => (
                      <tr key={c.category} style={{ borderBottom: `1px solid ${C.border}` }}>
                        <td className="py-2 pr-3">{c.category}</td>
                        <td className="py-2 pr-3">{h(c.coro)}</td>
                        <td className="py-2 pr-3">{h(c.baseline)}</td>
                        <td className="py-2 pr-3">{h(c.deltaHours)}</td>
                        <td className="py-2 pr-3">{pct(c.deltaPct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="mt-4 text-sm grid gap-1" style={{ color: C.muted }}>
                  <p>
                    Heures CORO : {report.coro.entries} saisie(s) par {report.coro.people} personne(s) —
                    saisies le jour même {pct(report.coro.integrity.sameDayPct)}, le lendemain{' '}
                    {pct(report.coro.integrity.nextDayPct)}, plus tard {pct(report.coro.integrity.laterPct)} ;{' '}
                    {report.coro.integrity.edits} modification(s), {report.coro.integrity.deletions} suppression(s) journalisée(s).
                  </p>
                  <p>
                    Temps actif mesuré dans CORO : {h(report.coro.activeHours)} sur {report.coro.activeDays} jour(s)
                    (travail dans l’application seulement : visite, appels et courriels n’y sont pas).
                  </p>
                  <p>
                    Heures témoins : {report.baseline.entries} ligne(s), {report.baseline.people} personne(s)
                    {report.baseline.importedAt ? `, importées le ${report.baseline.importedAt.slice(0, 10)}` : ' — pas encore importées'}.
                  </p>
                  {frozen && <p className="text-xs break-all">Empreinte SHA-256 : {selected.sha256}</p>}
                </div>
              </section>

              {!frozen && (
                <section className="rounded-md p-5 mb-5" style={card}>
                  <h3 className="text-base font-semibold mb-1" style={{ color: C.text }}>
                    Importer les heures témoins (export CSV de Zoho)
                  </h3>
                  <p className="text-xs mb-3" style={{ color: C.muted }}>
                    Dans Zoho Projects : Feuilles de temps → filtrer le projet et la personne → Exporter en
                    CSV. Colonnes lues : date, heures, tâche (et si présentes : liste de tâches, utilisateur,
                    notes). Un nouvel import remplace le précédent.
                  </p>
                  <input type="file" accept=".csv,text/csv" onChange={(e) => readFile(e.target.files?.[0])}
                    className="text-sm mb-3 block" aria-label="Fichier CSV Zoho" />
                  {csvName && (
                    <button type="button" onClick={analyse} disabled={busy}
                      className="px-4 py-2 rounded text-sm font-medium" style={{ backgroundColor: C.text, color: '#FFFFFF' }}>
                      {busy ? 'Lecture…' : `Lire « ${csvName} »`}
                    </button>
                  )}

                  {preview && (
                    <div className="mt-4">
                      {preview.errors.length > 0 && (
                        <div className="mb-3 px-3 py-2 rounded text-sm"
                          style={{ backgroundColor: C.redBg, color: C.red, border: `1px solid ${C.redBorder}` }}>
                          <p className="font-semibold">Lignes à corriger dans le fichier avant l’import :</p>
                          <ul className="list-disc ml-5">{preview.errors.slice(0, 10).map((e) => <li key={e}>{e}</li>)}</ul>
                        </div>
                      )}
                      <p className="text-sm mb-2" style={{ color: C.text }}>
                        {preview.rows} ligne(s), {h(preview.totalHours)}
                        {preview.people.length ? ` — ${preview.people.join(', ')}` : ''}. Vérifiez l’étape de chaque tâche :
                      </p>
                      <table className="w-full text-sm" style={{ color: C.text }}>
                        <thead>
                          <tr style={{ color: C.muted, borderBottom: `1px solid ${C.border}` }}>
                            <th className="text-left font-medium py-2 pr-3">Tâche Zoho</th>
                            <th className="text-left font-medium py-2 pr-3">Heures</th>
                            <th className="text-left font-medium py-2">Étape CORO</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.groups.map((g) => (
                            <tr key={g.key} style={{ borderBottom: `1px solid ${C.border}` }}>
                              <td className="py-2 pr-3">
                                {g.taskTitle}
                                {g.taskList && <span className="block text-xs" style={{ color: C.muted }}>{g.taskList}</span>}
                              </td>
                              <td className="py-2 pr-3 whitespace-nowrap">{h(g.hours)}</td>
                              <td className="py-2">
                                <select value={mapping[g.key] ?? UNCLASSIFIED}
                                  onChange={(e) => setMapping((m) => ({ ...m, [g.key]: e.target.value }))}
                                  className="rounded px-2 py-1 text-sm"
                                  style={{ ...field, borderColor: mapping[g.key] === UNCLASSIFIED ? C.amber : '#CED4DA' }}>
                                  {preview.categories.map((c) => <option key={c} value={c}>{c}</option>)}
                                </select>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {unclassifiedInPreview > 0 && (
                        <p className="text-sm mt-2" style={{ color: C.amber }}>
                          {h(unclassifiedInPreview)} restent « non classées » : elles comptent dans le total, mais
                          pas dans la comparaison par étape.
                        </p>
                      )}
                      <button type="button" onClick={importCsv} disabled={busy || preview.errors.length > 0}
                        className="mt-3 px-4 py-2 rounded text-sm font-medium"
                        style={{
                          backgroundColor: preview.errors.length ? '#E9ECEF' : C.green,
                          color: preview.errors.length ? C.faint : '#FFFFFF',
                        }}>
                        Importer ces heures
                      </button>
                    </div>
                  )}
                </section>
              )}

              {!frozen && (
                <section className="rounded-md p-5" style={{ backgroundColor: '#FFFFFF', border: `2px solid ${C.amberBorder}` }}>
                  <h3 className="text-base font-semibold mb-1" style={{ color: C.text }}>Figer le rapport</h3>
                  <p className="text-sm mb-3" style={{ color: C.muted }}>
                    À faire à la fin du pilote, avant toute purge du projet. Le rapport figé est scellé
                    (SHA-256) et ne change plus. Tapez le nom de la mesure :{' '}
                    <strong style={{ color: C.text }}>{selected.label}</strong>
                  </p>
                  <input value={freezeLabel} onChange={(e) => setFreezeLabel(e.target.value)}
                    className="w-full rounded px-3 py-2 text-sm mb-3" style={field} aria-label="Nom de la mesure" />
                  <button type="button" onClick={freeze}
                    disabled={busy || freezeLabel.trim() !== selected.label.trim() || !report.coro.entries || !report.baseline.entries}
                    className="px-4 py-2 rounded text-sm font-medium"
                    style={{
                      backgroundColor: freezeLabel.trim() === selected.label.trim() && report.coro.entries && report.baseline.entries ? C.text : '#E9ECEF',
                      color: freezeLabel.trim() === selected.label.trim() && report.coro.entries && report.baseline.entries ? '#FFFFFF' : C.faint,
                    }}>
                    Figer et sceller le rapport
                  </button>
                  {(!report.coro.entries || !report.baseline.entries) && (
                    <p className="text-xs mt-2" style={{ color: C.faint }}>
                      Il faut des heures des deux côtés pour figer le rapport.
                    </p>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
