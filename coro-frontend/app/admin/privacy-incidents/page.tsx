'use client';
import { sessionMarker } from '@/lib/session';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';

interface PrivacyIncident {
  id: string;
  reference: string;
  discoveredAt: string;
  occurredFrom: string | null;
  occurredTo: string | null;
  occurredDateUnknown: boolean;
  circumstances: string;
  informationConcerned: string;
  informationUnknownReason: string | null;
  personsAffected: number | null;
  personsAffectedEstimated: boolean;
  seriousRisk: 'UNDETERMINED' | 'NO' | 'YES';
  riskAssessment: string | null;
  caiNotifiedAt: string | null;
  personsNotifiedAt: string | null;
  publicNoticeAt: string | null;
  publicNoticeReason: string | null;
  measures: string | null;
  status: 'OPEN' | 'CLOSED';
  closedAt: string | null;
  retentionUntil: string;
  missing: string[];
}

const RISK: Record<string, { label: string; color: string; bg: string }> = {
  UNDETERMINED: { label: 'Risque à évaluer', color: '#B9770E', bg: '#FEF9E7' },
  NO: { label: 'Pas de risque sérieux', color: '#1E8449', bg: '#EAFAF1' },
  YES: { label: 'Risque de préjudice sérieux', color: '#C0392B', bg: '#FDEDEC' },
};

const today = () => new Date().toISOString().slice(0, 10);
const day = (v: string | null) => (v ? v.slice(0, 10) : '');
const fmt = (v: string | null) => (v ? new Date(v).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');

const emptyForm = () => ({
  discoveredAt: today(), occurredFrom: '', occurredTo: '', occurredDateUnknown: false,
  circumstances: '', informationConcerned: '', informationUnknownReason: '',
  personsAffected: '' as string, personsAffectedEstimated: false,
  seriousRisk: 'UNDETERMINED', riskAssessment: '',
  caiNotifiedAt: '', personsNotifiedAt: '', publicNoticeAt: '', publicNoticeReason: '',
  measures: '', status: 'OPEN',
});

export default function PrivacyIncidentsPage() {
  const router = useRouter();
  const { user, isAuthenticated, initAuth } = useAuthStore();
  const [rows, setRows] = useState<PrivacyIncident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // 'new' ou id
  const [form, setForm] = useState(emptyForm());

  useEffect(() => { initAuth(); }, []);
  useEffect(() => {
    if (isAuthenticated) {
      if (user?.role !== 'SUPER_ADMIN') { router.push('/dashboard'); return; }
      load();
    } else if (!sessionMarker()) router.push('/login');
  }, [isAuthenticated, user]);

  const load = async () => {
    try {
      const res = await api.get('/admin/v1/privacy-incidents');
      setRows(res.data || []);
    } catch {
      setError('Impossible de charger le registre.');
    } finally {
      setLoading(false);
    }
  };

  const startNew = () => { setForm(emptyForm()); setEditing('new'); setError(''); };
  const startEdit = (r: PrivacyIncident) => {
    setForm({
      discoveredAt: day(r.discoveredAt), occurredFrom: day(r.occurredFrom), occurredTo: day(r.occurredTo),
      occurredDateUnknown: r.occurredDateUnknown, circumstances: r.circumstances, informationConcerned: r.informationConcerned,
      informationUnknownReason: r.informationUnknownReason || '', personsAffected: r.personsAffected === null ? '' : String(r.personsAffected),
      personsAffectedEstimated: r.personsAffectedEstimated, seriousRisk: r.seriousRisk, riskAssessment: r.riskAssessment || '',
      caiNotifiedAt: day(r.caiNotifiedAt), personsNotifiedAt: day(r.personsNotifiedAt), publicNoticeAt: day(r.publicNoticeAt),
      publicNoticeReason: r.publicNoticeReason || '', measures: r.measures || '', status: r.status,
    });
    setEditing(r.id); setError('');
  };

  const save = async () => {
    setBusy(true); setError('');
    const payload = {
      ...form,
      occurredFrom: form.occurredFrom || null, occurredTo: form.occurredTo || null,
      caiNotifiedAt: form.caiNotifiedAt || null, personsNotifiedAt: form.personsNotifiedAt || null, publicNoticeAt: form.publicNoticeAt || null,
      personsAffected: form.personsAffected === '' ? null : Number(form.personsAffected),
    };
    try {
      if (editing === 'new') await api.post('/admin/v1/privacy-incidents', payload);
      else await api.patch(`/admin/v1/privacy-incidents/${editing}`, payload);
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    try {
      const res = await api.get('/admin/v1/privacy-incidents/export', { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `registre-incidents-confidentialite-${today()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Export impossible pour le moment.');
    }
  };

  const input = { border: '1px solid #DEE2E6', color: '#2C3E50', backgroundColor: '#FFFFFF' };
  const label = 'block text-xs font-semibold mb-1 uppercase';
  const set = (k: string, v: unknown) => setForm(f => ({ ...f, [k]: v }));

  const editor = (
    <div className="rounded-md p-5 mb-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #AED6F1' }}>
      <h3 className="font-semibold mb-4" style={{ color: '#2C3E50' }}>{editing === 'new' ? 'Consigner un incident' : 'Mettre à jour l’incident'}</h3>

      <p className="text-xs font-bold uppercase mb-2" style={{ color: '#ADB5BD' }}>1. L’incident</p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
        <div>
          <label className={label} style={{ color: '#6C757D' }}>Pris connaissance le *</label>
          <input type="date" value={form.discoveredAt} onChange={e => set('discoveredAt', e.target.value)} className="w-full text-sm rounded px-3 py-2" style={input} />
        </div>
        <div>
          <label className={label} style={{ color: '#6C757D' }}>Survenu du</label>
          <input type="date" value={form.occurredFrom} disabled={form.occurredDateUnknown} onChange={e => set('occurredFrom', e.target.value)} className="w-full text-sm rounded px-3 py-2" style={input} />
        </div>
        <div>
          <label className={label} style={{ color: '#6C757D' }}>Au (si période)</label>
          <input type="date" value={form.occurredTo} disabled={form.occurredDateUnknown} onChange={e => set('occurredTo', e.target.value)} className="w-full text-sm rounded px-3 py-2" style={input} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm mb-3" style={{ color: '#2C3E50' }}>
        <input type="checkbox" checked={form.occurredDateUnknown} onChange={e => set('occurredDateUnknown', e.target.checked)} /> Date de l’incident inconnue
      </label>
      <label className={label} style={{ color: '#6C757D' }}>Circonstances *</label>
      <textarea rows={3} value={form.circumstances} onChange={e => set('circumstances', e.target.value)}
        placeholder="Ce qui s’est passé : accès, utilisation, communication ou perte non autorisés, et comment c’est arrivé."
        className="w-full text-sm rounded px-3 py-2 mb-3" style={input} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
        <div>
          <label className={label} style={{ color: '#6C757D' }}>Renseignements visés *</label>
          <textarea rows={3} value={form.informationConcerned} onChange={e => set('informationConcerned', e.target.value)}
            placeholder="ex. nom, téléphone et courriel des membres d’une équipe d’urgence" className="w-full text-sm rounded px-3 py-2" style={input} />
        </div>
        <div>
          <label className={label} style={{ color: '#6C757D' }}>Si inconnus : pourquoi</label>
          <textarea rows={3} value={form.informationUnknownReason} onChange={e => set('informationUnknownReason', e.target.value)} className="w-full text-sm rounded px-3 py-2" style={input} />
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-4 mb-4">
        <div>
          <label className={label} style={{ color: '#6C757D' }}>Personnes concernées</label>
          <input type="number" min={0} value={form.personsAffected} onChange={e => set('personsAffected', e.target.value)} className="text-sm rounded px-3 py-2 w-40" style={input} />
        </div>
        <label className="flex items-center gap-2 text-sm pb-2" style={{ color: '#2C3E50' }}>
          <input type="checkbox" checked={form.personsAffectedEstimated} onChange={e => set('personsAffectedEstimated', e.target.checked)} /> Nombre approximatif
        </label>
      </div>

      <p className="text-xs font-bold uppercase mb-2" style={{ color: '#ADB5BD' }}>2. Risque de préjudice sérieux</p>
      <div className="flex flex-wrap gap-2 mb-2">
        {Object.entries(RISK).map(([k, r]) => (
          <button key={k} type="button" onClick={() => set('seriousRisk', k)} className="text-sm px-3 py-1.5 rounded"
            style={{ cursor: 'pointer', backgroundColor: form.seriousRisk === k ? r.bg : '#FFFFFF', color: form.seriousRisk === k ? r.color : '#6C757D', border: `1px solid ${form.seriousRisk === k ? r.color : '#DEE2E6'}` }}>
            {r.label}
          </button>
        ))}
      </div>
      <textarea rows={3} value={form.riskAssessment} onChange={e => set('riskAssessment', e.target.value)}
        placeholder="Justification : sensibilité des renseignements, conséquences possibles de leur utilisation, probabilité qu’ils soient utilisés à des fins préjudiciables."
        className="w-full text-sm rounded px-3 py-2 mb-4" style={input} />

      <p className="text-xs font-bold uppercase mb-2" style={{ color: '#ADB5BD' }}>3. Avis et mesures</p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
        <div>
          <label className={label} style={{ color: '#6C757D' }}>Avis à la Commission (CAI)</label>
          <input type="date" value={form.caiNotifiedAt} onChange={e => set('caiNotifiedAt', e.target.value)} className="w-full text-sm rounded px-3 py-2" style={input} />
        </div>
        <div>
          <label className={label} style={{ color: '#6C757D' }}>Avis aux personnes</label>
          <input type="date" value={form.personsNotifiedAt} onChange={e => set('personsNotifiedAt', e.target.value)} className="w-full text-sm rounded px-3 py-2" style={input} />
        </div>
        <div>
          <label className={label} style={{ color: '#6C757D' }}>Avis public</label>
          <input type="date" value={form.publicNoticeAt} onChange={e => set('publicNoticeAt', e.target.value)} className="w-full text-sm rounded px-3 py-2" style={input} />
        </div>
      </div>
      {form.publicNoticeAt && (
        <input value={form.publicNoticeReason} onChange={e => set('publicNoticeReason', e.target.value)}
          placeholder="Raison de l’avis public" className="w-full text-sm rounded px-3 py-2 mb-3" style={input} />
      )}
      <label className={label} style={{ color: '#6C757D' }}>Mesures prises</label>
      <textarea rows={3} value={form.measures} onChange={e => set('measures', e.target.value)}
        placeholder="Mesures prises, après la prise de connaissance, pour diminuer le risque de préjudice et éviter qu’un tel incident se reproduise."
        className="w-full text-sm rounded px-3 py-2 mb-3" style={input} />
      <label className="flex items-center gap-2 text-sm mb-4" style={{ color: '#2C3E50' }}>
        <input type="checkbox" checked={form.status === 'CLOSED'} onChange={e => set('status', e.target.checked ? 'CLOSED' : 'OPEN')} /> Incident traité (fermé)
      </label>

      <div className="flex gap-2">
        <button onClick={save} disabled={busy} className="text-sm px-4 py-2 rounded text-white disabled:opacity-50" style={{ backgroundColor: '#C0392B' }}>
          {busy ? 'Enregistrement…' : 'Enregistrer au registre'}
        </button>
        <button onClick={() => setEditing(null)} className="text-sm px-4 py-2 rounded" style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}>Annuler</button>
      </div>
    </div>
  );

  return (
    <AppLayout>
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 mb-5">
        <div>
          <h2 className="text-2xl font-semibold" style={{ color: '#2C3E50' }}>Registre des incidents de confidentialité</h2>
          <p className="text-sm mt-1" style={{ color: '#6C757D', maxWidth: 760 }}>
            Exigé par la Loi 25 : chaque incident (accès, utilisation, communication ou perte non autorisés de renseignements personnels)
            y est consigné, même sans risque sérieux. S’il y a un risque de préjudice sérieux, avisez avec diligence la Commission
            d’accès à l’information et les personnes concernées. Les entrées sont conservées au moins 5 ans et ne peuvent pas être supprimées.
          </p>
        </div>
        <div className="flex gap-2 flex-shrink-0">
          <button onClick={exportCsv} className="text-sm px-4 py-2 rounded" style={{ border: '1px solid #DEE2E6', color: '#2C3E50', backgroundColor: '#FFFFFF' }}>
            Exporter (CSV)
          </button>
          {editing === null && (
            <button onClick={startNew} className="text-sm px-4 py-2 rounded text-white" style={{ backgroundColor: '#C0392B' }}>+ Consigner un incident</button>
          )}
        </div>
      </div>

      {error && <div className="rounded p-3 mb-4 text-sm" style={{ backgroundColor: '#FDEDEC', color: '#C0392B', border: '1px solid #F1948A' }}>{error}</div>}
      {editing !== null && editor}

      {loading ? (
        <p className="text-sm animate-pulse" style={{ color: '#ADB5BD' }}>Chargement…</p>
      ) : rows.length === 0 ? (
        <div className="rounded-md p-8 text-center" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
          <p className="text-sm" style={{ color: '#6C757D' }}>Aucun incident de confidentialité consigné.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map(r => {
            const risk = RISK[r.seriousRisk] || RISK.UNDETERMINED;
            return (
              <div key={r.id} className="rounded-md p-4" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
                <div className="flex flex-col md:flex-row md:justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-mono text-xs font-bold" style={{ color: '#2C3E50' }}>{r.reference}</span>
                      <span className="text-xs px-2 py-0.5 rounded" style={{ backgroundColor: risk.bg, color: risk.color }}>{risk.label}</span>
                      <span className="text-xs px-2 py-0.5 rounded" style={{ backgroundColor: r.status === 'CLOSED' ? '#F8F9FA' : '#EBF5FB', color: r.status === 'CLOSED' ? '#6C757D' : '#2471A3' }}>
                        {r.status === 'CLOSED' ? `Fermé le ${fmt(r.closedAt)}` : 'Ouvert'}
                      </span>
                      <span className="text-xs" style={{ color: '#ADB5BD' }}>Pris connaissance le {fmt(r.discoveredAt)} · conserver jusqu’au {fmt(r.retentionUntil)}</span>
                    </div>
                    <p className="text-sm" style={{ color: '#2C3E50' }}>{r.circumstances}</p>
                    <p className="text-xs mt-1" style={{ color: '#6C757D' }}>
                      Renseignements : {r.informationConcerned}
                      {r.personsAffected !== null && ` · ${r.personsAffectedEstimated ? 'environ ' : ''}${r.personsAffected} personne${r.personsAffected > 1 ? 's' : ''}`}
                    </p>
                    {r.missing.length > 0 && (
                      <p className="text-xs mt-1" style={{ color: '#B9770E' }}>À compléter : {r.missing.join(' · ')}</p>
                    )}
                  </div>
                  <button onClick={() => startEdit(r)} className="text-xs px-3 py-1.5 rounded self-start" style={{ border: '1px solid #DEE2E6', color: '#2980B9' }}>Mettre à jour</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AppLayout>
  );
}
