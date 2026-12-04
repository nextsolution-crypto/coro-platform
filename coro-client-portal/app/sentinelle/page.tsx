'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardList, ChevronRight, Users } from 'lucide-react';
import PortalLayout from '../components/PortalLayout';
import { apiGet } from '../store/auth';
import { readActiveBuilding, writeActiveBuilding } from '../components/active-building';

type BuildingSummary = { id: string; name: string; address?: string | null; city?: string | null };

const C = { card: '#FFFFFF', border: '#DEE2E6', red: '#C0392B', text: '#2C3E50', muted: '#6C757D' };

/**
 * Registre d'occupation : point d'entrée du menu. Liste les bâtiments du
 * compte avec le nombre de personnes présentes, puis ouvre le registre du
 * bâtiment choisi.
 */
export default function RegistryIndexPage() {
  const router = useRouter();
  const [buildings, setBuildings] = useState<BuildingSummary[]>([]);
  const [present, setPresent] = useState<Record<string, number | null>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = (await apiGet('/client-portal/buildings')) as BuildingSummary[];
      setBuildings(list);
      setActiveId(readActiveBuilding());
      const counts = await Promise.all(
        list.map((building) =>
          apiGet(`/client-portal/buildings/${building.id}/sentinelle/occupancy/current`)
            .then((occupancy: { total?: number }) => [building.id, occupancy?.total ?? 0] as const)
            .catch(() => [building.id, null] as const),
        ),
      );
      setPresent(Object.fromEntries(counts));
    } catch {
      setError('Impossible de charger vos bâtiments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const open = (buildingId: string) => {
    writeActiveBuilding(buildingId);
    router.push(`/sentinelle/${buildingId}`);
  };

  return (
    <PortalLayout>
      <div style={{ maxWidth: 1100, margin: '0 auto', display: 'grid', gap: 16 }}>
        <header>
          <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 700, color: '#ADB5BD', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Opérations
          </p>
          <h1 style={{ margin: 0, fontSize: 'clamp(20px, 5vw, 26px)', fontWeight: 800, color: C.text, display: 'flex', alignItems: 'center', gap: 10 }}>
            <ClipboardList size={24} color={C.red} aria-hidden="true" /> Registre d’occupation
          </h1>
          <p style={{ margin: '6px 0 0', fontSize: 14, color: C.muted, maxWidth: 760 }}>
            Qui est présent dans chaque bâtiment, en temps réel : employés, visiteurs et entrepreneurs. C’est aussi d’ici que se lancent l’évacuation et le dénombrement.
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
        {loading && <p role="status" style={{ color: C.muted }}>Chargement…</p>}
        {!loading && !error && buildings.length === 0 && (
          <p style={{ color: C.muted }}>Aucun bâtiment n’est associé à votre compte.</p>
        )}

        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))' }}>
          {buildings.map((building) => {
            const count = present[building.id];
            return (
              <li key={building.id}>
                <button
                  type="button"
                  onClick={() => open(building.id)}
                  style={{
                    width: '100%', textAlign: 'left', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: 14,
                    padding: '16px 18px', borderRadius: 6,
                    background: C.card,
                    border: `1px solid ${building.id === activeId ? C.red : C.border}`,
                  }}
                >
                  <span style={{ width: 52, height: 52, borderRadius: 6, background: '#2C3E50', color: '#FFFFFF', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Users size={14} aria-hidden="true" />
                    <strong style={{ fontSize: 17, lineHeight: 1.1 }}>{count === undefined ? '…' : count === null ? '—' : count}</strong>
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: 15, color: C.text }}>{building.name}</strong>
                    <small style={{ color: C.muted }}>
                      {[building.address, building.city].filter(Boolean).join(', ') || 'Adresse non précisée'}
                    </small>
                    <small style={{ display: 'block', color: C.muted, marginTop: 2 }}>
                      {count === null ? 'Registre non activé pour ce bâtiment' : 'personnes présentes'}
                    </small>
                  </span>
                  <ChevronRight size={18} color={C.muted} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </PortalLayout>
  );
}
