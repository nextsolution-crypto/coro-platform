'use client';

import { useEffect, useMemo, useState } from 'react';
import api from '@/lib/api';
import {
  FINDING_CATEGORIES,
  VERIFY_BY_SUGGESTIONS,
  isFindingCategory,
  isTechnicalCategory,
} from '@/lib/finding-categories';
import styles from './report.module.css';

const RATINGS = ['Excellent', 'Satisfaisant', 'À améliorer', 'Insatisfaisant'];

/** Même règle que le serveur (exercise-report-readiness.ts). */
export function missingForSubmission(report: any): string[] {
  const missing: string[] = [];
  if (!report.occurredAt) missing.push('la date et l’heure de l’exercice');
  if (!report.globalRating?.trim()) missing.push('la cote globale');
  if (report.type === 'EVACUATION') {
    if (report.evacuationSeconds == null) missing.push('le temps d’évacuation');
    if (report.occupantCount == null && !report.occupantCountNote?.trim())
      missing.push('le nombre d’occupants évacués (ou une estimation)');
  }
  const unclassified = (report.findings ?? []).filter((f: any) => f.type === 'GAP' && !isFindingCategory(f.category)).length;
  if (unclassified) missing.push(unclassified === 1 ? 'la catégorie d’une lacune' : `la catégorie de ${unclassified} lacunes`);
  return missing;
}

function localInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const field: React.CSSProperties = { width: '100%', minHeight: 40, padding: '8px 10px', border: '1px solid var(--cg-skin-border-default,#b8c5bf)', borderRadius: 8, background: 'var(--cg-skin-bg-fill1,#fff)', color: 'inherit', font: 'inherit' };
const label: React.CSSProperties = { display: 'grid', gap: 5, fontSize: 13, fontWeight: 700 };

/**
 * Indicateurs du bilan annuel et classement des constats.
 * - Brouillon : date, cote, temps et occupants s'enregistrent dans le rapport.
 * - Après soumission : on ne peut que compléter un indicateur vide.
 * - Catégorie, urgence et « à faire vérifier par » se modifient à tout moment.
 */
export default function BilanIndicatorsPanel({ report, onReportChange }: { report: any; onReportChange: (r: any) => void }) {
  const draft = report.status === 'DRAFT';
  const [occurredAt, setOccurredAt] = useState(localInput(report.occurredAt ?? report.scheduledAt));
  const [rating, setRating] = useState(report.globalRating ?? '');
  const [minutes, setMinutes] = useState(report.evacuationSeconds != null ? String(Math.floor(report.evacuationSeconds / 60)) : '');
  const [seconds, setSeconds] = useState(report.evacuationSeconds != null ? String(report.evacuationSeconds % 60) : '');
  const [count, setCount] = useState(report.occupantCount != null ? String(report.occupantCount) : '');
  const [note, setNote] = useState(report.occupantCountNote ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    setOccurredAt(localInput(report.occurredAt ?? report.scheduledAt));
    setRating(report.globalRating ?? '');
    setMinutes(report.evacuationSeconds != null ? String(Math.floor(report.evacuationSeconds / 60)) : '');
    setSeconds(report.evacuationSeconds != null ? String(report.evacuationSeconds % 60) : '');
    setCount(report.occupantCount != null ? String(report.occupantCount) : '');
    setNote(report.occupantCountNote ?? '');
  }, [report.id, report.lockVersion, report.occurredAt, report.globalRating, report.evacuationSeconds, report.occupantCount, report.occupantCountNote, report.scheduledAt]);

  const missing = useMemo(() => missingForSubmission(report), [report]);
  const evacuation = report.type === 'EVACUATION';
  const findings: any[] = report.findings ?? [];

  async function saveIndicators() {
    setBusy(true); setError(''); setMessage('');
    const totalSeconds = minutes === '' && seconds === '' ? null : Number(minutes || 0) * 60 + Number(seconds || 0);
    if (totalSeconds !== null && (!Number.isFinite(totalSeconds) || totalSeconds < 0)) { setError('Temps d’évacuation invalide.'); setBusy(false); return; }
    const occupantCount = count.trim() === '' ? null : Number(count);
    if (occupantCount !== null && (!Number.isInteger(occupantCount) || occupantCount < 0)) { setError('Le nombre d’occupants doit être un nombre entier. Pour une estimation, utilisez le champ « Estimation ».'); setBusy(false); return; }
    try {
      if (draft) {
        const body: Record<string, unknown> = {
          occurredAt: occurredAt ? new Date(occurredAt).toISOString() : null,
          globalRating: rating || null,
        };
        if (evacuation) Object.assign(body, { evacuationSeconds: totalSeconds, occupantCount, occupantCountNote: note.trim() || null });
        onReportChange((await api.put(`/exercise-reports/${report.id}`, body)).data);
      } else {
        const body: Record<string, unknown> = {};
        if (report.evacuationSeconds == null && totalSeconds !== null) body.evacuationSeconds = totalSeconds;
        if (report.occupantCount == null && occupantCount !== null) body.occupantCount = occupantCount;
        if (!report.occupantCountNote && note.trim()) body.occupantCountNote = note.trim();
        if (!Object.keys(body).length) { setMessage('Rien à compléter.'); setBusy(false); return; }
        const updated = (await api.put(`/exercise-reports/${report.id}/indicators`, body)).data;
        onReportChange({ ...report, ...updated });
      }
      setMessage('Enregistré.');
    } catch (caught: any) {
      setError(caught?.response?.data?.message ?? 'L’enregistrement a échoué.');
    } finally { setBusy(false); }
  }

  async function classify(finding: any, patch: Record<string, unknown>) {
    setError(''); setMessage('');
    try {
      const updated = (await api.put(`/exercise-reports/${report.id}/findings/${finding.id}/classification`, patch)).data;
      onReportChange({ ...report, findings: findings.map((f) => (f.id === finding.id ? { ...f, ...updated } : f)) });
    } catch (caught: any) {
      setError(caught?.response?.data?.message ?? 'Le classement n’a pas été enregistré.');
    }
  }

  const locked = (value: unknown) => !draft && value !== null && value !== undefined && value !== '';

  return <section className={styles.card} aria-labelledby="bilan-indicateurs">
    <h2 id="bilan-indicateurs">Indicateurs et classement des constats</h2>
    <p className={styles.empty} style={{ marginTop: -6 }}>Ces informations alimentent l’avancement du client et le bilan annuel (temps, occupants, cote, lacunes récurrentes, correctifs techniques).</p>
    {draft && missing.length > 0 && <p className={styles.error} role="status">Avant de soumettre, complétez : {missing.join(', ')}.</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 12, margin: '12px 0' }}>
      <label style={label}>Date et heure de l’exercice
        <input type="datetime-local" style={field} value={occurredAt} disabled={!draft} onChange={(e) => setOccurredAt(e.target.value)} />
      </label>
      <label style={label}>Cote globale
        <select style={field} value={rating} disabled={!draft} onChange={(e) => setRating(e.target.value)}>
          <option value="">— Choisir —</option>
          {RATINGS.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </label>
      {evacuation && <>
        <div style={label}>Temps d’évacuation
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input aria-label="Minutes" inputMode="numeric" style={{ ...field, width: 80 }} value={minutes} disabled={locked(report.evacuationSeconds)} onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ''))} /> min
            <input aria-label="Secondes" inputMode="numeric" style={{ ...field, width: 70 }} value={seconds} disabled={locked(report.evacuationSeconds)} onChange={(e) => setSeconds(e.target.value.replace(/\D/g, '').slice(0, 2))} /> s
          </div>
        </div>
        <label style={label}>Occupants évacués (nombre)
          <input inputMode="numeric" style={field} value={count} disabled={locked(report.occupantCount)} onChange={(e) => setCount(e.target.value.replace(/[^\d]/g, ''))} />
        </label>
        <label style={label}>Ou estimation (ex. « environ 1 500 »)
          <input style={field} value={note} maxLength={120} disabled={locked(report.occupantCountNote)} onChange={(e) => setNote(e.target.value)} />
        </label>
      </>}
    </div>
    <div className={styles.actions} style={{ marginTop: 0 }}>
      <button type="button" disabled={busy} onClick={() => void saveIndicators()}>{busy ? 'Enregistrement…' : draft ? 'Enregistrer les indicateurs' : 'Compléter les indicateurs manquants'}</button>
      {message && <span role="status" style={{ alignSelf: 'center', color: 'var(--cg-skin-text-success,#1E8449)', fontWeight: 700 }}>{message}</span>}
    </div>

    <h3 style={{ margin: '20px 0 6px', fontSize: 15 }}>Classement des constats</h3>
    {!findings.length ? <p className={styles.empty}>Aucun constat à classer.</p> : findings.map((f) => {
      const technical = isTechnicalCategory(f.category);
      return <article key={f.id} className={styles.item} style={{ display: 'grid', gap: 8 }}>
        <strong>{f.type === 'GAP' ? 'Lacune' : 'Point positif'} · {f.title || f.description.slice(0, 80)}</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10, alignItems: 'end' }}>
          <label style={label}>Catégorie{f.type === 'GAP' && !isFindingCategory(f.category) && <span style={{ color: '#B42318', fontWeight: 700 }}> — à classer</span>}
            <select style={field} value={f.category ?? ''} onChange={(e) => void classify(f, { category: e.target.value || null, ...(isTechnicalCategory(e.target.value) ? {} : { urgent: false, verifyBy: null }) })}>
              <option value="">— Choisir —</option>
              {FINDING_CATEGORIES.map((c) => <option key={c.code} value={c.code}>{c.label}{c.technical ? ' (technique)' : ''}</option>)}
            </select>
          </label>
          {f.type === 'GAP' && technical && <>
            <label style={label}>À faire vérifier par
              <input list={`verify-${f.id}`} style={field} defaultValue={f.verifyBy ?? ''} maxLength={200} onBlur={(e) => { if ((e.target.value || null) !== (f.verifyBy ?? null)) void classify(f, { verifyBy: e.target.value || null }); }} />
              <datalist id={`verify-${f.id}`}>{VERIFY_BY_SUGGESTIONS.map((v) => <option key={v} value={v} />)}</datalist>
            </label>
            <label style={{ ...label, display: 'flex', alignItems: 'center', gap: 8, minHeight: 40 }}>
              <input type="checkbox" checked={!!f.urgent} onChange={(e) => void classify(f, { urgent: e.target.checked })} style={{ width: 20, height: 20 }} />
              Correctif urgent (à régler sans délai)
            </label>
          </>}
        </div>
      </article>;
    })}
  </section>;
}
