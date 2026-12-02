'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';
import { CHANGELOG_KIND_STYLES } from '@/lib/changelog';

interface NewsEntry {
  id: string;
  title: string;
  description: string;
  entryDate: string;
  kind: string;
}

export default function NewsPage() {
  const [entries, setEntries] = useState<NewsEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/changelog/feed')
      .then(res => setEntries(res.data || []))
      .catch(() => setError('Impossible de charger les nouveautés.'))
      .finally(() => setLoading(false));
  }, []);

  // Regroupement par mois de publication.
  const months: { label: string; items: NewsEntry[] }[] = [];
  for (const e of entries) {
    const label = new Date(e.entryDate).toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' });
    const last = months[months.length - 1];
    if (last && last.label === label) last.items.push(e);
    else months.push({ label, items: [e] });
  }

  return (
    <AppLayout>
      <div className="mb-6">
        <h2 className="text-2xl font-semibold" style={{ color: '#2C3E50' }}>Nouveautés</h2>
        <p className="text-sm mt-1" style={{ color: '#6C757D' }}>Ce qui a changé récemment dans CORO.</p>
      </div>
      {loading && <p className="text-sm animate-pulse" style={{ color: '#ADB5BD' }}>Chargement…</p>}
      {error && <p className="text-sm" style={{ color: '#C0392B' }}>{error}</p>}
      {!loading && !error && entries.length === 0 && (
        <div className="rounded-md p-8 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
          <p className="text-sm" style={{ color: '#ADB5BD' }}>Aucune nouveauté pour l’instant.</p>
        </div>
      )}
      <div className="space-y-6" style={{ maxWidth: 820 }}>
        {months.map(m => (
          <section key={m.label}>
            <p className="text-xs font-bold uppercase tracking-wide mb-2" style={{ color: '#ADB5BD' }}>{m.label}</p>
            <div className="space-y-3">
              {m.items.map(e => {
                const k = CHANGELOG_KIND_STYLES[e.kind] || CHANGELOG_KIND_STYLES.NEW;
                return (
                  <article key={e.id} className="rounded-md p-4" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs px-2 py-0.5 rounded" style={{ backgroundColor: k.bg, color: k.color }}>{k.label}</span>
                      <span className="text-xs" style={{ color: '#ADB5BD' }}>
                        {new Date(e.entryDate).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long' })}
                      </span>
                    </div>
                    <h3 className="font-semibold text-sm" style={{ color: '#2C3E50' }}>{e.title}</h3>
                    <p className="text-sm mt-1 whitespace-pre-line" style={{ color: '#6C757D' }}>{e.description}</p>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </AppLayout>
  );
}
