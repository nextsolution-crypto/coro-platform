'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

// Lien personnel reçu par SMS ou courriel quand une évacuation est déclenchée
// (Sentinelle, lot 2, déc. 2026) : « Je suis en sécurité » ou « J'ai besoin
// d'aide », avec le point de rassemblement si la personne y est.

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002/api';

type Info = {
  firstName: string;
  buildingName: string;
  active: boolean;
  status: string;
  assemblyPointId: string | null;
  points: { id: string; name: string; location: string | null }[];
};

const button = (bg: string): React.CSSProperties => ({
  width: '100%',
  padding: '20px 16px',
  borderRadius: 6,
  border: 'none',
  backgroundColor: bg,
  color: '#FFFFFF',
  fontSize: 20,
  fontWeight: 800,
  cursor: 'pointer',
});

export default function SelfSafetyPage() {
  const params = useParams();
  const token = params.token as string;
  const [info, setInfo] = useState<Info | null>(null);
  const [pointId, setPointId] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<'SAFE' | 'HELP' | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(`${API_URL}/occupancy/evacuation-self/${encodeURIComponent(token)}`);
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.message || 'Lien inconnu ou expiré');
        setInfo(data);
        if (data.assemblyPointId) setPointId(data.assemblyPointId);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Lien inconnu ou expiré');
      }
    })();
  }, [token]);

  const send = async (status: 'SAFE' | 'HELP') => {
    setSending(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/occupancy/evacuation-self/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Sans point choisi alors que le bâtiment en a : « en sécurité ailleurs ».
        body: JSON.stringify({
          status,
          assemblyPointId: pointId || undefined,
          elsewhere: status === 'SAFE' && !pointId && (info?.points.length ?? 0) > 0,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || 'Réponse non enregistrée');
      setDone(status);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Réponse non enregistrée. Réessayez.');
    } finally {
      setSending(false);
    }
  };

  const frame = (children: React.ReactNode) => (
    <main style={{ minHeight: '100vh', backgroundColor: '#F8F9FA', padding: '28px 18px', fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif' }}>
      <div style={{ maxWidth: 440, margin: '0 auto' }}>
        <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 800, color: '#C0392B', letterSpacing: '0.08em' }}>
          CORO · ÉVACUATION · EVACUATION
        </p>
        {children}
      </div>
    </main>
  );

  if (error && !info) return frame(<p style={{ fontSize: 16, color: '#C0392B', fontWeight: 700 }}>{error}</p>);
  if (!info) return frame(<p style={{ color: '#ADB5BD' }}>Chargement…</p>);

  if (!info.active) {
    return frame(
      <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 20 }}>
        <p style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#2C3E50' }}>Cette évacuation est terminée.</p>
        <p lang="en" style={{ margin: '8px 0 0', fontSize: 14, color: '#6C757D' }}>This evacuation is over.</p>
      </div>,
    );
  }

  if (done) {
    const help = done === 'HELP';
    return frame(
      <div style={{ backgroundColor: help ? '#FDEDEC' : '#EAFAF1', borderRadius: 6, padding: 20, textAlign: 'center' }}>
        <p style={{ fontSize: 56, margin: '0 0 8px' }}>{help ? '🆘' : '✅'}</p>
        <p style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 900, color: help ? '#C0392B' : '#1E8449' }}>
          {help ? 'Demande d’aide transmise' : `Merci ${info.firstName}, vous êtes compté(e)`}
        </p>
        <p style={{ margin: 0, fontSize: 15, color: '#2C3E50' }}>
          {help ? 'L’équipe d’urgence est prévenue. Restez où vous êtes si vous le pouvez.' : 'Restez au point de rassemblement jusqu’à la fin de l’alerte.'}
        </p>
        <p lang="en" style={{ margin: '8px 0 0', fontSize: 14, color: '#6C757D' }}>
          {help ? 'The emergency team has been alerted.' : 'You are accounted for. Stay at the assembly point until the all-clear.'}
        </p>
        {!help ? (
          <button type="button" onClick={() => setDone(null)} style={{ marginTop: 16, background: 'none', border: 'none', color: '#6C757D', textDecoration: 'underline', cursor: 'pointer', fontSize: 14 }}>
            Changer ma réponse · Change my answer
          </button>
        ) : null}
      </div>,
    );
  }

  return frame(
    <div>
      <h1 style={{ margin: '0 0 4px', fontSize: 24, fontWeight: 900, color: '#2C3E50' }}>Bonjour {info.firstName}</h1>
      <p style={{ margin: '0 0 18px', fontSize: 15, color: '#6C757D' }}>
        Évacuation en cours · {info.buildingName}. Une fois dehors, dites-nous si vous êtes en sécurité.
        <span lang="en" style={{ display: 'block', fontSize: 14, color: '#ADB5BD' }}>Once outside, tell us whether you are safe.</span>
      </p>
      {info.points.length ? (
        <div style={{ marginBottom: 18 }}>
          <label htmlFor="point" style={{ display: 'block', fontSize: 14, fontWeight: 700, color: '#2C3E50', marginBottom: 6 }}>
            Où êtes-vous ? · Where are you?
          </label>
          <select
            id="point"
            value={pointId}
            onChange={(e) => setPointId(e.target.value)}
            style={{ width: '100%', padding: '12px 14px', fontSize: 16, borderRadius: 4, border: '2px solid #ADB5BD', backgroundColor: '#FFFFFF' }}
          >
            <option value="">En sécurité ailleurs / pas au point · Safe elsewhere</option>
            {info.points.map((point) => (
              <option key={point.id} value={point.id}>
                {point.name}
                {point.location ? ` — ${point.location}` : ''}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {error ? <p role="alert" style={{ color: '#C0392B', fontSize: 14, fontWeight: 700 }}>{error}</p> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <button type="button" disabled={sending} onClick={() => void send('SAFE')} style={button('#1E8449')}>
          Je suis en sécurité
          <span style={{ display: 'block', fontSize: 14, fontWeight: 600, opacity: 0.85 }}>I am safe</span>
        </button>
        <button type="button" disabled={sending} onClick={() => void send('HELP')} style={button('#C0392B')}>
          J’ai besoin d’aide
          <span style={{ display: 'block', fontSize: 14, fontWeight: 600, opacity: 0.85 }}>I need help</span>
        </button>
      </div>
    </div>,
  );
}
