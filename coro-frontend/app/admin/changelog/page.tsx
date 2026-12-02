'use client';
import { sessionMarker } from '@/lib/session';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';
import { CHANGELOG_AUDIENCE_LABELS, CHANGELOG_KIND_STYLES } from '@/lib/changelog';

interface ChangelogEntry {
  id: string;
  title: string;
  description: string;
  entryDate: string;
  audience: string;
  kind: string;
  notifiedAt?: string | null;
}

const today = () => new Date().toISOString().split('T')[0];
const emptyForm = () => ({ title: '', description: '', entryDate: today(), audience: 'ALL', kind: 'NEW', notify: true });

export default function ChangelogAdminPage() {
  const router = useRouter();
  const { user, isAuthenticated, initAuth } = useAuthStore();

  const [entries, setEntries] = useState<ChangelogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null); // 'new' pour une création
  const [form, setForm] = useState(emptyForm());
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  useEffect(() => { initAuth(); }, []);

  useEffect(() => {
    if (isAuthenticated) {
      if (user?.role !== 'SUPER_ADMIN') { router.push('/dashboard'); return; }
      fetchData();
    } else if (!sessionMarker()) {
      router.push('/login');
    }
  }, [isAuthenticated, user]);

  const fetchData = async () => {
    try {
      const res = await api.get('/changelog');
      setEntries(res.data || []);
    } catch (err) {
      console.error(err);
      setError('Impossible de charger les nouveautés.');
    } finally {
      setLoading(false);
    }
  };

  const startNew = () => { setForm(emptyForm()); setEditingId('new'); setError(''); setInfo(''); };
  const startEdit = (e: ChangelogEntry) => {
    setForm({ title: e.title, description: e.description, entryDate: e.entryDate.slice(0, 10), audience: e.audience, kind: e.kind, notify: false });
    setEditingId(e.id); setError(''); setInfo('');
  };

  const save = async () => {
    if (!form.title.trim() || !form.description.trim()) { setError('Titre et description sont obligatoires.'); return; }
    setBusy(true); setError(''); setInfo('');
    try {
      const res = editingId === 'new'
        ? await api.post('/changelog', form)
        : await api.put(`/changelog/${editingId}`, form);
      const notified = res.data?.notified || 0;
      setInfo(notified > 0 ? `Publié. ${notified} conseiller${notified > 1 ? 's ont' : ' a'} reçu une notification.` : 'Enregistré.');
      setEditingId(null);
      await fetchData();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Erreur lors de l’enregistrement.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true); setError('');
    try {
      await api.delete(`/changelog/${id}`);
      setConfirmDelete(null);
      await fetchData();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Erreur lors de la suppression.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <AppLayout><div className="text-center py-12"><p className="text-sm animate-pulse" style={{ color: '#ADB5BD' }}>Chargement...</p></div></AppLayout>;
  }

  const inputStyle = { border: '1px solid #DEE2E6', color: '#2C3E50', backgroundColor: '#FFFFFF' };
  const future = form.entryDate > today();

  const editor = (
    <div className="rounded-md p-5 mb-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #AED6F1' }}>
      <h3 className="font-semibold mb-4" style={{ color: '#2C3E50' }}>{editingId === 'new' ? 'Nouvelle nouveauté' : 'Modifier la nouveauté'}</h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
        <div className="md:col-span-2">
          <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Titre</label>
          <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} maxLength={160}
            placeholder="ex. La carte globale affiche chaque bâtiment" className="w-full text-sm rounded px-3 py-2 focus:outline-none" style={inputStyle} />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Date de publication</label>
          <input type="date" value={form.entryDate} onChange={e => setForm({ ...form, entryDate: e.target.value })}
            className="w-full text-sm rounded px-3 py-2 focus:outline-none" style={inputStyle} />
        </div>
      </div>
      <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Description</label>
      <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} rows={4} maxLength={4000}
        placeholder="Ce qui change pour l’utilisateur, en une ou deux phrases simples."
        className="w-full text-sm rounded px-3 py-2 focus:outline-none mb-3" style={inputStyle} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
        <div>
          <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Visible par</label>
          <div className="flex flex-wrap gap-2">
            {Object.entries(CHANGELOG_AUDIENCE_LABELS).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setForm({ ...form, audience: k })}
                className="text-sm px-3 py-1.5 rounded"
                style={{ cursor: 'pointer', backgroundColor: form.audience === k ? '#2C3E50' : '#FFFFFF', color: form.audience === k ? '#FFFFFF' : '#2C3E50', border: '1px solid #DEE2E6' }}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Type</label>
          <div className="flex flex-wrap gap-2">
            {Object.entries(CHANGELOG_KIND_STYLES).map(([k, s]) => (
              <button key={k} type="button" onClick={() => setForm({ ...form, kind: k })}
                className="text-sm px-3 py-1.5 rounded"
                style={{ cursor: 'pointer', backgroundColor: form.kind === k ? s.bg : '#FFFFFF', color: form.kind === k ? s.color : '#6C757D', border: `1px solid ${form.kind === k ? s.color : '#DEE2E6'}` }}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {form.audience !== 'CLIENTS' && (
        <label className="flex items-center gap-2 text-sm mb-1" style={{ color: '#2C3E50' }}>
          <input type="checkbox" checked={form.notify} onChange={e => setForm({ ...form, notify: e.target.checked })} />
          Envoyer une notification aux conseillers (cloche de l’app), une seule fois
        </label>
      )}
      <p className="text-xs mb-4" style={{ color: '#6C757D' }}>
        {form.audience !== 'ADVISORS' && 'Côté portail client, la nouveauté apparaît dans les notifications pendant 14 jours et reste dans la page « Nouveautés ». '}
        {future && 'Date future : la nouveauté restera invisible jusqu’à cette date et aucune notification ne partira maintenant.'}
      </p>
      <div className="flex gap-2">
        <button onClick={save} disabled={busy} className="text-sm px-4 py-2 rounded text-white disabled:opacity-50" style={{ backgroundColor: '#C0392B' }}>
          {busy ? 'Enregistrement…' : editingId === 'new' ? 'Publier' : 'Enregistrer'}
        </button>
        <button onClick={() => setEditingId(null)} className="text-sm px-4 py-2 rounded" style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}>Annuler</button>
      </div>
    </div>
  );

  return (
    <AppLayout>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-5">
        <div>
          <h2 className="text-2xl font-semibold" style={{ color: '#2C3E50' }}>Nouveautés à publier</h2>
          <p className="text-sm mt-1" style={{ color: '#6C757D', maxWidth: 720 }}>
            Annoncez ce qui change dans CORO. Les conseillers les voient dans <strong>Ressources → Nouveautés</strong> (et la cloche si vous les notifiez),
            les clients dans la page <strong>Nouveautés</strong> et les notifications du portail.
          </p>
        </div>
        {editingId === null && (
          <button onClick={startNew} className="text-white text-sm font-medium px-4 py-2 rounded" style={{ backgroundColor: '#C0392B', whiteSpace: 'nowrap' }}>
            + Nouvelle nouveauté
          </button>
        )}
      </div>

      {error && <div className="rounded p-3 mb-4 text-sm" style={{ backgroundColor: '#FDEDEC', color: '#C0392B', border: '1px solid #F1948A' }}>{error}</div>}
      {info && <div className="rounded p-3 mb-4 text-sm" style={{ backgroundColor: '#EAFAF1', color: '#1E8449', border: '1px solid #A9DFBF' }}>{info}</div>}

      {editingId !== null && editor}

      {entries.length === 0 ? (
        <div className="rounded-md p-8 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
          <p className="text-sm" style={{ color: '#ADB5BD' }}>Aucune nouveauté publiée pour l’instant.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map(e => {
            const k = CHANGELOG_KIND_STYLES[e.kind] || CHANGELOG_KIND_STYLES.NEW;
            const scheduled = e.entryDate.slice(0, 10) > today();
            return (
              <div key={e.id} className="rounded-md p-4" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
                <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="text-xs px-2 py-0.5 rounded" style={{ backgroundColor: k.bg, color: k.color }}>{k.label}</span>
                      <span className="text-xs px-2 py-0.5 rounded" style={{ backgroundColor: '#F8F9FA', color: '#6C757D', border: '1px solid #E9ECEF' }}>
                        {CHANGELOG_AUDIENCE_LABELS[e.audience] || e.audience}
                      </span>
                      <span className="text-xs" style={{ color: '#ADB5BD' }}>
                        {new Date(e.entryDate).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' })}
                        {scheduled && ' · programmée'}
                        {e.notifiedAt && ' · conseillers notifiés'}
                      </span>
                    </div>
                    <p className="font-semibold text-sm" style={{ color: '#2C3E50' }}>{e.title}</p>
                    <p className="text-sm mt-1 whitespace-pre-line" style={{ color: '#6C757D' }}>{e.description}</p>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {confirmDelete === e.id ? (
                      <>
                        <span className="text-xs" style={{ color: '#C0392B' }}>Supprimer définitivement ?</span>
                        <button onClick={() => remove(e.id)} disabled={busy} className="text-xs px-2 py-1 rounded text-white" style={{ backgroundColor: '#C0392B' }}>Supprimer</button>
                        <button onClick={() => setConfirmDelete(null)} className="text-xs px-2 py-1 rounded" style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}>Annuler</button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => startEdit(e)} className="text-xs px-2 py-1 rounded" style={{ border: '1px solid #DEE2E6', color: '#2980B9' }}>Modifier</button>
                        <button onClick={() => setConfirmDelete(e.id)} className="text-xs px-2 py-1 rounded" style={{ border: '1px solid #DEE2E6', color: '#C0392B' }}>Supprimer</button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AppLayout>
  );
}
