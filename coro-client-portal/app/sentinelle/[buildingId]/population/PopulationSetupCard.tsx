'use client';
import { useState } from 'react';

// Mise en service de Sentinelle Population (déc. 2026) : les étapes dans
// l'ordre, calculées par le serveur (GET …/population/rue/setup). Chaque étape
// dit pourquoi elle existe, ce qui manque en clair et ouvre le bon écran.

export type SetupStep = {
  key: string;
  title: string;
  why: string;
  status: 'DONE' | 'TODO' | 'BLOCKED';
  required: boolean;
  todo: string[];
  action: 'SITE_DATA' | 'SCENARIO_REVIEW' | 'PROGRAM_SETTINGS' | 'SHARE_REGISTRATION' | 'TEST_ALERT' | 'DOCUMENTS' | 'MESSAGES';
  actionLabel: string;
  scenarioId?: string;
};

export type SetupSummary = {
  state: 'NOT_STARTED' | 'IN_PROGRESS' | 'READY_TEST' | 'READY_LIVE' | 'SUSPENDED';
  headline: string;
  detail: string;
  done: number;
  total: number;
  deliveryMode: 'SANDBOX' | 'LIVE' | null;
  nextStepKey: string | null;
  steps: SetupStep[];
};

const STATUS = {
  DONE: { mark: '✓', bg: '#E8F6EF', color: '#1E8449', label: 'Fait' },
  TODO: { mark: '', bg: '#FEF5E7', color: '#B9770E', label: 'À faire' },
  BLOCKED: { mark: '', bg: '#F1F3F5', color: '#ADB5BD', label: 'En attente' },
} as const;

export default function PopulationSetupCard({
  setup,
  onAction,
}: {
  setup: SetupSummary;
  onAction: (step: SetupStep) => void;
}) {
  const ready = setup.state === 'READY_TEST' || setup.state === 'READY_LIVE';
  const [expanded, setExpanded] = useState(!ready);
  const percent = setup.total ? Math.round((setup.done / setup.total) * 100) : 0;

  return (
    <section
      aria-labelledby="population-setup-title"
      style={{ marginBottom: 18, background: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: '18px 20px' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div>
          <p style={{ margin: '0 0 4px', fontSize: 11, fontWeight: 800, color: '#6C757D', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Mise en service
          </p>
          <h2 id="population-setup-title" style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#2C3E50' }}>
            {ready ? 'Toutes les étapes obligatoires sont faites' : `${setup.done} étape(s) sur ${setup.total}`}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          style={{ padding: '7px 12px', borderRadius: 4, border: '1px solid #DEE2E6', background: '#FFFFFF', color: '#2C3E50', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
        >
          {expanded ? 'Réduire' : 'Voir les étapes'}
        </button>
      </div>

      <div aria-hidden style={{ height: 6, background: '#F1F3F5', borderRadius: 4, marginTop: 12, overflow: 'hidden' }}>
        <div style={{ width: `${percent}%`, height: '100%', background: ready ? '#1E8449' : '#C0392B' }} />
      </div>

      {expanded ? (
        <ol style={{ listStyle: 'none', margin: '14px 0 0', padding: 0 }}>
          {setup.steps.map((step, index) => {
            const s = STATUS[step.status];
            const isNext = step.key === setup.nextStepKey;
            return (
              <li
                key={step.key}
                style={{
                  display: 'flex',
                  gap: 12,
                  padding: '12px 0',
                  borderTop: '1px solid #F1F3F5',
                  background: isNext ? '#FFFBF5' : undefined,
                }}
              >
                <span
                  aria-label={s.label}
                  style={{
                    flex: '0 0 28px', height: 28, borderRadius: '50%', background: s.bg, color: s.color,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 13,
                  }}
                >
                  {s.mark || index + 1}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14, color: step.status === 'BLOCKED' ? '#ADB5BD' : '#2C3E50' }}>{step.title}</strong>
                    {!step.required ? <span style={{ fontSize: 11, color: '#6C757D' }}>(recommandé)</span> : null}
                    {isNext ? <span style={{ fontSize: 11, fontWeight: 800, color: '#C0392B' }}>Prochaine étape</span> : null}
                  </div>
                  <div style={{ fontSize: 12, color: '#6C757D', marginTop: 2 }}>{step.why}</div>
                  {step.todo.length && step.status !== 'DONE' ? (
                    <ul style={{ margin: '6px 0 0 16px', padding: 0, fontSize: 13, color: '#2C3E50' }}>
                      {step.todo.map((t) => (
                        <li key={t} style={{ marginBottom: 2 }}>{t}</li>
                      ))}
                    </ul>
                  ) : null}
                  {step.status === 'DONE' && step.todo.length ? (
                    <div style={{ fontSize: 12, color: '#1E8449', marginTop: 4 }}>{step.todo.join(' · ')}</div>
                  ) : null}
                </div>
                {step.status !== 'BLOCKED' ? (
                  <button
                    type="button"
                    onClick={() => onAction(step)}
                    style={{
                      alignSelf: 'center', padding: '7px 12px', borderRadius: 4, whiteSpace: 'nowrap', cursor: 'pointer', fontSize: 12, fontWeight: 700,
                      border: isNext ? 'none' : '1px solid #DEE2E6',
                      background: isNext ? '#C0392B' : '#FFFFFF',
                      color: isNext ? '#FFFFFF' : '#2C3E50',
                    }}
                  >
                    {step.status === 'DONE' ? 'Ouvrir' : step.actionLabel}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
