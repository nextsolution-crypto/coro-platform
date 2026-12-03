'use client';
import styles from './preparedness.module.css';
import { BuildingRow, STATE_LABEL, shortDate, yearPosition } from './preparedness';

const MONTHS = ['janv.', 'avr.', 'juil.', 'oct.', 'déc.'];

/** Frise de l'année : chaque activité datée est un point placé à sa date ; trait pointillé = aujourd'hui. */
export default function YearTimeline({ activities, year, showMonths = true }: { activities: BuildingRow['activities']; year: number; showMonths?: boolean }) {
  const today = yearPosition(new Date().toISOString(), year);
  const placed = activities
    .map((a) => ({ a, left: yearPosition(a.date, year) }))
    .filter((x): x is { a: BuildingRow['activities'][number]; left: number } => x.left !== null);
  return <div>
    <div className={styles.timeline} role="img" aria-label={`${placed.length} activité${placed.length > 1 ? 's' : ''} datée${placed.length > 1 ? 's' : ''} en ${year}`}>
      <div className={styles.axis} />
      {today !== null && <div className={styles.today} style={{ left: `${today}%` }} aria-hidden="true" />}
      {placed.map(({ a, left }) => (
        <span key={a.id} className={`${styles.marker} ${styles[a.state]}`} style={{ left: `${left}%` }}
          title={`${a.label} — ${shortDate(a.date)} — ${STATE_LABEL[a.state]}${a.report?.rating ? ` · ${a.report.rating}` : ''}`} />
      ))}
    </div>
    {showMonths && <div className={styles.months} aria-hidden="true">{MONTHS.map((m) => <span key={m}>{m}</span>)}</div>}
  </div>;
}

export function Legend() {
  return <div className={styles.legend}>
    {(['DONE', 'PLANNED', 'LATE', 'UNSCHEDULED'] as const).map((s) => <span key={s}><i className={`${styles.dot} ${styles[s]}`} />{STATE_LABEL[s]}</span>)}
    <span>Trait pointillé : aujourd’hui</span>
  </div>;
}
