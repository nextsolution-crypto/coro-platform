'use client';
import { sessionMarker } from '@/lib/session';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileText, Search } from 'lucide-react';
import AppLayout from '@/components/layout/AppLayout';
import api from '@/lib/api';
import { useAuthStore } from '@/stores/auth.store';

type Report = { id: string; reportVersion: number; status: 'GENERATING' | 'FINALIZED'; generatorVersion: string; generatedAt: string; supersessionReason: string | null };
type SearchResult = { reference: string; reviewVersion: number; status: string; reports: Report[] };
type Row = {
  reference: string;
  reviewVersion: number;
  status: string;
  organizationName: string | null;
  buildingName: string | null;
  source: 'INCIDENT' | 'EXERCISE' | 'POPULATION' | 'OTHER';
  finalizedAt: string | null;
  updatedAt: string;
  reportCount: number;
  latestReport: { reportVersion: number; status: string } | null;
};

const C = { bg: '#F8F9FA', card: '#FFFFFF', border: '#DEE2E6', red: '#C0392B', text: '#2C3E50', muted: '#6C757D', faint: '#ADB5BD', green: '#1E7A46', greenSoft: '#E8F5EC', amber: '#B9770E', amberSoft: '#FEF5E7' };
const REVIEW_STATUS: Record<string, { label: string; color: string; bg: string }> = {
  DRAFT: { label: 'Brouillon', color: C.muted, bg: '#F1F3F5' },
  IN_REVIEW: { label: 'En révision', color: C.amber, bg: C.amberSoft },
  FINALIZED: { label: 'Finalisé', color: C.green, bg: C.greenSoft },
};
const SOURCE: Record<string, string> = { INCIDENT: 'Incident', EXERCISE: 'Exercice', POPULATION: 'Population', OTHER: 'Autre' };
const REPORT_STATUS: Record<string, string> = { GENERATING: 'En cours de production', FINALIZED: 'Finalisé' };
const card: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18 };
const th: React.CSSProperties = { textAlign: 'left', fontSize: 12, fontWeight: 600, color: C.muted, padding: '8px 10px', borderBottom: `1px solid ${C.border}`, background: C.bg };
const td: React.CSSProperties = { padding: '8px 10px', borderBottom: '1px solid #F1F3F5', fontSize: 14, color: C.text, verticalAlign: 'top' };
const btn = (primary: boolean, disabled = false): React.CSSProperties => ({ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 4, border: primary ? 'none' : `1px solid ${C.border}`, background: primary ? C.red : C.card, color: primary ? '#FFFFFF' : C.text, fontWeight: 600, fontSize: 14, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.6 : 1 });
const date = (value: string | null) => (value ? new Date(value).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export default function RexReportsAdminPage() {
  const router = useRouter();
  const { user, isAuthenticated, initAuth } = useAuthStore();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState('');
  const [reference, setReference] = useState('');
  const [result, setResult] = useState<SearchResult | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { initAuth(); }, [initAuth]);
  useEffect(() => {
    if (isAuthenticated && user?.role !== 'SUPER_ADMIN') router.replace('/dashboard');
    if (!isAuthenticated && !sessionMarker()) router.replace('/login');
  }, [isAuthenticated, user, router]);

  const loadList = useCallback(async () => {
    try { setRows((await api.get<Row[]>('/admin/operational-review-reports')).data); }
    catch { setRows([]); setError('La liste des REX est indisponible pour le moment.'); }
  }, []);
  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'SUPER_ADMIN') return;
    const timer = setTimeout(() => void loadList(), 0);
    return () => clearTimeout(timer);
  }, [isAuthenticated, user, loadList]);

  async function search(value = reference) {
    if (!value.trim()) return;
    setReference(value);
    setBusy(true); setError(''); setResult(null); setSourceId(null); setConfirming(false);
    try {
      const response = await api.get<SearchResult>(`/admin/operational-review-reports/by-reference/${encodeURIComponent(value.trim())}`);
      setResult(response.data);
    } catch { setError('REX introuvable ou consultation indisponible.'); }
    finally { setBusy(false); }
  }

  async function supersede() {
    if (!sourceId || !comment.trim() || busy) return;
    setBusy(true); setError('');
    try {
      await api.post(`/admin/operational-review-reports/${encodeURIComponent(sourceId)}/supersede`, {
        reason: 'TECHNICAL_CORRECTION', comment: comment.trim(),
      });
      setConfirming(false); setComment('');
      await search();
      void loadList();
    } catch { setError('La version corrigée n’a pas pu être créée. Actualisez pour vérifier son état avant de réessayer.'); setBusy(false); }
  }

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (rows ?? []).filter((r) => !q || [r.reference, r.organizationName, r.buildingName].some((v) => (v ?? '').toLowerCase().includes(q)));
  }, [rows, filter]);
  const counts = useMemo(() => ({
    total: rows?.length ?? 0,
    finalized: rows?.filter((r) => r.status === 'FINALIZED').length ?? 0,
    pending: rows?.filter((r) => r.status !== 'FINALIZED').length ?? 0,
  }), [rows]);

  if (!isAuthenticated || user?.role !== 'SUPER_ADMIN') return null;
  return <AppLayout>
    <main style={{ background: C.bg, minHeight: '100%', padding: '24px 24px 40px' }}>
      <div style={{ maxWidth: 1300, margin: '0 auto', display: 'grid', gap: 16 }}>
        <header>
          <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Plateforme</p>
          <h1 style={{ margin: '4px 0 0', fontSize: 26, fontWeight: 700, color: C.text }}>Rapports REX</h1>
          <p style={{ margin: '6px 0 0', fontSize: 14, color: C.muted, maxWidth: 900 }}>
            Les retours d’expérience (REX) produits par les clients après un incident, un exercice ou une alerte Population. Vous voyez leur état et leurs rapports PDF, jamais leur contenu, qui reste confidentiel au client. Si un PDF est défectueux, créez-en une version corrigée : l’ancienne est conservée intacte.
          </p>
        </header>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          {[['REX récents', counts.total], ['Finalisés', counts.finalized], ['En cours', counts.pending]].map(([label, value]) => (
            <div key={label} style={card}><div style={{ fontSize: 12, color: C.muted }}>{label}</div><div style={{ fontSize: 24, fontWeight: 700, color: C.text }}>{value}</div></div>
          ))}
        </div>

        {error && <p role="alert" style={{ margin: 0, padding: 10, borderRadius: 6, background: '#FDEDEC', color: C.red, fontSize: 14 }}>{error}</p>}

        <section style={card} aria-labelledby="rex-list">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <h2 id="rex-list" style={{ margin: 0, fontSize: 17, color: C.text }}>REX récents</h2>
            <form onSubmit={(event) => { event.preventDefault(); void search(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input aria-label="Filtrer" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filtrer : référence, organisation, bâtiment" style={{ minWidth: 260, padding: '8px 10px', borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14 }} />
              <label htmlFor="rex-reference" style={{ fontSize: 13, color: C.muted }}>Référence REX</label>
              <input id="rex-reference" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="REX-2026-000001" style={{ minWidth: 170, padding: '8px 10px', borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14 }} />
              <button type="submit" disabled={busy || !reference.trim()} style={btn(false, busy || !reference.trim())}><Search size={16} aria-hidden="true" /> Rechercher</button>
            </form>
          </div>
          {rows === null && <p style={{ margin: 0, color: C.muted, fontSize: 14 }}>Chargement…</p>}
          {rows !== null && visible.length === 0 && <p style={{ margin: 0, color: C.muted, fontSize: 14 }}>Aucun REX pour l’instant.</p>}
          {visible.length > 0 && <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Référence', 'Organisation', 'Bâtiment', 'Origine', 'État', 'Rapport PDF', 'Mis à jour', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {visible.map((r) => {
                  const st = REVIEW_STATUS[r.status] ?? REVIEW_STATUS.DRAFT;
                  return <tr key={r.reference}>
                    <td style={td}><strong>{r.reference}</strong>{r.reviewVersion > 1 && <div style={{ fontSize: 12, color: C.muted }}>Version {r.reviewVersion}</div>}</td>
                    <td style={td}>{r.organizationName ?? '—'}</td>
                    <td style={td}>{r.buildingName ?? '—'}</td>
                    <td style={td}>{SOURCE[r.source]}</td>
                    <td style={td}><span style={{ fontSize: 12, fontWeight: 700, padding: '2px 8px', borderRadius: 4, color: st.color, background: st.bg }}>{st.label}</span></td>
                    <td style={td}>{r.latestReport ? `R${r.latestReport.reportVersion} · ${REPORT_STATUS[r.latestReport.status] ?? r.latestReport.status}` : r.status === 'FINALIZED' ? 'Aucun' : '—'}</td>
                    <td style={td}>{date(r.finalizedAt ?? r.updatedAt)}</td>
                    <td style={td}>{r.reportCount > 0 && <button type="button" onClick={() => void search(r.reference)} style={{ border: 'none', background: 'none', color: C.red, fontWeight: 600, fontSize: 13, cursor: 'pointer', padding: 0 }}>Gérer les rapports →</button>}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>}
        </section>

        {result && <section aria-label="Versions du rapport" style={card}>
          <h2 style={{ margin: '0 0 4px', fontSize: 17, color: C.text }}>{result.reference}</h2>
          <p style={{ margin: '0 0 8px', fontSize: 14, color: C.muted }}>Version du REX : {result.reviewVersion} · {(REVIEW_STATUS[result.status] ?? REVIEW_STATUS.DRAFT).label}</p>
          {result.reports.length === 0 && <p style={{ margin: 0, fontSize: 14 }}>Aucun rapport généré.</p>}
          {result.reports.map((report) => <div key={report.id} style={{ borderTop: `1px solid ${C.border}`, padding: '12px 0' }}>
            <strong>Rapport R{report.reportVersion}</strong> · {REPORT_STATUS[report.status] ?? report.status}
            <div style={{ fontSize: 13, color: C.muted }}>Produit le {new Date(report.generatedAt).toLocaleString('fr-CA')} · {report.generatorVersion}</div>
            {report.supersessionReason && <div style={{ fontSize: 13, color: C.amber }}>Version corrigée (correction technique)</div>}
            {report.status === 'FINALIZED' && !result.reports.some((candidate) => candidate.reportVersion > report.reportVersion) &&
              <button type="button" disabled={busy} onClick={() => { setSourceId(report.id); setConfirming(true); setError(''); }} style={{ ...btn(false, busy), marginTop: 8 }}><FileText size={16} aria-hidden="true" /> Créer une version corrigée</button>}
          </div>)}
        </section>}

        {confirming && sourceId && <section aria-label="Confirmer la supersession" style={{ ...card, borderTop: `3px solid ${C.red}` }}>
          <h2 style={{ margin: '0 0 6px', fontSize: 17, color: C.text }}>Créer une nouvelle version du rapport ?</h2>
          <p style={{ margin: '0 0 6px', fontSize: 14 }}>Le rapport actuel restera conservé et immuable. La nouvelle version reprend le même contenu historique, produit avec le gabarit actuel.</p>
          <p style={{ margin: '0 0 10px', fontSize: 14, color: C.muted }}>Motif : correction technique</p>
          <label htmlFor="supersession-comment" style={{ fontSize: 13, color: C.muted }}>Commentaire obligatoire</label>
          <textarea id="supersession-comment" value={comment} onChange={(event) => setComment(event.target.value)} maxLength={1000} required rows={3} style={{ display: 'block', width: '100%', margin: '6px 0 14px', padding: 8, borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14 }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)} style={btn(false, busy)}>Annuler</button>
            <button type="button" disabled={busy || !comment.trim()} onClick={() => void supersede()} style={btn(true, busy || !comment.trim())}><FileText size={16} aria-hidden="true" /> Créer la version</button>
          </div>
        </section>}
      </div>
    </main>
  </AppLayout>;
}
