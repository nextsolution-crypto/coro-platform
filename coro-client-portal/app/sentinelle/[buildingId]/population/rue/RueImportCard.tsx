'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiGet, apiPost, apiUpload } from '../../../../store/auth';
import { button, inputStyle } from './RueEntityEditor';
import { ASSESSMENT, ASSET_TYPES, AUTHORITY_TYPES, label, PROTECTIVE } from './rue-fields';

// Import d'un PUE ou d'une analyse de dispersion par CORO AI : le client
// dépose son document, relit la proposition (pages et citation à l'appui)
// et coche ce qu'il garde. Les éléments retenus restent « à valider ».

type Item = { id: string; pages: number[]; quote?: string | null; [key: string]: unknown };
type Proposal = {
  summary: string | null;
  assessment: Item | null;
  substances: Item[]; containers: Item[]; scenarios: Item[]; zones: Item[];
  measures: Item[]; assets: Item[]; authorities: Item[]; warnings: string[];
};
type Import = {
  id: string; fileName: string; documentKind: string; status: string; error: string | null;
  pageCount: number | null; truncated: boolean; appliedItemIds: string[]; createdAt: string; proposal?: Proposal | null;
  duplicates?: Record<string, { existing: string }>;
};

const STATUS: Record<string, string> = {
  WAITING_SCAN: 'Analyse antivirus…',
  EXTRACTING: 'Lecture par CORO AI…',
  READY: 'Proposition prête',
  FAILED: 'Échec',
};

const PHASES: Record<string, string> = { PREVENTION: 'Prévention', PREPAREDNESS: 'Préparation', RESPONSE: 'Intervention', RECOVERY: 'Rétablissement' };

/** Libellé d'un élément proposé, par groupe. */
function describe(group: string, it: Item): string {
  const v = (k: string) => (it[k] === undefined || it[k] === null ? '' : String(it[k]));
  switch (group) {
    case 'assessment': return `${label(ASSESSMENT, v('assessmentStatus'))}${v('assessmentReference') ? ` · ${v('assessmentReference')}` : ''}`;
    case 'substances': return `${v('name')}${v('casNumber') ? ` · CAS ${v('casNumber')}` : ' · CAS absent'}${v('maximumQuantityTonnes') ? ` · ${v('maximumQuantityTonnes')} t` : ''}`;
    case 'containers': return `${v('name')}${v('maximumCapacityTonnes') ? ` · ${v('maximumCapacityTonnes')} t` : ''}${v('substanceCasNumber') ? ` · CAS ${v('substanceCasNumber')}` : ''}`;
    case 'scenarios': return `${v('key')} · ${v('nameFR')}${v('impactDistanceKm') ? ` · ${v('impactDistanceKm')} km` : ''}${v('toxicEndpointName') ? ` · ${v('toxicEndpointName')}` : ''}${v('dispersionModelName') ? ` · ${v('dispersionModelName')}` : ''}${v('defaultProtectiveAction') ? ` · ${label(PROTECTIVE, v('defaultProtectiveAction'))}` : ''}`;
    case 'zones': return `${v('scenarioKey')} → ${v('code')} · ${v('nameFR')} · rayon ${v('maxDistanceKm')} km${v('protectiveAction') ? ` · ${label(PROTECTIVE, v('protectiveAction'))}` : ''}`;
    case 'measures': return `${v('scenarioKey')} → ${PHASES[v('phase')] ?? v('phase')} · ${v('titleFR')}`;
    case 'assets': return `${v('name')} · ${label(ASSET_TYPES, v('type'))}${v('description') ? ` · ${v('description')}` : ''}${v('city') ? ` · ${v('city')}` : ''}`;
    case 'authorities': return `${v('name')} · ${label(AUTHORITY_TYPES, v('type'))}${v('publicPhone') ? ` · ${v('publicPhone')}` : ''}`;
    default: return it.id;
  }
}

const GROUPS: [keyof Proposal, string][] = [
  ['assessment', 'Assujettissement'], ['substances', 'Substances'], ['containers', 'Réservoirs'], ['scenarios', 'Scénarios et dispersion'],
  ['zones', 'Zones'], ['measures', 'Mesures d’urgence'], ['assets', 'Milieu environnant'], ['authorities', 'Autorités'],
];

export default function RueImportCard({ base, canPrepare, onApplied }: { base: string; canPrepare: boolean; onApplied: () => Promise<void> }) {
  const [imports, setImports] = useState<Import[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Import | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [kind, setKind] = useState('PUE');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [results, setResults] = useState<{ id: string; status: string; reason?: string }[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadList = useCallback(async () => {
    try { setImports(await apiGet(`${base}/imports`)); } catch { /* liste facultative */ }
  }, [base]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadList();
  }, [loadList]);

  // Suivi automatique tant qu'un document est en cours d'analyse.
  const working = imports.some((i) => i.status === 'WAITING_SCAN' || i.status === 'EXTRACTING');
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void loadList(), 5000);
    return () => clearInterval(timer);
  }, [working, loadList]);

  const open = async (id: string) => {
    setOpenId(id);
    setResults(null);
    const d: Import = await apiGet(`${base}/imports/${id}`);
    setDetail(d);
    const all = new Set<string>();
    const p = d.proposal;
    if (p) for (const [group] of GROUPS) {
      const items = group === 'assessment' ? (p.assessment ? [p.assessment] : []) : (p[group] as Item[]);
      // Déjà sur le site (autre document, saisie) : décoché d'office.
      for (const it of items) if (!d.appliedItemIds.includes(it.id) && !d.duplicates?.[it.id]) all.add(it.id);
    }
    setSelected(all);
  };

  const upload = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) return setMessage('Choisissez un document PDF ou Word.');
    setBusy(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('documentKind', kind);
      await apiUpload(`${base}/imports`, form);
      if (fileRef.current) fileRef.current.value = '';
      setMessage('Document déposé : CORO AI le lit (quelques minutes). Vous pouvez quitter la page.');
      await loadList();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Dépôt impossible');
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!detail || !selected.size) return;
    setBusy(true);
    try {
      const out = await apiPost(`${base}/imports/${detail.id}/apply`, { itemIds: [...selected] });
      setResults(out.results);
      await onApplied();
      await open(detail.id);
      await loadList();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Application impossible');
    } finally {
      setBusy(false);
    }
  };

  const discard = async (id: string) => {
    await apiPost(`${base}/imports/${id}/discard`, {});
    if (openId === id) { setOpenId(null); setDetail(null); }
    await loadList();
  };

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  };

  const p = detail?.proposal;
  return (
    <section style={{ background: '#FFFFFF', border: '1px solid #D6EAF8', borderRadius: 6, padding: 16, marginBottom: 14 }}>
      <h2 style={{ fontSize: 16, fontWeight: 800, color: '#2C3E50', margin: 0 }}>Importer votre PUE ou votre analyse de dispersion</h2>
      <div style={{ fontSize: 12, color: '#6C757D', margin: '4px 0 10px' }}>
        CORO AI lit le document et propose les données ; vous choisissez ce que vous gardez. Le document est conservé au dossier du bâtiment, et chaque élément retenu indique sa page et reste à valider.
      </div>
      {canPrepare ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select value={kind} onChange={(e) => setKind(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>
            <option value="PUE">Plan d’urgence environnementale (PUE)</option>
            <option value="DISPERSION">Analyse de dispersion</option>
          </select>
          <input ref={fileRef} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" style={{ fontSize: 13 }} />
          <button type="button" disabled={busy} onClick={upload} style={button('#2471A3')}>{busy ? 'Envoi…' : 'Analyser le document'}</button>
        </div>
      ) : null}
      {message ? <div style={{ fontSize: 12, color: '#2C3E50', marginTop: 8 }}>{message}</div> : null}

      {imports.length ? (
        <div style={{ marginTop: 10 }}>
          {imports.map((i) => (
            <div key={i.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center', borderTop: '1px solid #F1F3F5', padding: '6px 0', fontSize: 13 }}>
              <span>
                <strong>{i.fileName}</strong> · {i.documentKind === 'DISPERSION' ? 'dispersion' : 'PUE'} · {new Date(i.createdAt).toLocaleDateString('fr-CA')} ·{' '}
                <span style={{ color: i.status === 'FAILED' ? '#C0392B' : i.status === 'READY' ? '#1E8449' : '#B9770E', fontWeight: 700 }}>{STATUS[i.status] ?? i.status}</span>
                {i.appliedItemIds.length ? <span style={{ color: '#6C757D' }}> · {i.appliedItemIds.length} élément(s) appliqué(s)</span> : null}
                {i.error ? <span style={{ color: '#C0392B' }}> · {i.error}</span> : null}
              </span>
              <span style={{ display: 'inline-flex', gap: 6 }}>
                {i.status === 'READY' ? <button type="button" style={button('#FFFFFF', '#2471A3')} onClick={() => open(i.id)}>Revoir la proposition</button> : null}
                {canPrepare && i.status !== 'WAITING_SCAN' && i.status !== 'EXTRACTING' ? <button type="button" style={button('#FFFFFF', '#6C757D')} onClick={() => discard(i.id)}>Retirer</button> : null}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {detail && p && openId === detail.id ? (
        <div style={{ marginTop: 12, background: '#F8F9FA', border: '1px solid #E9ECEF', borderRadius: 6, padding: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <strong style={{ fontSize: 14 }}>{detail.fileName} · {detail.pageCount ?? '?'} page(s)</strong>
            <button type="button" style={button('#FFFFFF', '#2C3E50')} onClick={() => { setOpenId(null); setDetail(null); }}>Fermer</button>
          </div>
          {p.summary ? <p style={{ fontSize: 13, margin: '6px 0' }}>{p.summary}</p> : null}
          {p.warnings.length || detail.truncated ? (
            <div style={{ background: '#FEF5E7', border: '1px solid #F5CBA7', borderRadius: 4, padding: 8, fontSize: 12, margin: '6px 0' }}>
              <strong>À vérifier</strong>
              <ul style={{ margin: '4px 0 0 18px' }}>
                {detail.truncated ? <li>Document très long : seule la première partie a été lue.</li> : null}
                {p.warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            </div>
          ) : null}
          {GROUPS.map(([group, title]) => {
            const items = group === 'assessment' ? (p.assessment ? [p.assessment] : []) : (p[group] as Item[]);
            if (!items.length) return null;
            return (
              <div key={group} style={{ marginTop: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#6C757D' }}>{title.toUpperCase()}</div>
                {items.map((it) => {
                  const applied = detail.appliedItemIds.includes(it.id);
                  const result = results?.find((r) => r.id === it.id);
                  const duplicate = detail.duplicates?.[it.id];
                  return (
                    <label key={it.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '5px 0', fontSize: 13, opacity: applied ? 0.6 : 1 }}>
                      <input type="checkbox" disabled={applied || !canPrepare} checked={!applied && selected.has(it.id)} onChange={() => toggle(it.id)} style={{ marginTop: 3 }} />
                      <span>
                        {describe(group, it)}
                        <span style={{ color: '#ADB5BD' }}> · p. {it.pages.length ? it.pages.join(', ') : '?'}</span>
                        {applied ? <span style={{ color: '#1E8449', fontWeight: 700 }}> · appliqué</span> : null}
                        {!applied && duplicate ? (
                          <span style={{ marginLeft: 6, background: '#FEF5E7', color: '#B9770E', borderRadius: 10, padding: '1px 8px', fontSize: 11, fontWeight: 700 }}>
                            Déjà sur le site : {duplicate.existing}
                          </span>
                        ) : null}
                        {result?.status === 'SKIPPED' ? <span style={{ color: '#C0392B' }}> · non appliqué : {result.reason}</span> : null}
                        {it.quote ? <span style={{ display: 'block', color: '#6C757D', fontStyle: 'italic', fontSize: 12 }}>« {it.quote} »</span> : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            );
          })}
          {canPrepare ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
              <button type="button" disabled={busy || !selected.size} onClick={apply} style={button('#C0392B')}>
                {busy ? 'Application…' : `Appliquer ${selected.size} élément(s)`}
              </button>
              <span style={{ fontSize: 11, color: '#6C757D' }}>
                Les éléments déjà présents sur le site sont décochés. Une zone ou une mesure dont le scénario existe déjà s’y rattache. Tout reste « à valider ».
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
