'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { apiGet, apiPost, apiPut, getUser } from '../../../store/auth';
import PortalLayout from '../../../components/PortalLayout';
import BackLink from '../../../components/BackLink';
import { AlertTriangle, Users, Flame, Info } from 'lucide-react';
import WardenScanner, { type ScanOutcome } from '../../WardenScanner';

// Dénombrement détaillé (audit M5-04, décision du 21 nov. 2026).
const TYPE_LABELS: Record<string, { label: string; color: string; bg: string }> = {
  EMPLOYE:     { label: 'Employé',     color: '#2980B9', bg: '#EBF5FB' },
  VISITEUR:    { label: 'Visiteur',    color: '#8E44AD', bg: '#F5EEF8' },
  CONTRACTEUR: { label: 'Entrepreneur', color: '#E67E22', bg: '#FEF5E7' },
};

type Status = 'PENDING' | 'PRESENT' | 'SAFE_ELSEWHERE' | 'INJURED' | 'MISSING' | 'FOUND';

const STATUS: Record<Status, { label: string; short: string; color: string; bg: string }> = {
  PENDING:        { label: 'À confirmer',                  short: 'À confirmer',   color: '#6C757D', bg: '#F1F3F5' },
  PRESENT:        { label: 'Présent au rassemblement',     short: 'Présent',       color: '#1E8449', bg: '#EAFAF1' },
  SAFE_ELSEWHERE: { label: 'En sécurité ailleurs',         short: 'En sécurité',   color: '#1F618D', bg: '#EBF5FB' },
  INJURED:        { label: 'Blessé ou besoin d’aide',      short: 'Blessé',        color: '#B9770E', bg: '#FEF5E7' },
  MISSING:        { label: 'Manquant — signalé aux pompiers', short: 'Manquant',   color: '#C0392B', bg: '#FDEDEC' },
  FOUND:          { label: 'Retrouvé',                     short: 'Retrouvé',      color: '#117A65', bg: '#E8F8F5' },
};

const ACTIONS: Status[] = ['PRESENT', 'SAFE_ELSEWHERE', 'INJURED', 'MISSING'];

type Filter = 'all' | 'todo' | 'missing' | 'accounted';

// Mode dégradé (décision du 8 déc. 2026) : si le réseau du téléphone tombe,
// la liste reste affichée telle qu'au dernier contact et les confirmations
// du responsable sont gardées puis envoyées, dans l'ordre, au retour du réseau.
type PendingAction = { path: string; body: Record<string, unknown> };
const isNetworkError = (error: unknown) =>
  error instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false);
const ACCOUNTED: Status[] = ['PRESENT', 'SAFE_ELSEWHERE', 'INJURED', 'FOUND'];

function applyLocally(evacuation: any, occupantRecordId: string, status: Status, assemblyPointId: string | null = null) {
  if (!evacuation) return evacuation;
  const checkins = (evacuation.checkins || []).map((c: any) =>
    c.occupantRecordId === occupantRecordId
      ? {
          ...c,
          status,
          isAccountedFor: ACCOUNTED.includes(status),
          checkedAt: new Date().toISOString(),
          pendingSync: true,
          assemblyPointId: ACCOUNTED.includes(status) ? assemblyPointId : null,
        }
      : c,
  );
  const counts: Record<string, number> = { PENDING: 0, PRESENT: 0, SAFE_ELSEWHERE: 0, INJURED: 0, MISSING: 0, FOUND: 0 };
  for (const c of checkins) counts[statusOf(c)] = (counts[statusOf(c)] ?? 0) + 1;
  const accounted = checkins.filter((c: any) => ACCOUNTED.includes(statusOf(c))).length;
  return { ...evacuation, checkins, counts, accounted };
}

const statusOf = (c: any): Status => (c.status as Status) || (c.isAccountedFor ? 'PRESENT' : 'PENDING');
const time = (value?: string | null) =>
  value ? new Date(value).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' }) : '';

export default function EvacuationPage() {
  const router = useRouter();
  const params = useParams();
  const buildingId = params.buildingId as string;

  const [evacuation, setEvacuation] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState<Filter>('todo');
  const [missingFor, setMissingFor] = useState<any>(null);
  const [missingLocation, setMissingLocation] = useState('');
  const [missingReported, setMissingReported] = useState(true);
  const [correctFor, setCorrectFor] = useState<any>(null);
  const [correctNote, setCorrectNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [closureReason, setClosureReason] = useState('');
  const [resolving, setResolving] = useState(false);
  const [showBrief, setShowBrief] = useState(false);
  const [floorReporting, setFloorReporting] = useState<Record<string, string>>({});
  const [floorOrder, setFloorOrder] = useState<string[]>([]);
  const [confirmGroup, setConfirmGroup] = useState<string | null>(null);
  // Points de rassemblement (lot 2) : chaque responsable indique où il est.
  const [points, setPoints] = useState<{ id: string; name: string }[]>([]);
  const [myPoint, setMyPoint] = useState('');
  const [scanning, setScanning] = useState(false);
  useEffect(() => {
    apiGet(`/client-portal/buildings/${buildingId}/sentinelle/assembly-points`)
      .then((list: { id: string; name: string }[]) => {
        const active = Array.isArray(list) ? list : [];
        setPoints(active);
        try {
          const saved = window.localStorage.getItem(`coro_evac_point:${buildingId}`) || '';
          if (active.some((p) => p.id === saved)) setMyPoint(saved);
        } catch {
          // Stockage indisponible : le choix reste pour cette page.
        }
      })
      .catch(() => undefined);
  }, [buildingId]);
  const chooseMyPoint = (id: string) => {
    setMyPoint(id);
    try {
      window.localStorage.setItem(`coro_evac_point:${buildingId}`, id);
    } catch {
      // Sans stockage, le choix reste pour cette page.
    }
  };
  const pointName = (id?: string | null) => points.find((p) => p.id === id)?.name ?? null;
  const [stale, setStale] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const pendingRef = useRef<PendingAction[]>([]);
  const [pendingCount, setPendingCount] = useState(0);

  const queueAction = (action: PendingAction) => {
    pendingRef.current = [...pendingRef.current, action];
    setPendingCount(pendingRef.current.length);
  };

  // Renvoie les confirmations gardées hors ligne. S'arrête au premier échec
  // réseau ; un refus du serveur retire l'action et l'affiche.
  const flushPending = useCallback(async () => {
    while (pendingRef.current.length) {
      const [next, ...rest] = pendingRef.current;
      try {
        await apiPost(next.path, next.body);
      } catch (error) {
        if (isNetworkError(error)) return false;
        setMessage(error instanceof Error ? `Une confirmation faite hors ligne a été refusée : ${error.message}` : 'Une confirmation faite hors ligne a été refusée.');
      }
      pendingRef.current = rest;
      setPendingCount(rest.length);
    }
    return true;
  }, []);
  useEffect(() => {
    apiGet(`/client-portal/buildings/${buildingId}/fire-alarm`).then((config: any) => { setFloorReporting(config?.floorReporting ?? {}); setFloorOrder(Array.isArray(config?.floors) ? config.floors : []); }).catch(() => undefined);
  }, [buildingId]);

  // Responsable d'étage : « étage X évacué » ou « locataire Y évacué à
  // l'étage X » localise d'un coup les personnes à confirmer de ce groupe.
  const declareGroup = async (floor: string, company: string | null) => {
    if (!evacuation) return;
    const key = `${floor}|${company ?? ''}`;
    if (confirmGroup !== key) { setConfirmGroup(key); return; }
    setConfirmGroup(null);
    setMessage('');
    const path = `/client-portal/buildings/${buildingId}/sentinelle/evacuations/${evacuation.id}/group-evacuated`;
    try {
      const result: any = await apiPost(path, { floor, company, assemblyPointId: myPoint || undefined });
      setMessage(`${company ? `${company} — étage ${floor}` : `Étage ${floor}`} déclaré évacué : ${result?.accounted ?? 0} personne(s) localisée(s).`);
      await fetchEvacuation();
    } catch (error) {
      if (isNetworkError(error)) {
        queueAction({ path, body: { floor, company, assemblyPointId: myPoint || undefined } });
        setStale(true);
        setMessage(`Réseau coupé : la déclaration « ${company ? `${company} — étage ${floor}` : `étage ${floor}`} évacué » sera envoyée au retour du réseau.`);
        return;
      }
      setMessage(error instanceof Error ? error.message : 'Déclaration non enregistrée. Réessayez.');
    }
  };

  const fetchEvacuation = useCallback(async () => {
    // Les confirmations en attente partent avant de relire la liste, pour ne
    // pas écraser l'affichage local par un état plus ancien.
    if (pendingRef.current.length && !(await flushPending())) {
      setStale(true);
      setLoading(false);
      return;
    }
    try {
      const res = await apiGet(`/client-portal/buildings/${buildingId}/sentinelle/evacuation/active`);
      setEvacuation(res);
      setStale(false);
      setLastSyncedAt(new Date().toISOString());
    } catch {
      // Panne réseau ou erreur passagère : on garde la dernière liste connue
      // plutôt que d'afficher « aucune évacuation ».
      setStale(true);
    } finally {
      setLoading(false);
    }
  }, [buildingId, flushPending]);

  useEffect(() => {
    if (!getUser()) { router.replace('/login'); return; }
    fetchEvacuation();
    const interval = setInterval(fetchEvacuation, 15000);
    window.addEventListener('online', fetchEvacuation);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', fetchEvacuation);
    };
  }, [buildingId, fetchEvacuation, router]);

  const setStatus = async (
    checkin: any,
    status: Status,
    extra: { note?: string; lastKnownLocation?: string; reportedToFire?: boolean } = {},
  ) => {
    if (!evacuation) return;
    setBusyId(checkin.id);
    setMessage('');
    const path = `/client-portal/buildings/${buildingId}/sentinelle/evacuations/${evacuation.id}/account`;
    // Le point du responsable n'est noté que pour une personne vue au point.
    const atPoint = myPoint && (status === 'PRESENT' || status === 'INJURED' || status === 'FOUND') ? myPoint : undefined;
    const body = { occupantRecordId: checkin.occupantRecordId, status, ...extra, ...(atPoint ? { assemblyPointId: atPoint } : {}) };
    try {
      if (pendingRef.current.length) throw new TypeError('Confirmations en attente');
      await apiPost(path, body);
      await fetchEvacuation();
    } catch (error) {
      if (isNetworkError(error)) {
        // Hors ligne : l'écran se met à jour tout de suite, l'envoi suivra.
        queueAction({ path, body });
        setEvacuation((current: any) => applyLocally(current, checkin.occupantRecordId, status, atPoint ?? null));
        setStale(true);
      } else {
        setMessage(error instanceof Error ? error.message : 'Mise à jour non enregistrée. Réessayez.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const confirmMissing = async () => {
    if (!missingFor) return;
    const location = missingLocation.trim() || 'Inconnu';
    await setStatus(missingFor, 'MISSING', { lastKnownLocation: location, reportedToFire: missingReported });
    setMissingFor(null);
    setMissingLocation('');
    setMissingReported(true);
  };

  const confirmCorrection = async () => {
    if (!correctFor) return;
    await setStatus(correctFor, 'PENDING', { note: correctNote.trim() || 'Correction du responsable' });
    setCorrectFor(null);
    setCorrectNote('');
  };

  // QR personnel scanné par le responsable (badge, téléphone, invitation).
  const scanPersonalQr = useCallback(
    async (qrToken: string): Promise<ScanOutcome> => {
      if (!evacuation) return { ok: false, text: 'Aucune évacuation active.' };
      const result: { recorded?: boolean; name?: string; reason?: string } | null = await apiPost(
        `/client-portal/buildings/${buildingId}/sentinelle/evacuations/${evacuation.id}/scan`,
        { qrToken, assemblyPointId: myPoint || undefined },
      );
      void fetchEvacuation();
      if (result?.recorded) return { ok: true, text: `✓ ${result.name} — présent(e)${myPoint ? ` au point ${pointName(myPoint)}` : ''}` };
      return {
        ok: false,
        text:
          result?.reason === 'NOT_IN_REGISTER'
            ? 'Personne connue mais absente de la liste figée (pas pointée à l’entrée) : notez-la à part.'
            : 'Code inconnu pour ce bâtiment.',
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buildingId, evacuation?.id, myPoint, points],
  );

  const unresolved = evacuation ? (evacuation.counts?.PENDING ?? 0) + (evacuation.counts?.MISSING ?? 0) : 0;

  const handleResolve = async () => {
    if (!evacuation) return;
    if (unresolved > 0 && closureReason.trim().length < 10) {
      setMessage('Indiquez le motif de clôture (10 caractères minimum) et l’heure de remise de la liste aux pompiers.');
      return;
    }
    setResolving(true);
    try {
      await apiPut(`/client-portal/buildings/${buildingId}/sentinelle/evacuations/${evacuation.id}/resolve`, {
        closureReason: closureReason.trim() || undefined,
      });
      router.push(`/sentinelle/${buildingId}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Clôture non enregistrée.');
      setResolving(false);
    }
  };

  if (loading) {
    return (
      <PortalLayout>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 300 }}>
          <p className="animate-pulse" style={{ color: '#ADB5BD', fontSize: 14 }}>Chargement…</p>
        </div>
      </PortalLayout>
    );
  }

  if (!evacuation && stale) {
    return (
      <PortalLayout>
        <div style={{ textAlign: 'center', padding: '60px 24px' }}>
          <p style={{ fontSize: 48, margin: '0 0 16px' }}>📡</p>
          <h2 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 800, color: '#B9770E' }}>Réseau indisponible</h2>
          <p style={{ margin: '0 auto', color: '#6C757D', fontSize: 14, maxWidth: 440, lineHeight: 1.6 }}>
            La liste d’évacuation n’a pas pu être chargée. La page réessaie toutes les 15 secondes. En attendant,
            utilisez la liste imprimée et faites le tour des étages.
          </p>
        </div>
      </PortalLayout>
    );
  }

  if (!evacuation) {
    return (
      <PortalLayout>
        <div style={{ textAlign: 'center', padding: '60px 24px' }}>
          <p style={{ fontSize: 48, margin: '0 0 16px' }}>✅</p>
          <h2 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 800, color: '#2C3E50' }}>Aucune évacuation active</h2>
          <p style={{ margin: '0 0 24px', color: '#6C757D', fontSize: 14 }}>
            Il n&apos;y a pas d&apos;évacuation en cours pour ce bâtiment.
          </p>
          <button
            type="button"
            onClick={() => router.push(`/sentinelle/${buildingId}`)}
            style={{ padding: '12px 24px', borderRadius: 4, border: 'none', backgroundColor: '#2C3E50', color: '#FFFFFF', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}
          >
            ← Retour au registre
          </button>
        </div>
      </PortalLayout>
    );
  }

  const checkins: any[] = evacuation.checkins || [];
  const counts: Record<Status, number> = evacuation.counts || { PENDING: 0, PRESENT: 0, SAFE_ELSEWHERE: 0, INJURED: 0, MISSING: 0, FOUND: 0 };
  const total = evacuation.totalPresent || checkins.length;
  const pct = total > 0 ? Math.round((evacuation.accounted / total) * 100) : 0;
  const brief = evacuation.fireBrief || { missing: [], injured: [], pending: [] };

  const filtered = checkins.filter((c) => {
    const s = statusOf(c);
    if (filter === 'todo') return s === 'PENDING';
    if (filter === 'missing') return s === 'MISSING' || s === 'INJURED';
    if (filter === 'accounted') return s === 'PRESENT' || s === 'SAFE_ELSEWHERE' || s === 'FOUND';
    return true;
  });

  const card: React.CSSProperties = { backgroundColor: '#FFFFFF', borderRadius: 6, border: '1px solid #E9ECEF' };
  const smallButton = (bg: string, color = '#FFFFFF'): React.CSSProperties => ({
    padding: '8px 10px', borderRadius: 4, border: 'none', backgroundColor: bg, color,
    fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
  });

  return (
    <PortalLayout>
      {/* ── En-tête ── */}
      <header style={{ marginBottom: 16 }}>
        <BackLink buildingId={buildingId} />
        <div style={{ padding: '16px 20px', borderRadius: 6, backgroundColor: '#FDEDEC', border: '2px solid #C0392B', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <AlertTriangle size={22} color="#C0392B" style={{ flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <p style={{ margin: 0, fontSize: 16, fontWeight: 900, color: '#C0392B' }}>🚨 ÉVACUATION EN COURS</p>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: '#6C757D' }}>
              Déclenchée à {time(evacuation.triggeredAt)}{evacuation.triggeredBy ? ` par ${evacuation.triggeredBy}` : ''}
            </p>
          </div>
          <button type="button" onClick={() => setShowBrief((v) => !v)} style={smallButton('#C0392B')}>
            <Flame size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            {showBrief ? 'Masquer le bilan' : 'Bilan pour les pompiers'}
          </button>
          <button type="button" onClick={() => setClosing(true)} style={smallButton('#2C3E50')}>Clore l’évacuation</button>
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 12, color: '#6C757D', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
          <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          Registre de pointage, pas un décompte physique : les personnes qui n’ont pas pointé n’y figurent pas. Faites aussi le tour des étages.
        </p>
      </header>

      {(stale || pendingCount > 0) && (
        <p role="status" style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 4, backgroundColor: '#FEF5E7', color: '#B9770E', fontSize: 13, fontWeight: 700 }}>
          {stale
            ? `Réseau perdu — liste telle qu’au dernier contact${lastSyncedAt ? ` (${time(lastSyncedAt)})` : ''}. Continuez le dénombrement : vos confirmations sont gardées.`
            : 'Envoi des confirmations faites hors ligne…'}
          {pendingCount > 0 ? ` ${pendingCount} confirmation${pendingCount > 1 ? 's' : ''} en attente d’envoi.` : ''}
        </p>
      )}

      {message && (
        <p role="alert" style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 4, backgroundColor: '#FDEDEC', color: '#C0392B', fontSize: 13, fontWeight: 600 }}>
          {message}
        </p>
      )}

      {/* ── Bilan pour les pompiers ── */}
      {showBrief && (
        <section style={{ ...card, padding: '16px 20px', marginBottom: 16, borderColor: '#C0392B' }}>
          <h2 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 900, color: '#C0392B' }}>Bilan pour les pompiers — {time(new Date().toISOString())}</h2>
          <p style={{ margin: '0 0 12px', fontSize: 13, color: '#2C3E50' }}>
            {total} personne(s) au registre · {evacuation.accounted} localisée(s) · <strong>{counts.MISSING} manquante(s)</strong> · {counts.INJURED} blessée(s) · {counts.PENDING} à confirmer
          </p>
          {[
            { title: 'Manquants', list: brief.missing, color: '#C0392B' },
            { title: 'Blessés ou besoin d’aide', list: brief.injured, color: '#B9770E' },
            { title: 'Encore à confirmer', list: brief.pending, color: '#6C757D' },
          ].map((group) => (
            <div key={group.title} style={{ marginBottom: 10 }}>
              <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 800, color: group.color, textTransform: 'uppercase' }}>{group.title} ({group.list.length})</p>
              {group.list.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: '#ADB5BD' }}>Aucun.</p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#2C3E50' }}>
                  {group.list.map((p: any) => (
                    <li key={p.occupantRecordId}>
                      <strong>{p.name}</strong>{p.type ? ` (${TYPE_LABELS[p.type]?.label ?? p.type})` : ''}
                      {p.lastKnownLocation ? ` — dernier emplacement : ${p.lastKnownLocation}` : p.floor ? ` — étage déclaré : ${p.floor}` : ''}
                      {p.reportedToFireAt ? ` — signalé à ${time(p.reportedToFireAt)}` : ''}
                      {p.note ? ` — ${p.note}` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          <button type="button" onClick={() => window.print()} style={smallButton('#2C3E50')}>Imprimer</button>
        </section>
      )}

      {/* ── Points de rassemblement : mon point, décompte, scan ── */}
      <div style={{ ...card, marginBottom: 16, padding: '14px 18px', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        {points.length ? (
          <label style={{ fontSize: 13, fontWeight: 700, color: '#2C3E50', display: 'flex', alignItems: 'center', gap: 8 }}>
            Je suis au point
            <select
              value={myPoint}
              onChange={(e) => chooseMyPoint(e.target.value)}
              style={{ padding: '7px 10px', borderRadius: 4, border: '1px solid #DEE2E6', fontSize: 13 }}
            >
              <option value="">— choisir —</option>
              {points.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        ) : (
          <span style={{ fontSize: 12, color: '#ADB5BD' }}>Aucun point de rassemblement défini pour ce bâtiment.</span>
        )}
        {points.map((p) => (
          <span key={p.id} style={{ padding: '4px 8px', borderRadius: 4, backgroundColor: '#EAFAF1', color: '#1E8449', fontSize: 12, fontWeight: 700 }}>
            {p.name} : {evacuation.byAssemblyPoint?.[p.id] ?? 0}
          </span>
        ))}
        <button type="button" onClick={() => setScanning(true)} style={{ ...smallButton('#1E8449'), marginLeft: 'auto' }}>
          Scanner un QR personnel
        </button>
      </div>
      {scanning ? <WardenScanner onScan={scanPersonalQr} onClose={() => setScanning(false)} /> : null}

      {/* ── Compteurs ── */}
      <div style={{ ...card, marginBottom: 16, padding: '18px 22px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 10 }}>
          <div>
            <p style={{ margin: 0, fontSize: 13, color: '#6C757D', fontWeight: 600 }}>Personnes localisées</p>
            <p style={{ margin: '2px 0 0', fontSize: 28, fontWeight: 900, color: '#2C3E50', lineHeight: 1 }}>
              {evacuation.accounted} <span style={{ fontSize: 16, color: '#ADB5BD', fontWeight: 500 }}>/ {total}</span>
            </p>
          </div>
          <p style={{ margin: 0, fontSize: 32, fontWeight: 900, color: pct === 100 ? '#27AE60' : '#C0392B' }}>{pct}%</p>
        </div>
        <div style={{ height: 10, backgroundColor: '#F1F3F5', borderRadius: 99, overflow: 'hidden' }}>
          <div style={{ height: '100%', borderRadius: 99, backgroundColor: pct === 100 ? '#27AE60' : '#C0392B', width: `${pct}%`, transition: 'width 0.4s ease' }} />
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          {(Object.keys(STATUS) as Status[]).map((s) => (
            <span key={s} style={{ padding: '4px 8px', borderRadius: 4, backgroundColor: STATUS[s].bg, color: STATUS[s].color, fontSize: 12, fontWeight: 700 }}>
              {STATUS[s].short} : {counts[s] ?? 0}
            </span>
          ))}
        </div>
      </div>

      {/* ── Déclarations des responsables d'étage ── */}
      {(() => {
        const key = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
        const groups = new Map<string, { floor: string; companies: Map<string, { name: string; pending: number }>; pending: number; total: number }>();
        for (const c of checkins) {
          const floor = (c.occupantRecord?.floor ?? '').trim();
          if (!floor) continue;
          const g = groups.get(key(floor)) ?? { floor, companies: new Map(), pending: 0, total: 0 };
          g.total += 1;
          if (c.status === 'PENDING') g.pending += 1;
          const company = (c.occupantRecord?.company ?? '').trim();
          if (company) {
            const entry = g.companies.get(key(company)) ?? { name: company, pending: 0 };
            if (c.status === 'PENDING') entry.pending += 1;
            g.companies.set(key(company), entry);
          }
          groups.set(key(floor), g);
        }
        if (!groups.size) return null;
        // Ordre stable : celui des étages configurés, puis alphabétique.
        const rank = (floor: string) => { const i = floorOrder.findIndex((f) => key(f) === key(floor)); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
        const ordered = [...groups.values()].sort((a, b) => rank(a.floor) - rank(b.floor) || a.floor.localeCompare(b.floor, 'fr', { numeric: true }));
        const tenantMode = (floor: string) => Object.entries(floorReporting).find(([f]) => key(f) === key(floor))?.[1] === 'TENANT';
        const unknown = checkins.filter((c) => !(c.occupantRecord?.floor ?? '').trim() && c.status === 'PENDING').length;
        return (
          <section style={{ ...card, marginBottom: 16, padding: '16px 20px' }}>
            <p style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 800, color: '#2C3E50' }}>Responsables d’étage</p>
            <p style={{ margin: '0 0 12px', fontSize: 12, color: '#6C757D' }}>
              Quand un responsable d’étage s’annonce, déclarez son étage ou son locataire évacué : toutes les personnes encore à confirmer de ce groupe sont localisées, avec une trace au journal.
              {unknown > 0 ? ` ${unknown} personne(s) sans étage connu restent à confirmer une à une.` : ''}
            </p>
            <div style={{ display: 'grid', gap: 8 }}>
              {ordered.map((g) => (
                <div key={g.floor} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 6, background: g.pending ? '#FDF2F0' : '#EAFAF1' }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#2C3E50' }}>
                    Étage {g.floor} · {g.pending ? `${g.pending} à confirmer` : 'tout le monde localisé'} sur {g.total}
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {tenantMode(g.floor) && g.companies.size > 0
                      ? [...g.companies.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr')).map((company) => (
                          <button key={company.name} type="button" disabled={!company.pending} onClick={() => void declareGroup(g.floor, company.name)} style={smallButton(company.pending ? '#27AE60' : '#ADB5BD')}>
                            {confirmGroup === `${g.floor}|${company.name}` ? `Confirmer : ${company.name} évacué (${company.pending})` : `${company.name} évacué`}
                          </button>
                        ))
                      : (
                          <button type="button" disabled={!g.pending} onClick={() => void declareGroup(g.floor, null)} style={smallButton(g.pending ? '#27AE60' : '#ADB5BD')}>
                            {confirmGroup === `${g.floor}|` ? `Confirmer : étage ${g.floor} évacué (${g.pending})` : `Étage ${g.floor} évacué`}
                          </button>
                        )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })()}

      {/* ── Filtres ── */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        {([
          { key: 'todo', label: `À confirmer (${counts.PENDING})` },
          { key: 'missing', label: `Manquants et blessés (${counts.MISSING + counts.INJURED})` },
          { key: 'accounted', label: `Localisés (${counts.PRESENT + counts.SAFE_ELSEWHERE + counts.FOUND})` },
          { key: 'all', label: `Tous (${checkins.length})` },
        ] as { key: Filter; label: string }[]).map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            style={{
              padding: '8px 14px', borderRadius: 4, fontSize: 12, fontWeight: 700, cursor: 'pointer', border: '1px solid',
              borderColor: filter === f.key ? '#2C3E50' : '#E9ECEF',
              backgroundColor: filter === f.key ? '#2C3E50' : '#FFFFFF',
              color: filter === f.key ? '#FFFFFF' : '#6C757D',
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* ── Liste ── */}
      <section style={{ ...card, overflow: 'hidden' }}>
        {filtered.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center' }}>
            <Users size={32} color="#DEE2E6" style={{ margin: '0 auto 12px' }} />
            <p style={{ margin: 0, color: '#ADB5BD', fontSize: 14 }}>Aucune personne dans cette catégorie.</p>
          </div>
        ) : (
          filtered.map((c: any, i: number) => {
            const r = c.occupantRecord;
            if (!r) return null;
            const cfg = TYPE_LABELS[r.type] || TYPE_LABELS.VISITEUR;
            const s = statusOf(c);
            const st = STATUS[s];
            const busy = busyId === c.id;
            return (
              <div key={c.id} style={{ padding: '12px 18px', borderBottom: i < filtered.length - 1 ? '1px solid #F1F3F5' : 'none', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', opacity: busy ? 0.6 : 1 }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#2C3E50' }}>
                    {r.firstName} {r.lastName}
                    <span style={{ marginLeft: 8, padding: '2px 6px', borderRadius: 4, backgroundColor: st.bg, color: st.color, fontSize: 11, fontWeight: 800 }}>{st.label}</span>
                    {r.identityUnverified ? (
                      <span title="Pointé sur la borne pendant une panne réseau avec un NIP non confirmé." style={{ marginLeft: 6, padding: '2px 6px', borderRadius: 4, backgroundColor: '#FDEDEC', color: '#C0392B', fontSize: 11, fontWeight: 800 }}>
                        Pointage non vérifié
                      </span>
                    ) : null}
                    {pointName(c.assemblyPointId) && s !== 'PENDING' ? (
                      <span style={{ marginLeft: 6, fontSize: 11, color: '#1E8449', fontWeight: 700 }}>· au point {pointName(c.assemblyPointId)}</span>
                    ) : null}
                    {c.pendingSync ? (
                      <span style={{ marginLeft: 6, fontSize: 11, color: '#B9770E', fontWeight: 700 }}>· en attente d’envoi</span>
                    ) : null}
                  </p>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: '#ADB5BD' }}>
                    {cfg.label}{r.company ? ` · ${r.company}` : ''}{r.floor ? ` · Étage ${r.floor}` : ''}
                    {c.lastKnownLocation ? ` · Dernier emplacement : ${c.lastKnownLocation}` : ''}
                  </p>
                  {s !== 'PENDING' && c.checkedBy && (
                    <p style={{ margin: '2px 0 0', fontSize: 11, color: '#6C757D' }}>
                      {c.checkedBy}, {time(c.checkedAt)}{c.reportedToFireAt ? ` · signalé aux pompiers à ${time(c.reportedToFireAt)}` : ''}
                    </p>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {s === 'MISSING' ? (
                    <button type="button" disabled={busy} onClick={() => setStatus(c, 'FOUND')} style={smallButton('#117A65')}>Retrouvé</button>
                  ) : s === 'PENDING' ? (
                    ACTIONS.map((a) => (
                      <button
                        key={a}
                        type="button"
                        disabled={busy}
                        onClick={() => (a === 'MISSING' ? setMissingFor(c) : setStatus(c, a))}
                        style={smallButton(STATUS[a].color)}
                      >
                        {STATUS[a].short}
                      </button>
                    ))
                  ) : null}
                  {s !== 'PENDING' && (
                    <button type="button" disabled={busy} onClick={() => setCorrectFor(c)} style={smallButton('#F1F3F5', '#2C3E50')}>Corriger</button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* ── Fenêtre : personne manquante ── */}
      {missingFor && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 50 }}>
          <div style={{ ...card, padding: 20, maxWidth: 440, width: '100%' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: 16, color: '#C0392B' }}>Personne manquante</h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#2C3E50' }}>{missingFor.occupantRecord?.firstName} {missingFor.occupantRecord?.lastName}</p>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#6C757D', marginBottom: 4 }}>Dernier emplacement connu (étage, zone, local)</label>
            <input
              value={missingLocation}
              onChange={(e) => setMissingLocation(e.target.value)}
              placeholder="Ex. : 3e étage, salle 304 — ou « inconnu »"
              maxLength={200}
              style={{ width: '100%', padding: 10, borderRadius: 4, border: '1px solid #DEE2E6', fontSize: 14, boxSizing: 'border-box' }}
            />
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, fontSize: 13, color: '#2C3E50' }}>
              <input type="checkbox" checked={missingReported} onChange={(e) => setMissingReported(e.target.checked)} />
              Signalé aux pompiers maintenant
            </label>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
              <button type="button" onClick={() => setMissingFor(null)} style={smallButton('#F1F3F5', '#2C3E50')}>Annuler</button>
              <button type="button" onClick={confirmMissing} style={smallButton('#C0392B')}>Enregistrer manquant</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Fenêtre : correction ── */}
      {correctFor && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 50 }}>
          <div style={{ ...card, padding: 20, maxWidth: 440, width: '100%' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: 16, color: '#2C3E50' }}>Corriger le dénombrement</h3>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#6C757D' }}>
              {correctFor.occupantRecord?.firstName} {correctFor.occupantRecord?.lastName} repasse « à confirmer ». La correction est conservée au journal.
            </p>
            <input
              value={correctNote}
              onChange={(e) => setCorrectNote(e.target.value)}
              placeholder="Motif (ex. : coché par erreur)"
              maxLength={500}
              style={{ width: '100%', padding: 10, borderRadius: 4, border: '1px solid #DEE2E6', fontSize: 14, boxSizing: 'border-box' }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
              <button type="button" onClick={() => setCorrectFor(null)} style={smallButton('#F1F3F5', '#2C3E50')}>Annuler</button>
              <button type="button" onClick={confirmCorrection} style={smallButton('#2C3E50')}>Enregistrer la correction</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Fenêtre : clôture ── */}
      {closing && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 50 }}>
          <div style={{ ...card, padding: 20, maxWidth: 480, width: '100%' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: 16, color: '#2C3E50' }}>Clore l’évacuation</h3>
            {unresolved > 0 ? (
              <>
                <p style={{ margin: '0 0 10px', fontSize: 13, color: '#C0392B', fontWeight: 700 }}>
                  {counts.PENDING} à confirmer et {counts.MISSING} manquant(s). Un motif est obligatoire.
                </p>
                <textarea
                  value={closureReason}
                  onChange={(e) => setClosureReason(e.target.value)}
                  placeholder="Ex. : liste remise au capitaine des pompiers à 10 h 12 ; recherche prise en charge par le SSI."
                  maxLength={1000}
                  rows={4}
                  style={{ width: '100%', padding: 10, borderRadius: 4, border: '1px solid #DEE2E6', fontSize: 14, boxSizing: 'border-box' }}
                />
              </>
            ) : (
              <p style={{ margin: '0 0 10px', fontSize: 13, color: '#1E8449', fontWeight: 700 }}>Toutes les personnes du registre sont localisées.</p>
            )}
            <p style={{ margin: '10px 0 0', fontSize: 12, color: '#6C757D' }}>Cette action est définitive.</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
              <button type="button" onClick={() => setClosing(false)} style={smallButton('#F1F3F5', '#2C3E50')}>Annuler</button>
              <button type="button" disabled={resolving} onClick={handleResolve} style={smallButton('#2C3E50')}>{resolving ? 'Clôture…' : 'Clore'}</button>
            </div>
          </div>
        </div>
      )}
    </PortalLayout>
  );
}
