'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

// QR affiché au point de rassemblement (Sentinelle, lot 2, déc. 2026).
// Pendant une évacuation, chacun le scanne avec son téléphone : un téléphone
// déjà reconnu à la borne confirme en un geste, sinon l'employé tape son NIP.
// Visiteurs et entrepreneurs se présentent au responsable du point.

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002/api';

type Info = {
  buildingName: string;
  pointName: string;
  pointLocation: string | null;
  evacuationActive: boolean;
  recognized: { firstName: string } | null;
};
type Result = { recorded: boolean; firstName?: string; status?: string; reason?: string; pointName?: string };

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

export default function AssemblyPointPage() {
  const params = useParams();
  const token = params.token as string;
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState('');
  const [pin, setPin] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(`${API_URL}/occupancy/presence/assembly/${encodeURIComponent(token)}`, {
          credentials: 'include',
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.message || 'QR inconnu ou remplacé');
        setInfo(data);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'QR inconnu ou remplacé');
      }
    })();
  }, [token]);

  const confirm = async (status: 'SAFE' | 'HELP') => {
    if (!info?.recognized && !/^(\d{4}|\d{6})$/.test(pin)) {
      setError('Tapez votre NIP (4 ou 6 chiffres) · Enter your PIN.');
      return;
    }
    setSending(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/occupancy/presence/assembly/${encodeURIComponent(token)}/confirm`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(info?.recognized ? { status } : { status, pin }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || 'Confirmation non enregistrée');
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Confirmation non enregistrée. Réessayez.');
    } finally {
      setPin('');
      setSending(false);
    }
  };

  const frame = (children: React.ReactNode) => (
    <main style={{ minHeight: '100vh', backgroundColor: '#F8F9FA', padding: '28px 18px', fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif' }}>
      <div style={{ maxWidth: 440, margin: '0 auto' }}>
        <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 800, color: '#C0392B', letterSpacing: '0.08em' }}>
          CORO · POINT DE RASSEMBLEMENT · ASSEMBLY POINT
        </p>
        {info ? (
          <>
            <h1 style={{ margin: '0 0 2px', fontSize: 24, fontWeight: 900, color: '#2C3E50' }}>{info.pointName}</h1>
            <p style={{ margin: '0 0 20px', fontSize: 14, color: '#6C757D' }}>
              {info.buildingName}
              {info.pointLocation ? ` · ${info.pointLocation}` : ''}
            </p>
          </>
        ) : null}
        {children}
      </div>
    </main>
  );

  if (error && !info) {
    return frame(<p style={{ fontSize: 16, color: '#C0392B', fontWeight: 700 }}>{error}</p>);
  }
  if (!info) return frame(<p style={{ color: '#ADB5BD' }}>Chargement…</p>);

  if (result) {
    if (!result.recorded) {
      return frame(
        <div style={{ backgroundColor: '#FEF5E7', borderRadius: 6, padding: 20 }}>
          <p style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 800, color: '#B9770E' }}>
            {result.firstName ? `${result.firstName}, ` : ''}vous n’êtes pas sur la liste d’évacuation.
          </p>
          <p style={{ margin: 0, fontSize: 15, color: '#2C3E50' }}>
            Vous n’aviez pas pointé à l’entrée. Présentez-vous au responsable du point pour être compté(e).
          </p>
          <p lang="en" style={{ margin: '8px 0 0', fontSize: 14, color: '#6C757D' }}>
            You are not on the evacuation list. Report to the assembly point warden.
          </p>
        </div>,
      );
    }
    const help = result.status === 'HELP';
    return frame(
      <div style={{ backgroundColor: help ? '#FDEDEC' : '#EAFAF1', borderRadius: 6, padding: 20, textAlign: 'center' }}>
        <p style={{ fontSize: 56, margin: '0 0 8px' }}>{help ? '🆘' : '✅'}</p>
        <p style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 900, color: help ? '#C0392B' : '#1E8449' }}>
          {help ? 'Demande d’aide transmise' : `Merci ${result.firstName ?? ''}, vous êtes compté(e)`}
        </p>
        <p style={{ margin: 0, fontSize: 15, color: '#2C3E50' }}>
          {help
            ? 'Le responsable du point est prévenu. Restez où vous êtes si vous le pouvez.'
            : 'Restez au point de rassemblement jusqu’à la fin de l’alerte.'}
        </p>
        <p lang="en" style={{ margin: '8px 0 0', fontSize: 14, color: '#6C757D' }}>
          {help ? 'The warden has been alerted. Stay where you are if you can.' : 'You are accounted for. Stay at the assembly point until the all-clear.'}
        </p>
      </div>,
    );
  }

  if (!info.evacuationActive) {
    return frame(
      <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 20 }}>
        <p style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 800, color: '#2C3E50' }}>Aucune évacuation en cours.</p>
        <p style={{ margin: 0, fontSize: 15, color: '#6C757D' }}>
          Ce QR sert pendant une évacuation : scannez-le en arrivant au point pour être compté(e).
        </p>
        <p lang="en" style={{ margin: '8px 0 0', fontSize: 14, color: '#ADB5BD' }}>
          No evacuation in progress. Scan this code when you reach the assembly point during an evacuation.
        </p>
      </div>,
    );
  }

  return frame(
    <div>
      <div style={{ backgroundColor: '#FDEDEC', border: '2px solid #C0392B', borderRadius: 6, padding: '12px 16px', marginBottom: 18 }}>
        <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#C0392B' }}>🚨 Évacuation en cours · Evacuation in progress</p>
      </div>
      {info.recognized ? (
        <p style={{ margin: '0 0 16px', fontSize: 18, fontWeight: 800, color: '#2C3E50' }}>Bonjour {info.recognized.firstName}</p>
      ) : (
        <div style={{ marginBottom: 16 }}>
          <label htmlFor="pin" style={{ display: 'block', fontSize: 14, fontWeight: 700, color: '#2C3E50', marginBottom: 6 }}>
            Employé : votre NIP · Employee: your PIN
          </label>
          <input
            id="pin"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            style={{ width: '100%', padding: '14px 16px', fontSize: 24, letterSpacing: 8, borderRadius: 4, border: '2px solid #ADB5BD', boxSizing: 'border-box' }}
          />
          <p style={{ margin: '8px 0 0', fontSize: 13, color: '#6C757D' }}>
            Visiteur ou entrepreneur : présentez-vous au responsable du point. · Visitors: report to the warden.
          </p>
        </div>
      )}
      {error ? <p role="alert" style={{ color: '#C0392B', fontSize: 14, fontWeight: 700 }}>{error}</p> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <button type="button" disabled={sending} onClick={() => void confirm('SAFE')} style={button('#1E8449')}>
          Je suis en sécurité
          <span style={{ display: 'block', fontSize: 14, fontWeight: 600, opacity: 0.85 }}>I am safe</span>
        </button>
        <button type="button" disabled={sending} onClick={() => void confirm('HELP')} style={button('#C0392B')}>
          J’ai besoin d’aide
          <span style={{ display: 'block', fontSize: 14, fontWeight: 600, opacity: 0.85 }}>I need help</span>
        </button>
      </div>
    </div>,
  );
}
