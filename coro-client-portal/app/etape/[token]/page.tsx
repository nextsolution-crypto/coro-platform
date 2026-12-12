'use client';

import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useParams } from 'next/navigation';

// CORO Ops — « Mon étape » / « My step » : lien reçu par courriel ou SMS quand
// le protocole d'intervention confie une étape à un membre de l'équipe
// d'urgence. Page bilingue (français, puis anglais).
// Ouvrir la page ne confirme rien : « Je m'en occupe » et « C'est fait »
// sont des gestes explicites. « Je ne peux pas » confie tout de suite
// l'étape au membre suivant du même rôle, sinon au poste de sécurité.

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002/api';

type Step = {
  title: string;
  text: string | null;
  titleEN?: string | null;
  textEN?: string | null;
  buildingName: string;
  incidentLabel: string;
  incidentLabelEN?: string;
  isExercise: boolean;
  incidentActive: boolean;
  status: string;
  ackDeadlineAt: string | null;
  acknowledgedAt: string | null;
  completedAt: string | null;
};

const button = (bg: string): CSSProperties => ({
  width: '100%',
  padding: '16px 16px',
  borderRadius: 6,
  border: 'none',
  backgroundColor: bg,
  color: '#FFFFFF',
  fontSize: 18,
  fontWeight: 800,
  cursor: 'pointer',
  lineHeight: 1.25,
});
const sub: CSSProperties = { display: 'block', fontSize: 14, fontWeight: 600, opacity: 0.85 };

// Une étape d'une seule phrase a le même titre et la même consigne : on ne la répète pas.
const norm = (v: string) => v.replace(/[\s.…:;]+$/u, '').trim().toLowerCase();
const same = (a: string, b: string) => norm(a) === norm(b);
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });

export default function OpsStepPage() {
  const params = useParams();
  const token = String(params.token);
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState('');
  const [declined, setDeclined] = useState<null | 'MEMBER' | 'CONSOLE'>(null);

  const call = async (path: string, method: 'GET' | 'POST', body?: unknown) => {
    const res = await fetch(`${API_URL}/incidents/tasks/step/${encodeURIComponent(token)}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || 'Lien inconnu ou expiré · Unknown or expired link');
    return data;
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void call('', 'GET').then((d) => setStep(d as Step)).catch((e: Error) => setError(e.message));
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chargement unique du lien
  }, [token]);

  const act = async (path: string) => {
    setSending(true);
    setError('');
    try {
      setStep((await call(path, 'POST')) as Step);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const decline = async () => {
    setSending(true);
    setError('');
    try {
      const res = (await call('/decline', 'POST', { note: note.trim() || undefined })) as { handedTo: 'MEMBER' | 'CONSOLE' };
      setDeclined(res.handedTo);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const done = step?.status === 'COMPLETED';
  const taken = step && step.status !== 'PENDING';
  const titleEN = step?.titleEN || '';
  const showText = Boolean(step?.text && !same(step.text, step.title));
  const showTextEN = Boolean(step?.textEN && !same(step.textEN, titleEN || step.title));

  return (
    <main style={{ minHeight: '100vh', background: '#F8F9FA', fontFamily: 'system-ui, -apple-system, sans-serif', color: '#2C3E50', padding: '24px 16px' }}>
      <div style={{ maxWidth: 520, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ fontSize: 26, fontWeight: 900 }}>CO<span style={{ color: '#C0392B' }}>RO</span></div>
        {error && <p role="alert" style={{ margin: 0, padding: 14, borderRadius: 6, background: '#FDEDEC', color: '#922B21', fontSize: 15 }}>{error}</p>}
        {!step && !error && <p role="status" style={{ fontSize: 15, color: '#6C757D' }}>Chargement de votre étape… · Loading your step…</p>}
        {step && (
          <section style={{ background: '#FFFFFF', border: '1px solid #DEE2E6', borderRadius: 6, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 13, color: '#6C757D' }}>
              {step.isExercise && <strong style={{ background: '#E67E22', color: '#FFFFFF', padding: '2px 8px', borderRadius: 4, marginRight: 8 }}>EXERCICE / DRILL</strong>}
              {step.incidentLabel}{step.incidentLabelEN && step.incidentLabelEN !== step.incidentLabel ? ` · ${step.incidentLabelEN}` : ''} · {step.buildingName}
            </div>
            <div lang="fr">
              <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#C0392B', lineHeight: 1.3 }}>{step.title}</h1>
              {showText && <p style={{ margin: '8px 0 0', fontSize: 17, lineHeight: 1.5 }}>{step.text}</p>}
            </div>
            {titleEN && (
              <div lang="en" style={{ borderTop: '1px solid #F1F3F5', paddingTop: 12 }}>
                <p style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#A93226', lineHeight: 1.3 }}>{titleEN}</p>
                {showTextEN && <p style={{ margin: '8px 0 0', fontSize: 16, lineHeight: 1.5, color: '#495057' }}>{step.textEN}</p>}
              </div>
            )}
            {declined ? (
              <p role="status" style={{ margin: 0, padding: 14, borderRadius: 6, background: '#F1F3F5', color: '#2C3E50', fontSize: 16, fontWeight: 700 }}>
                {declined === 'MEMBER'
                  ? 'C’est noté : l’étape est confiée à un autre membre de l’équipe. Vous n’avez rien d’autre à faire pour celle-ci.'
                  : 'C’est noté : le poste de sécurité confie l’étape à quelqu’un d’autre. Vous n’avez rien d’autre à faire pour celle-ci.'}
                <span lang="en" style={{ ...sub, marginTop: 6 }}>
                  {declined === 'MEMBER'
                    ? 'Noted: the step has been given to another team member. Nothing else to do for this one.'
                    : 'Noted: the security desk will give the step to someone else. Nothing else to do for this one.'}
                </span>
              </p>
            ) : done ? (
              <p role="status" style={{ margin: 0, padding: 14, borderRadius: 6, background: '#E8F5E9', color: '#1E6B34', fontSize: 17, fontWeight: 700 }}>
                Merci, c’est noté. La suite du protocole est lancée.
                <span lang="en" style={{ ...sub, marginTop: 4 }}>Thank you, noted. The next steps have started.</span>
              </p>
            ) : !step.incidentActive ? (
              <p style={{ margin: 0, fontSize: 15, color: '#6C757D' }}>L’incident est terminé : rien d’autre à faire. · The incident is over: nothing else to do.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {!taken && (
                  <button type="button" style={button('#2C3E50')} disabled={sending} onClick={() => void act('/acknowledge')}>
                    Je m’en occupe<span lang="en" style={sub}>I’m on it</span>
                  </button>
                )}
                {taken && (
                  <p role="status" style={{ margin: 0, fontSize: 14, color: '#1E6B34', fontWeight: 600 }}>
                    Pris en charge. Confirmez quand c’est fait. · Taken in charge. Confirm when it is done.
                  </p>
                )}
                <button type="button" style={button('#27AE60')} disabled={sending} onClick={() => void act('/complete')}>
                  C’est fait<span lang="en" style={sub}>Done</span>
                </button>
                {!declining ? (
                  <button type="button" disabled={sending} onClick={() => setDeclining(true)}
                    style={{ ...button('#FFFFFF'), color: '#A93226', border: '2px solid #E6B0AA', fontSize: 16, padding: '12px 16px' }}>
                    Je ne peux pas<span lang="en" style={sub}>I can’t do it</span>
                  </button>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, border: '1px solid #E6B0AA', borderRadius: 6, background: '#FDF2F1' }}>
                    <label htmlFor="decline-note" style={{ fontSize: 14, fontWeight: 600 }}>Pourquoi ? (facultatif) · Why? (optional)</label>
                    <input id="decline-note" type="text" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)}
                      placeholder="Ex. : je ne suis pas sur place · e.g. I am not on site"
                      style={{ padding: '12px', borderRadius: 4, border: '1px solid #DEE2E6', fontSize: 16 }} />
                    <button type="button" style={button('#A93226')} disabled={sending} onClick={() => void decline()}>
                      Confier l’étape à quelqu’un d’autre<span lang="en" style={sub}>Give the step to someone else</span>
                    </button>
                    <button type="button" disabled={sending} onClick={() => setDeclining(false)}
                      style={{ background: 'none', border: 'none', color: '#6C757D', fontSize: 15, padding: 8, cursor: 'pointer' }}>
                      Annuler · Cancel
                    </button>
                  </div>
                )}
                {!taken && step.ackDeadlineAt && (
                  <p style={{ margin: 0, fontSize: 13, color: '#6C757D' }}>
                    Sans réponse avant {hhmm(step.ackDeadlineAt)}, l’étape passe au membre suivant ou au poste de sécurité.
                    <span lang="en" style={{ display: 'block', marginTop: 2 }}>Without an answer by {hhmm(step.ackDeadlineAt)}, the step goes to the next member or to the security desk.</span>
                  </p>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
