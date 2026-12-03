'use client';
/* eslint-disable @next/next/no-img-element -- authenticated blob previews are not optimizable by next/image */
import { sessionMarker } from '@/lib/session';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';

type Screen = {
  id: string;
  label: string;
  url: string | null;
  plan: { id: string; version: number; name: string; publishedAt: string | null } | null;
  lastSeenAt: string | null;
};
type Floor = { id: string; name: string; screens: Screen[] };
type Building = { id: string; name: string; city: string | null; floors: Floor[] };
type Client = { id: string; name: string; organizationId: string; organizationName: string; buildings: Building[] };
type PdfSource = { id: string; name: string; version: number; createdAt: string };
type Activation = { code: string; expiresAt: string; url: string | null };
type Tab = 'requests' | 'wizard' | 'screens' | 'billing';
type RequestMessage = { id: string; authorType: string; authorName: string; body: string; createdAt: string };
type ServiceRequest = {
  id: string;
  reference: string;
  type: string;
  status: 'RECEIVED' | 'PLANNED' | 'IN_PROGRESS' | 'DONE' | 'REFUSED' | 'CANCELLED';
  organizationId: string;
  clientId: string;
  clientName: string;
  buildingId: string;
  buildingName: string;
  locationId: string | null;
  locationLabel: string | null;
  floorId: string | null;
  floorName: string | null;
  floorLabel: string | null;
  desiredPlace: string | null;
  description: string;
  plannedFor: string | null;
  refusalReason: string | null;
  requestedByName: string;
  hasPhoto: boolean;
  createdAt: string;
  completedAt: string | null;
  billable: boolean;
  billingAmountCents: number | null;
  billingNote: string | null;
  billedAt: string | null;
  messages: RequestMessage[];
};
const REQUEST_TYPES: Record<string, string> = {
  NEW_SCREEN: 'Nouvel écran',
  PLAN_CHANGE: 'Modification du plan',
  MOVE_SCREEN: 'Déplacement d’un écran',
  REMOVE_SCREEN: 'Retrait d’un écran',
  SCREEN_DOWN: 'Écran en panne',
  OTHER: 'Autre demande',
};
const REQUEST_STATUS: Record<ServiceRequest['status'], { label: string; color: string; bg: string }> = {
  RECEIVED: { label: 'Reçue', color: '#2471A3', bg: '#EAF2F8' },
  PLANNED: { label: 'Planifiée', color: '#8A6D1A', bg: '#FFF6DB' },
  IN_PROGRESS: { label: 'En cours', color: '#8A6D1A', bg: '#FFF6DB' },
  DONE: { label: 'Terminée', color: '#1E7B4F', bg: '#E6F6EE' },
  REFUSED: { label: 'Refusée', color: '#C0392B', bg: '#FDECEA' },
  CANCELLED: { label: 'Annulée', color: '#6C757D', bg: '#F1F3F5' },
};
const money = (cents: number | null) => (cents == null ? '—' : `${(cents / 100).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`);

const card: React.CSSProperties = { background: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 20 };
const input: React.CSSProperties = { width: '100%', border: '1px solid #CED4DA', borderRadius: 4, padding: '8px 10px', fontSize: 14, color: '#2C3E50', background: '#FFFFFF' };
const label: React.CSSProperties = { display: 'grid', gap: 4, fontSize: 13, color: '#6C757D' };
const ghost: React.CSSProperties = { background: '#FFFFFF', color: '#2C3E50', border: '1px solid #CED4DA', borderRadius: 4, padding: '6px 12px', cursor: 'pointer', fontSize: 13 };
const primary: React.CSSProperties = { background: '#C0392B', color: '#FFFFFF', border: 0, borderRadius: 4, padding: '9px 16px', fontWeight: 600, cursor: 'pointer' };
const stepTitle: React.CSSProperties = { margin: 0, fontSize: 16, color: '#2C3E50' };
const errorText = (cause: unknown, fallback: string) => {
  const data = (cause as { response?: { data?: { message?: string | string[] } } })?.response?.data;
  return (Array.isArray(data?.message) ? data?.message[0] : data?.message) || (cause instanceof Error ? cause.message : '') || fallback;
};
const lastSeen = (iso: string | null) => {
  if (!iso) return { text: 'Jamais connecté', color: '#ADB5BD' };
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes <= 2) return { text: 'En ligne', color: '#1E7B4F' };
  if (minutes < 60) return { text: `Vu il y a ${minutes} min`, color: '#8A6D1A' };
  const hours = Math.round(minutes / 60);
  return { text: hours < 48 ? `Hors ligne depuis ${hours} h` : `Hors ligne depuis ${Math.round(hours / 24)} j`, color: '#C0392B' };
};
function readAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.readAsDataURL(file);
  });
}

export default function DisplayTechnicianPage() {
  const router = useRouter();
  const { user, isAuthenticated, initAuth } = useAuthStore();
  const [tab, setTab] = useState<Tab>('requests');
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [planDate, setPlanDate] = useState('');
  const [refusal, setRefusal] = useState<{ id: string; reason: string } | null>(null);
  const [requestPhoto, setRequestPhoto] = useState<{ id: string; url: string } | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [showClosed, setShowClosed] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  // Étape 1
  const [clientId, setClientId] = useState('');
  const [buildingId, setBuildingId] = useState('');
  const [floorId, setFloorId] = useState('');
  const [newFloorName, setNewFloorName] = useState('');
  const [locationId, setLocationId] = useState('');
  const [newLocationLabel, setNewLocationLabel] = useState('');
  // Étape 2
  const [sources, setSources] = useState<PdfSource[]>([]);
  const [sourceId, setSourceId] = useState('');
  const [upload, setUpload] = useState<File | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [orientation, setOrientation] = useState('LANDSCAPE');
  const [language, setLanguage] = useState('FR');
  // Étape 3
  const [draft, setDraft] = useState<{ publicationId: string; buildingId: string; locationId: string } | null>(null);
  const [raster, setRaster] = useState<string | null>(null);
  const [marker, setMarker] = useState<{ x: number; y: number } | null>(null);
  const [heading, setHeading] = useState(0);
  // Résultat
  const [done, setDone] = useState<{ label: string | null; url: string | null; locationId: string } | null>(null);
  const [activation, setActivation] = useState<(Activation & { locationId: string }) | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => { initAuth(); }, [initAuth]);

  const load = useCallback(async () => {
    try {
      const [overview, list] = await Promise.all([
        api.get<Client[]>('/admin/v1/display-technician/overview'),
        api.get<ServiceRequest[]>('/admin/v1/display-technician/requests'),
      ]);
      setClients(overview.data);
      setRequests(list.data);
    } catch (cause) {
      setError(errorText(cause, 'Chargement impossible.'));
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      if (user?.role !== 'SUPER_ADMIN') { router.push('/dashboard'); return; }
      const timer = window.setTimeout(() => void load(), 0);
      return () => window.clearTimeout(timer);
    } else if (!sessionMarker()) router.push('/login');
  }, [isAuthenticated, user, router, load]);

  useEffect(() => () => { if (raster) URL.revokeObjectURL(raster); }, [raster]);

  const client = clients.find((c) => c.id === clientId);
  const building = client?.buildings.find((b) => b.id === buildingId);
  const floor = building?.floors.find((f) => f.id === floorId);

  useEffect(() => {
    if (!buildingId) { setSources([]); return; }
    let cancelled = false;
    api.get<PdfSource[]>(`/admin/v1/display-technician/buildings/${buildingId}/pdf-sources`)
      .then(({ data }) => { if (!cancelled) setSources(data); })
      .catch(() => { if (!cancelled) setSources([]); });
    return () => { cancelled = true; };
  }, [buildingId]);

  const resetWizard = () => {
    setDraft(null); setRaster(null); setMarker(null); setHeading(0); setDone(null); setActivation(null);
    setStatus(''); setError(''); setUpload(null); setSourceId(''); setPageNumber(1);
  };

  /** Pré-remplit l'assistant pour remplacer le plan d'un écran existant. */
  const replacePlan = (c: Client, b: Building, f: Floor, s: Screen) => {
    resetWizard();
    setClientId(c.id); setBuildingId(b.id); setFloorId(f.id); setLocationId(s.id);
    setNewFloorName(''); setNewLocationLabel('');
    setTab('wizard');
  };

  const step1Ready = Boolean(buildingId && (floorId || newFloorName.trim()) && (locationId || newLocationLabel.trim()));
  const step2Ready = Boolean(sourceId || upload);

  const convert = async () => {
    setError(''); setStatus(''); setBusy(true); setDone(null); setActivation(null);
    try {
      let projectFileId = sourceId;
      if (!projectFileId && upload) {
        if (upload.size > 25 * 1024 * 1024) throw new Error('PDF trop lourd (25 Mo maximum).');
        setStatus('Téléversement du PDF…');
        const { data } = await api.post<PdfSource>(`/admin/v1/display-technician/buildings/${buildingId}/pdf-upload`, {
          name: upload.name,
          fileBase64: await readAsBase64(upload),
        });
        projectFileId = data.id;
        setSources((list) => [data, ...list]);
        setSourceId(data.id);
        setUpload(null);
      }
      setStatus('Préparation de l’écran…');
      const { data: started } = await api.post<{ publicationId: string; jobId: string; buildingId: string; locationId: string; youAreHere: { x: number; y: number; orientationDegrees: number } }>(
        '/admin/v1/display-technician/start',
        {
          buildingId,
          floorId: floorId || null,
          newFloorName: floorId ? null : newFloorName,
          locationId: locationId || null,
          newLocationLabel: locationId ? null : newLocationLabel,
          projectFileId,
          pageNumber,
          orientation,
          language,
        },
      );
      const deadline = Date.now() + 120_000;
      for (;;) {
        const { data: job } = await api.get<{ status: string; failureDetail?: string; failureCode?: string }>(
          `/admin/v1/display-technician/buildings/${started.buildingId}/publications/${started.publicationId}/jobs/${started.jobId}`,
        );
        if (job.status === 'SUCCEEDED') break;
        if (job.status === 'FAILED' || job.status === 'CANCELLED')
          throw new Error(job.failureDetail || `Le PDF n’a pas pu être converti (${job.failureCode || job.status}).`);
        if (Date.now() > deadline) throw new Error('La conversion prend plus de temps que prévu. Réessayez dans un instant.');
        setStatus(job.status === 'PROCESSING' ? `Conversion de la page ${pageNumber}…` : 'Conversion en attente…');
        await new Promise((r) => window.setTimeout(r, 1000));
      }
      const { data: blob } = await api.get(`/admin/v1/display-technician/publications/${started.publicationId}/raster`, { responseType: 'blob' });
      setRaster(URL.createObjectURL(blob as Blob));
      setDraft({ publicationId: started.publicationId, buildingId: started.buildingId, locationId: started.locationId });
      const existing = locationId ? started.youAreHere : null;
      setMarker(existing && !(existing.x === 0.5 && existing.y === 0.5) ? { x: existing.x, y: existing.y } : null);
      setHeading(existing?.orientationDegrees ?? 0);
      setLocationId(started.locationId);
      setStatus('');
      void load();
    } catch (cause) {
      setError(errorText(cause, 'Conversion impossible.'));
      setStatus('');
    } finally {
      setBusy(false);
    }
  };

  const placeMarker = (event: React.MouseEvent<HTMLImageElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    setMarker({ x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) });
  };

  const publish = async () => {
    if (!draft || !marker) return;
    setError(''); setBusy(true); setStatus('Publication sur l’écran…');
    try {
      const { data } = await api.post<{ label: string | null; url: string | null; locationId: string }>(
        `/admin/v1/display-technician/publications/${draft.publicationId}/finalize`,
        { youAreHereX: marker.x, youAreHereY: marker.y, orientationDegrees: heading, serviceRequestId: requestId },
      );
      setDone(data);
      setRequestId(null);
      setDraft(null); setRaster(null); setStatus('');
      await load();
    } catch (cause) {
      setError(errorText(cause, 'Publication impossible.'));
      setStatus('');
    } finally {
      setBusy(false);
    }
  };

  const activate = async (targetLocationId: string) => {
    setError(''); setBusy(true);
    try {
      const { data } = await api.post<Activation>(`/admin/v1/display-technician/locations/${targetLocationId}/activation`, {});
      setActivation({ ...data, locationId: targetLocationId });
    } catch (cause) {
      setError(errorText(cause, 'Code d’activation impossible.'));
    } finally {
      setBusy(false);
    }
  };

  /** Ouvre l'assistant prérempli à partir d'une demande du client. */
  const handleWithWizard = (r: ServiceRequest) => {
    resetWizard();
    setClientId(r.clientId);
    setBuildingId(r.buildingId);
    setFloorId(r.floorId ?? '');
    setNewFloorName(r.floorId ? '' : r.floorLabel ?? '');
    setLocationId(r.type === 'NEW_SCREEN' ? '' : r.locationId ?? '');
    setNewLocationLabel(r.type === 'NEW_SCREEN' ? r.desiredPlace ?? '' : '');
    setRequestId(r.id);
    setTab('wizard');
  };

  const requestAction = async (fn: () => Promise<unknown>) => {
    setError(''); setBusy(true);
    try { await fn(); await load(); }
    catch (cause) { setError(errorText(cause, 'Action impossible.')); }
    finally { setBusy(false); }
  };
  const setRequestStatus = (id: string, status: string, extra: Record<string, unknown> = {}) =>
    requestAction(() => api.patch(`/admin/v1/display-technician/requests/${id}`, { status, ...extra }));

  const showRequestPhoto = async (id: string) => {
    try {
      const { data } = await api.get(`/admin/v1/display-technician/requests/${id}/photo`, { responseType: 'blob' });
      setRequestPhoto({ id, url: URL.createObjectURL(data as Blob) });
    } catch {
      setError('Photo indisponible.');
    }
  };

  const openRequests = requests.filter((r) => ['RECEIVED', 'PLANNED', 'IN_PROGRESS'].includes(r.status));
  const visibleRequests = showClosed ? requests : openRequests;
  const toBill = requests.filter((r) => r.billable && !r.billedAt);
  const billed = requests.filter((r) => r.billable && r.billedAt);

  const allScreens = useMemo(
    () => clients.reduce((n, c) => n + c.buildings.reduce((m, b) => m + b.floors.reduce((k, f) => k + f.screens.length, 0), 0), 0),
    [clients],
  );

  const activationBox = (locId: string) =>
    activation?.locationId === locId && (
      <div style={{ marginTop: 10, padding: 14, border: '1px solid #E9ECEF', borderRadius: 6, background: '#F8F9FA', display: 'grid', gap: 6 }}>
        <span style={{ fontSize: 13, color: '#6C757D' }}>Code d’activation (usage unique, valide 15 minutes)</span>
        <strong style={{ fontSize: 34, letterSpacing: '0.3em', color: '#2C3E50' }}>{activation.code}</strong>
        {activation.url && (
          <span style={{ fontSize: 14, color: '#2C3E50' }}>
            Sur l’écran, ouvrez <a href={activation.url} target="_blank" rel="noreferrer" style={{ color: '#C0392B' }}>{activation.url}</a>, saisissez le code, puis passez le navigateur en plein écran.
          </span>
        )}
      </div>
    );

  return (
    <AppLayout>
      <main style={{ padding: 24, maxWidth: 1150, margin: '0 auto', display: 'grid', gap: 16 }}>
        <header>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#C0392B', letterSpacing: '0.06em' }}>CORO DISPLAY</p>
          <h1 style={{ margin: '4px 0', fontSize: 24, color: '#2C3E50' }}>Technicien Display</h1>
          <p style={{ margin: 0, fontSize: 14, color: '#6C757D' }}>
            Mettez un plan à l’écran chez n’importe quel client en trois étapes. En tant que technicien CORO, vous approuvez
            et publiez vous-même ; chaque action est inscrite au journal d’audit.
          </p>
        </header>
        <nav style={{ display: 'flex', gap: 8 }}>
          {([['requests', `Demandes (${openRequests.length})`], ['wizard', 'Mettre un plan à l’écran'], ['screens', `Écrans (${allScreens})`], ['billing', `À facturer (${toBill.length})`]] as Array<[Tab, string]>).map(([key, text]) => (
            <button key={key} type="button" onClick={() => setTab(key)}
              style={{ ...ghost, padding: '7px 14px', background: tab === key ? '#2C3E50' : '#FFFFFF', color: tab === key ? '#FFFFFF' : '#2C3E50', borderColor: tab === key ? '#2C3E50' : '#CED4DA' }}>
              {text}
            </button>
          ))}
        </nav>
        {error && <p role="alert" style={{ margin: 0, color: '#C0392B', fontSize: 14 }}>{error}</p>}
        {status && <p role="status" style={{ margin: 0, color: '#2471A3', fontSize: 14 }}>{status}</p>}

        {tab === 'wizard' && (
          <>
            {requestId && (() => {
              const r = requests.find((x) => x.id === requestId);
              return r ? (
                <p style={{ margin: 0, fontSize: 14, color: '#2C3E50', background: '#EAF2F8', borderRadius: 6, padding: '10px 14px' }}>
                  Demande <strong>{r.reference}</strong> — {REQUEST_TYPES[r.type]} ({r.clientName}). Elle passera à « Terminée » à la publication.
                  {' '}<button type="button" style={{ ...ghost, marginLeft: 8 }} onClick={() => setRequestId(null)}>Détacher</button>
                </p>
              ) : null;
            })()}
            {done ? (
              <section style={{ ...card, display: 'grid', gap: 10 }}>
                <h2 style={{ ...stepTitle, color: '#1E7B4F' }}>Plan en ligne{done.label ? ` — ${done.label}` : ''}</h2>
                <p style={{ margin: 0, fontSize: 14, color: '#2C3E50' }}>
                  Les écrans déjà activés à cet emplacement l’affichent dans les 30 secondes. Pour un nouvel écran, générez le code d’activation.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button type="button" style={primary} disabled={busy} onClick={() => void activate(done.locationId)}>Générer le code d’activation</button>
                  {done.url && <a href={done.url} target="_blank" rel="noreferrer" style={{ ...ghost, textDecoration: 'none' }}>Ouvrir l’écran</a>}
                  <button type="button" style={ghost} onClick={() => { resetWizard(); setLocationId(''); setNewLocationLabel(''); }}>Mettre un autre plan à l’écran</button>
                </div>
                {activationBox(done.locationId)}
              </section>
            ) : (
              <>
                <section style={{ ...card, display: 'grid', gap: 12, opacity: draft ? 0.6 : 1 }}>
                  <h2 style={stepTitle}>1. Où se trouve l’écran ?</h2>
                  <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
                    <label style={label}>Client
                      <select style={input} value={clientId} disabled={Boolean(draft)} onChange={(e) => { setClientId(e.target.value); setBuildingId(''); setFloorId(''); setLocationId(''); }}>
                        <option value="">Choisir…</option>
                        {clients.map((c) => <option key={c.id} value={c.id}>{c.name} — {c.organizationName}</option>)}
                      </select>
                    </label>
                    <label style={label}>Bâtiment
                      <select style={input} value={buildingId} disabled={!client || Boolean(draft)} onChange={(e) => { setBuildingId(e.target.value); setFloorId(''); setLocationId(''); }}>
                        <option value="">Choisir…</option>
                        {client?.buildings.map((b) => <option key={b.id} value={b.id}>{b.name}{b.city ? ` (${b.city})` : ''}</option>)}
                      </select>
                    </label>
                    <label style={label}>Étage
                      <select style={input} value={floorId} disabled={!building || Boolean(draft)} onChange={(e) => { setFloorId(e.target.value); setLocationId(''); }}>
                        <option value="">Nouvel étage…</option>
                        {building?.floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </select>
                    </label>
                    {!floorId && building && (
                      <label style={label}>Nom du nouvel étage
                        <input style={input} value={newFloorName} disabled={Boolean(draft)} placeholder="Rez-de-chaussée, Étage 3…" onChange={(e) => setNewFloorName(e.target.value)} />
                      </label>
                    )}
                    <label style={label}>Écran
                      <select style={input} value={locationId} disabled={!building || Boolean(draft)} onChange={(e) => setLocationId(e.target.value)}>
                        <option value="">Nouvel écran…</option>
                        {floor?.screens.map((s) => <option key={s.id} value={s.id}>{s.label} (remplacer son plan)</option>)}
                      </select>
                    </label>
                    {!locationId && building && (
                      <label style={label}>Emplacement du nouvel écran
                        <input style={input} value={newLocationLabel} disabled={Boolean(draft)} placeholder="Hall, près des ascenseurs" onChange={(e) => setNewLocationLabel(e.target.value)} />
                      </label>
                    )}
                  </div>
                </section>

                <section style={{ ...card, display: 'grid', gap: 12, opacity: step1Ready && !draft ? 1 : 0.6 }}>
                  <h2 style={stepTitle}>2. Quel plan ?</h2>
                  {sources.length > 0 && (
                    <label style={label}>PDF déjà dans CORO pour ce bâtiment
                      <select style={input} value={sourceId} disabled={!step1Ready || Boolean(draft)} onChange={(e) => { setSourceId(e.target.value); setUpload(null); }}>
                        <option value="">Choisir…</option>
                        {sources.map((s) => <option key={s.id} value={s.id}>{s.name} (v{s.version}, {new Date(s.createdAt).toLocaleDateString('fr-CA')})</option>)}
                      </select>
                    </label>
                  )}
                  <label style={label}>{sources.length ? 'Ou téléverser un nouveau PDF' : 'Téléverser le PDF du plan'}
                    <input style={input} type="file" accept="application/pdf" disabled={!step1Ready || Boolean(draft)}
                      onChange={(e) => { setUpload(e.target.files?.[0] ?? null); if (e.target.files?.[0]) setSourceId(''); }} />
                  </label>
                  <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
                    <label style={label}>Page du PDF
                      <input style={input} type="number" min={1} max={100} value={pageNumber} disabled={Boolean(draft)} onChange={(e) => setPageNumber(Number(e.target.value) || 1)} />
                    </label>
                    <label style={label}>Orientation de l’écran
                      <select style={input} value={orientation} disabled={Boolean(draft)} onChange={(e) => setOrientation(e.target.value)}>
                        <option value="LANDSCAPE">Paysage</option>
                        <option value="PORTRAIT">Portrait</option>
                      </select>
                    </label>
                    <label style={label}>Langue du plan
                      <select style={input} value={language} disabled={Boolean(draft)} onChange={(e) => setLanguage(e.target.value)}>
                        <option value="FR">Français</option>
                        <option value="EN">Anglais</option>
                        <option value="BILINGUAL">Bilingue</option>
                      </select>
                    </label>
                  </div>
                  <div>
                    <button type="button" style={{ ...primary, opacity: busy || !step1Ready || !step2Ready || draft ? 0.6 : 1 }}
                      disabled={busy || !step1Ready || !step2Ready || Boolean(draft)} onClick={() => void convert()}>
                      Continuer
                    </button>
                  </div>
                </section>

                <section style={{ ...card, display: 'grid', gap: 12, opacity: draft ? 1 : 0.6 }}>
                  <h2 style={stepTitle}>3. Où est « Vous êtes ici » ?</h2>
                  {!draft || !raster ? (
                    <p style={{ margin: 0, fontSize: 14, color: '#6C757D' }}>Le plan apparaîtra ici après l’étape 2.</p>
                  ) : (
                    <>
                      <p style={{ margin: 0, fontSize: 14, color: '#2C3E50' }}>
                        Cliquez sur le plan à l’endroit exact de l’écran, puis tournez la flèche dans la direction où regarde la personne devant l’écran.
                      </p>
                      <div style={{ position: 'relative', border: '1px solid #E9ECEF', borderRadius: 4, overflow: 'hidden', cursor: 'crosshair', background: '#F8F9FA' }}>
                        <img ref={imageRef} src={raster} alt="Plan à placer" onClick={placeMarker} style={{ display: 'block', width: '100%', height: 'auto', userSelect: 'none' }} draggable={false} />
                        {marker && (
                          <span aria-hidden="true" style={{ position: 'absolute', left: `${marker.x * 100}%`, top: `${marker.y * 100}%`, width: 0, height: 0, transform: `rotate(${heading}deg)`, pointerEvents: 'none' }}>
                            <svg viewBox="-20 -42 40 62" width="40" height="62" style={{ position: 'absolute', left: -20, top: -42, width: 40, height: 62, minWidth: 40, minHeight: 62, maxWidth: 'none', overflow: 'visible', display: 'block' }}>
                              <path d="M 0 -38 L -9 -20 L 9 -20 Z" fill="#d71920" stroke="#FFFFFF" strokeWidth="3" />
                              <circle cx="0" cy="0" r="14" fill="#d71920" stroke="#FFFFFF" strokeWidth="4" />
                            </svg>
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                        <span style={{ fontSize: 13, color: '#6C757D' }}>Direction du regard :</span>
                        {[['↑', 0], ['→', 90], ['↓', 180], ['←', 270]].map(([arrow, deg]) => (
                          <button key={String(deg)} type="button" aria-label={`Regard ${deg} degrés`} onClick={() => setHeading(Number(deg))}
                            style={{ ...ghost, minWidth: 40, fontSize: 16, background: heading === deg ? '#2C3E50' : '#FFFFFF', color: heading === deg ? '#FFFFFF' : '#2C3E50' }}>
                            {arrow}
                          </button>
                        ))}
                        <input type="range" min={0} max={359} value={heading} onChange={(e) => setHeading(Number(e.target.value))} aria-label="Ajuster la direction" style={{ flex: 1, minWidth: 140 }} />
                        <span style={{ fontSize: 13, color: '#2C3E50', minWidth: 40 }}>{heading}°</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        <button type="button" style={{ ...primary, opacity: busy || !marker ? 0.6 : 1 }} disabled={busy || !marker} onClick={() => void publish()}>
                          Publier sur l’écran
                        </button>
                        <button type="button" style={ghost} disabled={busy} onClick={resetWizard}>Recommencer</button>
                      </div>
                      {!marker && <p style={{ margin: 0, fontSize: 13, color: '#8A6D1A' }}>Cliquez sur le plan pour placer le repère.</p>}
                    </>
                  )}
                </section>
              </>
            )}
          </>
        )}

        {tab === 'requests' && (
          <section style={{ ...card, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
              <h2 style={stepTitle}>Demandes des clients</h2>
              <label style={{ display: 'flex', gap: 6, fontSize: 13, color: '#6C757D' }}>
                <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Afficher les demandes fermées
              </label>
            </div>
            {visibleRequests.length === 0 && <p style={{ margin: 0, fontSize: 14, color: '#6C757D' }}>Aucune demande {showClosed ? '' : 'ouverte'}.</p>}
            {visibleRequests.map((r) => {
              const st = REQUEST_STATUS[r.status];
              const isOpen = expanded === r.id;
              const active = ['RECEIVED', 'PLANNED', 'IN_PROGRESS'].includes(r.status);
              return (
                <div key={r.id} style={{ borderTop: '1px solid #F1F3F5', paddingTop: 10, display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                    <button type="button" onClick={() => setExpanded(isOpen ? null : r.id)} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', color: '#2C3E50', fontSize: 15 }}>
                      {r.type === 'SCREEN_DOWN' && active && <span style={{ color: '#C0392B', fontWeight: 700 }}>URGENT · </span>}
                      <strong>{r.reference}</strong> — {REQUEST_TYPES[r.type] ?? r.type} · {r.clientName}
                    </button>
                    <span style={{ fontSize: 12, fontWeight: 600, color: st.color, background: st.bg, borderRadius: 4, padding: '3px 8px' }}>
                      {st.label}{r.status === 'PLANNED' && r.plannedFor ? ` — ${new Date(r.plannedFor).toLocaleDateString('fr-CA')}` : ''}
                    </span>
                  </div>
                  <span style={{ fontSize: 13, color: '#6C757D' }}>
                    {r.buildingName}{r.locationLabel ? ` · ${r.locationLabel}` : ''}{r.floorName ? ` (${r.floorName})` : r.floorLabel ? ` · ${r.floorLabel}` : ''}{r.desiredPlace ? ` · ${r.desiredPlace}` : ''}
                    {' '}· reçue le {new Date(r.createdAt).toLocaleDateString('fr-CA')} de {r.requestedByName}
                  </span>
                  {isOpen && (
                    <div style={{ display: 'grid', gap: 8, background: '#F8F9FA', borderRadius: 6, padding: 12 }}>
                      <p style={{ margin: 0, fontSize: 14, color: '#2C3E50', whiteSpace: 'pre-wrap' }}>{r.description}</p>
                      {r.hasPhoto && (requestPhoto?.id === r.id ? (
                        <img src={requestPhoto.url} alt={`Photo jointe à ${r.reference}`} style={{ maxWidth: 420, width: '100%', borderRadius: 4 }} />
                      ) : (
                        <button type="button" style={{ ...ghost, justifySelf: 'start' }} onClick={() => void showRequestPhoto(r.id)}>Voir la photo</button>
                      ))}
                      {r.refusalReason && <span style={{ fontSize: 13, color: '#C0392B' }}>Raison du refus : {r.refusalReason}</span>}
                      {r.messages.map((m) => (
                        <div key={m.id} style={{ fontSize: 14, color: '#2C3E50', borderLeft: `3px solid ${m.authorType === 'CORO' ? '#C0392B' : '#ADB5BD'}`, paddingLeft: 8 }}>
                          <span style={{ fontSize: 12, color: '#6C757D' }}>{m.authorName} · {new Date(m.createdAt).toLocaleString('fr-CA')}</span>
                          <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
                        </div>
                      ))}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        <input style={{ ...input, flex: 1, minWidth: 200 }} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Répondre au client…" maxLength={2000} />
                        <button type="button" style={ghost} disabled={busy || !reply.trim()}
                          onClick={() => void requestAction(async () => { await api.post(`/admin/v1/display-technician/requests/${r.id}/messages`, { body: reply }); setReply(''); })}>
                          Envoyer
                        </button>
                      </div>
                      {active && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                          {['NEW_SCREEN', 'PLAN_CHANGE', 'MOVE_SCREEN'].includes(r.type) && (
                            <button type="button" style={primary} onClick={() => handleWithWizard(r)}>Traiter avec l’assistant</button>
                          )}
                          <input type="date" style={{ ...input, width: 170 }} value={planDate} onChange={(e) => setPlanDate(e.target.value)} aria-label="Date prévue" />
                          <button type="button" style={ghost} disabled={busy || !planDate}
                            onClick={() => void setRequestStatus(r.id, 'PLANNED', { plannedFor: new Date(`${planDate}T12:00:00`).toISOString() })}>
                            Planifier
                          </button>
                          {r.status !== 'IN_PROGRESS' && <button type="button" style={ghost} disabled={busy} onClick={() => void setRequestStatus(r.id, 'IN_PROGRESS')}>En cours</button>}
                          <button type="button" style={ghost} disabled={busy} onClick={() => void setRequestStatus(r.id, 'DONE')}>Terminée</button>
                          {refusal?.id === r.id ? (
                            <>
                              <input style={{ ...input, flex: 1, minWidth: 200 }} value={refusal.reason} onChange={(e) => setRefusal({ id: r.id, reason: e.target.value })} placeholder="Raison (visible par le client)" />
                              <button type="button" style={{ ...ghost, color: '#C0392B', borderColor: '#C0392B' }} disabled={busy || refusal.reason.trim().length < 3}
                                onClick={() => void setRequestStatus(r.id, 'REFUSED', { refusalReason: refusal.reason }).then(() => setRefusal(null))}>
                                Confirmer le refus
                              </button>
                              <button type="button" style={ghost} onClick={() => setRefusal(null)}>Annuler</button>
                            </>
                          ) : (
                            <button type="button" style={ghost} onClick={() => setRefusal({ id: r.id, reason: '' })}>Refuser</button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}

        {tab === 'billing' && (
          <section style={{ ...card, display: 'grid', gap: 10 }}>
            <h2 style={stepTitle}>Mises en service à facturer</h2>
            <p style={{ margin: 0, fontSize: 14, color: '#6C757D' }}>
              Chaque demande « Nouvel écran » terminée s’inscrit ici. Indiquez le montant, puis marquez-la facturée une fois la facture émise.
            </p>
            {toBill.length === 0 && <p style={{ margin: 0, fontSize: 14, color: '#6C757D' }}>Rien à facturer.</p>}
            {toBill.map((r) => (
              <div key={r.id} style={{ borderTop: '1px solid #F1F3F5', paddingTop: 10, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 14, color: '#2C3E50' }}>
                  <strong>{r.reference}</strong> — {r.clientName} · {r.buildingName}{r.locationLabel ? ` · ${r.locationLabel}` : ''}
                  {r.completedAt ? ` · terminée le ${new Date(r.completedAt).toLocaleDateString('fr-CA')}` : ''}
                </span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input style={{ ...input, width: 130 }} inputMode="decimal" placeholder="Montant $"
                    value={amounts[r.id] ?? (r.billingAmountCents != null ? String(r.billingAmountCents / 100) : '')}
                    onChange={(e) => setAmounts({ ...amounts, [r.id]: e.target.value })} aria-label={`Montant ${r.reference}`} />
                  <button type="button" style={ghost} disabled={busy}
                    onClick={() => void requestAction(() => api.post(`/admin/v1/display-technician/requests/${r.id}/billing`, { amountCents: Math.round(Number((amounts[r.id] ?? '').replace(',', '.')) * 100) }))}>
                    Enregistrer
                  </button>
                  <button type="button" style={{ ...primary, opacity: busy || r.billingAmountCents == null ? 0.45 : 1, cursor: r.billingAmountCents == null ? 'not-allowed' : 'pointer' }}
                    title={r.billingAmountCents == null ? 'Enregistrez d’abord le montant' : undefined}
                    disabled={busy || r.billingAmountCents == null}
                    onClick={() => void requestAction(() => api.post(`/admin/v1/display-technician/requests/${r.id}/billing`, { billed: true }))}>
                    Marquer facturée
                  </button>
                </span>
              </div>
            ))}
            {billed.length > 0 && (
              <>
                <h3 style={{ margin: '12px 0 0', fontSize: 15, color: '#2C3E50' }}>Déjà facturées</h3>
                {billed.map((r) => (
                  <div key={r.id} style={{ fontSize: 14, color: '#6C757D', borderTop: '1px solid #F1F3F5', paddingTop: 8 }}>
                    {r.reference} — {r.clientName} · {money(r.billingAmountCents)} · facturée le {new Date(r.billedAt!).toLocaleDateString('fr-CA')}
                  </div>
                ))}
              </>
            )}
          </section>
        )}

        {tab === 'screens' && (
          <section style={{ ...card, display: 'grid', gap: 14 }}>
            {clients.length === 0 && <p style={{ margin: 0, fontSize: 14, color: '#6C757D' }}>Aucun client.</p>}
            {clients.filter((c) => c.buildings.some((b) => b.floors.some((f) => f.screens.length))).map((c) => (
              <div key={c.id} style={{ display: 'grid', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 16, color: '#2C3E50' }}>{c.name} <span style={{ fontSize: 13, color: '#6C757D', fontWeight: 400 }}>— {c.organizationName}</span></h2>
                {c.buildings.map((b) => b.floors.map((f) => f.screens.map((s) => {
                  const seen = lastSeen(s.lastSeenAt);
                  return (
                    <div key={s.id} style={{ borderTop: '1px solid #F1F3F5', paddingTop: 10, display: 'grid', gap: 6 }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ color: '#2C3E50' }}><strong>{s.label}</strong> · {b.name} · {f.name}</span>
                        <span style={{ fontSize: 13, fontWeight: 600, color: seen.color }}>{seen.text}</span>
                      </div>
                      <span style={{ fontSize: 13, color: s.plan ? '#6C757D' : '#C0392B' }}>
                        {s.plan ? `Plan en ligne : ${s.plan.name} (version ${s.plan.version})` : 'Aucun plan publié : l’écran n’affiche rien.'}
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        <button type="button" style={ghost} onClick={() => replacePlan(c, b, f, s)}>{s.plan ? 'Remplacer le plan' : 'Mettre un plan'}</button>
                        <button type="button" style={ghost} disabled={busy} onClick={() => void activate(s.id)}>Code d’activation</button>
                        {s.url && <a href={s.url} target="_blank" rel="noreferrer" style={{ ...ghost, textDecoration: 'none' }}>Ouvrir l’écran</a>}
                      </div>
                      {activationBox(s.id)}
                    </div>
                  );
                })))}
              </div>
            ))}
          </section>
        )}
      </main>
    </AppLayout>
  );
}
