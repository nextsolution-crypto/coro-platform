'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';

/**
 * Fin de pilote — purge d'un projet ou d'une fiche client, avec attestation.
 * Réservé au super-administrateur. Parcours : choisir → aperçu (répétition
 * annulée) → motif + nom exact + case de compréhension → dernière confirmation.
 */

type Scope = 'PROJECT' | 'CLIENT';

interface Organization {
  id: string;
  name: string;
}
interface ProjectRow {
  id: string;
  name: string;
  documentType: string;
  year: number;
  status: string;
  organization: { id: string; name: string };
  client: { id: string; name: string } | null;
  building: { id: string; name: string; city?: string | null } | null;
}
interface ClientRow {
  id: string;
  name: string;
}
interface Preview {
  scope: Scope;
  clientName: string;
  projectName: string | null;
  tableCounts: Record<string, number>;
  totalRows: number;
  storageReferences: number;
  protectedTables: string[];
  blockers: string[];
  ready: boolean;
}
interface Attestation {
  id: string;
  scope: Scope;
  organizationId: string;
  organization?: { name: string };
  clientName: string;
  projectName: string | null;
  requestedByName: string;
  reason: string;
  status: 'STORAGE_PENDING' | 'SEALED';
  totalRows: number;
  storageReferences: number;
  storageDeleted: number;
  storageAbsent: number;
  storageFailures: Array<{ key: string; error: string }> | null;
  backupsExpireBy: string;
  createdAt: string;
  sha256: string | null;
}

const C = {
  text: '#2C3E50',
  muted: '#6C757D',
  faint: '#ADB5BD',
  border: '#DEE2E6',
  card: '#FFFFFF',
  red: '#C0392B',
  redHover: '#A93226',
  redBg: '#FDEDEC',
  redBorder: '#F1948A',
  green: '#1E8449',
  greenBg: '#EAFAF1',
  greenBorder: '#A9DFBF',
  amber: '#B9770E',
  amberBg: '#FEF9E7',
  amberBorder: '#FAD7A0',
};

const MIN_REASON = 10;

const fmtDateTime = (value: string) =>
  new Date(value).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' });

type ApiErrorBody = { message?: string | string[]; blockers?: string[] };

const apiError = (error: unknown, fallback: string) => {
  const data = (error as { response?: { data?: ApiErrorBody } })?.response?.data;
  const message = Array.isArray(data?.message) ? data?.message.join(' ') : data?.message;
  const blockers = Array.isArray(data?.blockers) ? data.blockers : [];
  return [message || fallback, ...blockers].join(' — ');
};

export default function PurgeAdminPage() {
  const router = useRouter();
  const { user, isAuthenticated, isInitialized, initAuth } = useAuthStore();

  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [history, setHistory] = useState<Attestation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [organizationId, setOrganizationId] = useState('');
  const [scope, setScope] = useState<Scope>('PROJECT');
  const [targetId, setTargetId] = useState('');
  const [search, setSearch] = useState('');

  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [showTables, setShowTables] = useState(false);

  const [reason, setReason] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [finalStep, setFinalStep] = useState(false);
  const [purging, setPurging] = useState(false);
  const [result, setResult] = useState<Attestation | null>(null);

  const fetchAll = () =>
    Promise.all([
      api.get('/organizations'),
      api.get('/organizations/admin/all-projects'),
      api.get('/admin/v1/client-purges'),
    ]).then(([orgs, allProjects, purges]) => ({
      organizations: [...((orgs.data || []) as Organization[])].sort((a, b) =>
        a.name.localeCompare(b.name, 'fr'),
      ),
      projects: (allProjects.data || []) as ProjectRow[],
      history: (purges.data || []) as Attestation[],
    }));

  const applyAll = (data: Awaited<ReturnType<typeof fetchAll>>) => {
    setOrganizations(data.organizations);
    setProjects(data.projects);
    setHistory(data.history);
  };

  const loadAll = async () => {
    try {
      applyAll(await fetchAll());
    } catch (err) {
      setError(apiError(err, 'Impossible de charger les données.'));
    }
  };

  const refreshHistory = async () => {
    try {
      const purges = await api.get('/admin/v1/client-purges');
      setHistory(purges.data || []);
    } catch {
      /* l'historique se rechargera à la prochaine visite */
    }
  };

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (!isInitialized) return;
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }
    if (user?.role !== 'SUPER_ADMIN') {
      router.push('/dashboard');
      return;
    }
    fetchAll()
      .then(applyAll)
      .catch((err: unknown) => setError(apiError(err, 'Impossible de charger les données.')))
      .finally(() => setLoading(false));
  }, [isInitialized, isAuthenticated, user, router]);

  // Fiches client de l'organisation choisie (portée « fiche client »).
  useEffect(() => {
    if (!organizationId || scope !== 'CLIENT') return;
    api
      .get(`/admin/v1/organizations/${organizationId}/clients`, {
        params: { page: 1, pageSize: 100 },
      })
      .then((res) => {
        const rows: ClientRow[] = res.data?.items || [];
        setClients([...rows].sort((a, b) => a.name.localeCompare(b.name, 'fr')));
      })
      .catch((err) => setError(apiError(err, 'Impossible de charger les fiches client.')));
  }, [organizationId, scope]);

  // Toute modification du choix annule l'aperçu et la confirmation.
  const resetDecision = () => {
    setPreview(null);
    setReason('');
    setConfirmName('');
    setUnderstood(false);
    setFinalStep(false);
    setShowTables(false);
  };
  const chooseOrganization = (value: string) => {
    setOrganizationId(value);
    setTargetId('');
    setClients([]);
    resetDecision();
  };
  const chooseScope = (value: Scope) => {
    setScope(value);
    setTargetId('');
    setClients([]);
    resetDecision();
  };
  const chooseTarget = (value: string) => {
    setTargetId(value);
    resetDecision();
  };

  const orgProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects
      .filter((p) => p.organization.id === organizationId)
      .filter(
        (p) =>
          !q ||
          [p.name, p.client?.name, p.building?.name, p.building?.city, p.documentType, String(p.year)]
            .some((v) => (v || '').toLowerCase().includes(q)),
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [projects, organizationId, search]);

  const selectedProject = projects.find((p) => p.id === targetId) || null;
  const selectedClient = clients.find((c) => c.id === targetId) || null;
  const expectedName = scope === 'PROJECT' ? selectedProject?.name || '' : selectedClient?.name || '';
  const nameMatches = confirmName.trim() !== '' && confirmName.trim() === expectedName.trim();
  const canPurge =
    !!preview?.ready && reason.trim().length >= MIN_REASON && nameMatches && understood && !purging;

  const basePath = () =>
    scope === 'PROJECT'
      ? `/admin/v1/organizations/${organizationId}/projects/${targetId}/purge`
      : `/admin/v1/organizations/${organizationId}/clients/${targetId}/purge`;

  const runPreview = async () => {
    setError('');
    setResult(null);
    setPreviewing(true);
    try {
      const res = await api.get(`${basePath()}/preview`);
      setPreview(res.data);
    } catch (err) {
      setError(apiError(err, 'L’aperçu a échoué.'));
    } finally {
      setPreviewing(false);
    }
  };

  const runPurge = async () => {
    if (!canPurge) return;
    setError('');
    setPurging(true);
    try {
      const res = await api.post(basePath(), { confirmName: confirmName.trim(), reason: reason.trim() });
      setResult(res.data);
      setPreview(null);
      setTargetId('');
      setFinalStep(false);
      setProjects((rows) => rows.filter((p) => p.id !== res.data?.projectId));
      await refreshHistory();
      if (scope === 'CLIENT') await loadAll();
    } catch (err) {
      setError(apiError(err, 'La purge a échoué. Rien n’a été supprimé.'));
      setFinalStep(false);
    } finally {
      setPurging(false);
    }
  };

  const downloadPdf = async (attestation: Attestation) => {
    try {
      const res = await api.get(`/admin/v1/client-purges/${attestation.id}/attestation.pdf`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `attestation-suppression-${attestation.id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setError(apiError(err, 'Téléchargement de l’attestation impossible.'));
    }
  };

  const resumeStorage = async (attestation: Attestation) => {
    try {
      await api.post(`/admin/v1/client-purges/${attestation.id}/resume-storage`);
      await refreshHistory();
    } catch (err) {
      setError(apiError(err, 'La reprise du stockage a échoué.'));
    }
  };

  const fieldStyle = {
    border: '1px solid #CED4DA',
    color: C.text,
    backgroundColor: '#FFFFFF',
  };
  const cardStyle = { backgroundColor: C.card, border: `1px solid ${C.border}` };

  if (loading) {
    return (
      <AppLayout>
        <div className="text-center py-12">
          <p className="text-sm animate-pulse" style={{ color: C.faint }}>
            Chargement...
          </p>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="mb-5">
        <h2 className="text-2xl font-semibold" style={{ color: C.text }}>
          Fin de pilote — purge de données
        </h2>
        <p className="text-sm mt-1" style={{ color: C.muted }}>
          Supprime définitivement un projet, ou une fiche client entière, avec tout ce qui en dépend
          (documents, versions, fichiers stockés, tâches, commentaires, comptes du portail pour une
          fiche client). Une attestation scellée et téléchargeable en PDF est produite.
        </p>
      </div>

      {error && (
        <div
          className="mb-4 px-4 py-3 rounded text-sm"
          style={{ backgroundColor: C.redBg, color: C.red, border: `1px solid ${C.redBorder}` }}
          role="alert"
        >
          {error}
        </div>
      )}

      {result && (
        <div
          className="mb-5 rounded-md p-4"
          style={{ backgroundColor: C.greenBg, border: `1px solid ${C.greenBorder}` }}
        >
          <p className="font-semibold" style={{ color: C.green }}>
            Purge terminée : {result.projectName || result.clientName}
          </p>
          <p className="text-sm mt-1" style={{ color: C.text }}>
            {result.totalRows} enregistrement(s) supprimé(s) ; fichiers : {result.storageDeleted}{' '}
            supprimé(s), {result.storageAbsent} déjà absent(s) sur {result.storageReferences}.
            {result.status === 'SEALED'
              ? ' Attestation scellée.'
              : ' Certains fichiers restent à supprimer : utilisez « Reprendre » dans l’historique.'}
          </p>
          <button
            type="button"
            onClick={() => downloadPdf(result)}
            className="mt-3 px-4 py-2 rounded text-sm font-medium"
            style={{ backgroundColor: C.text, color: '#FFFFFF' }}
          >
            Télécharger l’attestation (PDF)
          </button>
        </div>
      )}

      {/* 1. Choix de la cible */}
      <section className="rounded-md p-5 mb-5" style={cardStyle}>
        <h3 className="text-base font-semibold mb-3" style={{ color: C.text }}>
          1. Que voulez-vous purger ?
        </h3>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block text-sm" style={{ color: C.muted }}>
            Organisation
            <select
              value={organizationId}
              onChange={(e) => chooseOrganization(e.target.value)}
              className="mt-1 block w-full rounded px-3 py-2 text-sm"
              style={fieldStyle}
            >
              <option value="">— Choisir —</option>
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="text-sm" style={{ color: C.muted }}>
            <legend>Portée</legend>
            <div className="mt-2 flex gap-5" style={{ color: C.text }}>
              {(
                [
                  ['PROJECT', 'Un projet (mandat)'],
                  ['CLIENT', 'Toute une fiche client'],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="scope"
                    checked={scope === value}
                    onChange={() => chooseScope(value)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        {organizationId && scope === 'PROJECT' && (
          <div className="mt-4">
            <input
              type="search"
              placeholder="Filtrer par nom, client, bâtiment, ville, type, année…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded px-3 py-2 text-sm mb-2"
              style={fieldStyle}
            />
            <select
              value={targetId}
              onChange={(e) => chooseTarget(e.target.value)}
              size={Math.min(8, Math.max(3, orgProjects.length))}
              className="block w-full rounded px-2 py-1 text-sm"
              style={fieldStyle}
              aria-label="Projet à purger"
            >
              {orgProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.client?.name || 'sans client'}
                  {p.building ? ` — ${p.building.name}` : ''} — {p.documentType} {p.year}
                </option>
              ))}
            </select>
            {!orgProjects.length && (
              <p className="text-sm mt-2" style={{ color: C.faint }}>
                Aucun projet actif dans cette organisation.
              </p>
            )}
          </div>
        )}

        {organizationId && scope === 'CLIENT' && (
          <label className="block text-sm mt-4" style={{ color: C.muted }}>
            Fiche client
            <select
              value={targetId}
              onChange={(e) => chooseTarget(e.target.value)}
              className="mt-1 block w-full rounded px-3 py-2 text-sm"
              style={fieldStyle}
            >
              <option value="">— Choisir —</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={runPreview}
            disabled={!targetId || previewing}
            className="px-4 py-2 rounded text-sm font-medium"
            style={{
              backgroundColor: targetId && !previewing ? C.text : '#E9ECEF',
              color: targetId && !previewing ? '#FFFFFF' : C.faint,
              cursor: targetId && !previewing ? 'pointer' : 'not-allowed',
            }}
          >
            {previewing ? 'Analyse en cours…' : 'Analyser (aperçu sans suppression)'}
          </button>
          <span className="text-xs" style={{ color: C.faint }}>
            L’aperçu rejoue toute la suppression puis l’annule : rien n’est modifié.
          </span>
        </div>
      </section>

      {/* 2. Aperçu */}
      {preview && (
        <section className="rounded-md p-5 mb-5" style={cardStyle}>
          <h3 className="text-base font-semibold mb-3" style={{ color: C.text }}>
            2. Ce qui sera supprimé
          </h3>
          <p className="text-sm" style={{ color: C.text }}>
            <strong>{preview.scope === 'PROJECT' ? preview.projectName : preview.clientName}</strong>
            {preview.scope === 'PROJECT' && (
              <span style={{ color: C.muted }}> (fiche client conservée : {preview.clientName})</span>
            )}
          </p>
          <div className="flex flex-wrap gap-3 mt-3">
            {[
              ['Enregistrements', preview.totalRows],
              ['Tables', Object.keys(preview.tableCounts).length],
              ['Fichiers stockés', preview.storageReferences],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-md px-4 py-2" style={{ border: `1px solid ${C.border}` }}>
                <div className="text-xl font-semibold" style={{ color: C.text }}>
                  {value}
                </div>
                <div className="text-xs" style={{ color: C.muted }}>
                  {label}
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowTables((v) => !v)}
            className="mt-3 text-sm underline"
            style={{ color: C.muted }}
          >
            {showTables ? 'Masquer le détail par table' : 'Voir le détail par table'}
          </button>
          {showTables && (
            <ul className="mt-2 text-sm grid gap-x-6 md:grid-cols-3" style={{ color: C.text }}>
              {Object.entries(preview.tableCounts)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([table, count]) => (
                  <li key={table}>
                    {table} : {count}
                  </li>
                ))}
            </ul>
          )}
          {preview.protectedTables.length > 0 && (
            <p
              className="mt-3 text-sm rounded px-3 py-2"
              style={{ backgroundColor: C.amberBg, color: C.amber, border: `1px solid ${C.amberBorder}` }}
            >
              Journaux de preuve concernés (purgés sous contrôle, mentionnés dans l’attestation) :{' '}
              {preview.protectedTables.join(', ')}
            </p>
          )}
          {preview.blockers.length > 0 ? (
            <div
              className="mt-3 text-sm rounded px-3 py-2"
              style={{ backgroundColor: C.redBg, color: C.red, border: `1px solid ${C.redBorder}` }}
            >
              <p className="font-semibold">Purge impossible — rien ne sera supprimé :</p>
              <ul className="list-disc ml-5 mt-1">
                {preview.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="mt-3 text-sm" style={{ color: C.green }}>
              ✓ La répétition complète a réussi : la purge passera.
            </p>
          )}
        </section>
      )}

      {/* 3. Confirmation */}
      {preview?.ready && (
        <section
          className="rounded-md p-5 mb-5"
          style={{ backgroundColor: C.card, border: `2px solid ${C.redBorder}` }}
        >
          <h3 className="text-base font-semibold mb-1" style={{ color: C.red }}>
            3. Confirmer la suppression définitive
          </h3>
          <p className="text-sm mb-4" style={{ color: C.muted }}>
            Irréversible. Les sauvegardes automatiques contiennent encore ces données jusqu’à leur
            rotation ; l’attestation indique la date à laquelle elles auront toutes expiré.
          </p>
          <label className="block text-sm mb-3" style={{ color: C.muted }}>
            Motif (obligatoire, {MIN_REASON} caractères minimum, inscrit dans l’attestation)
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              className="mt-1 block w-full rounded px-3 py-2 text-sm"
              style={fieldStyle}
              placeholder="Ex. : fin du pilote GardaWorld, données réelles à retirer selon l’entente"
            />
          </label>
          <label className="block text-sm mb-3" style={{ color: C.muted }}>
            Tapez exactement : <strong style={{ color: C.text }}>{expectedName}</strong>
            <input
              type="text"
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              onPaste={(e) => e.preventDefault()}
              autoComplete="off"
              className="mt-1 block w-full rounded px-3 py-2 text-sm"
              style={{
                ...fieldStyle,
                borderColor: confirmName ? (nameMatches ? C.green : C.red) : '#CED4DA',
              }}
            />
          </label>
          <label className="flex items-start gap-2 text-sm mb-4 cursor-pointer" style={{ color: C.text }}>
            <input
              type="checkbox"
              checked={understood}
              onChange={(e) => setUnderstood(e.target.checked)}
              className="mt-1"
            />
            Je comprends que ces données seront supprimées définitivement de CORO et qu’aucune
            restauration ne sera possible depuis l’application.
          </label>

          {!finalStep ? (
            <button
              type="button"
              onClick={() => setFinalStep(true)}
              disabled={!canPurge}
              className="px-4 py-2 rounded text-sm font-medium"
              style={{
                backgroundColor: canPurge ? C.red : '#E9ECEF',
                color: canPurge ? '#FFFFFF' : C.faint,
                cursor: canPurge ? 'pointer' : 'not-allowed',
              }}
            >
              Purger définitivement…
            </button>
          ) : (
            <div
              className="rounded px-4 py-3"
              style={{ backgroundColor: C.redBg, border: `1px solid ${C.redBorder}` }}
            >
              <p className="text-sm font-semibold" style={{ color: C.red }}>
                Dernière confirmation : supprimer « {expectedName} » et ses {preview.totalRows}{' '}
                enregistrement(s) ?
              </p>
              <div className="mt-3 flex gap-3">
                <button
                  type="button"
                  onClick={runPurge}
                  disabled={!canPurge}
                  className="px-4 py-2 rounded text-sm font-medium"
                  style={{ backgroundColor: C.red, color: '#FFFFFF' }}
                >
                  {purging ? 'Purge en cours…' : 'Oui, purger maintenant'}
                </button>
                <button
                  type="button"
                  onClick={() => setFinalStep(false)}
                  disabled={purging}
                  className="px-4 py-2 rounded text-sm font-medium"
                  style={{ border: `1px solid ${C.border}`, color: C.text, backgroundColor: '#FFFFFF' }}
                >
                  Annuler
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Historique */}
      <section className="rounded-md p-5" style={cardStyle}>
        <h3 className="text-base font-semibold mb-3" style={{ color: C.text }}>
          Historique des purges
        </h3>
        {history.length === 0 ? (
          <p className="text-sm" style={{ color: C.faint }}>
            Aucune purge pour l’instant.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" style={{ color: C.text }}>
              <thead>
                <tr style={{ color: C.muted, borderBottom: `1px solid ${C.border}` }}>
                  {['Date', 'Organisation', 'Cible', 'Motif', 'Par', 'Lignes', 'Fichiers', 'Statut', ''].map(
                    (h) => (
                      <th key={h} className="text-left font-medium py-2 pr-3">
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {history.map((a) => (
                  <tr key={a.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                    <td className="py-2 pr-3 whitespace-nowrap">{fmtDateTime(a.createdAt)}</td>
                    <td className="py-2 pr-3">{a.organization?.name || '—'}</td>
                    <td className="py-2 pr-3">
                      {a.scope === 'PROJECT' ? (
                        <>
                          Projet « {a.projectName} »
                          <div className="text-xs" style={{ color: C.muted }}>
                            {a.clientName}
                          </div>
                        </>
                      ) : (
                        <>Fiche client « {a.clientName} »</>
                      )}
                    </td>
                    <td className="py-2 pr-3" style={{ maxWidth: 240 }}>
                      {a.reason}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">{a.requestedByName}</td>
                    <td className="py-2 pr-3">{a.totalRows}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {a.storageDeleted + a.storageAbsent}/{a.storageReferences}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {a.status === 'SEALED' ? (
                        <span style={{ color: C.green }}>Scellée</span>
                      ) : (
                        <span style={{ color: C.amber }}>Stockage à reprendre</span>
                      )}
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => downloadPdf(a)}
                        className="text-sm underline mr-3"
                        style={{ color: C.text }}
                      >
                        PDF
                      </button>
                      {a.status !== 'SEALED' && (
                        <button
                          type="button"
                          onClick={() => resumeStorage(a)}
                          className="text-sm underline"
                          style={{ color: C.amber }}
                        >
                          Reprendre
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppLayout>
  );
}
