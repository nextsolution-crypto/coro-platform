'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiDownload, apiGet, apiPost } from '../../store/auth';

/**
 * Rapports d'exercice publiés pour ce projet : consultation du PDF officiel,
 * approbation et signature, ou demande de correction — même principe que les plans.
 */

const C = { text: '#2C3E50', muted: '#6C757D', faint: '#ADB5BD', line: '#E9ECEF', red: '#C0392B', green: '#1E8449', greenBg: '#E9F7EF', amber: '#9A6700', amberBg: '#FFF8E1', redBg: '#FDEDEC' };

type Report = {
  id: string; typeLabel: string; activityLabel: string; buildingName: string; versionNumber: number;
  publishedAt: string; revisionInProgress: boolean; status: 'AWAITING' | 'SIGNED' | 'CHANGES_REQUESTED';
  myDecision: { decision: string; fullName: string; decidedAt: string } | null;
  decisions: Array<{ decision: string; fullName: string; comment: string | null; decidedAt: string }>;
};

const date = (v: string) => new Date(v).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' });
const btn = (primary = false, disabled = false): React.CSSProperties => ({
  minHeight: 44, padding: '0 16px', borderRadius: 4, fontWeight: 700, fontSize: 14, cursor: disabled ? 'not-allowed' : 'pointer',
  border: primary ? 'none' : `1px solid ${C.line}`, background: disabled ? C.faint : primary ? C.red : '#FFFFFF', color: primary ? '#FFFFFF' : C.text,
});

export default function ExerciseReportsSection({ projectId }: { projectId: string }) {
  const [reports, setReports] = useState<Report[]>([]);
  const [open, setOpen] = useState<{ report: Report; mode: 'SIGNED' | 'CHANGES_REQUESTED' } | null>(null);
  const [fullName, setFullName] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setReports(await apiGet(`/client-portal/exercise-reports?projectId=${encodeURIComponent(projectId)}`)); } catch { setReports([]); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  if (!reports.length) return null;

  async function download(report: Report) {
    setError('');
    try {
      const { blob, filename } = await apiDownload(`/client-portal/exercise-reports/${report.id}/pdf`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename; a.target = '_blank'; a.rel = 'noopener'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { setError('Le rapport n’a pas pu être téléchargé. Réessayez.'); }
  }

  async function submit() {
    if (!open) return;
    setBusy(true); setError('');
    try {
      await apiPost(`/client-portal/exercise-reports/${open.report.id}/decision`, { decision: open.mode, fullName, comment });
      setOpen(null); setComment(''); await load();
    } catch (e: any) { setError(e?.message || 'Votre réponse n’a pas pu être enregistrée.'); }
    finally { setBusy(false); }
  }

  const badge = (r: Report) => r.status === 'SIGNED'
    ? { label: 'Approuvé et signé', color: C.green, bg: C.greenBg }
    : r.status === 'CHANGES_REQUESTED'
      ? { label: r.revisionInProgress ? 'Correction en cours' : 'Correction demandée', color: C.red, bg: C.redBg }
      : { label: 'En attente de votre approbation', color: C.amber, bg: C.amberBg };

  return (
    <section style={{ background: '#FFFFFF', border: `1px solid ${C.line}`, borderRadius: 6, padding: 'clamp(14px, 3vw, 22px)', margin: '20px 0', color: C.text }}>
      <h2 style={{ fontSize: 18, margin: '0 0 4px' }}>Rapports d’exercice</h2>
      <p style={{ fontSize: 14, color: C.muted, margin: '0 0 14px' }}>Consultez le rapport officiel de chaque exercice, puis approuvez-le et signez-le, ou demandez une correction.</p>
      {error && <p role="alert" style={{ background: C.redBg, color: C.red, padding: '8px 12px', borderRadius: 4, fontSize: 14 }}>{error}</p>}
      <div style={{ display: 'grid', gap: 10 }}>
        {reports.map(r => {
          const b = badge(r);
          const canDecide = !r.myDecision && !r.revisionInProgress;
          return (
            <article key={r.id} style={{ border: `1px solid ${C.line}`, borderRadius: 6, padding: 14, minWidth: 0 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline', justifyContent: 'space-between' }}>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ fontSize: 15 }}>{r.activityLabel}</strong>
                  <div style={{ fontSize: 13, color: C.muted }}>{r.typeLabel} · {r.buildingName} · version {r.versionNumber} du {date(r.publishedAt)}</div>
                </div>
                <span style={{ fontSize: 12, fontWeight: 700, color: b.color, background: b.bg, borderRadius: 12, padding: '3px 10px' }}>{b.label}</span>
              </div>
              {r.decisions.map((d, i) => (
                <p key={i} style={{ fontSize: 13, color: C.muted, margin: '8px 0 0' }}>
                  {d.decision === 'SIGNED' ? '✓ Signé' : '✎ Correction demandée'} par <strong>{d.fullName}</strong> le {date(d.decidedAt)}{d.comment ? ` — « ${d.comment} »` : ''}
                </p>
              ))}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                <button style={btn()} onClick={() => void download(r)}>{r.status === 'SIGNED' ? 'Télécharger le rapport signé' : 'Consulter le rapport (PDF)'}</button>
                {canDecide && <>
                  <button style={btn()} onClick={() => { setOpen({ report: r, mode: 'CHANGES_REQUESTED' }); setError(''); }}>Demander une correction</button>
                  <button style={btn(true)} onClick={() => { setOpen({ report: r, mode: 'SIGNED' }); setError(''); }}>✓ Approuver et signer</button>
                </>}
              </div>
            </article>
          );
        })}
      </div>

      {open && (
        <div role="dialog" aria-modal="true" aria-label={open.mode === 'SIGNED' ? 'Approuver et signer le rapport' : 'Demander une correction'}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: '#FFFFFF', borderRadius: 6, width: '100%', maxWidth: 520, padding: 22, maxHeight: '90vh', overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: 18 }}>{open.mode === 'SIGNED' ? 'Approuver et signer le rapport' : 'Demander une correction'}</h3>
            <p style={{ fontSize: 14, color: C.muted, margin: '0 0 14px' }}>{open.report.activityLabel} — version {open.report.versionNumber}</p>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 4 }} htmlFor="er-name">Votre nom complet</label>
            <input id="er-name" value={fullName} onChange={e => setFullName(e.target.value)} maxLength={200} autoComplete="name"
              style={{ width: '100%', minHeight: 44, border: `1px solid ${C.line}`, borderRadius: 4, padding: '0 10px', fontSize: 15 }} />
            <label style={{ display: 'block', fontSize: 13, fontWeight: 700, margin: '12px 0 4px' }} htmlFor="er-comment">{open.mode === 'SIGNED' ? 'Commentaire (facultatif)' : 'Correction demandée'}</label>
            <textarea id="er-comment" value={comment} onChange={e => setComment(e.target.value)} maxLength={4000}
              style={{ width: '100%', minHeight: 100, border: `1px solid ${C.line}`, borderRadius: 4, padding: 10, fontSize: 15, fontFamily: 'inherit' }} />
            {open.mode === 'SIGNED' && <p style={{ fontSize: 12, color: C.muted, margin: '10px 0 0' }}>En signant, vous approuvez la version {open.report.versionNumber} de ce rapport. Votre nom, la date, l’heure et l’empreinte du document sont enregistrés et ajoutés au PDF officiel.</p>}
            {error && <p role="alert" style={{ color: C.red, fontSize: 13 }}>{error}</p>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
              <button style={btn()} onClick={() => setOpen(null)} disabled={busy}>Annuler</button>
              <button style={btn(true, busy || fullName.trim().length < 3 || (open.mode === 'CHANGES_REQUESTED' && comment.trim().length < 3))}
                disabled={busy || fullName.trim().length < 3 || (open.mode === 'CHANGES_REQUESTED' && comment.trim().length < 3)}
                onClick={() => void submit()}>
                {busy ? 'Envoi…' : open.mode === 'SIGNED' ? '✓ Signer' : 'Envoyer la demande'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
