'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { confirmText } from '../../store/confirm-dialog';
import {
  cachedBuilding,
  enqueueEvent,
  flushQueue,
  isNetworkFailure,
  loadOfflineMaterial,
  makeOfflineChallenge,
  offlinePresenceUrl,
  queuedEvents,
  refreshRoster,
  rememberBuilding,
  saveOfflineMaterial,
} from '../offline-kiosk';
import OfflineEmployeePanel from '../OfflineEmployeePanel';
import { recordKioskEvent, startKioskHealth } from '../kiosk-health';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002/api';

const TYPE_OPTIONS = [
  {
    value: 'EMPLOYE',
    label: 'Employé',
    emoji: '👤',
    color: '#2980B9',
    bg: '#EBF5FB',
  },
  {
    value: 'VISITEUR',
    label: 'Visiteur',
    emoji: '🪪',
    color: '#8E44AD',
    bg: '#F5EEF8',
  },
  {
    value: 'CONTRACTEUR',
    label: 'Entrepreneur',
    emoji: '🔧',
    color: '#E67E22',
    bg: '#FEF5E7',
  },
];

type Screen =
  | 'loading'
  | 'error'
  | 'home'
  | 'checkin-type'
  | 'checkin-form'
  | 'checkout'
  | 'scanner'
  | 'success'
  | 'offline-employee';

export default function KioskPage() {
  const params = useParams();
  const token = params.token as string;

  const [screen, setScreen] = useState<Screen>('loading');
  const [buildingId, setBuildingId] = useState<string>('');
  const [selectedType, setSelectedType] = useState<string>('');
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    company: '',
    reason: '',
    hostName: '',
    floor: '',
  });
  const [checkoutSearch, setCheckoutSearch] = useState('');
  const [checkoutResults, setCheckoutResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    type: 'success' | 'error' | 'offline';
  } | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [qrOffline, setQrOffline] = useState(false);
  const kioskOffline = !isOnline || qrOffline;
  const [currentTime, setCurrentTime] = useState('');
  const [scannerStarted, setScannerStarted] = useState(false);
  const [activeIncident, setActiveIncident] = useState<{
    publicAccessToken: string | null;
    type: string;
    status: string;
  } | null>(null);

  const handleQrScan = async (qrToken: string) => {
    if (!buildingId || loading) return;
    setLoading(true);
    try {
      // 1. Résoudre les infos du QR pour savoir qui c'est
      const infoRes = await fetch(`${API_URL}/occupancy/qr/info/${qrToken}`);
      const info = infoRes.ok ? await infoRes.json() : null;

      // 2. Essayer check-in employé
      const resEmp = await fetch(`${API_URL}/occupancy/qr/employee`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrToken, kioskToken: token }),
      });
      if (resEmp.ok) {
        const data = await resEmp.json();
        const name = `${data.employee.firstName} ${data.employee.lastName}`;
        if (data.alreadyIn) {
          // Déjà présent → proposer checkout
          const doCheckout = await confirmText(`${name} est déjà enregistré(e).\n\nEnregistrer la SORTIE ?`);
          if (doCheckout) {
            await fetch(`${API_URL}/occupancy/qr/checkout`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ qrToken, kioskToken: token }),
            });
            setMessage({
              text: 'Sortie enregistrée.',
              type: 'success',
            });
          } else {
            setMessage({
              text: 'Cette personne est déjà enregistrée en entrée.',
              type: 'success',
            });
          }
        } else {
          setMessage({
            text: 'Entrée enregistrée.',
            type: 'success',
          });
        }
        setScreen('success');
        setTimeout(resetToHome, 4000);
        return;
      }

      // 3. Essayer check-in invitation visiteur
      const resInv = await fetch(`${API_URL}/occupancy/qr/invitation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrToken, kioskToken: token }),
      });
      if (resInv.ok) {
        setMessage({
          text: 'Invitation validée et entrée enregistrée.',
          type: 'success',
        });
        setScreen('success');
        setTimeout(resetToHome, 4000);
        return;
      }

      // 4. Invitation déjà utilisée → tenter checkout
      if (info?.type === 'invitation' && info?.status === 'USED') {
        const resOut = await fetch(`${API_URL}/occupancy/qr/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ qrToken, kioskToken: token }),
        });
        if (resOut.ok) {
          setMessage({
            text: 'Sortie enregistrée.',
            type: 'success',
          });
          setScreen('success');
          setTimeout(resetToHome, 4000);
          return;
        }
      }

      setMessage({ text: 'QR Code invalide ou expiré.', type: 'error' });
      setScreen('success');
      setTimeout(resetToHome, 3000);
    } catch {
      setMessage({ text: 'Erreur lors de la lecture du QR.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  // Horloge
  useEffect(() => {
    const tick = () =>
      setCurrentTime(
        new Date().toLocaleTimeString('fr-CA', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      );
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, []);

  // Connexion
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    setIsOnline(navigator.onLine);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Résoudre buildingId AU CHARGEMENT — bloquer tant que pas résolu
  useEffect(() => {
    if (!token) return;
    setScreen('loading');
    fetch(`${API_URL}/occupancy/kiosk/resolve/${token}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d?.buildingId) {
          setBuildingId(d.buildingId);
          rememberBuilding(token, d.buildingId);
          // Sauvegarder le token kiosque pour la page QR landing
          localStorage.setItem('coro_kiosk_token', token);
          localStorage.setItem('coro_kiosk_url', window.location.href);
          setScreen('home');
        } else {
          setScreen('error');
        }
      })
      .catch(() => {
        // Relance sans réseau : la borne reprend le bâtiment déjà connu.
        const known = cachedBuilding(token);
        if (known) {
          setBuildingId(known);
          setScreen('home');
        } else setScreen('error');
      });
  }, [token]);

  // Pointages pris hors ligne : renvoi au retour du réseau, puis toutes les 30 s.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const sync = () => {
      const before = queuedEvents(token).length;
      setPendingCount(before);
      if (!before) return;
      void flushQueue(API_URL, token).then((left) => {
        if (before > left) recordKioskEvent(token, 'QUEUE_FLUSHED', { count: before - left });
        if (!cancelled) setPendingCount(left);
      });
    };
    sync();
    window.addEventListener('online', sync);
    const interval = setInterval(sync, 30000);
    // Liste des employés pour la panne totale : au chargement puis aux 15 min.
    void refreshRoster(API_URL, token);
    const rosterInterval = setInterval(() => void refreshRoster(API_URL, token), 15 * 60_000);
    // Signe de vie et journal de la borne (démarrage, réseau, alimentation).
    const stopHealth = startKioskHealth(API_URL, token, () => queuedEvents(token).length);
    return () => {
      cancelled = true;
      window.removeEventListener('online', sync);
      clearInterval(interval);
      clearInterval(rosterInterval);
      stopHealth();
    };
  }, [token]);

  // Reset auto après 30s
  useEffect(() => {
    if (screen === 'home' || screen === 'loading' || screen === 'error') return;
    const timeout = setTimeout(resetToHome, 30000);
    return () => clearTimeout(timeout);
  }, [screen]);

  // Vérifier périodiquement s'il y a un incident actif — bascule l'affichage de la borne.
  // Poll plus fréquemment pendant une pré-alerte pour refléter rapidement la
  // confirmation/annulation par un coordonnateur ou l'escalade automatique.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const checkIncident = () => {
      fetch(`${API_URL}/occupancy/kiosk/${token}/active-incident`)
        .then((r) => r.json())
        .then((d) => {
          if (cancelled) return;
          const next = d?.active
            ? {
                publicAccessToken: d.publicAccessToken,
                type: d.type,
                status: d.status,
              }
            : null;
          setActiveIncident(next);
          timer = setTimeout(checkIncident, next?.status === 'PRE_ALERT' ? 5000 : 15000);
        })
        .catch(() => {
          if (!cancelled) timer = setTimeout(checkIncident, 15000);
        });
    };
    checkIncident();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [token]);

  const resetToHome = () => {
    setScreen('home');
    setSelectedType('');
    setForm({
      firstName: '',
      lastName: '',
      company: '',
      reason: '',
      hostName: '',
      floor: '',
    });
    setCheckoutSearch('');
    setCheckoutResults([]);
    setMessage(null);
  };

  const handleCheckin = async () => {
    if (!form.firstName.trim() || !form.lastName.trim()) {
      setMessage({
        text: 'Le prénom et le nom sont obligatoires.',
        type: 'error',
      });
      return;
    }
    if (!buildingId) {
      setMessage({
        text: 'Erreur — bâtiment non résolu. Rechargez la page.',
        type: 'error',
      });
      return;
    }
    setLoading(true);
    const payload = { buildingId, type: selectedType, ...form };
    let res: Response;
    try {
      res = await fetch(`${API_URL}/occupancy/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, kioskToken: token }),
      });
    } catch (err) {
      if (isNetworkFailure(err)) {
        // Réseau coupé : l'entrée est gardée sur la borne avec son heure réelle.
        enqueueEvent(token, 'CHECKIN', payload);
        setPendingCount(queuedEvents(token).length);
        setMessage({
          text: 'Entrée notée sur la borne. Elle sera transmise dès le retour du réseau.',
          type: 'offline',
        });
        setScreen('success');
        setTimeout(resetToHome, 4000);
      } else {
        setMessage({ text: "Erreur lors de l'enregistrement.", type: 'error' });
      }
      setLoading(false);
      return;
    }
    try {
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Erreur');
      setMessage({
        text: 'Entrée enregistrée.',
        type: 'success',
      });
      setScreen('success');
      setTimeout(resetToHome, 4000);
    } catch (err: any) {
      setMessage({
        text: err.message || "Erreur lors de l'enregistrement.",
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const searchForCheckout = async () => {
    if (!checkoutSearch.trim() || checkoutSearch.length < 2) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/occupancy/buildings/${buildingId}/search?q=${encodeURIComponent(checkoutSearch)}`, {
        headers: { 'X-Kiosk-Token': String(token) },
      });
      const data = await res.json();
      setCheckoutResults(Array.isArray(data) ? data : []);
    } catch {
      setCheckoutResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckout = async (recordId: string) => {
    setLoading(true);
    try {
      let res: Response;
      try {
        res = await fetch(`${API_URL}/occupancy/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recordId, kioskToken: token }),
        });
      } catch (err) {
        if (!isNetworkFailure(err)) throw err;
        enqueueEvent(token, 'CHECKOUT', { recordId });
        setPendingCount(queuedEvents(token).length);
        setMessage({
          text: 'Sortie notée sur la borne. Elle sera transmise dès le retour du réseau.',
          type: 'offline',
        });
        setScreen('success');
        setTimeout(resetToHome, 4000);
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.message || 'Sortie non enregistrée.');
      }
      setMessage({
        text: 'Sortie enregistrée.',
        type: 'success',
      });
      setScreen('success');
      setTimeout(resetToHome, 4000);
    } catch (err: any) {
      setMessage({ text: err?.message || "Erreur lors de l'enregistrement.", type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  // ── ÉCRAN CHARGEMENT ──
  if (screen === 'loading') {
    return (
      <div
        style={{
          minHeight: '100vh',
          backgroundColor: '#2C3E50',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <p style={{ color: '#ADB5BD', fontSize: 14 }} className="animate-pulse">
          Initialisation de la borne...
        </p>
      </div>
    );
  }

  // ── ÉCRAN ERREUR ──
  if (screen === 'error') {
    return (
      <div
        style={{
          minHeight: '100vh',
          backgroundColor: '#2C3E50',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
          textAlign: 'center',
        }}
      >
        <p style={{ fontSize: 48, margin: '0 0 16px' }}>⚠️</p>
        <h2
          style={{
            color: '#FFFFFF',
            fontSize: 20,
            fontWeight: 800,
            margin: '0 0 8px',
          }}
        >
          Borne non configurée
        </h2>
        <p style={{ color: '#ADB5BD', fontSize: 14 }}>Token invalide ou expiré. Contactez votre administrateur.</p>
      </div>
    );
  }

  // ── ÉCRAN ACCUEIL ──
  if (screen === 'home') {
    if (activeIncident?.status === 'PRE_ALERT') {
      return (
        <div
          style={{
            minHeight: '100vh',
            backgroundColor: '#B9770E',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 32,
            userSelect: 'none',
            textAlign: 'center',
          }}
        >
          <p
            style={{
              margin: '0 0 6px',
              fontSize: 14,
              fontWeight: 900,
              color: '#FFFFFF',
              textTransform: 'uppercase',
              letterSpacing: '0.12em',
            }}
          >
            🔔 Signal du panneau d'alarme
          </p>
          <p
            style={{
              margin: '0 0 12px',
              fontSize: 22,
              fontWeight: 800,
              color: '#FFF8E8',
              maxWidth: 380,
            }}
          >
            En attente de confirmation par un coordonnateur
          </p>
          <p
            style={{
              margin: 0,
              fontSize: 14,
              color: 'rgba(255,255,255,0.85)',
              maxWidth: 340,
            }}
          >
            Si aucune action n'est prise, l'alerte sera automatiquement confirmée et l'équipe d'urgence sera notifiée.
          </p>
          <button
            type="button"
            onClick={() => setScreen('checkin-type')}
            style={{
              marginTop: 32,
              padding: '14px 24px',
              borderRadius: 10,
              border: '2px solid rgba(255,255,255,0.4)',
              backgroundColor: 'rgba(255,255,255,0.1)',
              color: '#FFFFFF',
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Enregistrer ma présence
          </button>
        </div>
      );
    }
    if (activeIncident) {
      return (
        <div
          style={{
            minHeight: '100vh',
            backgroundColor: '#C0392B',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 32,
            userSelect: 'none',
          }}
        >
          <p
            style={{
              margin: '0 0 6px',
              fontSize: 14,
              fontWeight: 900,
              color: '#FFFFFF',
              textTransform: 'uppercase',
              letterSpacing: '0.12em',
            }}
          >
            🚨 Incident en cours
          </p>
          {activeIncident.publicAccessToken ? (
          <>
          <p
            style={{
              margin: '0 0 28px',
              fontSize: 22,
              fontWeight: 800,
              color: '#FFF0EE',
              textAlign: 'center',
            }}
          >
            Fiche d'intervention disponible
          </p>
          <div
            style={{
              padding: 20,
              borderRadius: 16,
              backgroundColor: '#FFFFFF',
            }}
          >
            <IncidentQrDisplay token={activeIncident.publicAccessToken} />
          </div>
          <p
            style={{
              margin: '20px 0 0',
              fontSize: 13,
              color: 'rgba(255,255,255,0.75)',
              textAlign: 'center',
              maxWidth: 340,
            }}
          >
            Scannez pour accéder aux informations critiques du bâtiment (accès, matières dangereuses, points de rassemblement, contacts).
          </p>
          </>
          ) : (
          <p style={{ margin: '0 0 8px', fontSize: 15, color: '#FFF0EE', textAlign: 'center', maxWidth: 340 }}>
            Fiche d’intervention : demandez le lien au poste de sécurité.
          </p>
          )}
          <button
            type="button"
            onClick={() => setScreen('checkin-type')}
            style={{
              marginTop: 32,
              padding: '14px 24px',
              borderRadius: 10,
              border: '2px solid rgba(255,255,255,0.4)',
              backgroundColor: 'rgba(255,255,255,0.1)',
              color: '#FFFFFF',
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Enregistrer ma présence
          </button>
        </div>
      );
    }

    return (
      <div
        style={{
          minHeight: '100vh',
          backgroundColor: '#2C3E50',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
          userSelect: 'none',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: 48 }}>
          <p
            style={{
              margin: '0 0 8px',
              fontSize: 13,
              fontWeight: 700,
              color: '#ADB5BD',
              textTransform: 'uppercase',
              letterSpacing: '0.1em',
            }}
          >
            CORO Sentinelle
          </p>
          <p
            style={{
              margin: '0 0 4px',
              fontSize: 'clamp(48px, 10vw, 72px)',
              fontWeight: 900,
              color: '#FFFFFF',
              lineHeight: 1,
            }}
          >
            {currentTime}
          </p>
          <p style={{ margin: '8px 0 0', fontSize: 14, color: '#ADB5BD' }}>
            {new Date().toLocaleDateString('fr-CA', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </p>
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            width: '100%',
            maxWidth: 420,
          }}
        >
          {/* QR de la borne — l'employé scanne avec son téléphone */}
          <div
            style={{
              padding: '20px 24px',
              borderRadius: 16,
              border: '2px solid rgba(255,255,255,0.2)',
              backgroundColor: 'rgba(255,255,255,0.06)',
              textAlign: 'center',
            }}
          >
            <p
              style={{
                margin: '0 0 12px',
                fontSize: 12,
                fontWeight: 700,
                color: '#ADB5BD',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
              }}
            >
              📷 Scannez pour pointer votre présence
            </p>
            <KioskQrDisplay kioskToken={token} onOfflineChange={setQrOffline} />
            <p
              style={{
                margin: '10px 0 0',
                fontSize: 11,
                color: 'rgba(255,255,255,0.4)',
              }}
            >
              Se régénère automatiquement
            </p>
          </div>
          {kioskOffline ? (
            <button
              type="button"
              onClick={() => setScreen('offline-employee')}
              style={{
                padding: '20px 24px',
                borderRadius: 16,
                border: '2px solid #F5B041',
                backgroundColor: 'rgba(245,176,65,0.12)',
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              <p style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#F5B041' }}>
                Employé — pointer sans réseau
              </p>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'rgba(255,255,255,0.75)' }}>
                Si votre téléphone n’a pas de réseau non plus
              </p>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setScreen('checkin-type')}
            style={{
              padding: '28px 32px',
              borderRadius: 16,
              border: 'none',
              backgroundColor: '#27AE60',
              cursor: 'pointer',
              textAlign: 'center',
              boxShadow: '0 8px 24px rgba(39,174,96,0.3)',
            }}
          >
            <p style={{ margin: '0 0 4px', fontSize: 28 }}>✅</p>
            <p
              style={{
                margin: 0,
                fontSize: 22,
                fontWeight: 800,
                color: '#FFFFFF',
              }}
            >
              Entrée
            </p>
            <p
              style={{
                margin: '4px 0 0',
                fontSize: 13,
                color: 'rgba(255,255,255,0.75)',
              }}
            >
              Enregistrer mon arrivée
            </p>
          </button>
          <button
            type="button"
            onClick={() => setScreen('checkout')}
            style={{
              padding: '28px 32px',
              borderRadius: 16,
              border: '2px solid rgba(255,255,255,0.15)',
              backgroundColor: 'rgba(255,255,255,0.08)',
              cursor: 'pointer',
              textAlign: 'center',
            }}
          >
            <p style={{ margin: '0 0 4px', fontSize: 28 }}>🚪</p>
            <p
              style={{
                margin: 0,
                fontSize: 22,
                fontWeight: 800,
                color: '#FFFFFF',
              }}
            >
              Sortie
            </p>
            <p
              style={{
                margin: '4px 0 0',
                fontSize: 13,
                color: 'rgba(255,255,255,0.6)',
              }}
            >
              Enregistrer mon départ
            </p>
          </button>
        </div>
        <div
          style={{
            marginTop: 40,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <div
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: isOnline ? '#27AE60' : '#E74C3C',
            }}
          />
          <p style={{ margin: 0, fontSize: 12, color: '#ADB5BD' }}>
            {isOnline ? 'En ligne' : 'Hors ligne — les pointages sont gardés sur la borne'}
            {pendingCount > 0
              ? ` · ${pendingCount} pointage${pendingCount > 1 ? 's' : ''} en attente d’envoi`
              : ''}
          </p>
        </div>
      </div>
    );
  }

  // ── ÉCRAN CHOIX TYPE ──
  if (screen === 'checkin-type') {
    return (
      <KioskWrapper onBack={resetToHome} title="Vous êtes…">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                setSelectedType(opt.value);
                setScreen('checkin-form');
              }}
              style={{
                padding: '24px 28px',
                borderRadius: 14,
                border: `2px solid ${opt.bg}`,
                backgroundColor: opt.bg,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 18,
                textAlign: 'left',
              }}
            >
              <span style={{ fontSize: 36 }}>{opt.emoji}</span>
              <div>
                <p
                  style={{
                    margin: 0,
                    fontSize: 20,
                    fontWeight: 800,
                    color: opt.color,
                  }}
                >
                  {opt.label}
                </p>
                <p style={{ margin: '3px 0 0', fontSize: 13, color: '#6C757D' }}>
                  {opt.value === 'EMPLOYE' && 'Je travaille dans ce bâtiment'}
                  {opt.value === 'VISITEUR' && 'Je viens pour une rencontre ou une visite'}
                  {opt.value === 'CONTRACTEUR' && 'Je viens pour des travaux ou services'}
                </p>
              </div>
            </button>
          ))}
        </div>
      </KioskWrapper>
    );
  }

  // ── ÉCRAN FORMULAIRE ──
  if (screen === 'checkin-form') {
    const typeInfo = TYPE_OPTIONS.find((t) => t.value === selectedType);
    return (
      <KioskWrapper onBack={() => setScreen('checkin-type')} title={`Entrée — ${typeInfo?.label}`}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {message?.type === 'error' && (
            <div
              style={{
                padding: '12px 16px',
                backgroundColor: '#FDEDEC',
                borderRadius: 8,
                border: '1px solid #F1948A',
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 13,
                  color: '#C0392B',
                  fontWeight: 600,
                }}
              >
                {message.text}
              </p>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <KioskInput label="Prénom *" value={form.firstName} onChange={(v) => setForm((f) => ({ ...f, firstName: v }))} />
            <KioskInput label="Nom *" value={form.lastName} onChange={(v) => setForm((f) => ({ ...f, lastName: v }))} />
          </div>
          {selectedType !== 'EMPLOYE' && <KioskInput label="Entreprise" value={form.company} onChange={(v) => setForm((f) => ({ ...f, company: v }))} />}
          {selectedType === 'VISITEUR' && <KioskInput label="Personne visitée" value={form.hostName} onChange={(v) => setForm((f) => ({ ...f, hostName: v }))} />}
          <KioskInput label="Raison de la visite" value={form.reason} onChange={(v) => setForm((f) => ({ ...f, reason: v }))} />
          <KioskInput label="Étage / Zone" value={form.floor} onChange={(v) => setForm((f) => ({ ...f, floor: v }))} />
          {/* Avis de collecte (Loi 25) : finalité, détenteur, conservation, droits. */}
          <p data-testid="kiosk-privacy-notice" style={{ margin: '4px 0 0', fontSize: 12, lineHeight: 1.45, color: '#6C757D' }}>
            Ces renseignements servent au registre de présence du bâtiment : savoir qui est sur place en cas d’évacuation
            ou d’urgence. Ils sont recueillis pour le gestionnaire de l’immeuble, hébergés au Canada par CORO et conservés
            selon ses règles, puis détruits. Pour y accéder ou les faire corriger : getcoro.io/privacy.
            <br />
            <span lang="en">This information is used for the building presence register, for evacuation and emergencies. Privacy: getcoro.io/privacy.</span>
          </p>
          <button
            type="button"
            onClick={handleCheckin}
            disabled={loading}
            style={{
              marginTop: 8,
              padding: '20px',
              borderRadius: 12,
              border: 'none',
              backgroundColor: '#27AE60',
              cursor: loading ? 'not-allowed' : 'pointer',
              fontSize: 18,
              fontWeight: 800,
              color: '#FFFFFF',
              opacity: loading ? 0.7 : 1,
            }}
          >
            {loading ? 'Enregistrement…' : '✅ Confirmer mon entrée'}
          </button>
        </div>
      </KioskWrapper>
    );
  }

  // ── ÉCRAN SCANNER QR ──
  if (screen === 'scanner') {
    return <QrScannerScreen onScan={handleQrScan} onBack={resetToHome} started={scannerStarted} />;
  }

  // ── ÉCRAN CHECKOUT ──
  if (screen === 'checkout') {
    return (
      <KioskWrapper onBack={resetToHome} title="Enregistrer ma sortie">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10 }}>
            <input
              type="text"
              placeholder="Rechercher par nom…"
              value={checkoutSearch}
              onChange={(e) => setCheckoutSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && searchForCheckout()}
              style={{
                flex: 1,
                padding: '16px 18px',
                borderRadius: 10,
                border: '2px solid #E9ECEF',
                fontSize: 16,
                backgroundColor: '#F8F9FA',
                outline: 'none',
              }}
            />
            <button
              type="button"
              onClick={searchForCheckout}
              disabled={loading}
              style={{
                padding: '16px 22px',
                borderRadius: 10,
                border: 'none',
                backgroundColor: '#2C3E50',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 700,
                color: '#FFFFFF',
              }}
            >
              🔍
            </button>
          </div>
          {checkoutResults.map((r: any) => {
            const cfg = TYPE_OPTIONS.find((t) => t.value === r.type);
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => handleCheckout(r.id)}
                style={{
                  padding: '16px 20px',
                  borderRadius: 12,
                  border: '2px solid #E9ECEF',
                  backgroundColor: '#FFFFFF',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  textAlign: 'left',
                }}
              >
                <span style={{ fontSize: 28 }}>{cfg?.emoji}</span>
                <div style={{ flex: 1 }}>
                  <p
                    style={{
                      margin: 0,
                      fontSize: 16,
                      fontWeight: 700,
                      color: '#2C3E50',
                    }}
                  >
                    {r.firstName} {r.lastName}
                  </p>
                  <p
                    style={{
                      margin: '3px 0 0',
                      fontSize: 12,
                      color: '#ADB5BD',
                    }}
                  >
                    {cfg?.label} · Arrivé à{' '}
                    {new Date(r.checkedInAt).toLocaleTimeString('fr-CA', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
                <span style={{ fontSize: 13, color: '#C0392B', fontWeight: 700 }}>Sortie →</span>
              </button>
            );
          })}
          {checkoutResults.length === 0 && checkoutSearch.length >= 2 && !loading && (
            <p
              style={{
                textAlign: 'center',
                color: '#ADB5BD',
                fontSize: 14,
                padding: '20px 0',
              }}
            >
              Aucun occupant trouvé avec ce nom.
              <br />
              Employé enregistré ? Sortez avec votre code QR et votre NIP.
            </p>
          )}
        </div>
      </KioskWrapper>
    );
  }

  // ── ÉCRAN EMPLOYÉ SANS RÉSEAU (panne totale) ──
  if (screen === 'offline-employee') {
    return (
      <KioskWrapper onBack={resetToHome} title="Pointer sans réseau">
        <OfflineEmployeePanel
          kioskToken={token}
          onCancel={resetToHome}
          onSaved={(text) => {
            setPendingCount(queuedEvents(token).length);
            setMessage({ text, type: 'offline' });
            setScreen('success');
            setTimeout(resetToHome, 4000);
          }}
        />
      </KioskWrapper>
    );
  }

  // ── ÉCRAN SUCCÈS ──
  if (screen === 'success') {
    const isOffline = message?.type === 'offline';
    return (
      <div
        style={{
          minHeight: '100vh',
          backgroundColor: isOffline ? '#FEF5E7' : '#EAFAF1',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
          textAlign: 'center',
        }}
      >
        <p style={{ fontSize: 80, margin: '0 0 20px' }}>{isOffline ? '📡' : '✅'}</p>
        <h2
          style={{
            margin: '0 0 12px',
            fontSize: 28,
            fontWeight: 900,
            color: isOffline ? '#E67E22' : '#27AE60',
          }}
        >
          {isOffline ? 'Enregistré hors ligne' : 'Enregistrement réussi'}
        </h2>
        <p
          style={{
            margin: 0,
            fontSize: 16,
            color: '#6C757D',
            maxWidth: 360,
            lineHeight: 1.6,
          }}
        >
          {message?.text}
        </p>
        <p style={{ margin: '24px 0 0', fontSize: 13, color: '#ADB5BD' }}>Retour automatique dans quelques secondes…</p>
      </div>
    );
  }

  return null;
}

function KioskWrapper({ children, onBack, title }: { children: React.ReactNode; onBack: () => void; title: string }) {
  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#F8F9FA',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '32px 24px',
      }}
    >
      <div style={{ width: '100%', maxWidth: 480 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            marginBottom: 28,
          }}
        >
          <button
            type="button"
            onClick={onBack}
            style={{
              padding: '10px 16px',
              borderRadius: 8,
              border: '1px solid #E9ECEF',
              backgroundColor: '#FFFFFF',
              cursor: 'pointer',
              fontSize: 13,
              color: '#6C757D',
              fontWeight: 600,
            }}
          >
            ← Retour
          </button>
          <h1
            style={{
              margin: 0,
              fontSize: 20,
              fontWeight: 800,
              color: '#2C3E50',
            }}
          >
            {title}
          </h1>
        </div>
        {children}
      </div>
    </div>
  );
}

function QrScannerScreen({ onScan, onBack, started }: { onScan: (token: string) => void; onBack: () => void; started: boolean }) {
  const scannerRef = (globalThis as any).__coroScanner;
  const divId = 'coro-qr-reader';

  useEffect(() => {
    if (!started) return;
    let scanner: any = null;
    const initScanner = async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        scanner = new Html5Qrcode(divId);
        (globalThis as any).__coroScanner = scanner;

        let scanned = false; // Empêcher double scan

        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 250, height: 250 } },
          (decodedText: string) => {
            if (scanned) return;
            scanned = true;

            // Extraire le token — que ce soit une URL ou un token brut
            let qrToken = decodedText.trim();
            if (qrToken.includes('/')) {
              const parts = qrToken.split('/');
              qrToken = parts[parts.length - 1];
            }
            // Ignorer si vide ou trop court
            if (!qrToken || qrToken.length < 10) {
              scanned = false;
              return;
            }

            // Arrêter le scanner et traiter
            scanner.stop().catch(() => {});
            onScan(qrToken);
          },
          () => {}, // Erreur de scan ignorée
        );

        // Intercepter tous les clics dans le div scanner pour éviter navigation
        const scanDiv = document.getElementById(divId);
        if (scanDiv) {
          scanDiv.addEventListener('click', (e) => e.preventDefault(), true);
        }
      } catch (err) {
        console.error('[CORO Scanner]', err);
      }
    };
    initScanner();
    return () => {
      if (scanner) scanner.stop().catch(() => {});
    };
  }, [started]);

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#2C3E50',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 32,
      }}
    >
      <p
        style={{
          margin: '0 0 8px',
          fontSize: 13,
          fontWeight: 700,
          color: '#ADB5BD',
          textTransform: 'uppercase',
          letterSpacing: '0.1em',
        }}
      >
        CORO Sentinelle
      </p>
      <h2
        style={{
          margin: '0 0 24px',
          fontSize: 22,
          fontWeight: 800,
          color: '#FFFFFF',
        }}
      >
        Scanner votre QR Code
      </h2>
      <div
        style={{
          width: 300,
          height: 300,
          borderRadius: 16,
          overflow: 'hidden',
          border: '3px solid rgba(255,255,255,0.2)',
          backgroundColor: '#000',
        }}
      >
        <div id={divId} style={{ width: '100%', height: '100%' }} />
      </div>
      <p
        style={{
          margin: '20px 0',
          fontSize: 13,
          color: '#ADB5BD',
          textAlign: 'center',
        }}
      >
        Pointez la caméra vers votre code QR
      </p>
      <button
        type="button"
        onClick={onBack}
        style={{
          padding: '12px 24px',
          borderRadius: 10,
          border: '2px solid rgba(255,255,255,0.2)',
          backgroundColor: 'transparent',
          color: '#FFFFFF',
          fontSize: 14,
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        ← Retour
      </button>
    </div>
  );
}

function KioskQrDisplay({
  kioskToken,
  onOfflineChange,
}: {
  kioskToken: string;
  onOfflineChange?: (offline: boolean) => void;
}) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [error, setError] = useState('');
  const [offlineMode, setOfflineMode] = useState(false);

  const renderQr = async (presenceUrl: string) => {
    const QRCode = (await import('qrcode')).default;
    return QRCode.toDataURL(presenceUrl, {
      width: 180,
      margin: 1,
      color: { dark: '#2C3E50', light: '#FFFFFF' },
    });
  };

  const generateQr = async () => {
    let challenge: any = null;
    let refused = false;
    try {
      const response = await fetch(`${API_URL}/occupancy/presence/challenge/${encodeURIComponent(kioskToken)}`, { cache: 'no-store' });
      challenge = await response.json();
      if (!response.ok) {
        refused = response.status >= 400 && response.status < 500;
        throw new Error(challenge?.message || 'Borne indisponible');
      }
    } catch (err) {
      // Mode dégradé : sans réseau, la borne signe elle-même son QR. Une borne
      // refusée par le serveur (régénérée, désactivée) n'en fabrique pas.
      const material = refused ? null : loadOfflineMaterial(kioskToken);
      if (material) {
        try {
          const signed = await makeOfflineChallenge(material);
          setQrDataUrl(await renderQr(offlinePresenceUrl(window.location.origin, signed)));
          setExpiresAt('');
          setOfflineMode(true);
          onOfflineChange?.(true);
          setError('');
          return;
        } catch (signError) {
          console.error('[CORO QR hors ligne]', signError);
        }
      }
      console.error('[CORO QR]', err);
      setQrDataUrl('');
      setError('QR temporairement indisponible');
      onOfflineChange?.(!refused);
      return;
    }
    try {
      saveOfflineMaterial(kioskToken, challenge.offline, challenge.serverTime);
      const presenceUrl = `${window.location.origin}/presence/${challenge.sessionId}?challenge=${encodeURIComponent(challenge.challenge)}`;
      setQrDataUrl(await renderQr(presenceUrl));
      setExpiresAt(challenge.challengeExpiresAt);
      setOfflineMode(false);
      onOfflineChange?.(false);
      setError('');
    } catch (err) {
      console.error('[CORO QR]', err);
      setError('QR temporairement indisponible');
    }
  };

  useEffect(() => {
    generateQr();
    // Régénérer toutes les 60 secondes
    const interval = setInterval(generateQr, 30000);
    return () => clearInterval(interval);
  }, [kioskToken]);

  if (!qrDataUrl)
    return (
      <div
        style={{
          width: 180,
          height: 180,
          backgroundColor: 'rgba(255,255,255,0.1)',
          borderRadius: 12,
          margin: '0 auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <p style={{ color: error ? '#F1948A' : '#ADB5BD', fontSize: 12 }}>{error || 'Chargement…'}</p>
      </div>
    );

  return (
    <div style={{ textAlign: 'center' }}>
      <img
        src={qrDataUrl}
        alt="QR Code temporaire de présence"
        style={{
          width: 180,
          height: 180,
          borderRadius: 12,
          display: 'block',
          margin: '0 auto',
        }}
      />
      {offlineMode ? (
        <p style={{ margin: '8px 0 0', color: '#F5B041', fontSize: 11, fontWeight: 700 }}>
          Réseau de la borne coupé — scannez avec les données de votre téléphone
        </p>
      ) : null}
      <p style={{ margin: '8px 0 0', color: '#ADB5BD', fontSize: 11 }}>
        Code renouvelé toutes les 30 secondes
        {expiresAt ? ` · valide jusqu’à ${new Date(expiresAt).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}
      </p>
    </div>
  );
}

function IncidentQrDisplay({ token }: { token: string }) {
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const QRCode = (await import('qrcode')).default;
        const url = await QRCode.toDataURL(`${window.location.origin}/intervention/${token}`, {
          width: 220,
          margin: 1,
          color: { dark: '#C0392B', light: '#FFFFFF' },
        });
        if (!cancelled) setQrDataUrl(url);
      } catch (err) {
        console.error('[CORO Incident QR]', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (!qrDataUrl)
    return (
      <div
        style={{
          width: 220,
          height: 220,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <p style={{ color: '#ADB5BD', fontSize: 12 }}>Chargement…</p>
      </div>
    );

  return <img src={qrDataUrl} alt="QR fiche d'intervention" style={{ width: 220, height: 220, display: 'block' }} />;
}

function KioskInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label
        style={{
          display: 'block',
          fontSize: 12,
          fontWeight: 700,
          color: '#6C757D',
          marginBottom: 6,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
        }}
      >
        {label}
      </label>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: '100%',
          padding: '14px 16px',
          borderRadius: 10,
          border: '2px solid #E9ECEF',
          fontSize: 16,
          backgroundColor: '#FFFFFF',
          outline: 'none',
          boxSizing: 'border-box',
        }}
      />
    </div>
  );
}
