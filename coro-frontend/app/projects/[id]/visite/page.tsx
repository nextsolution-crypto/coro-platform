'use client';
/* eslint-disable @next/next/no-img-element -- authenticated blob previews are not optimizable by next/image */
import { sessionMarker } from '@/lib/session';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';
import SurveyNotesPanel from './SurveyNotesPanel';

type Category = { key: string; label: string };
type Slot = { key: string; label: string; filled: boolean };
type Photo = {
  id: string;
  status: 'PENDING' | 'ANALYZED' | 'VALIDATED' | 'DISCARDED';
  fileName: string | null;
  createdAt: string;
  aiTitle: string | null;
  aiCategory: string | null;
  aiSlotKey: string | null;
  aiConfidence: number | null;
  aiContainsPeople: boolean;
  aiContainsDocument: boolean;
  aiNote: string | null;
  aiError: string | null;
  title: string | null;
  category: string | null;
  slotKey: string | null;
  sentToPmuAt: string | null;
  autoValidatedAt?: string | null;
  validatedAt?: string | null;
  projectName?: string;
};
type Workspace = { projectName: string; documentType: string; hasPhotoSlots?: boolean; categories: Category[]; slots: Slot[]; photos: Photo[]; buildingPhotos?: Photo[] };
const AUTO_KEY = 'coro_field_visit_auto_validate';
type Draft = { title: string; category: string; slotKey: string; replace: boolean };
type Filter = 'todo' | 'done' | string;

const touch: React.CSSProperties = { minHeight: 48, borderRadius: 6, fontSize: 16, padding: '10px 18px', cursor: 'pointer' };
const primary: React.CSSProperties = { ...touch, background: '#C0392B', color: '#FFFFFF', border: 0, fontWeight: 600 };
const ghost: React.CSSProperties = { ...touch, background: '#FFFFFF', color: '#2C3E50', border: '1px solid #CED4DA' };
const field: React.CSSProperties = { width: '100%', minHeight: 46, border: '1px solid #CED4DA', borderRadius: 6, padding: '8px 12px', fontSize: 16, color: '#2C3E50', background: '#FFFFFF' };
const errorText = (cause: unknown, fallback: string) => {
  const data = (cause as { response?: { data?: { message?: string | string[] } } })?.response?.data;
  return (Array.isArray(data?.message) ? data?.message[0] : data?.message) || fallback;
};

/** Réduit la photo (1000 px, JPEG 80 %) avant l'envoi : rapide sur le réseau de chantier et sans risque pour l'export PDF. */
async function compress(file: File): Promise<{ base64: string; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Image illisible.'));
      i.src = url;
    });
    const ratio = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.round(img.naturalWidth * ratio);
    const height = Math.round(img.naturalHeight * ratio);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
    return { base64: canvas.toDataURL('image/jpeg', 0.8), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function FieldVisitPage() {
  const params = useParams();
  const projectId = String(params.id);
  const router = useRouter();
  const { isAuthenticated, initAuth } = useAuthStore();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [filter, setFilter] = useState<Filter>('todo');
  const [queue, setQueue] = useState<{ total: number; done: number; failed: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const [autoValidate, setAutoValidate] = useState(() => {
    try { return typeof window !== 'undefined' && window.localStorage.getItem(AUTO_KEY) === '1'; } catch { return false; }
  });
  const [reuseSlot, setReuseSlot] = useState<Record<string, string>>({});
  const toggleAuto = (value: boolean) => {
    setAutoValidate(value);
    try { window.localStorage.setItem(AUTO_KEY, value ? '1' : '0'); } catch { /* stockage indisponible */ }
  };
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const loading = useRef(new Set<string>());

  useEffect(() => { initAuth(); }, [initAuth]);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<Workspace>(`/projects/${projectId}/field-visit`);
      setWorkspace(data);
    } catch (cause) {
      setError(errorText(cause, 'Visite indisponible.'));
    }
  }, [projectId]);

  useEffect(() => {
    if (isAuthenticated) {
      const timer = window.setTimeout(() => void load(), 0);
      return () => window.clearTimeout(timer);
    } else if (!sessionMarker()) router.push('/login');
  }, [isAuthenticated, router, load]);

  // Rafraîchit tant que des analyses sont en cours.
  const pending = workspace?.photos.some((p) => p.status === 'PENDING') ?? false;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [pending, load]);

  // Miniatures authentifiées.
  useEffect(() => {
    for (const p of [...(workspace?.photos ?? []), ...(workspace?.buildingPhotos ?? [])]) {
      if (thumbs[p.id] || loading.current.has(p.id)) continue;
      loading.current.add(p.id);
      api.get(`/projects/${projectId}/field-visit/photos/${p.id}/file`, { responseType: 'blob' })
        .then(({ data }) => setThumbs((t) => ({ ...t, [p.id]: URL.createObjectURL(data as Blob) })))
        .catch(() => loading.current.delete(p.id));
    }
  }, [workspace, projectId, thumbs]);

  // Brouillon de classement prérempli par la proposition de l'IA.
  useEffect(() => {
    if (!workspace) return;
    setDrafts((current) => {
      const next = { ...current };
      for (const p of workspace.photos) {
        if (next[p.id] || p.status !== 'ANALYZED') continue;
        next[p.id] = { title: p.aiTitle ?? '', category: p.aiCategory ?? 'AUTRE', slotKey: p.aiSlotKey ?? '', replace: false };
      }
      return next;
    });
  }, [workspace]);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setError('');
    const list = Array.from(files);
    setQueue({ total: list.length, done: 0, failed: 0 });
    for (const file of list) {
      try {
        const { base64, width, height } = await compress(file);
        await api.post(`/projects/${projectId}/field-visit/photos`, {
          autoValidate,
          fileBase64: base64,
          fileName: file.name,
          capturedAt: new Date(file.lastModified || Date.now()).toISOString(),
          width,
          height,
        });
        setQueue((q) => q && { ...q, done: q.done + 1 });
      } catch (cause) {
        setQueue((q) => q && { ...q, failed: q.failed + 1 });
        setError(errorText(cause, 'Une photo n’a pas pu être envoyée.'));
      }
    }
    if (cameraRef.current) cameraRef.current.value = '';
    if (libraryRef.current) libraryRef.current.value = '';
    await load();
    window.setTimeout(() => setQueue(null), 2500);
  };

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id); setError('');
    try { await fn(); await load(); }
    catch (cause) { setError(errorText(cause, 'Action impossible.')); }
    finally { setBusy(null); }
  };

  const validate = (p: Photo) => {
    const d = drafts[p.id];
    if (!d) return;
    void act(p.id, () => api.post(`/projects/${projectId}/field-visit/photos/${p.id}/validate`, {
      title: d.title,
      category: d.category,
      slotKey: d.slotKey && d.slotKey !== '__new' ? d.slotKey : null,
      newSlot: d.slotKey === '__new',
      replaceExisting: d.replace,
    }));
  };

  const categories = workspace?.categories ?? [];
  const catLabel = (key: string | null) => categories.find((c) => c.key === key)?.label ?? 'Autre';
  const slotLabel = (key: string | null) => workspace?.slots.find((s) => s.key === key)?.label ?? (key?.startsWith('visite_') ? 'Nouvel emplacement du PMU' : key);
  const isPmu = workspace?.hasPhotoSlots ?? workspace?.documentType === 'PMU';
  const planLabel = workspace?.documentType ?? 'plan';
  const reuse = (p: Photo, slot: string) => {
    if (!slot) return;
    const filled = slot !== '__new' && workspace?.slots.find((s) => s.key === slot)?.filled;
    void act(`reuse-${p.id}`, () => api.post(`/projects/${projectId}/field-visit/photos/${p.id}/reuse`, {
      title: p.title,
      slotKey: slot !== '__new' ? slot : null,
      newSlot: slot === '__new',
      replaceExisting: Boolean(filled),
    }));
  };

  const photos = useMemo(() => {
    const all = workspace?.photos ?? [];
    if (filter === 'todo') return all.filter((p) => p.status !== 'VALIDATED');
    if (filter === 'done') return all.filter((p) => p.status === 'VALIDATED');
    return all.filter((p) => p.status === 'VALIDATED' && p.category === filter);
  }, [workspace, filter]);
  const todoCount = workspace?.photos.filter((p) => p.status !== 'VALIDATED').length ?? 0;
  const doneCount = (workspace?.photos.length ?? 0) - todoCount;
  const usedCategories = categories.filter((c) => workspace?.photos.some((p) => p.status === 'VALIDATED' && p.category === c.key));

  const confidence = (c: number | null) =>
    c == null ? null : c >= 0.8 ? { text: 'Certitude élevée', color: '#1E7B4F' } : c >= 0.5 ? { text: 'Certitude moyenne', color: '#8A6D1A' } : { text: 'Certitude faible — vérifiez', color: '#C0392B' };

  return (
    <AppLayout>
      <main style={{ padding: 16, maxWidth: 1100, margin: '0 auto', display: 'grid', gap: 16 }}>
        <header style={{ display: 'grid', gap: 6 }}>
          <button type="button" onClick={() => router.push(`/projects/${projectId}`)} style={{ ...ghost, minHeight: 40, fontSize: 14, justifySelf: 'start', padding: '6px 12px' }}>← Retour au projet</button>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#C0392B', letterSpacing: '0.06em' }}>VISITE TERRAIN</p>
          <h1 style={{ margin: 0, fontSize: 24, color: '#2C3E50' }}>{workspace?.projectName ?? 'Relevé photo'}</h1>
          <p style={{ margin: 0, fontSize: 15, color: '#6C757D' }}>
            Prenez vos photos et dictez vos notes en marchant. Pour chaque photo, CORO propose un titre, une catégorie{isPmu ? ` et l’emplacement dans le ${planLabel}` : ''} ; vous confirmez d’un geste.
          </p>
        </header>

        <section style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <button type="button" style={{ ...primary, minHeight: 64, fontSize: 18, flex: '1 1 260px' }} onClick={() => cameraRef.current?.click()}>
            📷 Prendre des photos
          </button>
          <button type="button" style={{ ...ghost, minHeight: 64, flex: '1 1 200px' }} onClick={() => libraryRef.current?.click()}>
            🖼️ Importer de la photothèque
          </button>
          {isPmu && (
            <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 15, color: '#2C3E50', flexBasis: '100%' }}>
              <input type="checkbox" style={{ width: 22, height: 22 }} checked={autoValidate} onChange={(e) => toggleAuto(e.target.checked)} />
              Placer d’office les photos sûres (emplacement reconnu à 85 % et plus, emplacement libre, sans personne ni document lisible)
            </label>
          )}
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => void upload(e.target.files)} />
          <input ref={libraryRef} type="file" accept="image/*" multiple hidden onChange={(e) => void upload(e.target.files)} />
        </section>

        <SurveyNotesPanel projectId={projectId} />

        {queue && (
          <p role="status" style={{ margin: 0, fontSize: 15, color: '#2471A3' }}>
            Envoi : {queue.done} / {queue.total}{queue.failed ? ` — ${queue.failed} en échec` : ''}
          </p>
        )}
        {error && <p role="alert" style={{ margin: 0, fontSize: 15, color: '#C0392B' }}>{error}</p>}

        <nav style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
          {([['todo', `À classer (${todoCount})`], ['done', `Classées (${doneCount})`], ...usedCategories.map((c) => [c.key, c.label])] as Array<[string, string]>).map(([key, text]) => (
            <button key={key} type="button" onClick={() => setFilter(key)}
              style={{ ...ghost, minHeight: 42, fontSize: 14, whiteSpace: 'nowrap', background: filter === key ? '#2C3E50' : '#FFFFFF', color: filter === key ? '#FFFFFF' : '#2C3E50', borderColor: filter === key ? '#2C3E50' : '#CED4DA' }}>
              {text}
            </button>
          ))}
        </nav>

        {workspace && photos.length === 0 && (
          <p style={{ margin: 0, fontSize: 15, color: '#6C757D' }}>{filter === 'todo' ? 'Aucune photo à classer.' : 'Aucune photo dans cette vue.'}</p>
        )}

        <section style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {photos.map((p) => {
            const d = drafts[p.id];
            const conf = confidence(p.aiConfidence);
            const slotFilled = d?.slotKey && d.slotKey !== '__new' && workspace?.slots.find((s) => s.key === d.slotKey)?.filled;
            return (
              <article key={p.id} style={{ background: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 8, overflow: 'hidden', display: 'grid' }}>
                <button type="button" onClick={() => setZoom(thumbs[p.id] ?? null)} style={{ border: 0, padding: 0, background: '#F1F3F5', cursor: 'zoom-in' }} aria-label="Agrandir la photo">
                  {thumbs[p.id] ? <img src={thumbs[p.id]} alt={p.title ?? p.aiTitle ?? 'Photo de visite'} style={{ display: 'block', width: '100%', height: 200, objectFit: 'cover' }} /> : <div style={{ height: 200 }} />}
                </button>
                <div style={{ padding: 14, display: 'grid', gap: 10 }}>
                  {p.status === 'PENDING' && <p style={{ margin: 0, fontSize: 15, color: '#2471A3' }}>Analyse en cours…</p>}

                  {p.status === 'VALIDATED' && (
                    <>
                      <strong style={{ fontSize: 16, color: '#2C3E50' }}>{p.title}</strong>
                      <span style={{ fontSize: 14, color: '#6C757D' }}>{catLabel(p.category)}</span>
                      {p.sentToPmuAt && <span style={{ fontSize: 14, color: '#1E7B4F', fontWeight: 600 }}>✓ Dans le {planLabel} : {slotLabel(p.slotKey)}</span>}
                      {p.autoValidatedAt && <span style={{ fontSize: 13, color: '#8A6D1A' }}>Placée d’office par CORO AI — jetez-y un coup d’œil.</span>}
                    </>
                  )}

                  {p.status === 'ANALYZED' && d && (
                    <>
                      {p.aiError ? (
                        <p style={{ margin: 0, fontSize: 14, color: '#8A6D1A' }}>{p.aiError}</p>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: '#6C757D' }}>Proposition CORO AI</span>
                          {conf && <span style={{ fontSize: 13, fontWeight: 600, color: conf.color }}>{conf.text}</span>}
                        </div>
                      )}
                      {(p.aiContainsPeople || p.aiContainsDocument) && (
                        <p style={{ margin: 0, fontSize: 14, color: '#C0392B', background: '#FDECEA', borderRadius: 6, padding: '8px 10px' }}>
                          ⚠ {p.aiContainsPeople ? 'Une personne est reconnaissable' : ''}{p.aiContainsPeople && p.aiContainsDocument ? ' et un ' : p.aiContainsDocument ? 'Un ' : ''}{p.aiContainsDocument ? 'document confidentiel semble lisible' : ''} : vérifiez avant de l’utiliser dans le plan.
                        </p>
                      )}
                      {p.aiNote && <p style={{ margin: 0, fontSize: 14, color: '#6C757D' }}>{p.aiNote}</p>}
                      <label style={{ display: 'grid', gap: 4, fontSize: 13, color: '#6C757D' }}>Titre
                        <input style={field} value={d.title} maxLength={120} onChange={(e) => setDrafts({ ...drafts, [p.id]: { ...d, title: e.target.value } })} />
                      </label>
                      <label style={{ display: 'grid', gap: 4, fontSize: 13, color: '#6C757D' }}>Catégorie
                        <select style={field} value={d.category} onChange={(e) => setDrafts({ ...drafts, [p.id]: { ...d, category: e.target.value } })}>
                          {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                        </select>
                      </label>
                      {isPmu && (
                        <label style={{ display: 'grid', gap: 4, fontSize: 13, color: '#6C757D' }}>Emplacement dans le {planLabel}
                          <select style={field} value={d.slotKey} onChange={(e) => setDrafts({ ...drafts, [p.id]: { ...d, slotKey: e.target.value, replace: false } })}>
                            <option value="">Ne pas mettre dans le {planLabel}</option>
                            {workspace?.slots.map((s) => <option key={s.key} value={s.key}>{s.label}{s.filled ? ' (déjà une photo)' : ''}</option>)}
                            <option value="__new">Nouvel emplacement (avec ce titre)</option>
                          </select>
                        </label>
                      )}
                      {slotFilled && (
                        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, color: '#8A6D1A' }}>
                          <input type="checkbox" style={{ width: 22, height: 22 }} checked={d.replace} onChange={(e) => setDrafts({ ...drafts, [p.id]: { ...d, replace: e.target.checked } })} />
                          Remplacer la photo déjà dans cet emplacement
                        </label>
                      )}
                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        <button type="button" style={{ ...primary, flex: 1, opacity: busy === p.id || d.title.trim().length < 2 || (slotFilled && !d.replace) ? 0.6 : 1 }}
                          disabled={busy === p.id || d.title.trim().length < 2 || Boolean(slotFilled && !d.replace)} onClick={() => validate(p)}>
                          ✓ Valider
                        </button>
                        {p.aiError && !p.aiError.includes('démonstration') && !p.aiError.includes('non configurée') && (
                          <button type="button" style={ghost} disabled={busy === p.id} onClick={() => void act(p.id, () => api.post(`/projects/${projectId}/field-visit/photos/${p.id}/analyze`, {}))}>Réanalyser</button>
                        )}
                        <button type="button" style={ghost} disabled={busy === p.id} onClick={() => void act(p.id, () => api.post(`/projects/${projectId}/field-visit/photos/${p.id}/discard`, {}))}>Écarter</button>
                      </div>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </section>

        {isPmu && (workspace?.buildingPhotos?.length ?? 0) > 0 && (
          <section style={{ display: 'grid', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 20, color: '#2C3E50' }}>Photos des visites précédentes du bâtiment</h2>
            <p style={{ margin: 0, fontSize: 15, color: '#6C757D' }}>Reprenez une photo toujours valable dans ce {planLabel} plutôt que de la reprendre.</p>
            <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
              {workspace!.buildingPhotos!.map((p) => {
                const slot = reuseSlot[p.id] ?? (p.slotKey && !p.slotKey.startsWith('visite_') ? p.slotKey : '');
                const filled = slot && slot !== '__new' && workspace?.slots.find((s) => s.key === slot)?.filled;
                return (
                  <article key={p.id} style={{ background: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 8, overflow: 'hidden', display: 'grid' }}>
                    <button type="button" onClick={() => setZoom(thumbs[p.id] ?? null)} style={{ border: 0, padding: 0, background: '#F1F3F5', cursor: 'zoom-in' }} aria-label="Agrandir la photo">
                      {thumbs[p.id] ? <img src={thumbs[p.id]} alt={p.title ?? 'Photo du bâtiment'} style={{ display: 'block', width: '100%', height: 160, objectFit: 'cover' }} /> : <div style={{ height: 160 }} />}
                    </button>
                    <div style={{ padding: 12, display: 'grid', gap: 8 }}>
                      <strong style={{ fontSize: 15, color: '#2C3E50' }}>{p.title}</strong>
                      <span style={{ fontSize: 13, color: '#6C757D' }}>{p.projectName}{p.validatedAt ? ` · ${new Date(p.validatedAt).toLocaleDateString('fr-CA')}` : ''}</span>
                      <select style={field} value={slot} onChange={(e) => setReuseSlot({ ...reuseSlot, [p.id]: e.target.value })}>
                        <option value="">Choisir l’emplacement…</option>
                        {workspace?.slots.map((s) => <option key={s.key} value={s.key}>{s.label}{s.filled ? ' (déjà une photo)' : ''}</option>)}
                        <option value="__new">Nouvel emplacement (avec ce titre)</option>
                      </select>
                      {filled && <span style={{ fontSize: 13, color: '#8A6D1A' }}>Remplacera la photo déjà dans cet emplacement.</span>}
                      <button type="button" style={{ ...primary, opacity: !slot || busy === `reuse-${p.id}` ? 0.6 : 1 }} disabled={!slot || busy !== null}
                        onClick={() => reuse(p, slot)}>
                        Utiliser dans ce {planLabel}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {zoom && (
          <div role="dialog" aria-label="Photo agrandie" onClick={() => setZoom(null)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'grid', placeItems: 'center', zIndex: 60, padding: 16, cursor: 'zoom-out' }}>
            <img src={zoom} alt="Photo agrandie" style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 6 }} />
          </div>
        )}
      </main>
    </AppLayout>
  );
}
