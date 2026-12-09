'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';

/**
 * Liste officielle des substances de l'annexe 1 du RUE (2019), chargée depuis
 * Justice Canada (versions française et anglaise). Aperçu vérifié par le
 * fondateur avant application. Réservé au super-administrateur.
 */

type Status = { total: number; active: number; version: string | null; appliedAt: string | null };
type Preview = {
  fingerprint: string;
  version: string | null;
  total: number;
  byPart: Record<string, number>;
  added: number;
  changed: number;
  removed: number;
  sample: {
    part: number;
    item: number;
    cas: string;
    nameFR: string;
    nameEN: string;
    concentrationPercent: number;
    minimumQuantityTonnes: number;
    hazardCategory: string;
  }[];
  changes: { part: number; item: number; cas: string; nameFR: string; what: string }[];
};

const card: React.CSSProperties = { backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 20, marginBottom: 16 };
const button = (bg: string): React.CSSProperties => ({ padding: '10px 16px', borderRadius: 4, border: 'none', backgroundColor: bg, color: '#FFFFFF', fontWeight: 700, fontSize: 13, cursor: 'pointer' });
const cell: React.CSSProperties = { padding: '6px 8px', borderBottom: '1px solid #F1F3F5', fontSize: 12, color: '#2C3E50', textAlign: 'left' };

function apiError(error: unknown, fallback: string) {
  const data = (error as { response?: { data?: { message?: string | string[] } } })?.response?.data;
  const message = Array.isArray(data?.message) ? data?.message.join(' ') : data?.message;
  return message || fallback;
}

export default function RueReferencePage() {
  const router = useRouter();
  const { user, isAuthenticated, isInitialized, initAuth } = useAuthStore();
  const [status, setStatus] = useState<Status | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  // Plan B : fichiers XML téléchargés par le fondateur si Justice Canada bloque le serveur.
  const [files, setFiles] = useState<{ en?: string; fr?: string }>({});
  const manual = !!(files.en && files.fr);

  const readFile = async (lang: 'en' | 'fr', file: File | undefined) => {
    setPreview(null);
    setFiles((prev) => ({ ...prev, [lang]: undefined }));
    if (!file) return;
    const text = await file.text();
    setFiles((prev) => ({ ...prev, [lang]: text }));
  };

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (!isInitialized) return;
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }
    if (user?.role !== 'SUPER_ADMIN') {
      router.push('/dashboard');
      return;
    }
    api
      .get('/admin/v1/rue-reference/status')
      .then((res) => setStatus(res.data))
      .catch((err) => setError(apiError(err, 'État de la liste indisponible.')));
  }, [isInitialized, isAuthenticated, user, router]);

  const loadPreview = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    setConfirmed(false);
    try {
      setPreview((await api.post('/admin/v1/rue-reference/preview', manual ? files : {})).data);
    } catch (err) {
      setError(apiError(err, 'Le fichier officiel n’a pas pu être lu.'));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!preview || !confirmed) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.post('/admin/v1/rue-reference/apply', { fingerprint: preview.fingerprint, ...(manual ? files : {}) });
      setMessage(`${res.data.applied} substances appliquées${res.data.version ? ` (règlement consolidé au ${res.data.version})` : ''}.`);
      setPreview(null);
      setStatus((await api.get('/admin/v1/rue-reference/status')).data);
    } catch (err) {
      setError(apiError(err, 'La liste n’a pas été appliquée.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppLayout>
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: 24 }}>
        <h1 style={{ margin: '0 0 4px', fontSize: 22, fontWeight: 800, color: '#2C3E50' }}>Liste officielle RUE — annexe 1</h1>
        <p style={{ margin: '0 0 20px', fontSize: 13, color: '#6C757D' }}>
          Substances réglementées du Règlement sur les urgences environnementales (2019), DORS/2019-51, chargées depuis
          Justice Canada en français et en anglais. Les clients choisissent leurs substances dans cette liste.
        </p>

        <div style={card}>
          <p style={{ margin: 0, fontSize: 14, color: '#2C3E50' }}>
            <strong>Dans CORO :</strong> {status ? `${status.active} substances officielles actives` : '…'}
            {status?.version ? ` · ${status.version}` : ''}
            {status?.appliedAt ? ` · appliquée le ${new Date(status.appliedAt).toLocaleDateString('fr-CA')}` : ''}
          </p>
          <button type="button" onClick={() => void loadPreview()} disabled={busy} style={{ ...button('#2C3E50'), marginTop: 12 }}>
            {busy && !preview ? 'Lecture…' : manual ? 'Afficher l’aperçu des fichiers déposés' : 'Afficher l’aperçu depuis Justice Canada'}
          </button>
        </div>

        <div style={card}>
          <p style={{ margin: '0 0 6px', fontSize: 14, fontWeight: 800, color: '#2C3E50' }}>Si Justice Canada refuse le serveur : déposer les fichiers</p>
          <p style={{ margin: '0 0 10px', fontSize: 12, color: '#6C757D' }}>
            Ouvrez ces deux liens dans votre navigateur, enregistrez chaque page (Ctrl+S, format XML), puis déposez les fichiers ci-dessous.
            Le contrôle reste le même : aperçu, échantillon, confirmation.
          </p>
          <p style={{ margin: '0 0 10px', fontSize: 12 }}>
            <a href="https://laws-lois.justice.gc.ca/eng/XML/SOR-2019-51.xml" target="_blank" rel="noreferrer">SOR-2019-51.xml (anglais)</a>
            {' · '}
            <a href="https://laws-lois.justice.gc.ca/fra/XML/DORS-2019-51.xml" target="_blank" rel="noreferrer">DORS-2019-51.xml (français)</a>
          </p>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12, color: '#2C3E50' }}>
            <label>Anglais (SOR) <input type="file" accept=".xml,text/xml,application/xml" onChange={(e) => void readFile('en', e.target.files?.[0])} /></label>
            <label>Français (DORS) <input type="file" accept=".xml,text/xml,application/xml" onChange={(e) => void readFile('fr', e.target.files?.[0])} /></label>
          </div>
          {manual ? <p style={{ margin: '8px 0 0', fontSize: 12, color: '#1E8449', fontWeight: 700 }}>Deux fichiers prêts : l’aperçu les utilisera.</p> : null}
        </div>

        {error ? <p role="alert" style={{ color: '#C0392B', fontWeight: 700, fontSize: 14 }}>{error}</p> : null}
        {message ? <p role="status" style={{ color: '#1E8449', fontWeight: 700, fontSize: 14 }}>{message}</p> : null}

        {preview ? (
          <>
            <div style={card}>
              <p style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 800, color: '#2C3E50' }}>
                {preview.total} substances lues
                {preview.version ? ` · règlement consolidé au ${preview.version}` : ''}
              </p>
              <p style={{ margin: 0, fontSize: 13, color: '#6C757D' }}>
                {Object.entries(preview.byPart).map(([part, count]) => `${part} : ${count}`).join(' · ')} · nouvelles : {preview.added} · modifiées : {preview.changed} · retirées du règlement : {preview.removed}
              </p>
            </div>

            <div style={card}>
              <p style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 800, color: '#2C3E50' }}>Échantillon à vérifier avec le règlement</p>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    {['Partie', 'Article', 'CAS', 'Nom (FR)', 'Name (EN)', 'Conc. %', 'Seuil (t)', 'Cat.'].map((h) => (
                      <th key={h} style={{ ...cell, fontWeight: 800, color: '#6C757D' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.sample.map((s) => (
                    <tr key={`${s.part}-${s.item}`}>
                      <td style={cell}>{s.part}</td>
                      <td style={cell}>{s.item}</td>
                      <td style={cell}>{s.cas}</td>
                      <td style={cell}>{s.nameFR}</td>
                      <td style={cell}>{s.nameEN}</td>
                      <td style={cell}>{Number(s.concentrationPercent) === 0 ? 's.o.' : s.concentrationPercent}</td>
                      <td style={cell}>{s.minimumQuantityTonnes}</td>
                      <td style={cell}>{s.hazardCategory}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {preview.changes.length ? (
              <div style={card}>
                <p style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 800, color: '#B9770E' }}>Substances déjà dans CORO qui changent</p>
                {preview.changes.map((c) => (
                  <p key={`${c.part}-${c.item}`} style={{ margin: '0 0 4px', fontSize: 12, color: '#2C3E50' }}>
                    Partie {c.part}, art. {c.item} — {c.nameFR} ({c.cas}) : {c.what}
                  </p>
                ))}
              </div>
            ) : null}

            <div style={card}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, color: '#2C3E50' }}>
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                J’ai comparé l’échantillon avec l’annexe 1 du règlement et il est exact.
              </label>
              <button type="button" onClick={() => void apply()} disabled={busy || !confirmed} style={{ ...button(confirmed ? '#C0392B' : '#ADB5BD'), marginTop: 12 }}>
                Appliquer la liste officielle
              </button>
            </div>
          </>
        ) : null}
      </div>
    </AppLayout>
  );
}
