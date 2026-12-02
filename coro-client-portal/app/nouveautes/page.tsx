'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import PortalLayout from '../components/PortalLayout';
import { apiGet, getUser } from '../store/auth';

interface NewsEntry {
  id: string;
  title: string;
  description: string;
  entryDate: string;
  kind: string;
}

const KIND: Record<string, { label: string; color: string; bg: string }> = {
  NEW: { label: 'Nouveau', color: '#1E8449', bg: '#EAFAF1' },
  IMPROVED: { label: 'Amélioration', color: '#2471A3', bg: '#EBF5FB' },
  FIXED: { label: 'Correction', color: '#B9770E', bg: '#FEF9E7' },
};

export default function PortalNewsPage() {
  const router = useRouter();
  const [entries, setEntries] = useState<NewsEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!getUser()) { router.replace('/login'); return; }
    apiGet('/client-portal/whats-new')
      .then((res: NewsEntry[]) => setEntries(res || []))
      .catch(() => setError('Impossible de charger les nouveautés.'))
      .finally(() => setLoading(false));
  }, [router]);

  return (
    <PortalLayout>
      <header style={{ marginBottom: 24 }}>
        <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 700, color: '#ADB5BD', textTransform: 'uppercase', letterSpacing: '0.08em' }}>CORO</p>
        <h1 className="coro-title" style={{ margin: 0, fontSize: 'clamp(24px, 5vw, 28px)', fontWeight: 800, color: '#2C3E50' }}>Nouveautés</h1>
        <p style={{ margin: '6px 0 0', fontSize: 14, color: '#6C757D' }}>Ce qui a changé récemment dans votre portail.</p>
      </header>
      {loading && <p className="animate-pulse" style={{ color: '#ADB5BD', fontSize: 14 }}>Chargement…</p>}
      {error && <p style={{ color: '#C0392B', fontSize: 14 }}>{error}</p>}
      {!loading && !error && entries.length === 0 && (
        <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 32, textAlign: 'center' }}>
          <p style={{ margin: 0, color: '#ADB5BD', fontSize: 14 }}>Aucune nouveauté pour l’instant.</p>
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 820 }}>
        {entries.map(e => {
          const k = KIND[e.kind] || KIND.NEW;
          return (
            <article key={e.id} style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 4, backgroundColor: k.bg, color: k.color }}>{k.label}</span>
                <span style={{ fontSize: 12, color: '#ADB5BD' }}>
                  {new Date(e.entryDate).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' })}
                </span>
              </div>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#2C3E50' }}>{e.title}</h2>
              <p style={{ margin: '4px 0 0', fontSize: 14, color: '#6C757D', whiteSpace: 'pre-line' }}>{e.description}</p>
            </article>
          );
        })}
      </div>
    </PortalLayout>
  );
}
