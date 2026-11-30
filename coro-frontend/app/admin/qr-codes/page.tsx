'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import QRCode from 'qrcode';
import { useRouter } from 'next/navigation';
import AppLayout from '@/components/layout/AppLayout';
import api from '@/lib/api';
import { confirmAction } from '@/lib/confirm-dialog';
import { useAuthStore } from '@/stores/auth.store';

type QrState = { destinationUrl?: string; status?: 'ACTIVE' | 'DISABLED' };
type Change = {
  id: string;
  action: string;
  reason: string;
  actorUserId: string;
  actorName?: string | null;
  previousState?: QrState | null;
  nextState?: QrState | null;
  createdAt: string;
};
type QrCode = {
  id: string;
  slug: string;
  permanentPath: string;
  destinationUrl: string;
  status: 'ACTIVE' | 'DISABLED';
  configurationVersion: number;
  humanScanCount: number;
  technicalRequestCount: number;
  lastScanAt?: string | null;
  createdAt: string;
  updatedAt: string;
  changes: Change[];
};

const PUBLIC_ORIGIN = 'https://getcoro.io';
// Même rendu que les exports d'origine : noir sur blanc, correction H, marge de 4 modules.
const QR_OPTIONS = {
  errorCorrectionLevel: 'H' as const,
  margin: 4,
  color: { dark: '#000000', light: '#FFFFFF' },
};

const C = {
  bg: '#F8F9FA',
  card: '#FFFFFF',
  red: '#C0392B',
  text: '#2C3E50',
  muted: '#6C757D',
  faint: '#ADB5BD',
  border: '#DEE2E6',
};
const card: React.CSSProperties = {
  background: C.card,
  border: `1px solid ${C.border}`,
  borderRadius: 6,
  padding: 20,
};
const input: React.CSSProperties = {
  border: `1px solid ${C.border}`,
  borderRadius: 4,
  padding: '8px 10px',
  fontSize: 14,
  color: C.text,
  width: '100%',
};
const label: React.CSSProperties = {
  display: 'grid',
  gap: 4,
  fontSize: 13,
  fontWeight: 600,
  color: C.text,
};
const primary: React.CSSProperties = {
  background: C.red,
  color: '#FFFFFF',
  border: 'none',
  borderRadius: 4,
  padding: '8px 14px',
  fontWeight: 600,
  fontSize: 14,
  cursor: 'pointer',
};
const secondary: React.CSSProperties = {
  background: '#FFFFFF',
  color: C.text,
  border: `1px solid ${C.border}`,
  borderRadius: 4,
  padding: '8px 14px',
  fontWeight: 600,
  fontSize: 14,
  cursor: 'pointer',
};

const errorMessage = (error: unknown, fallback: string) =>
  axios.isAxiosError<{ message?: string | string[] }>(error)
    ? [error.response?.data?.message].flat().filter(Boolean).join(' ') || fallback
    : fallback;

const dateTime = (value?: string | null) =>
  value ? new Date(value).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

function describeChange(change: Change): string {
  if (change.action === 'QR_CODE_CREATED') return `Création — destination ${change.nextState?.destinationUrl ?? '—'}`;
  const parts: string[] = [];
  const before = change.previousState ?? {};
  const after = change.nextState ?? {};
  if (before.destinationUrl !== after.destinationUrl)
    parts.push(`destination ${before.destinationUrl ?? '—'} → ${after.destinationUrl ?? '—'}`);
  if (before.status !== after.status) parts.push(after.status === 'ACTIVE' ? 'réactivé' : 'désactivé');
  return `Modification — ${parts.join(', ') || 'aucun changement visible'}`;
}

function download(url: string, filename: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function QrPreview({ code }: { code: QrCode }) {
  const permanentUrl = `${PUBLIC_ORIGIN}${code.permanentPath}`;
  const [preview, setPreview] = useState('');
  useEffect(() => {
    let alive = true;
    void QRCode.toDataURL(permanentUrl, { ...QR_OPTIONS, width: 240 }).then((url) => {
      if (alive) setPreview(url);
    });
    return () => {
      alive = false;
    };
  }, [permanentUrl]);

  async function downloadPng() {
    download(await QRCode.toDataURL(permanentUrl, { ...QR_OPTIONS, width: 2048 }), `coro-qr-${code.slug}.png`);
  }
  async function downloadSvg() {
    const svg = await QRCode.toString(permanentUrl, { ...QR_OPTIONS, type: 'svg' });
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    download(url, `coro-qr-${code.slug}.svg`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div style={{ display: 'grid', gap: 8, justifyItems: 'center', width: 160 }}>
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element -- image générée localement (data URL).
        <img src={preview} alt={`Code QR ${code.slug}`} width={140} height={140} style={{ border: `1px solid ${C.border}`, borderRadius: 4 }} />
      ) : (
        <div style={{ width: 140, height: 140, background: C.bg, borderRadius: 4 }} />
      )}
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" style={{ ...secondary, padding: '4px 10px', fontSize: 12 }} onClick={() => void downloadPng()}>
          PNG
        </button>
        <button type="button" style={{ ...secondary, padding: '4px 10px', fontSize: 12 }} onClick={() => void downloadSvg()}>
          SVG
        </button>
      </div>
      <span style={{ fontSize: 11, color: C.faint, textAlign: 'center' }}>PNG 2048 px pour l’écran, SVG pour l’imprimeur</span>
    </div>
  );
}

export default function QrCodesAdminPage() {
  const router = useRouter();
  const { user, isAuthenticated, initAuth } = useAuthStore();
  const [codes, setCodes] = useState<QrCode[]>([]);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { destinationUrl: string; reason: string }>>({});
  const [create, setCreate] = useState({ slug: '', destinationUrl: 'https://getcoro.io/', reason: '' });

  const load = useCallback(async () => {
    const { data } = await api.get<QrCode[]>('/qr/admin/codes');
    setCodes(data);
    setDrafts(Object.fromEntries(data.map((code) => [code.slug, { destinationUrl: code.destinationUrl, reason: '' }])));
  }, []);

  useEffect(() => {
    initAuth();
  }, [initAuth]);
  useEffect(() => {
    if (!isAuthenticated) return;
    if (user?.role !== 'SUPER_ADMIN') {
      router.replace('/dashboard');
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronise l'écran avec l'autorité distante après hydratation de l'authentification.
    void load().catch(() => setMessage({ text: 'La liste des codes QR est indisponible.', error: true }));
  }, [isAuthenticated, load, router, user?.role]);

  async function update(code: QrCode, enabled = code.status === 'ACTIVE') {
    const draft = drafts[code.slug];
    if (!draft?.reason.trim()) {
      setMessage({ text: 'Indiquez la raison de la modification.', error: true });
      return;
    }
    if (!enabled) {
      const ok = await confirmAction({
        title: 'Désactiver le code QR',
        message: `Les personnes qui scanneront ${PUBLIC_ORIGIN}${code.permanentPath} verront une page « code désactivé ». Vous pourrez le réactiver.`,
        confirmLabel: 'Désactiver',
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await api.patch(`/qr/admin/codes/${code.slug}`, {
        destinationUrl: draft.destinationUrl,
        enabled,
        expectedVersion: code.configurationVersion,
        reason: draft.reason,
      });
      await load();
      setMessage({ text: 'Modification enregistrée. Les codes déjà imprimés mènent maintenant à la nouvelle destination.' });
    } catch (error: unknown) {
      setMessage({ text: errorMessage(error, 'Modification refusée.'), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function createCode(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api.post('/qr/admin/codes', create);
      setCreate({ slug: '', destinationUrl: 'https://getcoro.io/', reason: '' });
      await load();
      setMessage({ text: 'Code créé et actif. Téléchargez son image (PNG ou SVG) pour l’imprimer.' });
    } catch (error: unknown) {
      setMessage({ text: errorMessage(error, 'Création refusée.'), error: true });
    } finally {
      setBusy(false);
    }
  }

  if (!isAuthenticated || user?.role !== 'SUPER_ADMIN') return null;
  return (
    <AppLayout>
      <main style={{ background: C.bg, minHeight: '100%', padding: '32px 16px' }}>
        <div style={{ maxWidth: 1100, margin: '0 auto', display: 'grid', gap: 20 }}>
          <header>
            <h1 style={{ fontSize: 26, fontWeight: 700, color: C.text, margin: 0 }}>Codes QR</h1>
            <p style={{ marginTop: 8, color: C.muted, fontSize: 14, maxWidth: 760 }}>
              Codes permanents pour les cartes, dépliants et affiches. L’adresse imprimée ne change jamais : seule la page de
              destination peut être modifiée, sans réimprimer. Chaque modification demande une raison et reste dans l’historique.
            </p>
          </header>

          {message && (
            <p
              role="status"
              style={{
                ...card,
                padding: 12,
                margin: 0,
                fontSize: 14,
                color: message.error ? C.red : C.text,
                borderColor: message.error ? C.red : C.border,
              }}
            >
              {message.text}
            </p>
          )}

          <form onSubmit={(event) => void createCode(event)} style={{ ...card, display: 'grid', gap: 14 }}>
            <h2 style={{ fontSize: 17, fontWeight: 700, color: C.text, margin: 0 }}>Créer un code</h2>
            <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              <label style={label}>
                Nom court (dans l’adresse)
                <input
                  style={input}
                  pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                  required
                  minLength={2}
                  maxLength={64}
                  placeholder="ex. salon-2027"
                  value={create.slug}
                  onChange={(event) => setCreate((value) => ({ ...value, slug: event.target.value.toLowerCase() }))}
                />
                <span style={{ fontSize: 12, fontWeight: 400, color: C.muted }}>
                  {PUBLIC_ORIGIN}/qr/{create.slug || '…'} — minuscules, chiffres et tirets, non modifiable ensuite
                </span>
              </label>
              <label style={label}>
                Page de destination
                <input
                  style={input}
                  type="url"
                  required
                  value={create.destinationUrl}
                  onChange={(event) => setCreate((value) => ({ ...value, destinationUrl: event.target.value }))}
                />
                <span style={{ fontSize: 12, fontWeight: 400, color: C.muted }}>
                  Une page des sites CORO (getcoro.io, app., client.)
                </span>
              </label>
              <label style={label}>
                Raison
                <input
                  style={input}
                  required
                  minLength={3}
                  maxLength={500}
                  placeholder="ex. Dépliant du salon 2027"
                  value={create.reason}
                  onChange={(event) => setCreate((value) => ({ ...value, reason: event.target.value }))}
                />
              </label>
            </div>
            <button disabled={busy} style={{ ...primary, width: 'fit-content', opacity: busy ? 0.5 : 1 }}>
              Créer le code
            </button>
          </form>

          {codes.map((code) => {
            const draft = drafts[code.slug] ?? { destinationUrl: code.destinationUrl, reason: '' };
            const active = code.status === 'ACTIVE';
            return (
              <section key={code.id} style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: 24 }}>
                <QrPreview code={code} />
                <div style={{ flex: '1 1 420px', display: 'grid', gap: 14, minWidth: 0 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <h2 style={{ fontSize: 18, fontWeight: 700, color: C.text, margin: 0 }}>{code.slug}</h2>
                      <code style={{ fontSize: 13, color: C.muted }}>
                        {PUBLIC_ORIGIN}
                        {code.permanentPath}
                      </code>
                    </div>
                    <span
                      style={{
                        alignSelf: 'flex-start',
                        borderRadius: 4,
                        padding: '3px 10px',
                        fontSize: 12,
                        fontWeight: 700,
                        background: active ? '#E8F5E9' : '#ECEFF1',
                        color: active ? '#2E7D32' : C.muted,
                      }}
                    >
                      {active ? 'Actif' : 'Désactivé'}
                    </span>
                  </div>
                  <dl style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', margin: 0, fontSize: 13 }}>
                    <div>
                      <dt style={{ color: C.muted }}>Scans (personnes)</dt>
                      <dd style={{ margin: 0, fontWeight: 700, color: C.text }}>{code.humanScanCount}</dd>
                    </div>
                    <div>
                      <dt style={{ color: C.muted }}>Dernier scan</dt>
                      <dd style={{ margin: 0, fontWeight: 700, color: C.text }}>{dateTime(code.lastScanAt)}</dd>
                    </div>
                    <div>
                      <dt style={{ color: C.muted }} title="Robots, aperçus de liens et vérifications automatiques, exclus du nombre de scans">
                        Passages automatiques
                      </dt>
                      <dd style={{ margin: 0, fontWeight: 700, color: C.text }}>{code.technicalRequestCount}</dd>
                    </div>
                  </dl>
                  <form
                    style={{ display: 'grid', gap: 12 }}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void update(code);
                    }}
                  >
                    <label style={label}>
                      Page de destination
                      <input
                        style={input}
                        type="url"
                        required
                        value={draft.destinationUrl}
                        onChange={(event) =>
                          setDrafts((value) => ({ ...value, [code.slug]: { ...draft, destinationUrl: event.target.value } }))
                        }
                      />
                    </label>
                    <label style={label}>
                      Raison de la modification
                      <input
                        style={input}
                        minLength={3}
                        maxLength={500}
                        value={draft.reason}
                        onChange={(event) =>
                          setDrafts((value) => ({ ...value, [code.slug]: { ...draft, reason: event.target.value } }))
                        }
                      />
                    </label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                      <button disabled={busy} style={{ ...primary, opacity: busy ? 0.5 : 1 }}>
                        Enregistrer
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void update(code, !active)}
                        style={{ ...secondary, opacity: busy ? 0.5 : 1 }}
                      >
                        {active ? 'Désactiver' : 'Réactiver'}
                      </button>
                    </div>
                  </form>
                  <details>
                    <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14, color: C.text }}>
                      Historique ({code.changes.length})
                    </summary>
                    {code.changes.length ? (
                      <ol style={{ marginTop: 10, display: 'grid', gap: 6, fontSize: 13, color: C.muted, paddingLeft: 18 }}>
                        {code.changes.map((change) => (
                          <li key={change.id}>
                            {dateTime(change.createdAt)} · {describeChange(change)} · « {change.reason} »
                            {change.actorName ? ` · ${change.actorName}` : ''}
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p style={{ marginTop: 10, fontSize: 13, color: C.muted }}>
                        Code installé avec la plateforme le {dateTime(code.createdAt)}, jamais modifié depuis.
                      </p>
                    )}
                  </details>
                </div>
              </section>
            );
          })}
        </div>
      </main>
    </AppLayout>
  );
}
