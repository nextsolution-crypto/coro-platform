'use client';
import { useEffect, useMemo, useState } from 'react';
import styles from './preparedness.module.css';
import YearTimeline, { Legend } from './YearTimeline';
import { BuildingRow, STATE_LABEL, evacuationTime, exerciseTypeLabel, shortDate } from './preparedness';
import { findingCategoryLabel, isTechnicalCategory } from './finding-categories';

export interface BuildingDetail {
  building: { id: string; name: string };
  years: Array<{
    year: number;
    building: BuildingRow;
    reports: Array<{
      id: string; type: string; status: string; date: string | null; rating: string | null;
      positives: Array<{ title: string | null; description: string; category: string | null }>;
      gaps: Array<{ title: string | null; description: string; category: string | null; urgent: boolean; verifyBy: string | null; recommendations: string[] }>;
    }>;
  }>;
  evolution: {
    years: Array<{ year: number; progress: BuildingRow['progress']; exercises: Array<{ reportId: string; date: string | null; type: string; status: string; rating: string | null; evacuationSeconds: number | null; occupants: string | null }>; gapCategories: string[] }>;
    gapTrends: Array<{ category: string; label: string; technical: boolean; years: number[]; trend: 'RECURRING' | 'RESOLVED' | 'NEW' | 'PAST' }>;
    previousRecommendations: Array<{ reportId: string; text: string; category: string | null; stillObserved: boolean }>;
  };
  assessments: Array<{ year: number; rating: number | null; comment: string | null }>;
}

const card: React.CSSProperties = { padding: 18, border: '1px solid var(--p-border)', borderRadius: 12, background: 'var(--p-surface)', display: 'grid', gap: 10, minWidth: 0 };
const h2: React.CSSProperties = { margin: 0, fontSize: 16, fontWeight: 800 };
const muted: React.CSSProperties = { margin: 0, fontSize: 13, color: 'var(--p-text-2)' };
const TREND: Record<string, { label: string; tone: string }> = {
  RECURRING: { label: 'Récurrente', tone: 'LATE' },
  NEW: { label: 'Nouvelle', tone: 'PLANNED' },
  RESOLVED: { label: 'Réglée', tone: 'DONE' },
  PAST: { label: 'Années antérieures', tone: 'UNSCHEDULED' },
};

function useYear(detail: BuildingDetail) {
  const years = detail.years.map((y) => y.year).sort((a, b) => b - a);
  const current = new Date().getFullYear();
  const [year, setYear] = useState(years.includes(current) ? current : years[0]);
  useEffect(() => { if (!years.includes(year)) setYear(years[0]); }, [years, year]);
  return { years, year, setYear, data: detail.years.find((y) => y.year === year) };
}

function YearSelect({ years, year, onChange }: { years: number[]; year: number; onChange: (y: number) => void }) {
  if (years.length < 2) return <strong>{year}</strong>;
  return <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontSize: 14, fontWeight: 700 }}>Année
    <select value={year} onChange={(e) => onChange(Number(e.target.value))} style={{ minHeight: 38, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--p-border-strong)', background: 'var(--p-surface)', color: 'var(--p-text)', font: 'inherit' }}>
      {years.map((y) => <option key={y} value={y}>{y}</option>)}
    </select></label>;
}

export function Overview({ detail }: { detail: BuildingDetail }) {
  const { years, year, setYear, data } = useYear(detail);
  if (!data) return <p className={styles.empty}>Aucune année de mandat pour ce bâtiment.</p>;
  const b = data.building;
  const upcoming = b.activities.filter((a) => a.state === 'PLANNED' || a.state === 'LATE' || a.state === 'UNSCHEDULED').slice(0, 5);
  const urgent = data.reports.flatMap((r) => r.gaps.filter((g) => g.urgent && isTechnicalCategory(g.category)));
  const assessment = detail.assessments.find((a) => a.year === year);
  return <div style={{ display: 'grid', gap: 14 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><h2 style={h2}>L’année {year} en un coup d’œil</h2><YearSelect years={years} year={year} onChange={setYear} /></div>
    <div className={styles.summary}>
      <div className={`${styles.metric} ${styles.metricStatic}`}><small>Avancement</small><strong>{b.progress.percent !== null ? `${b.progress.percent} %` : '—'}</strong><span>{b.progress.done} activités réalisées sur {b.progress.total}</span></div>
      <div className={`${styles.metric} ${styles.metricStatic}`}><small>En retard</small><strong style={{ color: b.progress.late ? 'var(--p-red-text)' : undefined }}>{b.progress.late}</strong><span>{b.progress.planned} planifiée{b.progress.planned > 1 ? 's' : ''}</span></div>
      <div className={`${styles.metric} ${styles.metricStatic}`}><small>Dernier exercice</small><strong style={{ fontSize: 17 }}>{b.lastExercise ? (b.lastExercise.rating ?? exerciseTypeLabel(b.lastExercise.type)) : 'Aucun'}</strong><span>{b.lastExercise ? `${shortDate(b.lastExercise.date)}${b.lastExercise.evacuationSeconds !== null ? ` · ${evacuationTime(b.lastExercise.evacuationSeconds)}` : ''}${b.lastExercise.occupants ? ` · ${b.lastExercise.occupants} occupants` : ''}` : `en ${year}`}</span></div>
      <div className={`${styles.metric} ${styles.metricStatic}`}><small>Correctifs urgents</small><strong style={{ color: b.urgentFixes ? 'var(--p-red-text)' : undefined }}>{b.urgentFixes}</strong><span>{b.technicalFixes} correctif{b.technicalFixes > 1 ? 's' : ''} technique{b.technicalFixes > 1 ? 's' : ''} relevé{b.technicalFixes > 1 ? 's' : ''}</span></div>
    </div>
    {b.progress.total > 0 && <section style={card} aria-label="Frise de l’année"><YearTimeline activities={b.activities} year={year} /><Legend /></section>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
      <section style={card}><h3 style={h2}>À venir et à rattraper</h3>
        {upcoming.length ? upcoming.map((a) => <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 14 }}><span>{a.label}</span><span className={`${styles.chip} ${styles[a.state]}`}>{a.state === 'UNSCHEDULED' ? 'À planifier' : `${STATE_LABEL[a.state]} · ${shortDate(a.date)}`}</span></div>) : <p style={muted}>Toutes les activités de l’année sont réalisées.</p>}
      </section>
      <section style={card}><h3 style={h2}>Correctifs techniques urgents</h3>
        {urgent.length ? urgent.map((g, i) => <div key={i} style={{ fontSize: 14 }}><strong>{findingCategoryLabel(g.category)}</strong><p style={{ margin: '2px 0' }}>{g.description}</p>{g.verifyBy && <p style={muted}>À faire vérifier par : {g.verifyBy}</p>}</div>) : <p style={muted}>Aucun correctif urgent relevé en {year}.</p>}
      </section>
      {assessment && (assessment.comment || assessment.rating) && <section style={card}><h3 style={h2}>Appréciation du conseiller</h3>
        {assessment.rating && <p style={{ margin: 0, fontWeight: 800 }}>{assessment.rating} sur 5</p>}
        {assessment.comment && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{assessment.comment}</p>}
      </section>}
    </div>
  </div>;
}

export function Activities({ detail }: { detail: BuildingDetail }) {
  const { years, year, setYear, data } = useYear(detail);
  if (!data) return <p className={styles.empty}>Aucune activité.</p>;
  return <div style={{ display: 'grid', gap: 14 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><h2 style={h2}>Activités {year}</h2><YearSelect years={years} year={year} onChange={setYear} /></div>
    <section style={card}>
      {data.building.activities.length ? data.building.activities.map((a) => <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--p-border)', fontSize: 14 }}>
        <span><strong>{a.label}</strong>{a.label !== a.typeLabel && <span style={{ color: 'var(--p-text-2)' }}> · {a.typeLabel}</span>}{a.report?.rating && <span style={{ color: 'var(--p-text-2)' }}> · cote {a.report.rating}</span>}</span>
        <span className={`${styles.chip} ${styles[a.state]}`}>{a.state === 'UNSCHEDULED' ? 'À planifier' : `${STATE_LABEL[a.state]}${a.date ? ` · ${new Date(a.date).toLocaleDateString('fr-CA')}` : ''}`}</span>
      </div>) : <p style={muted}>Aucune activité pour {year}.</p>}
    </section>
    {data.reports.map((r) => <section key={r.id} style={card} aria-label={`Rapport ${exerciseTypeLabel(r.type)}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><h3 style={h2}>{exerciseTypeLabel(r.type)} — {r.date ? new Date(r.date).toLocaleDateString('fr-CA') : 'date à confirmer'}</h3>{r.rating && <strong>{r.rating}</strong>}</div>
      {r.positives.length > 0 && <><h4 style={{ margin: '4px 0 0', fontSize: 14 }}>Bons coups</h4><ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>{r.positives.map((p, i) => <li key={i}>{p.title ? <strong>{p.title}. </strong> : null}{p.description}</li>)}</ul></>}
      {r.gaps.length > 0 && <><h4 style={{ margin: '4px 0 0', fontSize: 14 }}>Lacunes et recommandations</h4><ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, display: 'grid', gap: 6 }}>{r.gaps.map((g, i) => <li key={i}><strong>{findingCategoryLabel(g.category)}</strong>{g.urgent && <span className={styles.urgent}> · urgent</span>} — {g.description}{g.recommendations.map((rec, j) => <div key={j} style={{ color: 'var(--p-text-2)' }}>Recommandation : {rec}</div>)}{g.verifyBy && <div style={{ color: 'var(--p-text-2)' }}>À faire vérifier par : {g.verifyBy}</div>}</li>)}</ul></>}
      <p style={muted}>Le rapport officiel signé se trouve dans Documents.</p>
    </section>)}
  </div>;
}

export function Evolution({ detail }: { detail: BuildingDetail }) {
  const e = detail.evolution;
  const years = useMemo(() => [...e.years].sort((a, b) => b.year - a.year), [e.years]);
  if (!years.length) return <p className={styles.empty}>L’évolution apparaîtra dès la première année de mandat.</p>;
  return <div style={{ display: 'grid', gap: 14 }}>
    <section style={card}><h2 style={h2}>Année par année</h2>
      <div className={styles.gridWrap}><table className={styles.grid}>
        <thead><tr><th scope="col">Année</th><th scope="col">Avancement</th><th scope="col">Exercices</th><th scope="col">Lacunes relevées</th></tr></thead>
        <tbody>{years.map((y) => <tr key={y.year}>
          <td>{y.year}</td>
          <td>{y.progress.percent !== null ? `${y.progress.percent} % (${y.progress.done}/${y.progress.total})` : '—'}</td>
          <td>{y.exercises.length ? y.exercises.map((x) => <div key={x.reportId}>{shortDate(x.date)} · {exerciseTypeLabel(x.type)}{x.rating ? ` · ${x.rating}` : ''}{x.evacuationSeconds !== null ? ` · ${evacuationTime(x.evacuationSeconds)}` : ''}</div>) : '—'}</td>
          <td>{y.gapCategories.length ? y.gapCategories.map(findingCategoryLabel).join(' ; ') : '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
    <section style={card}><h2 style={h2}>Lacunes d’une année à l’autre</h2>
      {e.gapTrends.length ? e.gapTrends.map((g) => <div key={g.category} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', fontSize: 14, padding: '4px 0' }}>
        <span><strong>{g.label}</strong>{g.technical && <span style={{ color: 'var(--p-text-2)' }}> (technique)</span>} — relevée en {g.years.join(', ')}</span>
        <span className={`${styles.chip} ${styles[TREND[g.trend].tone]}`}>{TREND[g.trend].label}</span>
      </div>) : <p style={muted}>Aucune lacune classée pour l’instant.</p>}
    </section>
    {e.previousRecommendations.length > 0 && <section style={card}><h2 style={h2}>Recommandations de l’année précédente</h2>
      {e.previousRecommendations.map((r, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', fontSize: 14, padding: '4px 0' }}>
        <span>{r.text}{r.category && <span style={{ color: 'var(--p-text-2)' }}> · {findingCategoryLabel(r.category)}</span>}</span>
        <span className={`${styles.chip} ${styles[r.stillObserved ? 'LATE' : 'DONE']}`}>{r.stillObserved ? 'Encore observée' : 'Non observée cette année'}</span>
      </div>)}
    </section>}
  </div>;
}
