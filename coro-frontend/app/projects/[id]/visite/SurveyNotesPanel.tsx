'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';

type Note = {
  id: string;
  kind: 'AUDIO' | 'TEXT';
  status: 'PROCESSING' | 'READY' | 'FAILED';
  transcript: string | null;
  error: string | null;
  durationSeconds: number | null;
  recordedAt: string | null;
  usedForPrefillAt: string | null;
  hasAudio: boolean;
};
type Item = {
  id: string;
  section: string;
  fieldKey: string;
  label: string;
  type: string;
  mode: 'SET' | 'ADD';
  value: unknown;
  current: unknown;
  source: { kind: 'NOTE' | 'PHOTO'; index: number };
  quote: string;
  confidence: number;
};
type Run = {
  id: string;
  status: 'PROCESSING' | 'READY' | 'FAILED';
  error: string | null;
  proposal: { items: Item[]; unused: string[] } | null;
  appliedAt: string | null;
  appliedItems: { id: string }[] | null;
  createdAt: string;
};
type Workspace = { prefillAvailable: boolean; transcriptionAvailable: boolean; notes: Note[]; lastRun: Run | null };

const MAX_SECONDS = 30 * 60;
const C = { red: '#C0392B', text: '#2C3E50', muted: '#6C757D', faint: '#ADB5BD', border: '#E9ECEF', green: '#1E7B4F', amber: '#8A6D1A', blue: '#2471A3' };
const touch: React.CSSProperties = { minHeight: 48, borderRadius: 6, fontSize: 16, padding: '10px 18px', cursor: 'pointer' };
const primary: React.CSSProperties = { ...touch, background: C.red, color: '#FFFFFF', border: 0, fontWeight: 600 };
const ghost: React.CSSProperties = { ...touch, background: '#FFFFFF', color: C.text, border: '1px solid #CED4DA' };
const field: React.CSSProperties = { width: '100%', minHeight: 46, border: '1px solid #CED4DA', borderRadius: 6, padding: '8px 12px', fontSize: 16, color: C.text, background: '#FFFFFF' };

const errorText = (cause: unknown, fallback: string) => {
  const data = (cause as { response?: { data?: { message?: string | string[] } } })?.response?.data;
  return (Array.isArray(data?.message) ? data?.message[0] : data?.message) || fallback;
};
const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
const without = (o: Record<string, string>, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Affichage lisible d'une valeur de configuration. */
function show(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (value === true) return 'Oui';
  if (value === false) return 'Non';
  if (Array.isArray(value))
    return value
      .map((v) => (v && typeof v === 'object' ? Object.values(v as Record<string, unknown>).filter((x) => x !== '' && x !== null).join(' · ') : String(v)))
      .join(' ; ');
  return String(value);
}
const editable = (type: string) => ['text', 'number', 'date', 'time'].includes(type);

export default function SurveyNotesPanel({ projectId }: { projectId: string }) {
  const [ws, setWs] = useState<Workspace | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [done, setDone] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef<Date | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      setWs((await api.get<Workspace>(`/projects/${projectId}/field-visit/notes`)).data);
    } catch (cause) {
      setError(errorText(cause, 'Notes du relevé indisponibles.'));
    }
  }, [projectId]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const run = ws?.lastRun ?? null;
  const pending = (ws?.notes.some((n) => n.status === 'PROCESSING') ?? false) || run?.status === 'PROCESSING';
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [pending, load]);

  // Proposition prête : tout est coché sauf ce qui remplace une valeur déjà saisie ou ce qui est incertain.
  const runKey = `${run?.id}:${run?.status}`;
  const [seenRun, setSeenRun] = useState('');
  if (run?.status === 'READY' && run.proposal && seenRun !== runKey) {
    setSeenRun(runKey);
    const applied = new Set((run.appliedItems ?? []).map((i) => i.id));
    setPicked(Object.fromEntries(run.proposal.items.map((i) => [i.id, !applied.has(i.id) && !run.appliedAt && i.confidence >= 0.6 && (i.mode === 'ADD' || i.current === null)])));
    setEdits({});
  }

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  async function startRecording() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Cet appareil ne permet pas l’enregistrement dans le navigateur : utilisez la dictée du clavier dans « Écrire une note ».');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported?.(t));
      const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); void upload(rec.mimeType); };
      rec.start(1000);
      recorder.current = rec;
      startedAt.current = new Date();
      setSeconds(0);
      setRecording(true);
      timer.current = setInterval(() => setSeconds((s) => {
        if (s + 1 >= MAX_SECONDS) stopRecording();
        return s + 1;
      }), 1000);
    } catch {
      setError('Accès au micro refusé. Autorisez le micro pour ce site dans les réglages du navigateur.');
    }
  }
  function stopRecording() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    if (recorder.current?.state === 'recording') recorder.current.stop();
    setRecording(false);
  }
  async function upload(mimeType: string) {
    const blob = new Blob(chunks.current, { type: mimeType || 'audio/webm' });
    if (!blob.size) return;
    setBusy('audio');
    try {
      const duration = startedAt.current ? Math.round((Date.now() - startedAt.current.getTime()) / 1000) : undefined;
      await api.post(`/projects/${projectId}/field-visit/notes/audio`, {
        fileBase64: await toBase64(blob),
        mimeType: blob.type,
        durationSeconds: duration,
        recordedAt: startedAt.current?.toISOString(),
      });
      await load();
    } catch (cause) {
      setError(errorText(cause, 'La note vocale n’a pas pu être envoyée. Vérifiez la connexion et réessayez.'));
    } finally {
      setBusy('');
    }
  }

  const act = async (key: string, fn: () => Promise<unknown>, fallback: string) => {
    setBusy(key);
    setError('');
    try {
      await fn();
      await load();
    } catch (cause) {
      setError(errorText(cause, fallback));
    } finally {
      setBusy('');
    }
  };

  const items = useMemo(() => run?.proposal?.items ?? [], [run]);
  const groups = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const i of items) map.set(i.section, [...(map.get(i.section) ?? []), i]);
    return Array.from(map.entries());
  }, [items]);
  const appliedIds = new Set((run?.appliedItems ?? []).map((i) => i.id));
  const pickedCount = items.filter((i) => picked[i.id]).length;
  const readyNotes = ws?.notes.filter((n) => n.status === 'READY').length ?? 0;

  const apply = () =>
    act(
      'apply',
      async () => {
        const chosen = items.filter((i) => picked[i.id]);
        const corrected = Object.fromEntries(Object.entries(edits).filter(([id]) => picked[id]));
        const { data } = await api.post(`/projects/${projectId}/field-visit/prefill/${run!.id}/apply`, { itemIds: chosen.map((i) => i.id), edits: corrected });
        setDone(`${data.applied} élément(s) ajouté(s) au configurateur.`);
      },
      'Les propositions n’ont pas pu être appliquées.',
    );

  const confidence = (c: number) => (c >= 0.8 ? { t: 'Sûr', color: C.green } : c >= 0.6 ? { t: 'Probable', color: C.amber } : { t: 'À vérifier', color: C.red });

  return (
    <section style={{ background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, display: 'grid', gap: 14 }}>
      <div style={{ display: 'grid', gap: 4 }}>
        <h2 style={{ margin: 0, fontSize: 20, color: C.text }}>Notes du relevé</h2>
        <p style={{ margin: 0, fontSize: 15, color: C.muted }}>
          Dictez ce que vous voyez en marchant (« douze étages, panneau d’alarme dans le hall, génératrice au sous-sol… »). {ws?.prefillAvailable ? 'CORO AI s’en sert, avec vos photos validées, pour préremplir le configurateur ; vous cochez ce que vous gardez.' : 'Elles restent au dossier du projet.'}
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {recording ? (
          <button type="button" style={{ ...primary, minHeight: 64, fontSize: 18, flex: '1 1 260px', background: '#922B21' }} onClick={stopRecording}>
            ■ Arrêter ({clock(seconds)})
          </button>
        ) : (
          <button type="button" style={{ ...primary, minHeight: 64, fontSize: 18, flex: '1 1 260px' }} disabled={busy === 'audio'} onClick={() => void startRecording()}>
            {busy === 'audio' ? 'Envoi…' : '🎙️ Dicter une note'}
          </button>
        )}
      </div>
      {ws && !ws.transcriptionAvailable && (
        <p style={{ margin: 0, fontSize: 14, color: C.amber }}>
          La transcription automatique n’est pas encore activée : l’audio est gardé, mais écrivez la note (ou utilisez le micro du clavier de votre téléphone) pour que CORO AI puisse s’en servir.
        </p>
      )}

      <div style={{ display: 'grid', gap: 8 }}>
        <textarea style={{ ...field, minHeight: 80 }} value={text} maxLength={50_000} placeholder="Écrire une note (le micro du clavier du téléphone permet aussi de dicter ici)" onChange={(e) => setText(e.target.value)} />
        <button type="button" style={{ ...ghost, justifySelf: 'start', opacity: text.trim().length < 2 ? 0.6 : 1 }} disabled={busy !== '' || text.trim().length < 2}
          onClick={() => void act('text', async () => { await api.post(`/projects/${projectId}/field-visit/notes/text`, { text }); setText(''); }, 'La note n’a pas pu être ajoutée.')}>
          Ajouter la note
        </button>
      </div>

      {error && <p role="alert" style={{ margin: 0, fontSize: 15, color: C.red }}>{error}</p>}

      {ws && ws.notes.length > 0 && (
        <ol style={{ margin: 0, paddingLeft: 22, display: 'grid', gap: 10 }}>
          {ws.notes.map((n, index) => (
            <li key={n.id} style={{ fontSize: 15, color: C.text }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
                <strong>Note {index + 1}</strong>
                <span style={{ fontSize: 13, color: C.muted }}>
                  {n.kind === 'AUDIO' ? `🎙️ ${n.durationSeconds ? clock(n.durationSeconds) : ''}` : '✎ écrite'}
                  {n.recordedAt ? ` · ${new Date(n.recordedAt).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })}` : ''}
                  {n.usedForPrefillAt ? ' · analysée' : ''}
                </span>
              </div>
              {n.status === 'PROCESSING' && <p style={{ margin: '4px 0 0', color: C.blue }}>Transcription en cours…</p>}
              {n.status === 'FAILED' && <p style={{ margin: '4px 0 0', color: C.amber }}>{n.error}</p>}
              {editing[n.id] !== undefined ? (
                <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
                  <textarea style={{ ...field, minHeight: 90 }} value={editing[n.id]} onChange={(e) => setEditing({ ...editing, [n.id]: e.target.value })} />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" style={{ ...primary, minHeight: 40, fontSize: 14 }} disabled={busy !== ''}
                      onClick={() => void act(n.id, async () => { await api.put(`/projects/${projectId}/field-visit/notes/${n.id}`, { transcript: editing[n.id] }); setEditing((e) => without(e, n.id)); }, 'Le texte n’a pas pu être enregistré.')}>
                      Enregistrer
                    </button>
                    <button type="button" style={{ ...ghost, minHeight: 40, fontSize: 14 }} onClick={() => setEditing((e) => without(e, n.id))}>Annuler</button>
                  </div>
                </div>
              ) : (
                n.transcript && <p style={{ margin: '4px 0 0', color: C.text, whiteSpace: 'pre-wrap' }}>{n.transcript}</p>
              )}
              {editing[n.id] === undefined && n.status !== 'PROCESSING' && (
                <div style={{ display: 'flex', gap: 12, marginTop: 4, fontSize: 14 }}>
                  <button type="button" style={{ border: 0, background: 'none', color: C.blue, padding: 0, cursor: 'pointer', fontSize: 14 }} onClick={() => setEditing({ ...editing, [n.id]: n.transcript ?? '' })}>
                    {n.transcript ? 'Corriger le texte' : 'Écrire le texte'}
                  </button>
                  {n.kind === 'AUDIO' && n.status === 'FAILED' && ws.transcriptionAvailable && (
                    <button type="button" style={{ border: 0, background: 'none', color: C.blue, padding: 0, cursor: 'pointer', fontSize: 14 }} onClick={() => void act(n.id, () => api.post(`/projects/${projectId}/field-visit/notes/${n.id}/retry`, {}), 'Relance impossible.')}>Relancer la transcription</button>
                  )}
                  <button type="button" style={{ border: 0, background: 'none', color: C.muted, padding: 0, cursor: 'pointer', fontSize: 14 }} onClick={() => void act(n.id, () => api.post(`/projects/${projectId}/field-visit/notes/${n.id}/discard`, {}), 'Action impossible.')}>Écarter</button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {ws?.prefillAvailable && (
        <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 14, display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" style={{ ...primary, opacity: readyNotes === 0 || pending ? 0.6 : 1 }} disabled={readyNotes === 0 || pending || busy !== ''}
              onClick={() => void act('prefill', async () => { setDone(''); await api.post(`/projects/${projectId}/field-visit/prefill`, {}); }, 'L’analyse n’a pas pu démarrer.')}>
              ✨ Préremplir le configurateur
            </button>
            <span style={{ fontSize: 14, color: C.muted }}>{readyNotes} note(s) prête(s) · photos validées incluses</span>
          </div>
          {run?.status === 'PROCESSING' && <p style={{ margin: 0, fontSize: 15, color: C.blue }}>CORO AI lit vos notes et vos photos… (environ une minute)</p>}
          {run?.status === 'FAILED' && <p style={{ margin: 0, fontSize: 15, color: C.amber }}>{run.error}</p>}
          {done && (
            <p style={{ margin: 0, fontSize: 15, color: C.green, fontWeight: 600 }}>
              ✓ {done} <Link href={`/configurator/${projectId}`} style={{ color: C.green }}>Ouvrir le configurateur →</Link>
            </p>
          )}

          {run?.status === 'READY' && run.proposal && (
            <div style={{ display: 'grid', gap: 12 }}>
              {items.length === 0 && <p style={{ margin: 0, fontSize: 15, color: C.muted }}>Rien de nouveau à proposer d’après ces notes.</p>}
              {groups.map(([section, list]) => (
                <div key={section} style={{ display: 'grid', gap: 8 }}>
                  <h3 style={{ margin: 0, fontSize: 14, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{section}</h3>
                  {list.map((i) => {
                    const conf = confidence(i.confidence);
                    const applied = appliedIds.has(i.id);
                    return (
                      <label key={i.id} style={{ display: 'grid', gridTemplateColumns: '28px 1fr', gap: 10, padding: 12, border: `1px solid ${picked[i.id] ? '#F5B7B1' : C.border}`, borderRadius: 6, background: applied ? '#F4FBF6' : '#FFFFFF' }}>
                        <input type="checkbox" style={{ width: 22, height: 22, marginTop: 2 }} checked={!!picked[i.id]} disabled={applied} onChange={(e) => setPicked({ ...picked, [i.id]: e.target.checked })} />
                        <span style={{ display: 'grid', gap: 4, minWidth: 0 }}>
                          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
                            <strong style={{ fontSize: 15, color: C.text }}>{i.label}</strong>
                            <span style={{ fontSize: 12, fontWeight: 600, color: conf.color }}>{conf.t}</span>
                            {applied && <span style={{ fontSize: 12, fontWeight: 600, color: C.green }}>✓ ajouté</span>}
                          </span>
                          {editable(i.type) && picked[i.id] && !applied ? (
                            <input style={{ ...field, minHeight: 40 }} type={i.type === 'number' ? 'number' : i.type === 'date' ? 'date' : i.type === 'time' ? 'time' : 'text'}
                              value={edits[i.id] ?? show(i.value)} onChange={(e) => setEdits({ ...edits, [i.id]: e.target.value })} />
                          ) : (
                            <span style={{ fontSize: 15, color: C.text }}>{i.mode === 'ADD' ? 'Ajouter : ' : ''}{show(i.value)}</span>
                          )}
                          {i.mode === 'SET' && i.current !== null && <span style={{ fontSize: 13, color: C.amber }}>Remplace : {show(i.current)}</span>}
                          <span style={{ fontSize: 13, color: C.muted, fontStyle: 'italic' }}>
                            « {i.quote} » — {i.source.kind === 'PHOTO' ? 'photo' : 'note'} {i.source.index}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              ))}
              {run.proposal.unused.length > 0 && (
                <div style={{ background: '#F8F9FA', borderRadius: 6, padding: 12 }}>
                  <strong style={{ fontSize: 14, color: C.text }}>À reporter vous-même (aucun champ ne correspond)</strong>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 20, fontSize: 14, color: C.text }}>
                    {run.proposal.unused.map((u, k) => <li key={k}>{u}</li>)}
                  </ul>
                </div>
              )}
              {items.length > 0 && (
                <button type="button" style={{ ...primary, opacity: pickedCount === 0 ? 0.6 : 1 }} disabled={pickedCount === 0 || busy !== ''} onClick={() => void apply()}>
                  {busy === 'apply' ? 'Ajout…' : `Ajouter ${pickedCount} élément(s) au configurateur`}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
