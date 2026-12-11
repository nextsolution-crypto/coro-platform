'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { apiDelete, apiGet, apiPatch, apiPost, apiPut, getUser } from '../../../../store/auth';
import { confirmText } from '../../../../store/confirm-dialog';
import RueEntityEditor, { button, inputStyle } from './RueEntityEditor';
import RueImportCard from './RueImportCard';
import {
  ASSESSMENT, ASSET_FIELDS, ASSET_TYPES, AUTHORITY_FIELDS, AUTHORITY_TYPES, CONTACT_FIELDS, CONTAINER_FIELDS,
  DISPERSION_FIELDS, FieldDef, label, MEASURE_FIELDS, PROFILE_FIELDS, PROTECTIVE, SCENARIO_FIELDS, SUBSTANCE_FIELDS, ZONE_FIELDS,
} from './rue-fields';

// Données RUE du site (Sentinelle Population, déc. 2026) : le client les
// saisit lui-même, sans dépendre d'une firme qui utilise CORO. Elles sont
// rattachées au bâtiment : un conseiller CORO voit les mêmes données.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- données RUE variées renvoyées par l’API
type Row = Record<string, any>;
type Site = { building: Row; profile: Row | null; readiness: Row | null };

const card: React.CSSProperties = { background: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 16, marginBottom: 14 };
const h2: React.CSSProperties = { fontSize: 16, fontWeight: 800, color: '#2C3E50', margin: 0 };
const muted: React.CSSProperties = { fontSize: 12, color: '#6C757D' };

function Badges({ row }: { row: Row }) {
  const pill = (bg: string, color: string, text: string) => (
    <span style={{ background: bg, color, borderRadius: 10, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}>{text}</span>
  );
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
      {row.validatedAt ? pill('#E8F6EF', '#1E8449', `Validé ${new Date(row.validatedAt).toLocaleDateString('fr-CA')}`) : pill('#FEF5E7', '#B9770E', 'À valider')}
      {row.source === 'IMPORT' ? pill('#EBF5FB', '#2471A3', 'Importé') : null}
      {row.source === 'PUE_CONFIGURATOR' ? pill('#F4ECF7', '#7D3C98', 'Plan CORO') : null}
      {row.sourceReference ? <span style={{ fontSize: 11, color: '#ADB5BD' }}>{row.sourceReference}</span> : null}
    </span>
  );
}

/**
 * Configurateur RUE. Affiché seul sur /population/rue ou intégré à l'onglet
 * « Préparer » de la page Sentinelle Population (embedded : sans lien de
 * retour ni grand titre ; onChanged rafraîchit la mise en service).
 */
export default function RueConfigurator({
  buildingId,
  embedded = false,
  onChanged,
}: {
  buildingId: string;
  embedded?: boolean;
  onChanged?: () => void;
}) {
  const router = useRouter();
  // Rappel du parent gardé dans une référence : il ne relance pas le chargement.
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);
  const base = `/client-portal/buildings/${buildingId}/population/rue`;
  const canPrepare = getUser()?.populationPermissions?.includes('POPULATION_PREPARE') ?? false;

  const [site, setSite] = useState<Site | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Formulaire ouvert : « clé » unique (ex. « edit:zone:<id> », « add:zone:<scenarioId> »).
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Row[]>([]);

  const load = useCallback(async () => {
    try {
      setSite(await apiGet(base));
      setError(null);
      onChangedRef.current?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chargement impossible');
    }
  }, [base]);

  useEffect(() => {
    if (!getUser()) { router.replace('/login'); return; }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, router]);

  useEffect(() => {
    if (query.trim().length < 2) return;
    const timer = setTimeout(async () => {
      try { setResults(await apiGet(`${base}/regulated-substances?q=${encodeURIComponent(query.trim())}`)); } catch { setResults([]); }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, base]);

  const done = async () => { setOpen(null); await load(); };
  const save = (path: string, method: 'post' | 'patch' | 'put') => async (values: Record<string, unknown>) => {
    if (method === 'post') await apiPost(`${base}/${path}`, values);
    else if (method === 'put') await apiPut(`${base}/${path}`, values);
    else await apiPatch(`${base}/${path}`, values);
    await done();
  };
  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Action impossible'); }
  };
  const validate = (kind: string, id: string) => act(() => apiPost(`${base}/${kind}/${id}/validate`, {}));
  const remove = async (kind: string, id: string, name: string) => {
    if (!(await confirmText(`Retirer « ${name} » ? L’élément est désactivé (gardé pour la preuve).`))) return;
    await act(() => apiDelete(`${base}/${kind}/${id}`));
  };

  /** Boutons Modifier / Valider / Retirer d'un élément. */
  const tools = (kind: string, row: Row, name: string) => canPrepare ? (
    <span style={{ display: 'inline-flex', gap: 6 }}>
      <button type="button" style={button('#FFFFFF', '#2C3E50')} onClick={() => setOpen(`edit:${kind}:${row.id}`)}>Modifier</button>
      {!row.validatedAt ? <button type="button" style={button('#1E8449')} onClick={() => validate(kind, row.id)}>Valider</button> : null}
      <button type="button" style={button('#FFFFFF', '#C0392B')} onClick={() => remove(kind, row.id, name)}>Retirer</button>
    </span>
  ) : null;

  const editor = (key: string, fields: FieldDef[], path: string, method: 'post' | 'patch' | 'put', submitLabel: string, original?: Row) =>
    open === key ? (
      <RueEntityEditor fields={fields} original={original} submitLabel={submitLabel} onSubmit={save(path, method)} onCancel={() => setOpen(null)} />
    ) : null;

  const addButton = (key: string, text: string) =>
    canPrepare && open !== key ? <button type="button" style={button('#FFFFFF', '#C0392B')} onClick={() => setOpen(key)}>+ {text}</button> : null;

  const contacts = (kind: 'assets' | 'authorities', parent: Row) => (
    <div style={{ marginTop: 6, paddingLeft: 12, borderLeft: '2px solid #E9ECEF' }}>
      {(parent.contacts ?? []).map((c: Row) => (
        <div key={c.id} style={{ ...muted, display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
          <span>{[c.firstName, c.lastName].filter(Boolean).join(' ') || 'Contact'}{c.title ? ` · ${c.title}` : ''} · {[c.phone, c.email].filter(Boolean).join(' · ')}{c.is24x7 ? ' · 24/7' : ''}</span>
          {canPrepare ? <button type="button" style={{ ...button('#FFFFFF', '#C0392B'), padding: '2px 8px' }} onClick={() => act(() => apiDelete(`${base}/${kind}/contacts/${c.id}`))}>×</button> : null}
        </div>
      ))}
      {addButton(`contact:${parent.id}`, 'Contact')}
      {editor(`contact:${parent.id}`, CONTACT_FIELDS, `${kind}/${parent.id}/contacts`, 'post', 'Ajouter le contact')}
    </div>
  );

  if (!site) {
    return <main style={{ padding: 24, color: '#6C757D' }}>{error ?? 'Chargement des données RUE…'}</main>;
  }

  const { building, profile, readiness } = site;
  const substances: Row[] = profile?.substances ?? [];
  const scenarioFields = SCENARIO_FIELDS.map((f) => f.key === 'facilitySubstanceId'
    ? { ...f, options: substances.map((s) => [s.id, s.regulatedSubstance?.nameFR ?? 'Substance'] as [string, string]) }
    : f);

  return (
      <main style={embedded ? { color: '#2C3E50' } : { maxWidth: 1080, margin: '0 auto', padding: '20px 16px 60px', color: '#2C3E50' }}>
        {embedded ? (
          <h2 id="population-rue-data" style={{ fontSize: 20, fontWeight: 800, margin: '4px 0 2px', scrollMarginTop: 130 }}>Données du site</h2>
        ) : (
          <>
            <Link href={`/sentinelle/${buildingId}/population?vue=preparer`} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', color: '#6C757D', fontSize: 13, textDecoration: 'none' }}>
              <ArrowLeft size={16} /> Retour à Sentinelle Population
            </Link>
            <h1 style={{ fontSize: 22, fontWeight: 800, margin: '10px 0 2px' }}>Données RUE du site</h1>
          </>
        )}
        <div style={muted}>
          {building.name} · Règlement sur les urgences environnementales (DORS/2019-51). Ces données servent à paramétrer les alertes à la population.
        </div>
        {!canPrepare ? <div style={{ ...card, marginTop: 12, background: '#FEF5E7', borderColor: '#F5CBA7', fontSize: 13 }}>Consultation seulement : la permission « Préparer » de Sentinelle Population est requise pour modifier.</div> : null}
        {error ? <div role="alert" style={{ ...card, marginTop: 12, background: '#FDEDEC', borderColor: '#F5B7B1', color: '#C0392B', fontSize: 13 }}>{error}</div> : null}

        {readiness ? (
          <section style={{ ...card, marginTop: 14 }}>
            <h2 style={h2}>Prêt pour l’alerte ?</h2>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', margin: '8px 0', fontSize: 13 }}>
              <span><strong>{readiness.zonesApprovedForAlerting}</strong> zone(s) approuvée(s) pour l’alerte</span>
              <span><strong>{readiness.sensitiveAssets}</strong> établissement(s) sensible(s)</span>
              <span><strong>{readiness.authorities}</strong> autorité(s)</span>
            </div>
            {readiness.missing.length ? (
              <div style={{ fontSize: 13 }}><strong style={{ color: '#C0392B' }}>À compléter</strong>
                <ul style={{ margin: '4px 0 8px 18px' }}>{readiness.missing.map((m: string) => <li key={m}>{m}</li>)}</ul></div>
            ) : <div style={{ fontSize: 13, color: '#1E8449', fontWeight: 700 }}>Rien ne manque.</div>}
            {readiness.toValidate.length ? (
              <div style={{ fontSize: 13 }}><strong style={{ color: '#B9770E' }}>À valider</strong>
                <ul style={{ margin: '4px 0 0 18px' }}>{readiness.toValidate.map((m: string) => <li key={m}>{m}</li>)}</ul></div>
            ) : null}
            <div style={{ ...muted, marginTop: 8 }}>L’approbation d’une zone pour l’alerte se fait ensuite à l’étape « Approbation de la zone » (double contrôle : une autre personne).</div>
          </section>
        ) : null}

        <RueImportCard base={base} canPrepare={canPrepare} onApplied={load} />

        {/* 1. Profil */}
        <section style={{ ...card, marginTop: readiness ? 0 : 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <h2 style={h2}>1. Assujettissement</h2>
            {canPrepare && open !== 'profile' ? <button type="button" style={button(profile ? '#FFFFFF' : '#C0392B', profile ? '#2C3E50' : '#FFFFFF')} onClick={() => setOpen('profile')}>{profile ? 'Modifier' : 'Commencer'}</button> : null}
          </div>
          {profile ? (
            <div style={{ fontSize: 13, marginTop: 6 }}>
              <strong>{label(ASSESSMENT, profile.assessmentStatus)}</strong>
              {profile.assessmentReference ? <span style={muted}> · Réf. {profile.assessmentReference}</span> : null}
              {profile.assessmentNotes ? <div style={muted}>{profile.assessmentNotes}</div> : null}
            </div>
          ) : <div style={{ ...muted, marginTop: 6 }}>Aucune donnée RUE pour ce bâtiment. Commencez par indiquer son statut.</div>}
          {editor('profile', PROFILE_FIELDS, 'profile', 'put', 'Enregistrer', profile ?? undefined)}
        </section>

        {profile ? (
          <>
            {/* 2. Substances */}
            <section style={card}>
              <h2 style={h2}>2. Substances de l’annexe 1 et réservoirs</h2>
              {canPrepare ? (
                <div style={{ marginTop: 8 }}>
                  <input style={inputStyle} placeholder="Chercher dans la liste officielle (nom ou numéro CAS)…" value={query} onChange={(e) => { setQuery(e.target.value); if (e.target.value.trim().length < 2) setResults([]); }} />
                  {results.length ? (
                    <div style={{ border: '1px solid #E9ECEF', borderRadius: 4, marginTop: 4, maxHeight: 240, overflowY: 'auto' }}>
                      {results.map((r) => (
                        <button key={r.id} type="button" onClick={() => act(async () => { await apiPost(`${base}/substances`, { regulatedSubstanceId: r.id }); setQuery(''); setResults([]); })}
                          style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', border: 'none', borderBottom: '1px solid #F1F3F5', background: '#FFFFFF', cursor: 'pointer', fontSize: 13 }}>
                          <strong>{r.nameFR}</strong> <span style={muted}>· CAS {r.casNumber} · partie {r.schedulePart} · seuil {Number(r.minimumQuantityTonnes)} t</span>
                        </button>
                      ))}
                    </div>
                  ) : query.trim().length >= 2 ? <div style={{ ...muted, marginTop: 4 }}>Aucune substance trouvée. La liste officielle doit être chargée par CORO.</div> : null}
                </div>
              ) : null}
              {substances.map((s) => {
                const ref = s.regulatedSubstance ?? {};
                const over = s.maximumQuantityTonnes !== null && Number(s.maximumQuantityTonnes) >= Number(ref.minimumQuantityTonnes);
                return (
                  <div key={s.id} style={{ borderTop: '1px solid #F1F3F5', paddingTop: 10, marginTop: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <div>
                        <strong>{ref.nameFR}</strong> <span style={muted}>CAS {ref.casNumber} · partie {ref.schedulePart} · seuil {Number(ref.minimumQuantityTonnes)} t</span>
                        <div style={{ fontSize: 13 }}>
                          Quantité maximale : {s.maximumQuantityTonnes !== null ? `${Number(s.maximumQuantityTonnes)} t` : 'non indiquée'}
                          {s.maximumQuantityTonnes !== null ? <strong style={{ color: over ? '#C0392B' : '#1E8449' }}> · {over ? 'seuil atteint' : 'sous le seuil'}</strong> : null}
                        </div>
                        <Badges row={s} />
                      </div>
                      {tools('substances', s, ref.nameFR)}
                    </div>
                    {editor(`edit:substances:${s.id}`, SUBSTANCE_FIELDS, `substances/${s.id}`, 'patch', 'Enregistrer', s)}
                    <div style={{ paddingLeft: 12, borderLeft: '2px solid #E9ECEF', marginTop: 6 }}>
                      {(s.containerSystems ?? []).map((c: Row) => (
                        <div key={c.id} style={{ marginBottom: 6 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
                            <span>{c.code ? `${c.code} · ` : ''}{c.name} · capacité {Number(c.maximumCapacityTonnes)} t{c.locationDescription ? ` · ${c.locationDescription}` : ''} <Badges row={c} /></span>
                            {tools('containers', c, c.name)}
                          </div>
                          {editor(`edit:containers:${c.id}`, CONTAINER_FIELDS, `containers/${c.id}`, 'patch', 'Enregistrer', c)}
                        </div>
                      ))}
                      {addButton(`add:container:${s.id}`, 'Réservoir')}
                      {editor(`add:container:${s.id}`, CONTAINER_FIELDS, `substances/${s.id}/containers`, 'post', 'Ajouter le réservoir')}
                    </div>
                  </div>
                );
              })}
            </section>

            {/* 3. Scénarios */}
            <section style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <h2 style={h2}>3. Scénarios et analyse de dispersion</h2>
                {addButton('add:scenario', 'Scénario')}
              </div>
              {editor('add:scenario', scenarioFields, 'scenarios', 'post', 'Créer le scénario')}
              {(profile.emergencyScenarios ?? []).map((sc: Row) => (
                <div key={sc.id} style={{ borderTop: '1px solid #F1F3F5', paddingTop: 10, marginTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div>
                      <strong>{sc.nameFR}</strong> <span style={muted}>{substances.find((s) => s.id === sc.facilitySubstanceId)?.regulatedSubstance?.nameFR ? `${substances.find((s) => s.id === sc.facilitySubstanceId)?.regulatedSubstance?.nameFR} · ` : ''}{sc.type === 'WORST_CASE' ? 'Pire scénario' : sc.type === 'ALTERNATIVE' ? 'Scénario alternatif' : ''}{sc.defaultProtectiveAction ? ` · ${label(PROTECTIVE, sc.defaultProtectiveAction)}` : ''}</span>
                      <div style={{ fontSize: 13 }}>
                        Dispersion : {sc.impactDistanceKm !== null ? `${sc.impactDistanceKm} km` : 'distance non indiquée'}
                        {sc.toxicEndpointName ? ` · ${sc.toxicEndpointName}${sc.toxicEndpointConcentrationPpm !== null ? ` (${sc.toxicEndpointConcentrationPpm} ppm)` : ''}` : ''}
                        {sc.dispersionModelName ? ` · ${sc.dispersionModelName}` : ''}
                        {sc.dispersionReviewedAt ? <span style={{ color: '#1E8449' }}> · étude revue</span> : null}
                      </div>
                      <Badges row={sc} />
                    </div>
                    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                      {canPrepare && open !== `dispersion:${sc.id}` ? <button type="button" style={button('#FFFFFF', '#2471A3')} onClick={() => setOpen(`dispersion:${sc.id}`)}>Analyse de dispersion</button> : null}
                      {tools('scenarios', sc, sc.nameFR)}
                    </span>
                  </div>
                  {editor(`edit:scenarios:${sc.id}`, scenarioFields, `scenarios/${sc.id}`, 'patch', 'Enregistrer', sc)}
                  {open === `dispersion:${sc.id}` ? (
                    <div style={{ ...muted, marginTop: 6 }}>
                      Le choix du document source et la revue de l’étude se font ensuite dans la synthèse du scénario{embedded ? ', plus bas dans cet onglet' : <>, sur la page <Link href={`/sentinelle/${buildingId}/population?vue=preparer`}>Sentinelle Population</Link></>}. Une modification ici annule la revue.
                    </div>
                  ) : null}
                  {editor(`dispersion:${sc.id}`, DISPERSION_FIELDS, `scenarios/${sc.id}`, 'patch', 'Enregistrer l’analyse', sc)}

                  <div style={{ paddingLeft: 12, borderLeft: '2px solid #F5B7B1', marginTop: 8 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: '#6C757D', marginBottom: 4 }}>ZONES (cercles autour du bâtiment)</div>
                    {(sc.impactZones ?? []).map((z: Row) => (
                      <div key={z.id} style={{ marginBottom: 6 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
                          <span>
                            <strong>{z.nameFR}</strong> <span style={{ color: '#6C757D' }}>({z.code})</span> · {z.geometry ? 'tracé' : `rayon ${z.maxDistanceKm} km`}
                            {z.purpose === 'MODELED_IMPACT' ? <span style={{ color: '#6C757D' }}> · impact modélisé (référence, ne sert pas à alerter)</span> : null}
                            {z.protectiveAction ? ` · ${label(PROTECTIVE, z.protectiveAction)}` : ''}{' '}
                            {z.approvedForAlerting ? <span style={{ color: '#1E8449', fontWeight: 700 }}>· approuvée pour l’alerte</span> : <span style={{ color: '#ADB5BD' }}>· non approuvée pour l’alerte</span>}{' '}
                            <Badges row={z} />
                          </span>
                          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                            {canPrepare && z.purpose === 'MODELED_IMPACT' && z.maxDistanceKm != null ? (
                              <button type="button" style={button('#2471A3')} onClick={() => act(() => apiPost(`${base}/zones/${z.id}/alert-zone`, {}))}>
                                Créer la zone d’alerte
                              </button>
                            ) : null}
                            {tools('zones', z, `${z.code} ${z.nameFR}`)}
                          </span>
                        </div>
                        {editor(`edit:zones:${z.id}`, ZONE_FIELDS, `zones/${z.id}`, 'patch', 'Enregistrer', z)}
                      </div>
                    ))}
                    {canPrepare && open !== `add:zone:${sc.id}` ? (
                      <button type="button" style={button('#FFFFFF', '#C0392B')} onClick={() => setOpen(`add:zone:${sc.id}`)}>
                        + Zone{sc.impactDistanceKm ? ` (distance modélisée : ${sc.impactDistanceKm} km)` : ''}
                      </button>
                    ) : null}
                    {editor(`add:zone:${sc.id}`, ZONE_FIELDS, `scenarios/${sc.id}/zones`, 'post', 'Ajouter la zone',
                      undefined)}
                  </div>

                  <div style={{ paddingLeft: 12, borderLeft: '2px solid #E9ECEF', marginTop: 8 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: '#6C757D', marginBottom: 4 }}>MESURES D’URGENCE</div>
                    {(sc.emergencyMeasures ?? []).map((m: Row) => (
                      <div key={m.id} style={{ marginBottom: 6 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
                          <span>{({ PREVENTION: 'Prévention', PREPAREDNESS: 'Préparation', RESPONSE: 'Intervention', RECOVERY: 'Rétablissement' } as Record<string, string>)[m.phase]} · {m.titleFR}{m.responsiblePosition ? ` · ${m.responsiblePosition}` : ''} <Badges row={m} /></span>
                          {tools('measures', m, m.titleFR)}
                        </div>
                        {editor(`edit:measures:${m.id}`, MEASURE_FIELDS, `measures/${m.id}`, 'patch', 'Enregistrer', m)}
                      </div>
                    ))}
                    {addButton(`add:measure:${sc.id}`, 'Mesure')}
                    {editor(`add:measure:${sc.id}`, MEASURE_FIELDS, `scenarios/${sc.id}/measures`, 'post', 'Ajouter la mesure')}
                  </div>
                </div>
              ))}
            </section>

            {/* 4. Milieu environnant */}
            <section style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <h2 style={h2}>4. Milieu environnant</h2>
                {addButton('add:asset', 'Établissement ou lieu')}
              </div>
              <div style={muted}>Écoles, hôpitaux, garderies, résidences pour aînés, prises d’eau… Avec les coordonnées GPS, ils sont repérés dans les zones.</div>
              {editor('add:asset', ASSET_FIELDS, 'assets', 'post', 'Ajouter')}
              {(profile.surroundingAssets ?? []).map((a: Row) => (
                <div key={a.id} style={{ borderTop: '1px solid #F1F3F5', paddingTop: 8, marginTop: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
                    <span>
                      <strong>{a.name}</strong> · {label(ASSET_TYPES, a.type)}{a.description ? ` · ${a.description}` : ''}{a.city ? ` · ${a.city}` : ''}
                      {a.isSensitive ? <span style={{ color: '#C0392B', fontWeight: 700 }}> · sensible</span> : null}
                      {a.latitude === null ? (
                        <span style={{ color: '#B9770E' }}> · sans GPS : ajoutez l’adresse, les coordonnées ou « 1,5 km à l’ouest » dans la description pour le voir sur la carte</span>
                      ) : a.positionApproximate ? (
                        <span style={{ color: '#B9770E' }}> · position approximative (distance et direction)</span>
                      ) : null}{' '}
                      <Badges row={a} />
                    </span>
                    {tools('assets', a, a.name)}
                  </div>
                  {editor(`edit:assets:${a.id}`, ASSET_FIELDS, `assets/${a.id}`, 'patch', 'Enregistrer', a)}
                  {contacts('assets', a)}
                </div>
              ))}
            </section>

            {/* 5. Autorités */}
            <section style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <h2 style={h2}>5. Autorités locales</h2>
                {addButton('add:authority', 'Autorité')}
              </div>
              {editor('add:authority', AUTHORITY_FIELDS, 'authorities', 'post', 'Ajouter')}
              {(profile.localAuthorities ?? []).map((a: Row) => (
                <div key={a.id} style={{ borderTop: '1px solid #F1F3F5', paddingTop: 8, marginTop: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
                    <span>
                      <strong>{a.name}</strong> · {label(AUTHORITY_TYPES, a.type)}{a.publicPhone ? ` · ${a.publicPhone}` : ''}
                      {a.planMadeAvailable ? ' · PUE transmis' : ''}{' '}<Badges row={a} />
                    </span>
                    {tools('authorities', a, a.name)}
                  </div>
                  {editor(`edit:authorities:${a.id}`, AUTHORITY_FIELDS, `authorities/${a.id}`, 'patch', 'Enregistrer', a)}
                  {contacts('authorities', a)}
                </div>
              ))}
            </section>
          </>
        ) : null}
      </main>
  );
}
