'use client';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Building2, FileText, MapPin, Siren } from 'lucide-react';
import { apiGet, getUser, type ClientUser } from '../store/auth';
import PortalLayout from '../components/PortalLayout';
import pageStyles from './buildings.module.css';
import styles from '../components/preparedness/preparedness.module.css';
import { saveEmergencyCard } from '../offline/emergency-card';
import YearTimeline, { Legend } from '../components/preparedness/YearTimeline';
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
} from '../components/preparedness/preparedness';

const PAGE = 25;

export default function BuildingsPage() {
  return <Suspense fallback={<PortalLayout><p role="status" style={{ padding: 40, textAlign: 'center', color: '#ADB5BD' }}>Chargement…</p></PortalLayout>}><Buildings /></Suspense>;
}

function Buildings() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const params = useMemo(() => readParams(new URLSearchParams(search.toString())), [search]);
  const [user] = useState<ClientUser | null>(() => getUser());
  const [photos, setPhotos] = useState<Map<string, BuildingSummary>>(new Map());
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [q, setQ] = useState(params.q);

  const set = useCallback((patch: Partial<typeof params>) => {
    setLimit(PAGE);
    router.replace(`${pathname}${writeParams({ ...params, ...patch })}`, { scroll: false });
  }, [params, pathname, router]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [buildings, overview] = await Promise.all([
        apiGet('/client-portal/buildings') as Promise<BuildingSummary[]>,
        apiGet(`/client-portal/preparedness${params.year ? `?year=${params.year}` : ''}`) as Promise<Overview>,
      ]);
      const list = Array.isArray(buildings) ? buildings : [];
      saveEmergencyCard(list);
      setPhotos(new Map(list.map((b) => [b.id, b])));
      setData(overview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les bâtiments.');
    } finally { setLoading(false); }
  }, [params.year]);

  useEffect(() => {
    if (!user) { router.replace('/login'); return; }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, router, user]);

  // La recherche s'applique en tapant ; l'adresse suit après une courte pause.
  useEffect(() => {
    if (q === params.q) return;
    const t = window.setTimeout(() => set({ q }), 350);
    return () => window.clearTimeout(t);
  }, [q, params.q, set]);

  const rows = useMemo(() => data ? filterBuildings(data.buildings, q, params.status, params.type) : [], [data, q, params.status, params.type]);
  const groups = useMemo(() => groupBuildings(rows.slice(0, limit), params.group), [rows, limit, params.group]);

  if (!user) return null;
  return <PortalLayout><main className={pageStyles.page}>
    <header className={pageStyles.header} style={{ marginBottom: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
      <div>
        <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 700, color: 'var(--p-muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Mes bâtiments</p>
        <h1 className="coro-title" style={{ margin: 0, fontSize: 'clamp(24px, 5vw, 28px)', lineHeight: 1.2, fontWeight: 800 }}>
          {data ? `${data.buildings.length} bâtiment${data.buildings.length !== 1 ? 's' : ''}` : 'Bâtiments'}
        </h1>
      </div>
      {data && data.years.length > 0 && <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700 }}>Année
        <select value={data.year} onChange={(e) => set({ year: Number(e.target.value) })} style={{ minHeight: 40, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--p-border-strong)', background: 'var(--p-surface)', color: 'var(--p-text)', font: 'inherit' }}>
          {data.years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </label>}
    </header>

    {loading && !data ? <p role="status" style={{ textAlign: 'center', color: 'var(--p-muted)', padding: 40 }}>Chargement…</p>
      : error ? <div role="alert" className={styles.empty}><p style={{ color: 'var(--p-red-text)' }}>{error}</p><button type="button" className={styles.more} onClick={() => void load()}>Réessayer</button></div>
      : data && data.buildings.length === 0 ? <div className={styles.empty}><Building2 size={36} /><p>Aucun bâtiment associé à votre compte.</p></div>
      : data && <>
        {data.summary && <Summary data={data} status={params.status} onStatus={(s) => set({ status: params.status === s ? '' : s })} />}

        <div className={styles.toolbar} role="search">
          <input className={styles.search} type="search" placeholder="Rechercher un bâtiment ou une adresse" aria-label="Rechercher un bâtiment" value={q} onChange={(e) => setQ(e.target.value)} />
          <select aria-label="Filtrer par état" value={params.status} onChange={(e) => set({ status: e.target.value as StatusFilter })}>
            {STATUS_FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          {data.columns.length > 0 && <select aria-label="Activité non réalisée" value={params.type} onChange={(e) => set({ type: e.target.value })}>
            <option value="">Toutes les activités</option>
            {data.columns.map((c) => <option key={c.key} value={c.key}>Non réalisée : {c.label}</option>)}
          </select>}
          <select aria-label="Regrouper" value={params.group} onChange={(e) => set({ group: e.target.value as typeof params.group })}>
            {GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <div className={styles.segmented} role="group" aria-label="Affichage">
            {([['lignes', 'Lignes'], ['compact', 'Compact'], ['grille', 'Grille']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={params.view === k} onClick={() => set({ view: k })}>{l}</button>)}
          </div>
        </div>

        {params.view !== 'grille' && <Legend />}
        {rows.length === 0 ? <div className={styles.empty}>Aucun bâtiment ne correspond à ces filtres.</div>
          : params.view === 'grille' ? <Grid rows={rows.slice(0, limit)} columns={data.columns} />
          : groups.map((g) => <section key={g.key || 'all'} aria-label={g.key || 'Bâtiments'}>
              {g.key && <h2 className={styles.groupHead}><span>{g.key} · {g.rows.length} bâtiment{g.rows.length > 1 ? 's' : ''}</span><span>{g.progress.percent !== null ? `${g.progress.percent} % réalisé` : ''}</span></h2>}
              {params.view === 'compact'
                ? <div className={styles.compactList}>{g.rows.map((b) => <CompactRow key={b.id} b={b} year={data.year} />)}</div>
                : g.rows.map((b) => <Row key={b.id} b={b} year={data.year} photo={photos.get(b.id)} />)}
            </section>)}
        {rows.length > limit && <button type="button" className={styles.more} onClick={() => setLimit((l) => l + PAGE)}>Afficher {Math.min(PAGE, rows.length - limit)} bâtiments de plus ({rows.length - limit} restants)</button>}
      </>}
  </main></PortalLayout>;
}

function Summary({ data, status, onStatus }: { data: Overview; status: StatusFilter; onStatus: (s: StatusFilter) => void }) {
  const s = data.summary!;
  const review = data.annualReview;
  return <div className={styles.summary} aria-label={`Vue d’ensemble ${data.year}`}>
    <div className={`${styles.metric} ${styles.metricStatic}`}><small>Avancement du parc</small><strong>{s.progress.percent !== null ? `${s.progress.percent} %` : '—'}</strong><span>{s.progress.done} activités réalisées sur {s.progress.total}</span></div>
    <button type="button" className={styles.metric} aria-pressed={status === 'late'} onClick={() => onStatus('late')}><small>Bâtiments en retard</small><strong>{s.buildingsLate}</strong><span>{s.progress.late} activité{s.progress.late > 1 ? 's' : ''} en retard</span></button>
    <button type="button" className={styles.metric} aria-pressed={status === 'urgent'} onClick={() => onStatus('urgent')}><small>Correctifs urgents</small><strong style={{ color: s.urgentFixes ? 'var(--p-red-text)' : undefined }}>{s.urgentFixes}</strong><span>dans {s.buildingsWithUrgentFixes} bâtiment{s.buildingsWithUrgentFixes > 1 ? 's' : ''}</span></button>
    <button type="button" className={styles.metric} aria-pressed={status === 'noexercise'} onClick={() => onStatus('noexercise')}><small>Sans exercice en {data.year}</small><strong>{s.buildingsWithoutExercise}</strong><span>{s.exercises} exercice{s.exercises > 1 ? 's' : ''} réalisé{s.exercises > 1 ? 's' : ''}</span></button>
    {review && review.version
      ? <Link href={`/bilan?annee=${data.year}`} className={styles.metric} style={{ textDecoration: 'none' }}><small>Bilan annuel {data.year}</small><strong style={{ fontSize: 17 }}>Ouvrir le bilan</strong><span>Version {review.version}</span></Link>
      : <div className={`${styles.metric} ${styles.metricStatic}`}><small>Bilan annuel {data.year}</small><strong style={{ fontSize: 17 }}>En préparation</strong><span>Publié par votre conseiller en fin d’année</span></div>}
  </div>;
}

function Facts({ b }: { b: BuildingRow }) {
  const p = b.progress;
  const last = b.lastExercise;
  return <div className={styles.facts}>
    <span><span className={styles.bar} aria-hidden="true"><i style={{ width: `${p.percent ?? 0}%` }} /></span><strong>{p.done} sur {p.total}</strong> réalisée{p.done > 1 ? 's' : ''}</span>
    {last ? <span>Dernier exercice : <strong>{shortDate(last.date)}</strong> · {exerciseTypeLabel(last.type)}{last.rating ? ` · ${last.rating}` : ''}{last.evacuationSeconds !== null ? ` · ${evacuationTime(last.evacuationSeconds)}` : ''}</span> : <span>Aucun exercice cette année</span>}
    {p.late > 0 && <span className={styles.urgent}>{p.late} en retard</span>}
    {b.urgentFixes > 0 && <span className={styles.urgent}>{b.urgentFixes} correctif{b.urgentFixes > 1 ? 's' : ''} urgent{b.urgentFixes > 1 ? 's' : ''}</span>}
  </div>;
}

function Row({ b, year, photo }: { b: BuildingRow; year: number; photo?: BuildingSummary }) {
  const chips = [...b.activities].sort((x, y) => order(x.state) - order(y.state));
  const shown = chips.slice(0, 6);
  return <article className={styles.row}>
    <div className={styles.identity}>
      {photo?.photoBase64 ? <img className={styles.thumb} src={photo.photoBase64} alt="" /> : <div className={styles.thumb}><Building2 size={26} /></div>}
      <h2 className={styles.name}><Link href={`/buildings/${b.id}`}>{b.name}</Link></h2>
      {(b.address || b.city) && <p className={styles.address}><MapPin size={11} style={{ verticalAlign: -1 }} /> {[b.address, b.city].filter(Boolean).join(', ')}</p>}
      <div className={styles.buttons}>
        <Link href={`/buildings/${b.id}`}><FileText size={13} /> Ouvrir</Link>
        <Link href={`/sentinelle/${b.id}`} className={styles.danger}><Siren size={13} /> Sentinelle</Link>
      </div>
    </div>
    <div className={styles.year}>
      <Facts b={b} />
      {b.progress.total > 0 ? <>
        <YearTimeline activities={b.activities} year={year} />
        <div className={styles.chips}>
          {shown.map((a) => <span key={a.id} className={`${styles.chip} ${styles[a.state]}`} title={STATE_LABEL[a.state]}>{a.label}{a.state === 'LATE' ? ' · en retard' : a.state === 'PLANNED' && a.date ? ` · ${shortDate(a.date)}` : a.state === 'UNSCHEDULED' ? ' · à planifier' : ''}</span>)}
          {chips.length > shown.length && <span className={`${styles.chip} ${styles.UNSCHEDULED}`}>+{chips.length - shown.length} autres</span>}
        </div>
      </> : <p className={styles.address}>Aucune activité prévue pour {year}.</p>}
    </div>
  </article>;
}

function CompactRow({ b, year }: { b: BuildingRow; year: number }) {
  const p = b.progress;
  return <div className={styles.compact}>
    <span className={styles.compactName}><Link href={`/buildings/${b.id}`}>{b.name}</Link></span>
    <span><span className={styles.bar} aria-hidden="true" style={{ width: 60 }}><i style={{ width: `${p.percent ?? 0}%` }} /></span>{p.done}/{p.total}</span>
    <YearTimeline activities={b.activities} year={year} showMonths={false} />
    <span className={styles.compactAside} style={{ textAlign: 'right' }}>
      {b.urgentFixes > 0 ? <span className={styles.urgent}>{b.urgentFixes} urgent{b.urgentFixes > 1 ? 's' : ''}</span> : p.late > 0 ? <span className={styles.urgent}>{p.late} en retard</span> : <span style={{ color: 'var(--p-text-2)' }}>{p.total ? 'À jour' : '—'}</span>}
    </span>
  </div>;
}

function Grid({ rows, columns }: { rows: BuildingRow[]; columns: Overview['columns'] }) {
  return <div className={styles.gridWrap}><table className={styles.grid}>
    <thead><tr><th scope="col">Bâtiment</th>{columns.map((c) => <th key={c.key} scope="col">{c.label}</th>)}<th scope="col">Avancement</th></tr></thead>
    <tbody>{rows.map((b) => <tr key={b.id}>
      <td><Link href={`/buildings/${b.id}`}>{b.name}</Link></td>
      {columns.map((c) => {
        const acts = b.activities.filter((a) => a.typeKey === c.key);
        return <td key={c.key}>{acts.length ? acts.map((a) => <div key={a.id} title={a.label}><i className={`${styles.dot} ${styles[a.state]}`} />{a.state === 'DONE' ? shortDate(a.date) || 'Fait' : a.state === 'UNSCHEDULED' ? 'À planifier' : `${STATE_LABEL[a.state]}${a.date ? ` · ${shortDate(a.date)}` : ''}`}</div>) : <span style={{ color: 'var(--p-muted)' }}>—</span>}</td>;
      })}
      <td>{b.progress.percent !== null ? `${b.progress.percent} %` : '—'}</td>
    </tr>)}</tbody>
  </table></div>;
}

function order(state: string) {
  return state === 'LATE' ? 0 : state === 'PLANNED' ? 1 : state === 'UNSCHEDULED' ? 2 : 3;
}

interface BuildingSummary {
  id: string;
  name: string;
  photoBase64?: string | null;
}
