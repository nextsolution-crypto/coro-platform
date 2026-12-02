'use client';
/* eslint-disable @next/next/no-img-element -- authenticated blob previews are not optimizable by next/image */
import { sessionMarker } from '@/lib/session';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';

type Content = {
  id: string;
  source: 'CORO' | 'CLIENT';
  kind: 'COMMUNICATION' | 'SAFETY';
  sponsored: boolean;
  advertiserName: string | null;
  title: string;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'RETIRED';
  validFrom: string | null;
  validUntil: string | null;
  clientName: string | null;
  targetClientNames: string[];
  submittedByName: string;
  reviewNote: string | null;
  createdAt: string;
};
type Setting = {
  clientId: string;
  clientName: string;
  organizationName: string | null;
  screens: number;
  enabled: boolean;
  includeCoroContent: boolean;
  planSeconds: number;
  communicationSeconds: number;
  safetySeconds: number;
  coroRevenueSharePercent: number;
};
type Report = {
  from: string;
  to: string;
  rows: Array<{
    contentId: string;
    title: string;
    kind: string | null;
    source: string | null;
    sponsored: boolean;
    advertiserName: string | null;
    clientName: string;
    plays: number;
    seconds: number;
    coroRevenueSharePercent: number | null;
  }>;
};
type Tab = 'review' | 'library' | 'rotation' | 'report';

const STATUS: Record<Content['status'], { label: string; color: string; bg: string }> = {
  PENDING_REVIEW: { label: 'À approuver', color: '#8A6D1A', bg: '#FFF6DB' },
  APPROVED: { label: 'Approuvé', color: '#1E7B4F', bg: '#E6F6EE' },
  REJECTED: { label: 'Refusé', color: '#C0392B', bg: '#FDECEA' },
  RETIRED: { label: 'Retiré', color: '#6C757D', bg: '#F1F3F5' },
};
const KIND: Record<string, string> = { COMMUNICATION: 'Communication / publicité', SAFETY: 'Sensibilisation' };
const card: React.CSSProperties = { background: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 20 };
const input: React.CSSProperties = { width: '100%', border: '1px solid #CED4DA', borderRadius: 4, padding: '7px 10px', fontSize: 14, color: '#2C3E50', background: '#FFFFFF' };
const label: React.CSSProperties = { display: 'grid', gap: 4, fontSize: 13, color: '#6C757D' };
const ghost: React.CSSProperties = { background: '#FFFFFF', color: '#2C3E50', border: '1px solid #CED4DA', borderRadius: 4, padding: '5px 11px', cursor: 'pointer', fontSize: 13 };
const primary: React.CSSProperties = { background: '#C0392B', color: '#FFFFFF', border: 0, borderRadius: 4, padding: '8px 14px', fontWeight: 600, cursor: 'pointer' };
const fmt = (v: string | null) => (v ? new Date(v).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const duration = (s: number) => (s >= 3600 ? `${(s / 3600).toFixed(1)} h` : s >= 60 ? `${Math.round(s / 60)} min` : `${s} s`);
const errorText = (cause: unknown, fallback: string) => {
  const data = (cause as { response?: { data?: { message?: string | string[] } } })?.response?.data;
  return (Array.isArray(data?.message) ? data?.message[0] : data?.message) || fallback;
};
function readAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.readAsDataURL(file);
  });
}

export default function DisplayContentAdminPage() {
  const router = useRouter();
  const { user, isAuthenticated, initAuth } = useAuthStore();
  const [tab, setTab] = useState<Tab>('review');
  const [contents, setContents] = useState<Content[]>([]);
  const [settings, setSettings] = useState<Setting[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<{ id: string; url: string } | null>(null);
  const [rejecting, setRejecting] = useState<{ id: string; note: string } | null>(null);
  const [confirmRetire, setConfirmRetire] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Setting>>({});
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ kind: 'SAFETY', title: '', sponsored: false, advertiser: '', validUntil: '', targets: [] as string[] });
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => { initAuth(); }, [initAuth]);

  const load = useCallback(async () => {
    try {
      const [c, s, r] = await Promise.all([
        api.get<Content[]>('/admin/v1/display-content'),
        api.get<Setting[]>('/admin/v1/display-content/settings'),
        api.get<Report>('/admin/v1/display-content/report'),
      ]);
      setContents(c.data);
      setSettings(s.data);
      setDrafts(Object.fromEntries(s.data.map((x) => [x.clientId, x])));
      setReport(r.data);
    } catch (cause) {
      setError(errorText(cause, 'Chargement impossible.'));
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      if (user?.role !== 'SUPER_ADMIN') { router.push('/dashboard'); return; }
      const timer = window.setTimeout(() => void load(), 0);
      return () => window.clearTimeout(timer);
    } else if (!sessionMarker()) router.push('/login');
  }, [isAuthenticated, user, router, load]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  const showPreview = async (id: string) => {
    try {
      const { data } = await api.get(`/admin/v1/display-content/${id}/file`, { responseType: 'blob' });
      setPreview({ id, url: URL.createObjectURL(data as Blob) });
    } catch {
      setError('Aperçu indisponible.');
    }
  };

  const act = async (fn: () => Promise<unknown>, success: string) => {
    setError(''); setMessage(''); setBusy(true);
    try { await fn(); setMessage(success); await load(); }
    catch (cause) { setError(errorText(cause, 'Action impossible.')); }
    finally { setBusy(false); }
  };

  const review = (id: string, decision: 'APPROVE' | 'REJECT', note?: string) =>
    act(async () => { await api.post(`/admin/v1/display-content/${id}/review`, { decision, note }); setRejecting(null); },
      decision === 'APPROVE' ? 'Contenu approuvé : il sera diffusé à la prochaine synchronisation des écrans.' : 'Contenu refusé : le client et son conseiller voient la raison.');

  const createCoro = (event: FormEvent) => {
    event.preventDefault();
    if (!file) { setError('Choisissez une image (PNG, JPEG ou WebP).'); return; }
    void act(async () => {
      await api.post('/admin/v1/display-content', {
        kind: form.kind,
        title: form.title,
        sponsored: form.kind === 'COMMUNICATION' && form.sponsored,
        advertiserName: form.kind === 'COMMUNICATION' && form.sponsored ? form.advertiser : null,
        validUntil: form.validUntil ? new Date(`${form.validUntil}T23:59:59`).toISOString() : null,
        targetClientIds: form.targets,
        fileBase64: await readAsBase64(file),
      });
      setForm({ kind: 'SAFETY', title: '', sponsored: false, advertiser: '', validUntil: '', targets: [] });
      setFile(null);
    }, 'Contenu CORO publié.');
  };

  const saveSetting = (clientId: string) => {
    const d = drafts[clientId];
    void act(() => api.put(`/admin/v1/display-content/settings/${clientId}`, {
      enabled: d.enabled,
      includeCoroContent: d.includeCoroContent,
      planSeconds: Number(d.planSeconds),
      communicationSeconds: Number(d.communicationSeconds),
      safetySeconds: Number(d.safetySeconds),
      coroRevenueSharePercent: Number(d.coroRevenueSharePercent),
    }), 'Réglage de rotation enregistré.');
  };

  const pending = contents.filter((c) => c.status === 'PENDING_REVIEW');
  const library = contents.filter((c) => c.source === 'CORO' && c.status !== 'RETIRED');
  const clientApproved = contents.filter((c) => c.source === 'CLIENT' && c.status === 'APPROVED');

  const contentRow = (c: Content, actions: React.ReactNode) => (
    <li key={c.id} style={{ borderTop: '1px solid #F1F3F5', padding: '12px 0', display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
        <strong style={{ color: '#2C3E50' }}>{c.title}</strong>
        <span style={{ fontSize: 12, fontWeight: 600, color: STATUS[c.status].color, background: STATUS[c.status].bg, borderRadius: 4, padding: '3px 8px' }}>{STATUS[c.status].label}</span>
      </div>
      <span style={{ fontSize: 13, color: '#6C757D' }}>
        {c.source === 'CLIENT' ? `Client : ${c.clientName ?? '—'} · proposé par ${c.submittedByName}` : c.targetClientNames.length ? `CORO → ${c.targetClientNames.join(', ')}` : 'CORO → tous les clients en rotation'}
        {' · '}{KIND[c.kind]}
        {c.sponsored ? ` · Publicité — ${c.advertiserName ?? 'annonceur'}` : ''}
        {c.validUntil ? ` · jusqu’au ${fmt(c.validUntil)}` : ''}
        {` · reçu le ${fmt(c.createdAt)}`}
      </span>
      {c.reviewNote && c.status === 'REJECTED' && <span style={{ fontSize: 13, color: '#C0392B' }}>Raison : {c.reviewNote}</span>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" style={ghost} onClick={() => void showPreview(c.id)}>Aperçu</button>
        {actions}
      </div>
      {preview?.id === c.id && (
        <div style={{ display: 'grid', gap: 6 }}>
          <img src={preview.url} alt={`Aperçu de ${c.title}`} style={{ width: '100%', maxWidth: 640, border: '1px solid #E9ECEF', borderRadius: 4 }} />
          <button type="button" style={{ ...ghost, justifySelf: 'start' }} onClick={() => setPreview(null)}>Fermer l’aperçu</button>
        </div>
      )}
    </li>
  );

  const retireButton = (c: Content) => confirmRetire === c.id ? (
    <>
      <button type="button" style={{ ...ghost, color: '#C0392B', borderColor: '#C0392B' }} disabled={busy}
        onClick={() => { setConfirmRetire(null); void act(() => api.post(`/admin/v1/display-content/${c.id}/retire`, {}), 'Contenu retiré des écrans.'); }}>
        Confirmer le retrait
      </button>
      <button type="button" style={ghost} onClick={() => setConfirmRetire(null)}>Annuler</button>
    </>
  ) : <button type="button" style={ghost} onClick={() => setConfirmRetire(c.id)}>Retirer</button>;

  const tabs: Array<[Tab, string]> = [
    ['review', `À approuver (${pending.length})`],
    ['library', 'Bibliothèque CORO'],
    ['rotation', 'Rotation par client'],
    ['report', 'Diffusion et redevances'],
  ];

  return (
    <AppLayout>
      <main style={{ padding: 24, maxWidth: 1100, margin: '0 auto', display: 'grid', gap: 16 }}>
        <header>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#C0392B', letterSpacing: '0.06em' }}>CORO DISPLAY</p>
          <h1 style={{ margin: '4px 0', fontSize: 24, color: '#2C3E50' }}>Contenus d’affichage</h1>
          <p style={{ margin: 0, fontSize: 14, color: '#6C757D' }}>
            Communication, publicité et sensibilisation diffusées entre deux passages du plan. Rien n’est diffusé sans
            l’approbation de CORO ; pendant un incident ou un exercice, les écrans n’affichent que le plan.
          </p>
        </header>

        <nav style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {tabs.map(([key, text]) => (
            <button key={key} type="button" onClick={() => setTab(key)}
              style={{ ...ghost, padding: '7px 14px', background: tab === key ? '#2C3E50' : '#FFFFFF', color: tab === key ? '#FFFFFF' : '#2C3E50', borderColor: tab === key ? '#2C3E50' : '#CED4DA' }}>
              {text}
            </button>
          ))}
        </nav>
        {message && <p role="status" style={{ margin: 0, color: '#1E7B4F', fontSize: 14 }}>{message}</p>}
        {error && <p role="alert" style={{ margin: 0, color: '#C0392B', fontSize: 14 }}>{error}</p>}

        {tab === 'review' && (
          <section style={card}>
            <h2 style={{ margin: 0, fontSize: 17, color: '#2C3E50' }}>Contenus proposés par les clients et les conseillers</h2>
            {pending.length === 0 ? <p style={{ fontSize: 14, color: '#6C757D' }}>Rien à approuver.</p> : (
              <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
                {pending.map((c) => contentRow(c, rejecting?.id === c.id ? (
                  <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, width: '100%' }}>
                    <input style={{ ...input, flex: 1, minWidth: 220 }} placeholder="Raison du refus (visible par le client)" value={rejecting.note}
                      onChange={(e) => setRejecting({ id: c.id, note: e.target.value })} />
                    <button type="button" style={{ ...primary, background: '#2C3E50' }} disabled={busy || rejecting.note.trim().length < 3} onClick={() => void review(c.id, 'REJECT', rejecting.note)}>Confirmer le refus</button>
                    <button type="button" style={ghost} onClick={() => setRejecting(null)}>Annuler</button>
                  </span>
                ) : (
                  <>
                    <button type="button" style={primary} disabled={busy} onClick={() => void review(c.id, 'APPROVE')}>Approuver</button>
                    <button type="button" style={ghost} onClick={() => setRejecting({ id: c.id, note: '' })}>Refuser</button>
                  </>
                )))}
              </ul>
            )}
            {clientApproved.length > 0 && (
              <>
                <h3 style={{ margin: '18px 0 0', fontSize: 15, color: '#2C3E50' }}>Contenus clients en diffusion</h3>
                <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0 }}>{clientApproved.map((c) => contentRow(c, retireButton(c)))}</ul>
              </>
            )}
          </section>
        )}

        {tab === 'library' && (
          <section style={card}>
            <h2 style={{ margin: 0, fontSize: 17, color: '#2C3E50' }}>Publier un contenu CORO</h2>
            <form onSubmit={createCoro} style={{ display: 'grid', gap: 10, marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
              <label style={label}>Type
                <select style={input} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                  <option value="SAFETY">Sensibilisation</option>
                  <option value="COMMUNICATION">Communication / publicité</option>
                </select>
              </label>
              <label style={label}>Titre
                <input style={input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} minLength={3} maxLength={120} required />
              </label>
              {form.kind === 'COMMUNICATION' && (
                <label style={{ ...label, alignContent: 'end' }}>
                  <span style={{ display: 'flex', gap: 6, color: '#2C3E50' }}>
                    <input type="checkbox" checked={form.sponsored} onChange={(e) => setForm({ ...form, sponsored: e.target.checked })} />
                    Publicité vendue par CORO
                  </span>
                </label>
              )}
              {form.kind === 'COMMUNICATION' && form.sponsored && (
                <label style={label}>Annonceur
                  <input style={input} value={form.advertiser} onChange={(e) => setForm({ ...form, advertiser: e.target.value })} required />
                </label>
              )}
              <label style={label}>Fin de diffusion (facultatif)
                <input style={input} type="date" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} />
              </label>
              <label style={label}>Image (PNG, JPEG ou WebP)
                <input style={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
              </label>
              {settings.length > 0 && (
                <fieldset style={{ border: '1px solid #E9ECEF', borderRadius: 4, padding: 8, gridColumn: '1 / -1' }}>
                  <legend style={{ fontSize: 13, color: '#6C757D' }}>Clients (aucun coché = tous les clients en rotation)</legend>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                    {settings.map((s) => (
                      <label key={s.clientId} style={{ display: 'flex', gap: 6, fontSize: 14, color: '#2C3E50' }}>
                        <input type="checkbox" checked={form.targets.includes(s.clientId)}
                          onChange={(e) => setForm({ ...form, targets: e.target.checked ? [...form.targets, s.clientId] : form.targets.filter((x) => x !== s.clientId) })} />
                        {s.clientName}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <div style={{ gridColumn: '1 / -1' }}>
                <button type="submit" style={{ ...primary, opacity: busy ? 0.6 : 1 }} disabled={busy}>Publier</button>
              </div>
            </form>
            <h3 style={{ margin: '20px 0 0', fontSize: 15, color: '#2C3E50' }}>Bibliothèque CORO</h3>
            {library.length === 0 ? <p style={{ fontSize: 14, color: '#6C757D' }}>Aucun contenu CORO.</p> : (
              <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0 }}>{library.map((c) => contentRow(c, retireButton(c)))}</ul>
            )}
          </section>
        )}

        {tab === 'rotation' && (
          <section style={card}>
            <h2 style={{ margin: 0, fontSize: 17, color: '#2C3E50' }}>Rotation par client</h2>
            <p style={{ margin: '6px 0 0', fontSize: 14, color: '#6C757D' }}>
              Désactivée par défaut : tant qu’elle n’est pas activée, les écrans du client affichent le plan seul. La part
              CORO s’applique aux publicités vendues par le client.
            </p>
            {settings.length === 0 ? <p style={{ fontSize: 14, color: '#6C757D' }}>Aucun client n’a encore d’écran Display.</p> : settings.map((s) => {
              const d = drafts[s.clientId] ?? s;
              const set = (patch: Partial<Setting>) => setDrafts({ ...drafts, [s.clientId]: { ...d, ...patch } });
              return (
                <div key={s.clientId} style={{ borderTop: '1px solid #E9ECEF', marginTop: 14, paddingTop: 12, display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                    <div>
                      <strong style={{ color: '#2C3E50' }}>{s.clientName}</strong>
                      <div style={{ fontSize: 13, color: '#6C757D' }}>{s.organizationName ?? '—'} · {s.screens} écran{s.screens > 1 ? 's' : ''}</div>
                    </div>
                    <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 14, color: '#2C3E50' }}>
                      <input type="checkbox" checked={d.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
                      Rotation active
                    </label>
                  </div>
                  <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
                    <label style={label}>Plan (s)<input style={input} type="number" min={20} max={600} value={d.planSeconds} onChange={(e) => set({ planSeconds: Number(e.target.value) })} /></label>
                    <label style={label}>Communication (s)<input style={input} type="number" min={5} max={120} value={d.communicationSeconds} onChange={(e) => set({ communicationSeconds: Number(e.target.value) })} /></label>
                    <label style={label}>Sensibilisation (s)<input style={input} type="number" min={5} max={120} value={d.safetySeconds} onChange={(e) => set({ safetySeconds: Number(e.target.value) })} /></label>
                    <label style={label}>Part CORO sur pubs du client (%)<input style={input} type="number" min={0} max={100} value={d.coroRevenueSharePercent} onChange={(e) => set({ coroRevenueSharePercent: Number(e.target.value) })} /></label>
                    <label style={{ ...label, alignContent: 'end' }}>
                      <span style={{ display: 'flex', gap: 6, color: '#2C3E50' }}>
                        <input type="checkbox" checked={d.includeCoroContent} onChange={(e) => set({ includeCoroContent: e.target.checked })} />
                        Diffuser la bibliothèque CORO
                      </span>
                    </label>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button type="button" style={primary} disabled={busy} onClick={() => saveSetting(s.clientId)}>Enregistrer</button>
                    <button type="button" style={ghost} disabled={busy}
                      onClick={() => void act(() => api.post(`/admin/v1/display-content/demo/${s.clientId}`, {}), 'Contenus de démonstration installés et rotation activée.')}>
                      Installer les contenus de démonstration
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {tab === 'report' && report && (
          <section style={card}>
            <h2 style={{ margin: 0, fontSize: 17, color: '#2C3E50' }}>Preuve de diffusion — {report.from} au {report.to}</h2>
            <p style={{ margin: '6px 0 0', fontSize: 14, color: '#6C757D' }}>
              Nombre de passages et temps d’affichage comptés par les écrans. Base des redevances : 100 % pour les
              publicités vendues par CORO, la part réglée par client pour les publicités vendues par le client.
            </p>
            {report.rows.length === 0 ? <p style={{ fontSize: 14, color: '#6C757D' }}>Aucune diffusion enregistrée sur la période.</p> : (
              <div style={{ overflowX: 'auto', marginTop: 12 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: '#6C757D', borderBottom: '1px solid #E9ECEF' }}>
                      <th style={{ padding: 8 }}>Contenu</th><th style={{ padding: 8 }}>Client</th><th style={{ padding: 8 }}>Annonceur</th>
                      <th style={{ padding: 8, textAlign: 'right' }}>Passages</th><th style={{ padding: 8, textAlign: 'right' }}>Temps</th><th style={{ padding: 8, textAlign: 'right' }}>Part CORO</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((r) => (
                      <tr key={`${r.contentId}-${r.clientName}`} style={{ borderBottom: '1px solid #F1F3F5', color: '#2C3E50' }}>
                        <td style={{ padding: 8 }}>{r.title}<div style={{ fontSize: 12, color: '#6C757D' }}>{r.kind ? KIND[r.kind] : ''}{r.source === 'CORO' ? ' · CORO' : ' · client'}</div></td>
                        <td style={{ padding: 8 }}>{r.clientName}</td>
                        <td style={{ padding: 8 }}>{r.sponsored ? r.advertiserName ?? '—' : '—'}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{r.plays.toLocaleString('fr-CA')}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{duration(r.seconds)}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{r.coroRevenueSharePercent === null ? '—' : `${r.coroRevenueSharePercent} %`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>
    </AppLayout>
  );
}
