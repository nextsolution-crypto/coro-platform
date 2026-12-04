'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Siren } from 'lucide-react';
import PortalLayout from '../components/PortalLayout';
import { apiGet } from '../store/auth';

type BuildingSummary = { id: string; name: string; address?: string | null; city?: string | null };

const C = { card: '#FFFFFF', border: '#DEE2E6', red: '#C0392B', text: '#2C3E50', muted: '#6C757D' };

/**
 * CORO Incident est inclus dans le portail de tous les clients : cette page
 * donne accès, bâtiment par bâtiment, au déclenchement, au suivi et à
 * l’historique des incidents, sans passer par CORO Sentinelle.
 */
export default function IncidentsPage() {
  const [buildings, setBuildings] = useState<BuildingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setBuildings((await apiGet('/client-portal/buildings')) as BuildingSummary[]);
    } catch {
      setError('Impossible de charger vos bâtiments. / Unable to load your buildings.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <PortalLayout>
      <div style={{ maxWidth: 1400, margin: '0 auto', padding: '8px 0 32px', display: 'grid', gap: 16 }}>
        <header>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: C.text, display: 'flex', alignItems: 'center', gap: 10 }}>
            <Siren size={24} color={C.red} aria-hidden="true" /> Incidents
          </h1>
          <p style={{ margin: '6px 0 0', fontSize: 14, color: C.muted, maxWidth: 820 }}>
            Déclenchez et suivez un incident (alarme incendie, menace, panne, etc.), voyez les tâches par rôle et consultez l’historique et les retours d’expérience. En cas de danger immédiat, composez le 911.
          </p>
        </header>
        {error && (
          <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 6, background: '#FDEDEC', color: C.red }}>
            {error}{' '}
            <button type="button" onClick={() => void load()} style={{ border: 0, background: 'none', color: C.red, textDecoration: 'underline', cursor: 'pointer' }}>
              Réessayer
            </button>
          </p>
        )}
        {loading && <p style={{ color: C.muted }}>Chargement…</p>}
        {!loading && !error && buildings.length === 0 && <p style={{ color: C.muted }}>Aucun bâtiment n’est associé à votre compte.</p>}
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))' }}>
          {buildings.map((b) => (
            <li key={b.id} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 16 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: C.text }}>{b.name}</div>
              {(b.address || b.city) && <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>{[b.address, b.city].filter(Boolean).join(', ')}</div>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                <Link href={`/sentinelle/${encodeURIComponent(b.id)}/incident?from=incidents`} style={{ padding: '9px 14px', borderRadius: 4, background: C.red, color: '#FFF', fontSize: 14, fontWeight: 700, textDecoration: 'none' }}>
                  Incident en cours / déclencher
                </Link>
                <Link href={`/sentinelle/${encodeURIComponent(b.id)}/incidents?from=incidents`} style={{ padding: '9px 14px', borderRadius: 4, border: `1px solid ${C.border}`, color: C.text, fontSize: 14, fontWeight: 600, textDecoration: 'none' }}>
                  Historique
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </PortalLayout>
  );
}
