'use client';

import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useParams } from 'next/navigation';

// CORO Ops — « Mon étape » : lien reçu par courriel ou SMS quand le protocole
// d'intervention confie une étape à un membre de l'équipe d'urgence.
// Ouvrir la page ne confirme rien : « Je m'en occupe » et « C'est fait »
// sont des gestes explicites. « Je ne peux pas » confie tout de suite
// l'étape au membre suivant du même rôle, sinon au poste de sécurité.

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002/api';

type Step = {
  title: string;
  text: string | null;
  buildingName: string;
  incidentLabel: string;
  isExercise: boolean;
  incidentActive: boolean;
  status: string;
  ackDeadlineAt: string | null;
  acknowledgedAt: string | null;
  completedAt: string | null;
};

const button = (bg: string): CSSProperties => ({
  width: '100%',
  padding: '18px 16px',
  borderRadius: 6,
  border: 'none',
  backgroundColor: bg,
  color: '#FFFFFF',
  fontSize: 19,
  fontWeight: 800,
  cursor: 'pointer',
});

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
    if (!res.ok) throw new Error(data?.message || 'Lien inconnu ou expiré');
    return data as Step;
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void call('', 'GET').then(setStep).catch((e: Error) => setError(e.message));
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chargement unique du lien
  }, [token]);

  const act = async (path: string) => {
    setSending(true);
    setError('');
    try {
      setStep(await call(path, 'POST'));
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
      const res = (await call('/decline', 'POST', { note: note.trim() || undefined })) as unknown as { handedTo: 'MEMBER' | 'CONSOLE' };
      setDeclined(res.handedTo);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const done = step?.status === 'COMPLETED';
  // Une étape d'une seule phrase a le même titre et la même consigne : on ne la répète pas.
  const same = (a: string, b: string) => a.replace(/[\s.…:;]+$/u, '').trim().toLowerCase() === b.replace(/[\s.…:;]+$/u, '').trim().toLowerCase();
  const showText = Boolean(step?.text && !same(step.text, step.title));
  const taken = step && step.status !== 'PENDING';

  return (
    <main style={{ minHeight: '100vh', background: '#F8F9FA', fontFamily: 'system-ui, -apple-system, sans-serif', color: '#2C3E50', padding: '24px 16px' }}>
      <div style={{ maxWidth: 520, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ fontSize: 26, fontWeight: 900 }}>CO<span style={{ color: '#C0392B' }}>RO</span></div>
        {error && <p role="alert" style={{ margin: 0, padding: 14, borderRadius: 6, background: '#FDEDEC', color: '#922B21', fontSize: 15 }}>{error}</p>}
        {!step && !error && <p role="status" style={{ fontSize: 15, color: '#6C757D' }}>Chargement de votre étape…</p>}
        {step && (
          <section style={{ background: '#FFFFFF', border: '1px solid #DEE2E6', borderRadius: 6, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 13, color: '#6C757D' }}>
              {step.isExercise && <strong style={{ background: '#E67E22', color: '#FFFFFF', padding: '2px 8px', borderRadius: 4, marginRight: 8 }}>EXERCICE</strong>}
              {step.incidentLabel} · {step.buildingName}
            </div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#C0392B', lineHeight: 1.3 }}>{step.title}</h1>
            {showText && <p style={{ margin: 0, fontSize: 17, lineHeight: 1.5 }}>{step.text}</p>}
            {declined ? (
              <p role="status" style={{ margin: 0, padding: 14, borderRadius: 6, background: '#F1F3F5', color: '#2C3E50', fontSize: 17, fontWeight: 700 }}>
                {declined === 'MEMBER'
                  ? 'C’est noté : l’étape est confiée à un autre membre de l’équipe. Vous n’avez rien d’autre à faire pour celle-ci.'
                  : 'C’est noté : le poste de sécurité confie l’étape à quelqu’un d’autre. Vous n’avez rien d’autre à faire pour celle-ci.'}
              </p>
            ) : done ? (
              <p role="status" style={{ margin: 0, padding: 14, borderRadius: 6, background: '#E8F5E9', color: '#1E6B34', fontSize: 17, fontWeight: 700 }}>
                Merci, c’est noté. La suite du protocole est lancée.
              </p>
            ) : !step.incidentActive ? (
              <p style={{ margin: 0, fontSize: 15, color: '#6C757D' }}>L’incident est terminé : rien d’autre à faire.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {!taken && (
                  <button type="button" style={button('#2C3E50')} disabled={sending} onClick={() => void act('/acknowledge')}>
                    Je m’en occupe
                  </button>
                )}
                {taken && <p role="status" style={{ margin: 0, fontSize: 14, color: '#1E6B34', fontWeight: 600 }}>Pris en charge. Confirmez quand c’est fait.</p>}
                <button type="button" style={button('#27AE60')} disabled={sending} onClick={() => void act('/complete')}>
                  C’est fait
                </button>
                {!declining ? (
                  <button type="button" disabled={sending} onClick={() => setDeclining(true)}
                    style={{ ...button('#FFFFFF'), color: '#A93226', border: '2px solid #E6B0AA', fontSize: 16, padding: '14px 16px' }}>
                    Je ne peux pas
                  </button>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, border: '1px solid #E6B0AA', borderRadius: 6, background: '#FDF2F1' }}>
                    <label htmlFor="decline-note" style={{ fontSize: 14, fontWeight: 600 }}>Pourquoi ? (facultatif)</label>
                    <input id="decline-note" type="text" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)}
                      placeholder="Ex. : je ne suis pas sur place, je suis blessé…"
                      style={{ padding: '12px', borderRadius: 4, border: '1px solid #DEE2E6', fontSize: 16 }} />
                    <button type="button" style={button('#A93226')} disabled={sending} onClick={() => void decline()}>
                      Confier l’étape à quelqu’un d’autre
                    </button>
                    <button type="button" disabled={sending} onClick={() => setDeclining(false)}
                      style={{ background: 'none', border: 'none', color: '#6C757D', fontSize: 15, padding: 8, cursor: 'pointer' }}>
                      Annuler
                    </button>
                  </div>
                )}
                {!taken && step.ackDeadlineAt && (
                  <p style={{ margin: 0, fontSize: 13, color: '#6C757D' }}>
                    Sans réponse avant {new Date(step.ackDeadlineAt).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })}, l’étape passe à un suppléant ou au poste de sécurité.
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
