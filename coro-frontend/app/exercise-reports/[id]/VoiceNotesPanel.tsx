'use client';
import { findingCategoryLabel } from '@/lib/finding-categories';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, FileUp, Mic, Play, RotateCcw, Sparkles, Square, Trash2, Type } from 'lucide-react';
import api from '@/lib/api';

const C = {
  bg: '#F8F9FA', card: '#FFFFFF', red: '#C0392B', redHover: '#A93226', text: '#2C3E50',
  muted: '#6C757D', faint: '#ADB5BD', line: '#E3E6EA', ok: '#1E8449', okBg: '#E9F7EF',
  warn: '#9A6700', warnBg: '#FFF8E1', errBg: '#FDEDEC', aiBg: '#EEF2FF', ai: '#3F51B5',
};

const TAGS: Array<[string, string]> = [
  ['NOTE', 'Note'], ['INPUT', 'Intrant'], ['RESPONSE', 'Réaction'], ['POSITIVE', 'Point positif'], ['GAP', 'Lacune'],
];
const TAG_LABEL = Object.fromEntries(TAGS);
const MAX_SECONDS = 15 * 60;
const SCALARS: Array<[string, string]> = [
  ['summaryTitle', 'Titre du sommaire'], ['scenario', 'Contexte, scénario et objectif'],
  ['positiveIntro', 'Introduction des points positifs'], ['globalRating', 'Appréciation globale'],
  ['conclusion', 'Conclusion'], ['durationMinutes', 'Durée (minutes)'],
  ['occupantCount', 'Occupants évacués'], ['occupantCountNote', 'Occupants (estimation)'],
  ['evacuationSeconds', 'Temps d’évacuation (secondes)'],
];
const NUMERIC = new Set(['durationMinutes', 'occupantCount', 'evacuationSeconds']);

type Note = {
  id: string; kind: 'AUDIO' | 'PDF' | 'TEXT'; status: string; tag: string; fileName?: string | null;
  recordedAt?: string | null; createdAt: string; durationSeconds?: number | null; transcript?: string | null;
  error?: string | null; hasAudio?: boolean;
};
type Proposal = {
  summaryTitle: string | null; scenario: string | null; positiveIntro: string | null; globalRating: string | null;
  conclusion: string | null; durationMinutes: number | null;
  occupantCount?: number | null; occupantCountNote?: string | null; evacuationSeconds?: number | null;
  participants: any[]; timeline: any[]; positives: any[]; gaps: any[]; actions: any[]; missingInformation: string[];
};
type Run = { id: string; status: string; error?: string | null; proposal?: Proposal | null; createdAt: string };
type Section = 'participants' | 'timeline' | 'positives' | 'gaps' | 'actions';

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const errorText = (e: any, fallback: string) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(' ') : typeof m === 'string' ? m : fallback;
};

const btn = (primary = false, disabled = false): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, padding: '0 14px', borderRadius: 4,
  border: primary ? 'none' : `1px solid ${C.line}`, background: disabled ? C.faint : primary ? C.red : C.card,
  color: primary ? '#FFFFFF' : C.text, fontWeight: 600, fontSize: 14, cursor: disabled ? 'not-allowed' : 'pointer',
});
const input: React.CSSProperties = {
  width: '100%', border: `1px solid ${C.line}`, borderRadius: 4, padding: '8px 10px', fontSize: 14,
  color: C.text, background: C.card, fontFamily: 'inherit',
};

export default function VoiceNotesPanel({ reportId, report, onReportChange }: { reportId: string; report: any; onReportChange: (r: any) => void }) {
  const editable = report.status === 'DRAFT';
  const [notes, setNotes] = useState<Note[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [transcriptionAvailable, setTranscriptionAvailable] = useState(true);
  const [aiAvailable, setAiAvailable] = useState(true);
  const [tag, setTag] = useState('NOTE');
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [showText, setShowText] = useState(false);
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef<Date | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  // Revue de la proposition
  const [draft, setDraft] = useState<Proposal | null>(null);
  const [picked, setPicked] = useState<Record<Section, boolean[]>>({ participants: [], timeline: [], positives: [], gaps: [], actions: [] });
  const [fields, setFields] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/exercise-reports/${reportId}/voice-notes`);
      setNotes(data.notes); setRun(data.latestRun); setTranscriptionAvailable(data.transcriptionAvailable); setAiAvailable(data.aiAvailable);
    } catch { /* l'erreur de chargement du rapport est déjà affichée par la page */ }
  }, [reportId]);
  useEffect(() => { void load(); }, [load]);

  const pending = notes.some(n => n.status === 'PROCESSING') || run?.status === 'PROCESSING';
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [pending, load]);

  // Prépare la revue quand une proposition est prête.
  useEffect(() => {
    if (run?.status !== 'READY' || !run.proposal) { setDraft(null); return; }
    const p = run.proposal;
    setDraft(JSON.parse(JSON.stringify(p)));
    const all = (n: number) => Array.from({ length: n }, () => true);
    setPicked({ participants: all(p.participants.length), timeline: all(p.timeline.length), positives: all(p.positives.length), gaps: all(p.gaps.length), actions: all(p.actions.length) });
    setFields(Object.fromEntries(SCALARS.map(([k]) => [k, (p as any)[k] !== null && (report[k] === null || report[k] === undefined || report[k] === '')])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.id, run?.status]);

  useEffect(() => () => { Object.values(audioUrls).forEach(u => URL.revokeObjectURL(u)); }, [audioUrls]);

  async function startRecording() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Cet appareil ne permet pas l’enregistrement dans le navigateur. Utilisez l’import PDF ou la saisie de texte.'); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported?.(t));
      const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
      chunks.current = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
      rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); void upload(rec.mimeType); };
      rec.start(1000);
      recorder.current = rec; startedAt.current = new Date(); setSeconds(0); setRecording(true);
      timer.current = setInterval(() => setSeconds(s => {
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
      await api.post(`/exercise-reports/${reportId}/voice-notes/audio`, {
        fileBase64: await toBase64(blob), mimeType: blob.type, durationSeconds: duration, recordedAt: startedAt.current?.toISOString(), tag,
      });
      await load();
    } catch (e) { setError(errorText(e, 'La note vocale n’a pas pu être envoyée. Vérifiez la connexion et réessayez.')); }
    finally { setBusy(''); }
  }
  async function importPdf(file?: File) {
    if (!file) return;
    setError('');
    if (file.type !== 'application/pdf') { setError('Choisissez un fichier PDF.'); return; }
    if (file.size > 15 * 1024 * 1024) { setError('PDF trop volumineux (maximum 15 Mo).'); return; }
    setBusy('pdf');
    try { await api.post(`/exercise-reports/${reportId}/voice-notes/pdf`, { fileBase64: await toBase64(file), fileName: file.name }); await load(); }
    catch (e) { setError(errorText(e, 'Import du PDF impossible.')); }
    finally { setBusy(''); if (fileInput.current) fileInput.current.value = ''; }
  }
  async function addText() {
    if (!text.trim()) return;
    setBusy('text'); setError('');
    try { await api.post(`/exercise-reports/${reportId}/voice-notes/text`, { text, tag }); setText(''); setShowText(false); await load(); }
    catch (e) { setError(errorText(e, 'Le texte n’a pas pu être ajouté.')); }
    finally { setBusy(''); }
  }
  async function updateNote(id: string, body: any) {
    setError('');
    try { await api.put(`/exercise-reports/${reportId}/voice-notes/${id}`, body); await load(); return true; }
    catch (e) { setError(errorText(e, 'Modification refusée.')); return false; }
  }
  async function noteAction(id: string, action: 'retry' | 'discard') {
    setError('');
    try {
      if (action === 'retry') await api.post(`/exercise-reports/${reportId}/voice-notes/${id}/retry`, {});
      else await api.delete(`/exercise-reports/${reportId}/voice-notes/${id}`);
      await load();
    } catch (e) { setError(errorText(e, 'Action refusée.')); }
  }
  async function listen(id: string) {
    if (audioUrls[id]) return;
    try {
      const { data } = await api.get(`/exercise-reports/${reportId}/voice-notes/${id}/file`, { responseType: 'blob' });
      setAudioUrls(u => ({ ...u, [id]: URL.createObjectURL(data) }));
    } catch { setError('Lecture de l’enregistrement impossible.'); }
  }
  async function startPrefill() {
    setBusy('prefill'); setError('');
    try { const { data } = await api.post(`/exercise-reports/${reportId}/ai-prefill`, {}); setRun(data); }
    catch (e) { setError(errorText(e, 'Le pré-remplissage n’a pas pu démarrer.')); }
    finally { setBusy(''); }
  }
  async function apply() {
    if (!draft || !run) return;
    setBusy('apply'); setError('');
    const keep = (s: Section) => (draft[s] as any[]).filter((_, i) => picked[s][i]);
    try {
      const { data } = await api.post(`/exercise-reports/${reportId}/ai-prefill/${run.id}/apply`, {
        proposal: { ...draft, participants: keep('participants'), timeline: keep('timeline'), positives: keep('positives'), gaps: keep('gaps'), actions: keep('actions') },
        fields: Object.entries(fields).filter(([, v]) => v).map(([k]) => k),
      });
      onReportChange(data); await load();
    } catch (e) { setError(errorText(e, 'Les éléments n’ont pas pu être ajoutés au rapport.')); }
    finally { setBusy(''); }
  }

  const ready = notes.filter(n => n.status === 'READY').length;
  const setItem = (s: Section, i: number, key: string, value: string) =>
    setDraft(d => d ? { ...d, [s]: (d[s] as any[]).map((it, j) => j === i ? { ...it, [key]: value } : it) } : d);
  const toggle = (s: Section, i: number) => setPicked(p => ({ ...p, [s]: p[s].map((v, j) => j === i ? !v : v) }));
  const selectedCount = (Object.keys(picked) as Section[]).reduce((n, s) => n + picked[s].filter(Boolean).length, 0) + Object.values(fields).filter(Boolean).length;

  return (
    <section style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 6, padding: 'clamp(12px, 3vw, 20px)', marginBottom: 16, color: C.text, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Notes de terrain et CORO AI</h2>
        <span style={{ color: C.muted, fontSize: 13 }}>{notes.length} note{notes.length > 1 ? 's' : ''} · {ready} prête{ready > 1 ? 's' : ''} pour l’analyse</span>
      </div>
      <p style={{ color: C.muted, fontSize: 14, margin: '6px 0 14px' }}>
        Dictez vos observations pendant l’exercice ou importez la transcription PDF de votre application de notes. CORO AI propose ensuite le contenu du rapport ; rien n’est ajouté sans votre validation.
      </p>
      {error && <p role="alert" style={{ background: C.errBg, color: C.red, padding: '8px 12px', borderRadius: 4, fontSize: 14 }}>{error}</p>}

      {editable && <>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }} role="radiogroup" aria-label="Étiquette de la prochaine note">
          {TAGS.map(([k, label]) => <button key={k} role="radio" aria-checked={tag === k} onClick={() => setTag(k)}
            style={{ ...btn(), minHeight: 36, padding: '0 12px', borderRadius: 18, background: tag === k ? C.text : C.card, color: tag === k ? '#FFFFFF' : C.text }}>{label}</button>)}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {recording
            ? <button style={{ ...btn(true), background: C.redHover }} onClick={stopRecording}><Square size={16}/>Arrêter · {clock(seconds)}</button>
            : <button style={btn(true, !!busy)} disabled={!!busy} onClick={() => void startRecording()}><Mic size={16}/>{busy === 'audio' ? 'Envoi…' : 'Enregistrer une note'}</button>}
          <button style={btn(false, !!busy || recording)} disabled={!!busy || recording} onClick={() => fileInput.current?.click()}><FileUp size={16}/>{busy === 'pdf' ? 'Import…' : 'Importer un PDF de transcription'}</button>
          <input ref={fileInput} type="file" accept="application/pdf" hidden onChange={e => void importPdf(e.target.files?.[0])}/>
          <button style={btn(false, recording)} disabled={recording} onClick={() => setShowText(v => !v)}><Type size={16}/>Saisir du texte</button>
        </div>
        {recording && <p style={{ color: C.muted, fontSize: 13, margin: '8px 0 0' }}>Enregistrement en cours ({TAG_LABEL[tag]}). Arrêt automatique après 15 minutes : préférez plusieurs notes courtes.</p>}
        {!transcriptionAvailable && <p style={{ background: C.warnBg, color: C.warn, padding: '8px 12px', borderRadius: 4, fontSize: 13, marginTop: 10 }}>La transcription automatique n’est pas encore activée sur ce serveur : vos enregistrements sont conservés et pourront être transcrits plus tard. L’import PDF et la saisie de texte fonctionnent déjà.</p>}
        {showText && <div style={{ marginTop: 10 }}>
          <textarea aria-label="Texte de la note" style={{ ...input, minHeight: 110 }} value={text} onChange={e => setText(e.target.value)} placeholder="Collez ou saisissez vos notes ou la transcription…" maxLength={100000}/>
          <button style={{ ...btn(true, !text.trim() || !!busy), marginTop: 6 }} disabled={!text.trim() || !!busy} onClick={() => void addText()}>Ajouter la note ({TAG_LABEL[tag]})</button>
        </div>}
      </>}

      <ol style={{ listStyle: 'none', padding: 0, margin: '16px 0 0', display: 'grid', gap: 8 }}>
        {notes.map((n, i) => {
          const when = new Date(n.recordedAt || n.createdAt).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
          const kind = n.kind === 'AUDIO' ? `Note vocale${n.durationSeconds ? ` · ${clock(n.durationSeconds)}` : ''}` : n.kind === 'PDF' ? `PDF · ${n.fileName || 'transcription'}` : 'Texte';
          return <li key={n.id} style={{ border: `1px solid ${C.line}`, borderRadius: 6, padding: 'clamp(10px, 2.5vw, 12px)', background: C.bg, minWidth: 0, overflowWrap: 'anywhere' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
              <strong>[{i + 1}] {when}</strong><span style={{ color: C.muted }}>{kind}</span>
              {editable && n.kind !== 'PDF'
                ? <select aria-label="Étiquette" value={n.tag} onChange={e => void updateNote(n.id, { tag: e.target.value })} style={{ ...input, width: 'auto', padding: '4px 8px' }}>{TAGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                : <span style={{ color: C.muted }}>{TAG_LABEL[n.tag] ?? n.tag}</span>}
              <span style={{ marginLeft: 'auto', fontWeight: 600, color: n.status === 'READY' ? C.ok : n.status === 'FAILED' ? C.red : C.warn }}>
                {n.status === 'READY' ? 'Prête' : n.status === 'FAILED' ? 'En échec' : n.kind === 'AUDIO' ? 'Transcription…' : 'Lecture…'}
              </span>
            </div>
            {n.error && <p style={{ color: C.red, fontSize: 13, margin: '6px 0 0' }}>{n.error}</p>}
            {editing[n.id] !== undefined
              ? <div style={{ marginTop: 8 }}>
                  <textarea aria-label="Corriger la transcription" style={{ ...input, minHeight: 100 }} value={editing[n.id]} onChange={e => setEditing(x => ({ ...x, [n.id]: e.target.value }))}/>
                  <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                    <button style={btn(true)} onClick={async () => { if (await updateNote(n.id, { transcript: editing[n.id] })) setEditing(({ [n.id]: _, ...rest }) => rest); }}>Enregistrer</button>
                    <button style={btn()} onClick={() => setEditing(({ [n.id]: _, ...rest }) => rest)}>Annuler</button>
                  </div>
                </div>
              : n.transcript && <p style={{ fontSize: 14, margin: '8px 0 0', whiteSpace: 'pre-wrap', maxHeight: 160, overflow: 'auto' }}>{n.transcript}</p>}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {n.hasAudio && (audioUrls[n.id]
                ? <audio controls src={audioUrls[n.id]} style={{ height: 36, maxWidth: '100%' }}/>
                : <button style={{ ...btn(), minHeight: 36, padding: '0 10px', fontSize: 13 }} onClick={() => void listen(n.id)}><Play size={14}/>Écouter</button>)}
              {editable && n.status !== 'PROCESSING' && editing[n.id] === undefined && <button style={{ ...btn(), minHeight: 36, padding: '0 10px', fontSize: 13 }} onClick={() => setEditing(x => ({ ...x, [n.id]: n.transcript || '' }))}>{n.transcript ? 'Corriger le texte' : 'Saisir le texte'}</button>}
              {editable && n.status === 'FAILED' && n.kind !== 'TEXT' && <button style={{ ...btn(), minHeight: 36, padding: '0 10px', fontSize: 13 }} onClick={() => void noteAction(n.id, 'retry')}><RotateCcw size={14}/>Relancer</button>}
              {editable && <button style={{ ...btn(), minHeight: 36, padding: '0 10px', fontSize: 13, color: C.red }} onClick={() => void noteAction(n.id, 'discard')}><Trash2 size={14}/>Retirer</button>}
            </div>
          </li>;
        })}
        {!notes.length && <li style={{ color: C.faint, fontSize: 14 }}>Aucune note pour le moment.</li>}
      </ol>

      {editable && <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${C.line}` }}>
        <button style={btn(true, !ready || !aiAvailable || !!busy || run?.status === 'PROCESSING' || recording)}
          disabled={!ready || !aiAvailable || !!busy || run?.status === 'PROCESSING' || recording} onClick={() => void startPrefill()}>
          <Sparkles size={16}/>{run?.status === 'PROCESSING' ? 'CORO AI prépare la proposition…' : run ? 'Relancer le pré-remplissage avec CORO AI' : 'Pré-remplir le rapport avec CORO AI'}
        </button>
        {!aiAvailable && <p style={{ color: C.muted, fontSize: 13 }}>CORO AI n’est pas configuré sur ce serveur.</p>}
        {run?.status === 'PROCESSING' && <p style={{ color: C.muted, fontSize: 13 }}>Analyse des {ready} notes en cours (environ une minute). Vous pouvez quitter la page.</p>}
        {run?.status === 'FAILED' && <p style={{ color: C.red, fontSize: 13 }}>{run.error}</p>}
        {run?.status === 'APPLIED' && <p style={{ color: C.ok, fontSize: 13 }}><Check size={14}/> Proposition ajoutée au rapport. Ajoutez d’autres notes puis relancez si besoin.</p>}
      </div>}

      {editable && draft && <div style={{ marginTop: 16, background: C.aiBg, borderRadius: 6, padding: 'clamp(10px, 3vw, 16px)' }}>
        <h3 style={{ margin: '0 0 4px', color: C.ai, fontSize: 16 }}>Proposition de CORO AI — à relire</h3>
        <p style={{ fontSize: 13, color: C.muted, margin: '0 0 12px' }}>Décochez ce qui ne convient pas et corrigez le texte au besoin. Les numéros [N] renvoient aux notes ci-dessus.</p>
        {draft.missingInformation.length > 0 && <div style={{ background: C.warnBg, color: C.warn, borderRadius: 4, padding: '8px 12px', fontSize: 13, marginBottom: 12 }}>
          <strong>À compléter (absent des notes) :</strong><ul style={{ margin: '4px 0 0 18px', padding: 0 }}>{draft.missingInformation.map((m, i) => <li key={i}>{m}</li>)}</ul>
        </div>}

        {SCALARS.filter(([k]) => (draft as any)[k] !== null && (draft as any)[k] !== undefined).map(([k, label]) => <Row key={k} checked={!!fields[k]} onToggle={() => setFields(f => ({ ...f, [k]: !f[k] }))} title={label}
          note={report[k] ? 'Remplacera la valeur actuelle du rapport' : undefined}>
          {NUMERIC.has(k) || k === 'globalRating' || k === 'summaryTitle' || k === 'occupantCountNote'
            ? <input aria-label={label} style={input} value={(draft as any)[k] ?? ''} onChange={e => setDraft(d => d ? { ...d, [k]: NUMERIC.has(k) ? Number(e.target.value) || null : e.target.value } : d)}/>
            : <textarea aria-label={label} style={{ ...input, minHeight: 80 }} value={(draft as any)[k] ?? ''} onChange={e => setDraft(d => d ? { ...d, [k]: e.target.value } : d)}/>}
        </Row>)}

        <Group title="Participants" count={draft.participants.length}>{draft.participants.map((p, i) => <Row key={i} checked={picked.participants[i]} onToggle={() => toggle('participants', i)} sources={p.sourceNotes}>
          <input aria-label="Nom" style={input} value={p.name} onChange={e => setItem('participants', i, 'name', e.target.value)}/>
          <input aria-label="Fonction" style={{ ...input, marginTop: 4 }} value={p.teamFunction ?? ''} placeholder="Fonction" onChange={e => setItem('participants', i, 'teamFunction', e.target.value)}/>
        </Row>)}</Group>

        <Group title="Chronologie (intrants et réactions)" count={draft.timeline.length}>{draft.timeline.map((t, i) => <Row key={i} checked={picked.timeline[i]} onToggle={() => toggle('timeline', i)} sources={t.sourceNotes}
          title={`${t.time ?? 'heure ?'} · ${t.type === 'INPUT' ? 'Intrant' : 'Réaction'}`}>
          <input aria-label="Événement" style={input} value={t.event} onChange={e => setItem('timeline', i, 'event', e.target.value)}/>
          {t.description !== null && <textarea aria-label="Description" style={{ ...input, marginTop: 4, minHeight: 50 }} value={t.description ?? ''} onChange={e => setItem('timeline', i, 'description', e.target.value)}/>}
        </Row>)}</Group>

        <Group title="Points positifs" count={draft.positives.length}>{draft.positives.map((p, i) => <Row key={i} checked={picked.positives[i]} onToggle={() => toggle('positives', i)} sources={p.sourceNotes} title={[p.theme, p.category ? findingCategoryLabel(p.category) : null].filter(Boolean).join(' · ') || undefined}>
          <input aria-label="Titre" style={input} value={p.title} onChange={e => setItem('positives', i, 'title', e.target.value)}/>
          <textarea aria-label="Description" style={{ ...input, marginTop: 4, minHeight: 50 }} value={p.description} onChange={e => setItem('positives', i, 'description', e.target.value)}/>
        </Row>)}</Group>

        <Group title="Lacunes et recommandations" count={draft.gaps.length}>{draft.gaps.map((g, i) => <Row key={i} checked={picked.gaps[i]} onToggle={() => toggle('gaps', i)} sources={g.sourceNotes}
          title={`${g.ref}${g.theme ? ` · ${g.theme}` : ''} · ${g.category ? findingCategoryLabel(g.category) : 'catégorie à choisir'}${g.urgent ? ' · correctif urgent' : ''} · priorité ${g.priority ?? 'à définir'}`}>
          <input aria-label="Titre" style={input} value={g.title} onChange={e => setItem('gaps', i, 'title', e.target.value)}/>
          <textarea aria-label="Description" style={{ ...input, marginTop: 4, minHeight: 50 }} value={g.description} onChange={e => setItem('gaps', i, 'description', e.target.value)}/>
          <textarea aria-label="Impact" placeholder="Impact" style={{ ...input, marginTop: 4, minHeight: 40 }} value={g.impact ?? ''} onChange={e => setItem('gaps', i, 'impact', e.target.value)}/>
          <textarea aria-label="Recommandation" placeholder="Recommandation" style={{ ...input, marginTop: 4, minHeight: 40 }} value={g.recommendation ?? ''} onChange={e => setItem('gaps', i, 'recommendation', e.target.value)}/>
        </Row>)}</Group>

        <Group title="Plan d’action" count={draft.actions.length}>{draft.actions.map((a, i) => <Row key={i} checked={picked.actions[i]} onToggle={() => toggle('actions', i)}
          title={`${a.gapRef ? `Traite ${a.gapRef}` : 'Sans lacune liée'}${a.assignedTo ? ` · ${a.assignedTo}` : ''}`}>
          <input aria-label="Action" style={input} value={a.title} onChange={e => setItem('actions', i, 'title', e.target.value)}/>
        </Row>)}</Group>

        <button style={{ ...btn(true, !selectedCount || !!busy), marginTop: 12 }} disabled={!selectedCount || !!busy} onClick={() => void apply()}>
          <Check size={16}/>{busy === 'apply' ? 'Ajout…' : `Ajouter les ${selectedCount} éléments retenus au rapport`}
        </button>
      </div>}
    </section>
  );
}

function Group({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  if (!count) return null;
  return <div style={{ marginTop: 14 }}><h4 style={{ margin: '0 0 6px', fontSize: 14, color: '#2C3E50' }}>{title} ({count})</h4><div style={{ display: 'grid', gap: 6 }}>{children}</div></div>;
}

function Row({ checked, onToggle, title, note, sources, children }: { checked: boolean; onToggle: () => void; title?: string; note?: string; sources?: number[]; children: React.ReactNode }) {
  return <div style={{ display: 'flex', gap: 10, background: '#FFFFFF', border: '1px solid #E3E6EA', borderRadius: 6, padding: 10, opacity: checked ? 1 : 0.5, minWidth: 0 }}>
    <input type="checkbox" checked={checked} onChange={onToggle} aria-label="Retenir cet élément" style={{ width: 22, height: 22, flex: '0 0 auto', marginTop: 4, accentColor: '#C0392B' }}/>
    <div style={{ flex: 1, minWidth: 0 }}>
      {(title || note || sources?.length) && <div style={{ fontSize: 12, color: '#6C757D', marginBottom: 4, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {title && <strong style={{ color: '#2C3E50' }}>{title}</strong>}{note && <span>{note}</span>}{sources?.length ? <span>Notes {sources.map(s => `[${s}]`).join(' ')}</span> : null}
      </div>}
      {children}
    </div>
  </div>;
}
