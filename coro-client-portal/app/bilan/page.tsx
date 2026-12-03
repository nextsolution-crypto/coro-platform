'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Download } from 'lucide-react';
import PortalLayout from '../components/PortalLayout';
import { apiDownload, apiGet, apiPost, getUser } from '../store/auth';
import styles from '../components/preparedness/preparedness.module.css';
import { evacuationTime, shortDate, exerciseTypeLabel } from '../components/preparedness/preparedness';

const card: React.CSSProperties = { padding: 18, border: '1px solid var(--p-border)', borderRadius: 12, background: 'var(--p-surface)', display: 'grid', gap: 10, marginBottom: 14, minWidth: 0 };
const h2: React.CSSProperties = { margin: 0, fontSize: 17, fontWeight: 800 };
const muted: React.CSSProperties = { margin: 0, fontSize: 13, color: 'var(--p-text-2)' };
const field: React.CSSProperties = { minHeight: 42, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--p-border-strong)', background: 'var(--p-surface)', color: 'var(--p-text)', font: 'inherit', width: '100%' };
const STATUS: Record<string, string> = { PENDING: 'En attente de votre approbation', SIGNED: 'Approuvé et signé', CHANGES_REQUESTED: 'Correction demandée' };

export default function BilanPage() {
  return <Suspense fallback={<PortalLayout><p role="status" style={{ padding: 40, textAlign: 'center' }}>Chargement…</p></PortalLayout>}><Bilan /></Suspense>;
}

function Bilan() {
  const search = useSearchParams();
  const user = getUser();
  const corporate = user?.role === 'CLIENT_CORPORATE';
  const [years, setYears] = useState<Array<{ id: string; year: number }>>([]);
  const [year, setYear] = useState<number | null>(Number(search.get('annee')) || null);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [fullName, setFullName] = useState(user ? `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() : '');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet('/client-portal/annual-reviews').then((list: any) => {
      const l = Array.isArray(list) ? list : [];
      setYears(l.map((r: any) => ({ id: r.id, year: r.year })));
      if (!year && l[0]) setYear(l[0].year);
      if (!l.length) setData(null);
    }).catch(() => setError('Les bilans n’ont pas pu être chargés.'));
  }, [year]);

  const load = useCallback(() => {
    if (!year || !corporate) return;
    apiGet(`/client-portal/annual-reviews/years/${year}`).then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Bilan introuvable.'));
  }, [year, corporate]);
  useEffect(() => { load(); }, [load]);

  async function download() {
    try { const { blob, filename } = await apiDownload(`/client-portal/annual-reviews/${data.id}/pdf`); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); }
    catch { setError('Le PDF n’a pas pu être téléchargé.'); }
  }
  async function decide(decision: 'SIGNED' | 'CHANGES_REQUESTED') {
    setBusy(true); setError('');
    try { await apiPost(`/client-portal/annual-reviews/${data.id}/decision`, { decision, fullName, comment }); load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'La réponse n’a pas été enregistrée.'); }
    finally { setBusy(false); }
  }

  return <PortalLayout><main style={{ width: 'min(100%, 1100px)', margin: '0 auto' }}>
    <Link href="/buildings" style={{ fontSize: 13, color: 'var(--p-text-2)', textDecoration: 'none' }}>← Mes bâtiments</Link>
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', margin: '10px 0 18px' }}>
      <div><p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: 'var(--p-muted)', textTransform: 'uppercase', letterSpacing: '.08em' }}>Bilan annuel</p>
        <h1 style={{ margin: '4px 0 0', fontSize: 'clamp(24px,5vw,28px)', fontWeight: 800 }}>{data ? `${data.computed.clientName} — ${data.year}` : 'Bilan annuel'}</h1>
        {data && <p style={muted}>Version {data.version} publiée le {new Date(data.publishedAt).toLocaleDateString('fr-CA')}{data.organizationName ? ` par ${data.organizationName}` : ''} · <strong>{STATUS[data.status]}</strong></p>}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {years.length > 1 && <select aria-label="Année" value={year ?? ''} onChange={(e) => { setData(null); setYear(Number(e.target.value)); }} style={{ ...field, width: 'auto' }}>{years.map((y) => <option key={y.id} value={y.year}>{y.year}</option>)}</select>}
        {data && <button type="button" className={styles.more} style={{ margin: 0, display: 'inline-flex', gap: 6, alignItems: 'center' }} onClick={() => void download()}><Download size={16} />{data.status === 'SIGNED' ? 'PDF signé' : 'Télécharger le PDF'}</button>}
      </div>
    </header>
    {error && <p role="alert" className={styles.empty} style={{ color: 'var(--p-red-text)' }}>{error}</p>}
    {!corporate ? <div className={styles.empty}>Le bilan global est réservé aux responsables corporatifs. Le bilan de vos bâtiments se trouve dans chaque fiche bâtiment, onglet « Bilans ».</div>
      : !years.length && !error ? <div className={styles.empty}>Aucun bilan annuel publié pour l’instant.</div>
      : !data ? !error && <p role="status" className={styles.empty}>Chargement…</p> : <Content data={data} />}

    {data && corporate && <section style={card} aria-label="Approbation du bilan">
      <h2 style={h2}>Votre approbation</h2>
      {data.myDecision ? <p style={{ margin: 0 }}>Vous avez répondu le {new Date(data.myDecision.createdAt).toLocaleString('fr-CA')} : <strong>{data.myDecision.decision === 'SIGNED' ? 'approuvé et signé' : 'correction demandée'}</strong>.</p> : <>
        <p style={muted}>Après lecture du bilan (version {data.version}), approuvez-le et signez-le, ou demandez une correction à votre conseiller.</p>
        <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>Nom complet (signature)<input style={field} value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
        <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 700 }}>Commentaire (obligatoire pour une correction)<textarea style={{ ...field, minHeight: 80 }} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" disabled={busy || fullName.trim().length < 3} onClick={() => void decide('SIGNED')} style={{ minHeight: 44, padding: '8px 16px', borderRadius: 8, border: 0, background: 'var(--p-red)', color: '#fff', fontWeight: 800, cursor: 'pointer' }}>Approuver et signer</button>
          <button type="button" disabled={busy || fullName.trim().length < 3 || comment.trim().length < 3} onClick={() => void decide('CHANGES_REQUESTED')} className={styles.more} style={{ margin: 0 }}>Demander une correction</button>
        </div>
      </>}
      {data.decisions.length > 0 && <div>{data.decisions.map((d: any, i: number) => <p key={i} style={muted}>{d.decision === 'SIGNED' ? 'Signé' : 'Correction demandée'} — {d.fullName}, {new Date(d.decidedAt).toLocaleString('fr-CA')}{d.comment ? ` : « ${d.comment} »` : ''}</p>)}</div>}
    </section>}
  </main></PortalLayout>;
}

function List({ items, empty }: { items: string[]; empty?: string }) {
  return items?.length ? <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>{items.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p style={muted}>{empty ?? 'Rien à signaler.'}</p>;
}

function Content({ data }: { data: any }) {
  const c = data.computed; const g = data.content.global; const s = c.summary;
  const name = new Map<string, string>(c.buildings.map((b: any) => [b.id, b.name]));
  return <>
    <section style={card}><h2 style={h2}>Sommaire</h2><p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }}>{g.summary}</p>
      <div className={styles.summary} style={{ margin: 0 }}>
        <div className={`${styles.metric} ${styles.metricStatic}`}><small>Activités du mandat</small><strong>{s.progress.percent ?? '—'}{s.progress.percent !== null ? ' %' : ''}</strong><span>{s.progress.done} réalisées sur {s.progress.total}</span></div>
        <div className={`${styles.metric} ${styles.metricStatic}`}><small>Exercices</small><strong>{s.exercises}</strong><span>{s.evacuations} évacuations, {s.tabletops} sur table</span></div>
        <div className={`${styles.metric} ${styles.metricStatic}`}><small>Évacuations en 10 min ou moins</small><strong>{s.evacuationsUnder10Min} / {s.evacuations}</strong><span>selon les rapports</span></div>
        <div className={`${styles.metric} ${styles.metricStatic}`}><small>Correctifs urgents</small><strong style={{ color: s.urgentFixes ? 'var(--p-red-text)' : undefined }}>{s.urgentFixes}</strong><span>à régler sans délai</span></div>
      </div></section>
    <section style={card}><h2 style={h2}>Bons coups à souligner</h2><List items={g.strengths} /></section>
    <section style={card}><h2 style={h2}>Lacunes récurrentes</h2><List items={g.weaknesses} />
      {c.recurringGaps.filter((r: any) => !r.technical).length > 0 && <div className={styles.gridWrap}><table className={styles.grid}><thead><tr><th>Lacune</th><th>Bâtiments visés</th><th>Nombre</th></tr></thead><tbody>{c.recurringGaps.filter((r: any) => !r.technical).map((r: any) => <tr key={r.category}><td>{r.label}</td><td>{r.buildings.join(', ')}</td><td>{r.buildings.length}</td></tr>)}</tbody></table></div>}
      {g.rootCause && <p style={{ margin: 0, padding: '10px 12px', borderLeft: '4px solid var(--p-red)', background: 'var(--p-red-soft)' }}><strong>Enjeu de fond. </strong>{g.rootCause}</p>}
    </section>
    <section style={card}><h2 style={h2}>Correctifs techniques à faire suivre</h2>
      {c.technicalFixes.length ? <div className={styles.gridWrap}><table className={styles.grid}><thead><tr><th>Bâtiment</th><th>Problème constaté</th><th>À faire vérifier par</th></tr></thead><tbody>{c.technicalFixes.map((f: any, i: number) => <tr key={i}><td>{f.buildingName}</td><td>{f.urgent && <strong className={styles.urgent}>Urgent — </strong>}<strong>{f.label}</strong> : {f.description}</td><td>{f.verifyBy ?? 'Gestionnaire'}</td></tr>)}</tbody></table></div> : <p style={muted}>Aucun correctif technique relevé.</p>}
      <p style={muted}>Les rapports ne sont pas des avis de conformité : chaque point doit être confirmé par l’entreprise spécialisée.</p></section>
    <section style={card}><h2 style={h2}>Exercices de l’année</h2>
      {c.reports.length ? <div className={styles.gridWrap}><table className={styles.grid}><thead><tr><th>Bâtiment</th><th>Date</th><th>Type</th><th>Occupants</th><th>Temps</th><th>Cote</th></tr></thead><tbody>{c.reports.map((r: any) => <tr key={r.id}><td>{name.get(r.buildingId)}</td><td>{shortDate(r.date)}</td><td>{exerciseTypeLabel(r.type)}</td><td>{r.occupants ?? '—'}</td><td>{r.evacuationSeconds !== null ? evacuationTime(r.evacuationSeconds) : '—'}</td><td>{r.rating ?? ''}</td></tr>)}</tbody></table></div> : <p style={muted}>Aucun rapport publié.</p>}</section>
    <section style={card}><h2 style={h2}>Fiches par bâtiment</h2>
      {c.buildings.map((b: any) => { const t = data.content.buildings[b.id] ?? {}; return <details key={b.id} style={{ borderTop: '1px solid var(--p-border)', padding: '8px 0' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 800 }}>{b.name} <span style={{ fontWeight: 400, color: 'var(--p-text-2)' }}>· {b.progress.done}/{b.progress.total} activités</span></summary>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 12, marginTop: 8, fontSize: 14 }}>
          <div><strong>Bons coups</strong><List items={t.strengths} /></div><div><strong>Lacunes</strong><List items={t.weaknesses} /></div><div><strong>Recommandations</strong><List items={t.recommendations} /></div>
        </div>
        <p style={{ ...muted, marginTop: 6 }}><Link href={`/buildings/${b.id}?onglet=bilans`}>Bilan du bâtiment (PDF) et évolution</Link></p>
      </details>; })}</section>
    <section style={card}><h2 style={h2}>Points de discussion</h2>
      {g.keyMessages?.length > 0 && <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8 }}>{g.keyMessages.map((m: string, i: number) => <li key={i}>{m}</li>)}</ol>}
      {g.proposals?.length > 0 && <><h3 style={{ margin: '6px 0 0', fontSize: 15 }}>Propositions pour {data.year + 1}</h3><List items={g.proposals} /></>}
    </section>
  </>;
}
