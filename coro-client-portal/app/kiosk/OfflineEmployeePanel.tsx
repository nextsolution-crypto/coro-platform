'use client';
import { useMemo, useState } from 'react';
import {
  cachedRoster,
  enqueueEmployeePresence,
  searchRoster,
  type RosterEntry,
} from './offline-kiosk';

// Panne totale : l'employé pointe sur la borne elle-même. Il choisit son nom
// (prénom, initiale, étage), indique entrée ou sortie et tape son NIP. Le NIP
// est scellé pour le serveur et vérifié au retour du réseau.

type Step = 'search' | 'action' | 'pin' | 'saving';

const card = {
  padding: '18px 20px',
  borderRadius: 12,
  border: '2px solid #E9ECEF',
  backgroundColor: '#FFFFFF',
  cursor: 'pointer',
  textAlign: 'left' as const,
  width: '100%',
};

export default function OfflineEmployeePanel({
  kioskToken,
  onSaved,
  onCancel,
}: {
  kioskToken: string;
  onSaved: (text: string) => void;
  onCancel: () => void;
}) {
  const roster = useMemo(() => cachedRoster(kioskToken), [kioskToken]);
  const [step, setStep] = useState<Step>('search');
  const [query, setQuery] = useState('');
  const [person, setPerson] = useState<RosterEntry | null>(null);
  const [action, setAction] = useState<'CHECK_IN' | 'CHECK_OUT'>('CHECK_IN');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const results = searchRoster(roster, query);

  if (!roster || !roster.sealKey || roster.employees.length === 0) {
    return (
      <div style={{ textAlign: 'center' }}>
        <p style={{ fontSize: 15, color: '#2C3E50', lineHeight: 1.6 }}>
          La liste des employés n’a pas encore été chargée sur cette borne. Inscrivez-vous comme visiteur pour
          être compté dans le registre.
        </p>
        <button type="button" onClick={onCancel} style={{ ...card, textAlign: 'center', marginTop: 16 }}>
          Retour
        </button>
      </div>
    );
  }

  const save = async () => {
    if (!person || !/^(\d{4}|\d{6})$/.test(pin)) {
      setError('Tapez votre NIP (4 ou 6 chiffres).');
      return;
    }
    setStep('saving');
    try {
      await enqueueEmployeePresence(kioskToken, roster, person.ref, action, pin);
      setPin('');
      onSaved(
        action === 'CHECK_IN'
          ? 'Entrée notée sur la borne. Elle sera confirmée dès le retour du réseau.'
          : 'Sortie notée sur la borne. Elle sera confirmée dès le retour du réseau.',
      );
    } catch {
      setPin('');
      setError('Pointage impossible sur cette borne. Inscrivez-vous comme visiteur.');
      setStep('pin');
    }
  };

  if (step === 'search') {
    return (
      <div>
        <p style={{ margin: '0 0 12px', fontSize: 14, color: '#6C757D' }}>
          Réseau coupé : tapez votre prénom pour vous retrouver.
        </p>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Votre prénom"
          aria-label="Votre prénom"
          style={{
            width: '100%',
            padding: '16px 18px',
            fontSize: 20,
            borderRadius: 8,
            border: '2px solid #ADB5BD',
            boxSizing: 'border-box',
          }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
          {results.map((entry) => (
            <button
              key={entry.ref}
              type="button"
              style={card}
              onClick={() => {
                setPerson(entry);
                setStep('action');
              }}
            >
              <span style={{ fontSize: 18, fontWeight: 800, color: '#2C3E50' }}>{entry.label}</span>
              {entry.floor ? <span style={{ fontSize: 14, color: '#6C757D' }}> · étage {entry.floor}</span> : null}
            </button>
          ))}
          {query.trim().length >= 2 && results.length === 0 ? (
            <p style={{ fontSize: 14, color: '#6C757D' }}>
              Aucun nom trouvé. Inscrivez-vous comme visiteur pour être compté.
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  if (step === 'action') {
    return (
      <div>
        <p style={{ margin: '0 0 16px', fontSize: 18, fontWeight: 800, color: '#2C3E50' }}>{person?.label}</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {(
            [
              ['CHECK_IN', '✅ J’arrive (entrée)'],
              ['CHECK_OUT', '🚪 Je pars (sortie)'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              style={{ ...card, fontSize: 20, fontWeight: 800, color: '#2C3E50' }}
              onClick={() => {
                setAction(value);
                setStep('pin');
              }}
            >
              {label}
            </button>
          ))}
          <button type="button" style={{ ...card, textAlign: 'center' }} onClick={() => setStep('search')}>
            Ce n’est pas moi
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ textAlign: 'center' }}>
      <p style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 800, color: '#2C3E50' }}>{person?.label}</p>
      <p style={{ margin: '0 0 14px', fontSize: 14, color: '#6C757D' }}>
        {action === 'CHECK_IN' ? 'Entrée' : 'Sortie'} — tapez votre NIP
      </p>
      <p style={{ fontSize: 32, letterSpacing: 12, margin: '0 0 14px', color: '#2C3E50' }} aria-live="polite">
        {'•'.repeat(pin.length) || ' '}
      </p>
      {error ? <p style={{ color: '#C0392B', fontSize: 14, margin: '0 0 10px' }}>{error}</p> : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, maxWidth: 320, margin: '0 auto' }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((key) => (
          <button
            key={key}
            type="button"
            disabled={step === 'saving'}
            aria-label={key === '⌫' ? 'Effacer' : key === 'OK' ? 'Valider' : key}
            onClick={() => {
              setError('');
              if (key === '⌫') setPin((p) => p.slice(0, -1));
              else if (key === 'OK') void save();
              else if (pin.length < 6) setPin((p) => p + key);
            }}
            style={{
              padding: '18px 0',
              fontSize: 22,
              fontWeight: 800,
              borderRadius: 8,
              border: 'none',
              backgroundColor: key === 'OK' ? '#C0392B' : '#F8F9FA',
              color: key === 'OK' ? '#FFFFFF' : '#2C3E50',
              cursor: 'pointer',
            }}
          >
            {key}
          </button>
        ))}
      </div>
      <p style={{ margin: '14px 0 0', fontSize: 12, color: '#ADB5BD' }}>
        Votre NIP est chiffré sur la borne : seul le serveur CORO peut le lire.
      </p>
    </div>
  );
}
