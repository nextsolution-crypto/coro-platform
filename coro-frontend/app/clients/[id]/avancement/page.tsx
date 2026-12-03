'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronDown, ChevronUp, FileText } from 'lucide-react';
import AppLayout from '@/components/layout/AppLayout';
import api from '@/lib/api';
import { findingCategoryLabel } from '@/lib/finding-categories';
import {
  BuildingRow,
  GROUPS,
  Overview,
  STATE_LABEL,
  STATUS_FILTERS,
  StatusFilter,
  evacuationTime,
  exerciseTypeLabel,
  filterBuildings,
  groupBuildings,
  readParams,
  shortDate,
  writeParams,
  yearPosition,
} from '@/lib/preparedness';

const C = { text: '#2C3E50', muted: '#6C757D', faint: '#ADB5BD', border: '#E9ECEF', strong: '#DEE2E6', red: '#C0392B', green: '#1E8449', blue: '#2471A3', fill: '#F8F9FA' };
const STATE_COLOR: Record<string, { bg: string; fg: string; dot: string }> = {
  DONE: { bg: '#E8F5F1', fg: '#167D6A', dot: '#167D6A' },
  PLANNED: { bg: '#EBF5FB', fg: '#2471A3', dot: '#FFFFFF' },
  LATE: { bg: '#FDEDEC', fg: '#C0392B', dot: '#C0392B' },
  UNSCHEDULED: { bg: '#F8F9FA', fg: '#6C757D', dot: '#ADB5BD' },
};
const input: React.CSSProperties = { minHeight: 40, padding: '8px 10px', border: `1px solid ${C.strong}`, borderRadius: 4, background: '#fff', color: C.text, font: 'inherit', fontSize: 14 };
const card: React.CSSProperties = { background: '#fff', border: `1px solid ${C.border}`, borderRadius: 6, padding: 14 };
const PAGE = 25;

function Dot({ state, size = 12 }: { state: string; size?: number }) {
  const c = STATE_COLOR[state];
  return <span style={{ display: 'inline-block', width: size, height: size, borderRadius: '50%', background: c.dot, border: `2px solid ${state === 'PLANNED' ? C.blue : c.dot}`, verticalAlign: 'middle' }} />;
}

function Timeline({ b, year, months = true }: { b: BuildingRow; year: number; months?: boolean }) {
  const today = yearPosition(new Date().toISOString(), year);
  return <div>
    <div style={{ position: 'relative', height: 28, margin: '0 7px' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 13, borderTop: `1px solid ${C.strong}` }} />
      {today !== null && <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${today}%`, borderLeft: `1px dashed ${C.faint}` }} />}
      {b.activities.map((a) => { const left = yearPosition(a.date, year); return left === null ? null : <span key={a.id} title={`${a.label} — ${shortDate(a.date)} — ${STATE_LABEL[a.state]}`} style={{ position: 'absolute', top: 7, left: `${left}%`, marginLeft: -6.5 }}><Dot state={a.state} size={13} /></span>; })}
    </div>
    {months && <div style={{ display: 'flex', justifyContent: 'space-between', margin: '0 7px', fontSize: 11, color: C.faint }}><span>janv.</span><span>avr.</span><span>juil.</span><span>oct.</span><span>déc.</span></div>}
  </div>;
}

export default function ClientPreparednessPage() {
  return <Suspense fallback={<AppLayout><p style={{ padding: 40 }}>Chargement…</p></AppLayout>}><ClientPreparedness /></Suspense>;
}

function ClientPreparedness() {
  const { id: clientId } = useParams<{ id: string }>();
  const router = useRouter(); const pathname = usePathname(); const search = useSearchParams();
  const params = useMemo(() => readParams(new URLSearchParams(search.toString())), [search]);
  const [data, setData] = useState<Overview | null>(null);
  const [clientName, setClientName] = useState('');
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [q, setQ] = useState(params.q);
  const [open, setOpen] = useState<string | null>(null);

  const set = useCallback((patch: Partial<typeof params>) => { setLimit(PAGE); router.replace(`${pathname}${writeParams({ ...params, ...patch })}`, { scroll: false }); }, [params, pathname, router]);
  const load = useCallback(async () => {
    try {
      const [overview, client] = await Promise.all([
        api.get(`/preparedness/clients/${clientId}${params.year ? `?year=${params.year}` : ''}`),
        api.get(`/clients/${clientId}`).catch(() => ({ data: null })),
      ]);
      setData(overview.data); setClientName(client.data?.name ?? ''); setError('');
    } catch (e: any) { setError(e?.response?.data?.message ?? 'L’avancement du client n’a pas pu être chargé.'); }
  }, [clientId, params.year]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (q === params.q) return; const t = window.setTimeout(() => set({ q }), 350); return () => window.clearTimeout(t); }, [q, params.q, set]);

  const rows = useMemo(() => data ? filterBuildings(data.buildings, q, params.status, params.type) : [], [data, q, params.status, params.type]);
  const groups = useMemo(() => groupBuildings(rows.slice(0, limit), params.group), [rows, limit, params.group]);
  const s = data?.summary;

  return <AppLayout><main style={{ maxWidth: 1240, margin: '0 auto', padding: '24px 20px 60px', color: C.text }}>
    <button onClick={() => router.push(`/clients/${clientId}`)} style={{ ...input, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}><ArrowLeft size={16} />Fiche client</button>
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', margin: '18px 0' }}>
      <div><p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: C.faint, textTransform: 'uppercase', letterSpacing: '.08em' }}>Avancement et bilans</p>
        <h1 style={{ margin: '4px 0 0', fontSize: 26, fontWeight: 800 }}>{clientName || 'Client'}</h1>
        <p style={{ margin: '4px 0 0', fontSize: 13, color: C.muted }}>Le client voit la même page dans son portail, en lecture seule (le corporatif voit tout le parc ; un gestionnaire, ses bâtiments).</p></div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {data && <label style={{ fontWeight: 700, fontSize: 14, display: 'flex', gap: 8, alignItems: 'center' }}>Année<select style={input} value={data.year} onChange={(e) => set({ year: Number(e.target.value) })}>{data.years.map((y) => <option key={y} value={y}>{y}</option>)}</select></label>}
        {data && <Link href={`/clients/${clientId}/bilan?annee=${data.year}`} style={{ ...input, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', background: C.red, color: '#fff', border: 0, fontWeight: 700 }}><FileText size={16} />Bilan {data.year}</Link>}
      </div>
    </header>
    {error && <p role="alert" style={{ color: C.red }}>{error}</p>}
    {!data ? !error && <p role="status">Chargement…</p> : <>
      {s && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10, marginBottom: 14 }}>
        {[
          ['Avancement du parc', s.progress.percent !== null ? `${s.progress.percent} %` : '—', `${s.progress.done} sur ${s.progress.total} activités`, ''],
          ['Bâtiments en retard', s.buildingsLate, `${s.progress.late} activités en retard`, 'late'],
          ['Correctifs urgents', s.urgentFixes, `dans ${s.buildingsWithUrgentFixes} bâtiments`, 'urgent'],
          ['Sans exercice', s.buildingsWithoutExercise, `${s.exercises} exercices réalisés`, 'noexercise'],
          ['Lacunes à classer', s.unclassifiedGaps, 'nécessaires au bilan', ''],
        ].map(([label, value, sub, filter]) => <button key={String(label)} type="button" disabled={!filter} onClick={() => filter && set({ status: params.status === filter ? '' : filter as StatusFilter })} style={{ ...card, textAlign: 'left', cursor: filter ? 'pointer' : 'default', borderColor: filter && params.status === filter ? C.text : C.border, font: 'inherit', color: 'inherit' }}>
          <div style={{ fontSize: 12, color: C.muted }}>{label}</div><div style={{ fontSize: 22, fontWeight: 900, color: label === 'Lacunes à classer' && Number(value) > 0 ? C.red : undefined }}>{value}</div><div style={{ fontSize: 12, color: C.muted }}>{sub}</div></button>)}
      </div>}
      {s && s.recurringGaps.length > 0 && <div style={{ ...card, marginBottom: 14 }}><strong style={{ fontSize: 14 }}>Lacunes récurrentes {data.year}</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>{s.recurringGaps.map((g) => <span key={g.category} style={{ fontSize: 12, padding: '3px 8px', borderRadius: 4, background: g.technical ? '#FEF9E7' : C.fill, border: `1px solid ${C.strong}` }}>{g.label} · {g.buildings} bât.</span>)}</div></div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        <input type="search" placeholder="Rechercher un bâtiment" aria-label="Rechercher un bâtiment" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...input, flex: '1 1 220px' }} />
        <select aria-label="Filtrer par état" style={input} value={params.status} onChange={(e) => set({ status: e.target.value as StatusFilter })}>{STATUS_FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {data.columns.length > 0 && <select aria-label="Activité non réalisée" style={input} value={params.type} onChange={(e) => set({ type: e.target.value })}><option value="">Toutes les activités</option>{data.columns.map((c) => <option key={c.key} value={c.key}>Non réalisée : {c.label}</option>)}</select>}
        <select aria-label="Regrouper" style={input} value={params.group} onChange={(e) => set({ group: e.target.value as typeof params.group })}>{GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <div role="group" aria-label="Affichage" style={{ display: 'inline-flex', border: `1px solid ${C.strong}`, borderRadius: 4, overflow: 'hidden' }}>
          {([['lignes', 'Lignes'], ['compact', 'Compact'], ['grille', 'Grille']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={params.view === k} onClick={() => set({ view: k })} style={{ minHeight: 40, padding: '6px 12px', border: 0, background: params.view === k ? C.text : '#fff', color: params.view === k ? '#fff' : C.muted, fontWeight: 700, cursor: 'pointer' }}>{l}</button>)}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: C.muted, margin: '6px 0 10px' }}>{(['DONE', 'PLANNED', 'LATE', 'UNSCHEDULED'] as const).map((k) => <span key={k}><Dot state={k} size={10} /> {STATE_LABEL[k]}</span>)}<span>Trait pointillé : aujourd’hui</span></div>

      {rows.length === 0 ? <p style={{ ...card, textAlign: 'center', color: C.muted }}>Aucun bâtiment ne correspond à ces filtres.</p>
        : params.view === 'grille' ? <div style={{ overflowX: 'auto', ...card, padding: 0 }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr style={{ background: C.fill }}><th style={{ textAlign: 'left', padding: 8 }}>Bâtiment</th>{data.columns.map((c) => <th key={c.key} style={{ textAlign: 'left', padding: 8 }}>{c.label}</th>)}<th style={{ textAlign: 'left', padding: 8 }}>Avancement</th><th style={{ textAlign: 'left', padding: 8 }}>Éval.</th></tr></thead>
          <tbody>{rows.slice(0, limit).map((b) => <tr key={b.id} style={{ borderTop: `1px solid ${C.border}` }}><td style={{ padding: 8, fontWeight: 700 }}>{b.name}</td>
            {data.columns.map((c) => { const acts = b.activities.filter((a) => a.typeKey === c.key); return <td key={c.key} style={{ padding: 8 }}>{acts.length ? acts.map((a) => <div key={a.id}><Dot state={a.state} size={10} /> {a.state === 'DONE' ? shortDate(a.date) || 'Fait' : a.state === 'UNSCHEDULED' ? 'À planifier' : `${STATE_LABEL[a.state]} ${shortDate(a.date)}`}</div>) : <span style={{ color: C.faint }}>—</span>}</td>; })}
            <td style={{ padding: 8 }}>{b.progress.percent ?? '—'}{b.progress.percent !== null ? ' %' : ''}</td><td style={{ padding: 8 }}>{b.assessment?.rating ?? '—'}</td></tr>)}</tbody>
        </table></div>
        : groups.map((g) => <section key={g.key || 'all'}>
          {g.key && <h2 style={{ fontSize: 13, textTransform: 'uppercase', letterSpacing: '.06em', color: C.muted, margin: '16px 0 8px', display: 'flex', justifyContent: 'space-between' }}><span>{g.key} · {g.rows.length} bâtiments</span><span>{g.progress.percent ?? '—'} %</span></h2>}
          {g.rows.map((b) => params.view === 'compact'
            ? <div key={b.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(160px,260px) 90px minmax(0,1fr) 120px', gap: 12, alignItems: 'center', padding: '6px 10px', borderBottom: `1px solid ${C.border}`, background: '#fff', fontSize: 13 }}>
                <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.name}</strong><span>{b.progress.done}/{b.progress.total}</span><Timeline b={b} year={data.year} months={false} />
                <span style={{ textAlign: 'right', color: b.urgentFixes || b.progress.late ? C.red : C.muted, fontWeight: 700 }}>{b.urgentFixes ? `${b.urgentFixes} urgent(s)` : b.progress.late ? `${b.progress.late} en retard` : b.progress.total ? 'À jour' : '—'}</span></div>
            : <BuildingCard key={b.id} b={b} year={data.year} open={open === b.id} onToggle={() => setOpen(open === b.id ? null : b.id)} onSaved={(a) => setData((d) => d ? { ...d, buildings: d.buildings.map((x) => x.id === b.id ? { ...x, assessment: a } : x) } : d)} />)}
        </section>)}
      {rows.length > limit && <button type="button" style={{ ...input, display: 'block', margin: '12px auto', cursor: 'pointer', fontWeight: 700 }} onClick={() => setLimit((l) => l + PAGE)}>Afficher plus ({rows.length - limit} restants)</button>}
    </>}
  </main></AppLayout>;
}

function BuildingCard({ b, year, open, onToggle, onSaved }: { b: BuildingRow; year: number; open: boolean; onToggle: () => void; onSaved: (a: { rating: number | null; comment: string | null }) => void }) {
  const p = b.progress; const last = b.lastExercise;
  const [rating, setRating] = useState(b.assessment?.rating ? String(b.assessment.rating) : '');
  const [comment, setComment] = useState(b.assessment?.comment ?? '');
  const [state, setState] = useState('');
  const [detail, setDetail] = useState<any>(null);
  useEffect(() => { if (open && !detail) api.get(`/preparedness/buildings/${b.id}`).then((r) => setDetail(r.data)).catch(() => setDetail({ error: true })); }, [open, detail, b.id]);
  async function save() {
    setState('…');
    try { const r = await api.put(`/preparedness/buildings/${b.id}/assessment`, { year, rating: rating ? Number(rating) : null, comment }); onSaved({ rating: r.data.rating, comment: r.data.comment }); setState('Enregistré'); }
    catch (e: any) { setState(e?.response?.data?.message ?? 'Échec de l’enregistrement'); }
  }
  return <article style={{ ...card, marginBottom: 10, display: 'grid', gap: 10 }}>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px,240px) minmax(0,1fr)', gap: 16 }} className="avancement-row">
      <div><Link href={`/buildings/${b.id}`} style={{ fontWeight: 800, color: C.text }}>{b.name}</Link><div style={{ fontSize: 12, color: C.muted }}>{[b.address, b.city].filter(Boolean).join(', ')}</div>
        <button type="button" onClick={onToggle} style={{ marginTop: 8, ...input, minHeight: 34, padding: '4px 10px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13 }}>{open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}Évolution et appréciation</button></div>
      <div style={{ display: 'grid', gap: 8, minWidth: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', fontSize: 13, color: C.muted }}>
          <span><strong style={{ color: C.text }}>{p.done} sur {p.total}</strong> réalisées</span>
          {last ? <span>Dernier exercice : <strong style={{ color: C.text }}>{shortDate(last.date)}</strong> · {exerciseTypeLabel(last.type)}{last.rating ? ` · ${last.rating}` : ''}{last.evacuationSeconds !== null ? ` · ${evacuationTime(last.evacuationSeconds)}` : ''}</span> : <span>Aucun exercice cette année</span>}
          {p.late > 0 && <span style={{ color: C.red, fontWeight: 700 }}>{p.late} en retard</span>}
          {b.urgentFixes > 0 && <span style={{ color: C.red, fontWeight: 700 }}>{b.urgentFixes} correctif(s) urgent(s)</span>}
          {b.assessment?.rating && <span>Appréciation : <strong style={{ color: C.text }}>{b.assessment.rating}/5</strong></span>}
        </div>
        {p.total > 0 ? <Timeline b={b} year={year} /> : <span style={{ fontSize: 13, color: C.muted }}>Aucune activité prévue pour {year}.</span>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{b.activities.map((a) => <span key={a.id} style={{ fontSize: 12, padding: '2px 8px', borderRadius: 4, background: STATE_COLOR[a.state].bg, color: STATE_COLOR[a.state].fg }}>{a.label}{a.state === 'LATE' ? ' · en retard' : a.state === 'UNSCHEDULED' ? ' · à planifier' : a.date ? ` · ${shortDate(a.date)}` : ''}</span>)}</div>
      </div>
    </div>
    {open && <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10, display: 'grid', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '120px minmax(0,1fr) auto', gap: 8, alignItems: 'end' }}>
        <label style={{ fontSize: 13, fontWeight: 700, display: 'grid', gap: 4 }}>Appréciation<select style={input} value={rating} onChange={(e) => setRating(e.target.value)}><option value="">—</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} sur 5</option>)}</select></label>
        <label style={{ fontSize: 13, fontWeight: 700, display: 'grid', gap: 4 }}>Commentaire {year} (visible par le client)<input style={input} value={comment} maxLength={2000} onChange={(e) => setComment(e.target.value)} /></label>
        <button type="button" onClick={() => void save()} style={{ ...input, background: C.red, color: '#fff', border: 0, fontWeight: 700, cursor: 'pointer' }}>Enregistrer</button>
      </div>
      {state && <span role="status" style={{ fontSize: 13, color: state === 'Enregistré' ? C.green : C.muted }}>{state}</span>}
      {!detail ? <span style={{ fontSize: 13 }}>Chargement de l’évolution…</span> : detail.error ? <span style={{ color: C.red }}>Évolution indisponible.</span> : <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
        <strong>Année par année</strong>
        {[...detail.evolution.years].reverse().map((y: any) => <div key={y.year}>{y.year} : {y.progress.percent ?? '—'} % · {y.exercises.length ? y.exercises.map((x: any) => `${shortDate(x.date)} ${exerciseTypeLabel(x.type)}${x.rating ? ` (${x.rating})` : ''}${x.evacuationSeconds !== null ? ` ${evacuationTime(x.evacuationSeconds)}` : ''}`).join(' ; ') : 'aucun exercice'}</div>)}
        {detail.evolution.gapTrends.length > 0 && <><strong>Lacunes d’une année à l’autre</strong><div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{detail.evolution.gapTrends.map((g: any) => <span key={g.category} style={{ padding: '2px 8px', borderRadius: 4, background: g.trend === 'RECURRING' ? '#FDEDEC' : g.trend === 'RESOLVED' ? '#E8F5F1' : C.fill }}>{findingCategoryLabel(g.category)} · {({ RECURRING: 'récurrente', NEW: 'nouvelle', RESOLVED: 'réglée', PAST: 'antérieure' } as any)[g.trend]}</span>)}</div></>}
      </div>}
    </div>}
  </article>;
}
