'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Download, Eye, RefreshCw, Sparkles } from 'lucide-react';
import AppLayout from '@/components/layout/AppLayout';
import api from '@/lib/api';

const C = { text: '#2C3E50', muted: '#6C757D', faint: '#ADB5BD', border: '#E9ECEF', strong: '#DEE2E6', red: '#C0392B', green: '#1E8449', amber: '#9A6700', ai: '#3F51B5' };
const card: React.CSSProperties = { background: '#fff', border: `1px solid ${C.border}`, borderRadius: 6, padding: 16, marginBottom: 14 };
const input: React.CSSProperties = { width: '100%', minHeight: 40, padding: '8px 10px', border: `1px solid ${C.strong}`, borderRadius: 4, font: 'inherit', fontSize: 14, color: C.text, background: '#fff' };
const btn = (primary = false): React.CSSProperties => ({ minHeight: 40, padding: '8px 14px', borderRadius: 4, border: primary ? 0 : `1px solid ${C.strong}`, background: primary ? C.red : '#fff', color: primary ? '#fff' : C.text, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 });
const STATUS: Record<string, string> = { DRAFT: 'Brouillon', IN_REVIEW: 'En révision par un collègue', PUBLISHED: 'Publié au client' };
const CLIENT: Record<string, string> = { PENDING: 'En attente du client', SIGNED: 'Approuvé et signé par le client', CHANGES_REQUESTED: 'Correction demandée par le client' };

const lines = (v: string[] | undefined) => (v ?? []).join('\n');
const toList = (v: string) => v.split('\n').map((x) => x.trim()).filter(Boolean);

function Area({ label, value, onChange, disabled, rows = 4, hint }: { label: string; value: string; onChange: (v: string) => void; disabled: boolean; rows?: number; hint?: string }) {
  return <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700, marginBottom: 10 }}>{label}{hint && <span style={{ fontWeight: 400, color: C.muted }}>{hint}</span>}
    <textarea style={{ ...input, minHeight: rows * 22 }} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} /></label>;
}

export default function AnnualReviewPage() {
  return <Suspense fallback={<AppLayout><p style={{ padding: 40 }}>Chargement…</p></AppLayout>}><AnnualReview /></Suspense>;
}

function AnnualReview() {
  const { id: clientId } = useParams<{ id: string }>();
  const router = useRouter(); const search = useSearchParams();
  const year = Number(search.get('annee')) || new Date().getFullYear();
  const [review, setReview] = useState<any>(undefined);
  const [content, setContent] = useState<any>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [me, setMe] = useState<string>('');

  const load = useCallback(async () => {
    try {
      const raw = (await api.get(`/annual-reviews/clients/${clientId}/${year}`)).data;
      const r = raw && typeof raw === 'object' && raw.id ? raw : null;
      setReview(r); setContent(r?.content ?? null); setDirty(false); setError('');
    } catch (e: any) { setError(e?.response?.data?.message ?? 'Le bilan n’a pas pu être chargé.'); setReview(null); }
  }, [clientId, year]);
  useEffect(() => { void load(); api.get('/users/me').then((r) => setMe(r.data?.id ?? r.data?.userId ?? '')).catch(() => {}); }, [load]);
  const processing = review?.content?.meta?.aiStatus === 'PROCESSING';
  useEffect(() => { if (!processing) return; const t = window.setInterval(() => void load(), 5000); return () => window.clearInterval(t); }, [processing, load]);

  const draft = review?.status === 'DRAFT' && !processing;
  const producer = review && (review.createdById === me || review.reviewSubmittedById === me);
  const buildings: any[] = review?.computed?.buildings ?? [];
  const computed = review?.computed;

  function setGlobal(key: string, value: unknown) { setContent((c: any) => ({ ...c, global: { ...c.global, [key]: value } })); setDirty(true); }
  function setBuilding(id: string, key: string, value: string[]) { setContent((c: any) => ({ ...c, buildings: { ...c.buildings, [id]: { ...(c.buildings?.[id] ?? {}), [key]: value } } })); setDirty(true); }

  async function run(label: string, fn: () => Promise<any>) {
    setBusy(label); setError('');
    try { const r = await fn(); if (r?.data !== undefined) { setReview(r.data); setContent(r.data?.content ?? null); setDirty(false); } }
    catch (e: any) { setError(e?.response?.data?.message ?? 'L’action a échoué.'); }
    finally { setBusy(''); }
  }
  const save = () => run('save', () => api.put(`/annual-reviews/${review.id}`, { lockVersion: review.lockVersion, content }));
  const prepare = (redraft: boolean) => run('prepare', () => api.post(`/annual-reviews/clients/${clientId}/${year}/prepare`, { redraft }));
  const transition = (action: string, body: object = {}) => run(action, async () => {
    if (dirty && action === 'submit') { const saved = await api.put(`/annual-reviews/${review.id}`, { lockVersion: review.lockVersion, content }); return api.post(`/annual-reviews/${review.id}/${action}`, { lockVersion: saved.data.lockVersion, ...body }); }
    return api.post(`/annual-reviews/${review.id}/${action}`, { lockVersion: review.lockVersion, ...body });
  });
  async function pdf(path: string, name: string, open = false) {
    setBusy('pdf'); setError('');
    try { const r = await api.get(path, { responseType: 'blob' }); const url = URL.createObjectURL(r.data); const a = document.createElement('a'); a.href = url; a.download = name; if (open) { a.target = '_blank'; a.rel = 'noopener'; } a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); }
    catch { setError('Le PDF n’a pas pu être produit. Réessayez dans un moment.'); } finally { setBusy(''); }
  }

  const latest = review?.versions?.[0];
  const help = useMemo(() => !review ? '' : review.status === 'DRAFT' ? 'Relisez et corrigez les textes, regardez l’aperçu, puis soumettez le bilan à un collègue.' : review.status === 'IN_REVIEW' ? 'Un collègue (jamais le producteur) approuve le bilan, ce qui le publie au portail du client, ou le renvoie en correction.' : 'Le bilan est publié : les responsables corporatifs voient le bilan global et l’approuvent ; chaque gestionnaire voit le bilan de ses bâtiments.', [review]);

  return <AppLayout><main style={{ maxWidth: 1100, margin: '0 auto', padding: '24px 20px 60px', color: C.text }}>
    <button style={btn()} onClick={() => router.push(`/clients/${clientId}/avancement?annee=${year}`)}><ArrowLeft size={16} />Avancement</button>
    <header style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', margin: '18px 0' }}>
      <div><p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: C.faint, textTransform: 'uppercase', letterSpacing: '.08em' }}>Bilan annuel</p>
        <h1 style={{ margin: '4px 0 0', fontSize: 26, fontWeight: 800 }}>{computed?.clientName ?? 'Client'} — {year}</h1>
        {review && <p style={{ margin: '4px 0 0', fontSize: 14 }}><strong>{STATUS[review.status]}</strong>{latest ? ` · version ${latest.versionNumber} · ${CLIENT[latest.clientStatus]}` : ''}</p>}</div>
      {review && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button style={btn()} disabled={!!busy} onClick={() => void pdf(`/annual-reviews/${review.id}/preview`, `apercu-bilan-${year}.pdf`, true)}><Eye size={16} />Aperçu PDF</button>
        <button style={btn()} onClick={() => void load()}><RefreshCw size={16} />Actualiser</button>
      </div>}
    </header>
    {error && <p role="alert" style={{ ...card, borderColor: C.red, color: C.red }}>{error}</p>}

    {review === undefined ? <p role="status">Chargement…</p> : review === null ? <section style={card}>
      <h2 style={{ marginTop: 0, fontSize: 18 }}>Préparer le bilan {year}</h2>
      <p style={{ color: C.muted }}>CORO calcule l’avancement de tous les bâtiments, les exercices, les lacunes récurrentes, les correctifs techniques et l’évolution d’une année à l’autre, à partir des rapports publiés. CORO AI rédige ensuite le sommaire, les bons coups, les lacunes, les messages clés et une fiche par bâtiment. Vous relisez tout avant de soumettre le bilan à un collègue.</p>
      <p style={{ color: C.muted }}>Conseil : classez d’abord les lacunes des rapports de l’année (page Avancement, « Lacunes à classer »).</p>
      <button style={btn(true)} disabled={!!busy} onClick={() => void prepare(true)}><Sparkles size={16} />{busy === 'prepare' ? 'Préparation…' : 'Préparer le bilan'}</button>
    </section> : <>
      <section style={card}><h2 style={{ marginTop: 0, fontSize: 18 }}>Circuit d’approbation</h2>
        <p style={{ color: C.muted, marginTop: 0 }}>{help}</p>
        {review.status === 'DRAFT' && review.rejectionReason && <p style={{ color: C.red }}>Renvoyé en correction : {review.rejectionReason}</p>}
        {latest?.clientStatus === 'CHANGES_REQUESTED' && <p style={{ color: C.red }}>Le client demande une correction : {latest.decisions.filter((d: any) => d.decision === 'CHANGES_REQUESTED').map((d: any) => `${d.fullName} — « ${d.comment} »`).join(' ; ')}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {review.status === 'DRAFT' && <>
            <button style={btn(true)} disabled={!!busy || processing} onClick={() => void transition('submit')}>Soumettre à un collègue pour révision</button>
            <button style={btn()} disabled={!!busy || processing} onClick={() => void prepare(false)}><RefreshCw size={16} />Recalculer les données</button>
            <button style={btn()} disabled={!!busy || processing} onClick={() => { if (window.confirm('CORO AI va réécrire tous les textes du bilan. Vos modifications seront remplacées. Continuer ?')) void prepare(true); }}><Sparkles size={16} />Faire réécrire par CORO AI</button>
          </>}
          {review.status === 'IN_REVIEW' && (producer ? <span style={{ color: C.amber, fontWeight: 700 }}>Vous avez produit ce bilan : un collègue doit le réviser.</span> : <>
            <input style={{ ...input, width: 320 }} placeholder="Ce qu’il faut corriger (pour un renvoi)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <button style={btn()} disabled={!!busy || reason.trim().length < 3} onClick={() => void transition('reject', { reason })}>Renvoyer en correction</button>
            <button style={btn(true)} disabled={!!busy} onClick={() => void transition('approve')}>{busy === 'approve' ? 'Publication…' : 'Approuver et envoyer au client'}</button>
          </>)}
          {review.status === 'PUBLISHED' && <button style={btn()} disabled={!!busy} onClick={() => void transition('reopen')}>Ouvrir une nouvelle révision</button>}
        </div>
      </section>

      {processing && <p role="status" style={{ ...card, borderColor: C.ai, color: C.ai, fontWeight: 700 }}><Sparkles size={16} style={{ verticalAlign: -3 }} /> CORO AI rédige le bilan… La page se met à jour automatiquement (une à deux minutes).</p>}
      {review.content?.meta?.aiError && !processing && <p style={{ ...card, borderColor: C.amber, color: C.amber }}>{review.content.meta.aiError}</p>}

      {computed && <section style={card}><h2 style={{ marginTop: 0, fontSize: 18 }}>Données calculées (figées à la préparation)</h2>
        <p style={{ margin: 0, fontSize: 14 }}>{computed.summary.buildings} bâtiments · {computed.summary.progress.done} activités réalisées sur {computed.summary.progress.total} ({computed.summary.progress.percent ?? '—'} %) · {computed.summary.exercises} exercices ({computed.summary.evacuations} évacuations, {computed.summary.tabletops} sur table) · {computed.summary.urgentFixes} correctif(s) urgent(s)</p>
        {computed.summary.unclassifiedGaps > 0 && <p style={{ color: C.red, marginBottom: 0 }}>{computed.summary.unclassifiedGaps} lacune(s) non classée(s) : elles ne comptent pas dans les lacunes récurrentes. Classez-les dans les rapports, puis « Recalculer les données ».</p>}
        <p style={{ fontSize: 12, color: C.muted, marginBottom: 0 }}>Calculé le {new Date(computed.generatedAt).toLocaleString('fr-CA')} à partir des rapports publiés et des activités visibles du client.</p>
      </section>}

      {content && <section style={card}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><h2 style={{ margin: 0, fontSize: 18 }}>Bilan global</h2>{draft && <button style={btn(true)} disabled={!dirty || !!busy} onClick={() => void save()}>{busy === 'save' ? 'Enregistrement…' : dirty ? 'Enregistrer' : 'Enregistré'}</button>}</div>
        <p style={{ fontSize: 13, color: C.muted }}>Une ligne par élément dans les listes.</p>
        <Area label="Sommaire" value={content.global.summary ?? ''} disabled={!draft} rows={5} onChange={(v) => setGlobal('summary', v)} />
        <Area label="Bons coups à souligner" value={lines(content.global.strengths)} disabled={!draft} onChange={(v) => setGlobal('strengths', toList(v))} />
        <Area label="Lacunes récurrentes" value={lines(content.global.weaknesses)} disabled={!draft} onChange={(v) => setGlobal('weaknesses', toList(v))} hint="Le tableau des lacunes et des bâtiments visés est ajouté automatiquement au PDF." />
        <Area label="Enjeu de fond" value={content.global.rootCause ?? ''} disabled={!draft} rows={3} onChange={(v) => setGlobal('rootCause', v)} />
        <Area label="Messages clés (trois)" value={lines(content.global.keyMessages)} disabled={!draft} onChange={(v) => setGlobal('keyMessages', toList(v))} />
        <Area label={`Propositions pour ${year + 1}`} value={lines(content.global.proposals)} disabled={!draft} onChange={(v) => setGlobal('proposals', toList(v))} />
      </section>}

      {content && buildings.map((b) => { const t = content.buildings?.[b.id] ?? {}; return <section key={b.id} style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><h2 style={{ margin: 0, fontSize: 16 }}>{b.name}</h2>
          <button style={btn()} disabled={!!busy} onClick={() => void pdf(`/annual-reviews/${review.id}/preview?buildingId=${b.id}`, `apercu-bilan-${year}-${b.name}.pdf`, true)}><Eye size={14} />Aperçu du bâtiment</button></div>
        <p style={{ fontSize: 13, color: C.muted, margin: '4px 0 10px' }}>{b.progress.done} sur {b.progress.total} activités réalisées{b.progress.late ? ` · ${b.progress.late} en retard` : ''}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 10 }}>
          <Area label="Bons coups" value={lines(t.strengths)} disabled={!draft} onChange={(v) => setBuilding(b.id, 'strengths', toList(v))} />
          <Area label="Lacunes" value={lines(t.weaknesses)} disabled={!draft} onChange={(v) => setBuilding(b.id, 'weaknesses', toList(v))} />
          <Area label="Recommandations" value={lines(t.recommendations)} disabled={!draft} onChange={(v) => setBuilding(b.id, 'recommendations', toList(v))} />
        </div>
      </section>; })}
      {draft && dirty && <div style={{ position: 'sticky', bottom: 12, textAlign: 'right' }}><button style={btn(true)} disabled={!!busy} onClick={() => void save()}>{busy === 'save' ? 'Enregistrement…' : 'Enregistrer les modifications'}</button></div>}

      <section style={card}><h2 style={{ marginTop: 0, fontSize: 18 }}>Versions publiées</h2>
        {review.versions?.length ? review.versions.map((v: any) => <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', borderTop: `1px solid ${C.border}`, padding: '10px 0', flexWrap: 'wrap' }}>
          <div><strong>Version {v.versionNumber}</strong> · {new Date(v.createdAt).toLocaleDateString('fr-CA')} · <span style={{ color: v.clientStatus === 'SIGNED' ? C.green : v.clientStatus === 'CHANGES_REQUESTED' ? C.red : C.amber, fontWeight: 700 }}>{CLIENT[v.clientStatus]}</span>
            {v.decisions.map((d: any, i: number) => <div key={i} style={{ fontSize: 13, color: C.muted }}>{d.decision === 'SIGNED' ? 'Signé' : 'Correction demandée'} — {d.fullName} ({d.email}), {new Date(d.decidedAt).toLocaleString('fr-CA')}{d.comment ? ` : « ${d.comment} »` : ''}</div>)}</div>
          <button style={btn()} onClick={() => void pdf(`/annual-reviews/${review.id}/versions/${v.versionNumber}/pdf`, `bilan-${year}-v${v.versionNumber}.pdf`)}><Download size={16} />{v.clientStatus === 'SIGNED' ? 'PDF signé' : 'PDF officiel'}</button>
        </div>) : <p style={{ color: C.muted, margin: 0 }}>Aucune version publiée.</p>}
      </section>
    </>}
  </main></AppLayout>;
}
