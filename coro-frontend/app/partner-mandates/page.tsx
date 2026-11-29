'use client';

import { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';
import { useAuthStore } from '@/stores/auth.store';
import { toast } from '@/lib/toast';

// Mandats documentaires entre organisations.
// « Accordés » : un client de votre organisation confie la production de ses
// documents à une organisation partenaire. « Reçus » : un client d'une autre
// organisation vous confie la production des siens.

const TYPES = ['PMU', 'PSI', 'PCA', 'PGC', 'PRA', 'PUE'];
const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  PENDING: { label: 'En attente du partenaire', color: '#B9770E', bg: '#FEF5E7' },
  ACTIVE: { label: 'Actif', color: '#1E8449', bg: '#EAFAF1' },
  REVOKED: { label: 'Révoqué', color: '#6C757D', bg: '#F1F3F5' },
  ENDED: { label: 'Terminé par le partenaire', color: '#6C757D', bg: '#F1F3F5' },
};
const ACTIONS: Record<string, string> = {
  CREATED: 'Mandat créé',
  CODE_REGENERATED: 'Nouveau code d’invitation',
  ACCEPTED: 'Mandat accepté',
  BUILDING_LINKED: 'Bâtiment associé',
  PUBLISHED: 'Plan publié',
  REVOKED: 'Mandat révoqué',
  ENDED: 'Mandat terminé',
};

const card: React.CSSProperties = { background: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 20 };
const button = (bg = '#C0392B', color = '#FFFFFF'): React.CSSProperties => ({
  background: bg, color, border: bg === '#FFFFFF' ? '1px solid #CED4DA' : 'none', borderRadius: 4, padding: '7px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
});
const input: React.CSSProperties = { border: '1px solid #CED4DA', borderRadius: 4, padding: '7px 10px', fontSize: 14, color: '#2C3E50' };
const date = (value?: string | null) => (value ? new Date(value).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const typesLabel = (types: string[]) => (types.length ? types.join(', ') : 'Tous les plans');
const message = (e: any) => e?.response?.data?.message || 'Opération impossible. Réessayez.';

function Status({ status }: { status: string }) {
  const s = STATUS[status] ?? STATUS.PENDING;
  return <span style={{ fontSize: 12, fontWeight: 700, color: s.color, background: s.bg, borderRadius: 4, padding: '3px 8px' }}>{s.label}</span>;
}

function Journal({ events }: { events: any[] }) {
  if (!events?.length) return null;
  return (
    <details style={{ marginTop: 10 }}>
      <summary style={{ fontSize: 13, color: '#6C757D', cursor: 'pointer' }}>Journal ({events.length})</summary>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, color: '#2C3E50' }}>
        {events.map((e, i) => (
          <li key={i}>
            {date(e.createdAt)} — {ACTIONS[e.action] ?? e.action}
            {e.documentName ? ` : ${e.documentName.replace(/\.pdf$/i, '')}` : ''} · {e.actorName}
            {e.reason ? ` · motif : ${e.reason}` : ''}
          </li>
        ))}
      </ul>
    </details>
  );
}

function CodeBox({ code, expiresAt, onClose }: { code: string; expiresAt?: string; onClose: () => void }) {
  return (
    <div style={{ ...card, borderColor: '#F5B7B1', background: '#FDF2F0', marginBottom: 16 }}>
      <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#2C3E50' }}>Code d’invitation à transmettre au partenaire</p>
      <p style={{ margin: '8px 0', fontSize: 22, fontWeight: 800, letterSpacing: 2, color: '#C0392B', fontFamily: 'monospace' }}>{code}</p>
      <p style={{ margin: '0 0 10px', fontSize: 13, color: '#6C757D' }}>
        Affiché une seule fois. Valable jusqu’au {date(expiresAt)}. Le partenaire le saisit dans Mandats partenaires → Mandats reçus.
      </p>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={button()} onClick={() => { void navigator.clipboard?.writeText(code); toast('Code copié'); }}>Copier le code</button>
        <button type="button" style={button('#FFFFFF', '#2C3E50')} onClick={onClose}>J’ai transmis le code</button>
      </div>
    </div>
  );
}

function CloseForm({ label, onSubmit, onCancel }: { label: string; onSubmit: (reason: string) => Promise<void>; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
      <input style={{ ...input, flex: 1, minWidth: 220 }} placeholder="Motif (8 caractères au moins)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <button type="button" disabled={busy || reason.trim().length < 8} style={button()} onClick={async () => { setBusy(true); try { await onSubmit(reason); } finally { setBusy(false); } }}>{label}</button>
      <button type="button" style={button('#FFFFFF', '#2C3E50')} onClick={onCancel}>Annuler</button>
    </div>
  );
}

export default function PartnerMandatesPage() {
  const { user } = useAuthStore();
  const admin = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';
  const [tab, setTab] = useState<'granted' | 'received'>('granted');
  const [granted, setGranted] = useState<any[]>([]);
  const [received, setReceived] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [ownBuildings, setOwnBuildings] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [code, setCode] = useState<{ code: string; expiresAt?: string } | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  // Nouveau mandat
  const [creating, setCreating] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientBuildings, setClientBuildings] = useState<any[]>([]);
  const [buildingIds, setBuildingIds] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [note, setNote] = useState('');
  // Mandat reçu
  const [invitation, setInvitation] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const [links, setLinks] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const [g, r] = await Promise.all([api.get('/partner-mandates/granted'), api.get('/partner-mandates/received')]);
      setGranted(g.data);
      setReceived(r.data);
      setError('');
    } catch (e) {
      setError(message(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    api.get('/clients').then((r) => setClients(Array.isArray(r.data) ? r.data : r.data?.clients ?? [])).catch(() => undefined);
    api.get('/buildings').then((r) => setOwnBuildings(Array.isArray(r.data) ? r.data : r.data?.buildings ?? [])).catch(() => undefined);
  }, []);
  useEffect(() => {
    setBuildingIds([]);
    if (!clientId) { setClientBuildings([]); return; }
    api.get('/buildings', { params: { clientId } }).then((r) => setClientBuildings(Array.isArray(r.data) ? r.data : r.data?.buildings ?? [])).catch(() => setClientBuildings([]));
  }, [clientId]);

  const run = async (fn: () => Promise<void>) => {
    try { await fn(); await load(); } catch (e) { toast(message(e), 'error'); }
  };

  return (
    <AppLayout>
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: 24 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: '#2C3E50' }}>Mandats partenaires</h1>
        <p style={{ margin: '6px 0 18px', fontSize: 14, color: '#6C757D', maxWidth: 760 }}>
          Un client garde son portail CORO et choisit qui produit ses documents de conformité. Les plans que l’organisation mandatée approuve se publient automatiquement dans les documents du bâtiment du client, remplacent la version précédente et alimentent CORO AI.
        </p>

        <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
          {(['granted', 'received'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} style={button(tab === t ? '#2C3E50' : '#FFFFFF', tab === t ? '#FFFFFF' : '#2C3E50')}>
              {t === 'granted' ? `Mandats accordés (${granted.length})` : `Mandats reçus (${received.length})`}
            </button>
          ))}
        </div>
        {error && <p role="alert" style={{ color: '#C0392B' }}>{error}</p>}
        {code && <CodeBox code={code.code} expiresAt={code.expiresAt} onClose={() => setCode(null)} />}

        {tab === 'granted' && (
          <div style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13, color: '#6C757D' }}>Vos clients confient la production de leurs documents à une autre organisation.</p>
            {admin && !creating && <div><button type="button" style={button()} onClick={() => setCreating(true)}>Nouveau mandat</button></div>}
            {creating && (
              <div style={card}>
                <p style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700, color: '#2C3E50' }}>Nouveau mandat</p>
                <label style={{ display: 'grid', gap: 4, fontSize: 13, color: '#2C3E50', marginBottom: 10 }}>
                  Client
                  <select style={input} value={clientId} onChange={(e) => setClientId(e.target.value)}>
                    <option value="">Choisir un client</option>
                    {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                {clientId && (
                  <fieldset style={{ border: 'none', padding: 0, margin: '0 0 10px' }}>
                    <legend style={{ fontSize: 13, color: '#2C3E50', marginBottom: 4 }}>Bâtiments couverts</legend>
                    {clientBuildings.length === 0 && <p style={{ fontSize: 13, color: '#6C757D', margin: 0 }}>Aucun bâtiment pour ce client.</p>}
                    {clientBuildings.map((b) => (
                      <label key={b.id} style={{ display: 'flex', gap: 6, fontSize: 14, color: '#2C3E50' }}>
                        <input type="checkbox" checked={buildingIds.includes(b.id)} onChange={(e) => setBuildingIds((prev) => (e.target.checked ? [...prev, b.id] : prev.filter((x) => x !== b.id)))} />
                        {b.name}
                      </label>
                    ))}
                  </fieldset>
                )}
                <fieldset style={{ border: 'none', padding: 0, margin: '0 0 10px' }}>
                  <legend style={{ fontSize: 13, color: '#2C3E50', marginBottom: 4 }}>Plans couverts (aucun coché : tous)</legend>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    {TYPES.map((t) => (
                      <label key={t} style={{ display: 'flex', gap: 4, fontSize: 14, color: '#2C3E50' }}>
                        <input type="checkbox" checked={types.includes(t)} onChange={(e) => setTypes((prev) => (e.target.checked ? [...prev, t] : prev.filter((x) => x !== t)))} />{t}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label style={{ display: 'grid', gap: 4, fontSize: 13, color: '#2C3E50', marginBottom: 12 }}>
                  Note (facultative, visible du partenaire)
                  <input style={input} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Ex. Mise à jour annuelle du PMU" />
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" disabled={!clientId || !buildingIds.length} style={button()} onClick={() => run(async () => {
                    const r = await api.post('/partner-mandates', { clientId, buildingIds, documentTypes: types, note });
                    setCode({ code: r.data.invitationCode, expiresAt: r.data.invitationExpiresAt });
                    setCreating(false); setClientId(''); setTypes([]); setNote('');
                  })}>Créer le mandat</button>
                  <button type="button" style={button('#FFFFFF', '#2C3E50')} onClick={() => setCreating(false)}>Annuler</button>
                </div>
              </div>
            )}
            {granted.length === 0 && !creating && <div style={{ ...card, color: '#6C757D', fontSize: 14 }}>Aucun mandat accordé.</div>}
            {granted.map((m) => (
              <div key={m.id} style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#2C3E50' }}>{m.clientName} → {m.partnerName ?? 'partenaire à confirmer'}</p>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6C757D' }}>
                      {typesLabel(m.documentTypes)} · {m.buildings.map((b: any) => b.name).join(', ')} · créé le {date(m.createdAt)} par {m.createdByName}
                    </p>
                    {m.note && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#2C3E50' }}>{m.note}</p>}
                    {m.status === 'ACTIVE' && m.buildings.some((b: any) => !b.linked) && (
                      <p style={{ margin: '4px 0 0', fontSize: 13, color: '#B9770E' }}>Le partenaire doit encore associer certains bâtiments.</p>
                    )}
                    {m.closingReason && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6C757D' }}>Fermé le {date(m.closedAt)} par {m.closedByName} · {m.closingReason}</p>}
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <Status status={m.status} />
                    {admin && m.status === 'PENDING' && (
                      <button type="button" style={button('#FFFFFF', '#2C3E50')} onClick={() => run(async () => {
                        const r = await api.post(`/partner-mandates/${m.id}/invitation-code`);
                        setCode({ code: r.data.invitationCode, expiresAt: r.data.invitationExpiresAt });
                      })}>Nouveau code</button>
                    )}
                    {admin && (m.status === 'PENDING' || m.status === 'ACTIVE') && closing !== m.id && (
                      <button type="button" style={button('#FFFFFF', '#C0392B')} onClick={() => setClosing(m.id)}>Révoquer</button>
                    )}
                  </div>
                </div>
                {closing === m.id && (
                  <CloseForm label="Confirmer la révocation" onCancel={() => setClosing(null)} onSubmit={(reason) => run(async () => { await api.put(`/partner-mandates/${m.id}/revoke`, { reason }); setClosing(null); toast('Mandat révoqué : plus aucune publication. Les plans déjà publiés restent au client.'); })} />
                )}
                <Journal events={m.events} />
              </div>
            ))}
          </div>
        )}

        {tab === 'received' && (
          <div style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13, color: '#6C757D' }}>Des clients d’autres organisations vous confient la production de leurs documents. Produisez et approuvez les plans comme d’habitude dans le bâtiment associé : ils se publient chez le client.</p>
            {admin && (
              <div style={card}>
                <p style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 700, color: '#2C3E50' }}>Accepter un mandat</p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input style={{ ...input, flex: 1, minWidth: 240, fontFamily: 'monospace', textTransform: 'uppercase' }} placeholder="CORO-XXXX-XXXX-XXXX" value={invitation} onChange={(e) => { setInvitation(e.target.value); setPreview(null); }} />
                  <button type="button" disabled={invitation.replace(/[^A-Za-z0-9]/g, '').length < 12} style={button('#FFFFFF', '#2C3E50')} onClick={() => run(async () => { setPreview((await api.post('/partner-mandates/preview', { code: invitation })).data); })}>Vérifier le code</button>
                </div>
                {preview && (
                  <div style={{ marginTop: 12, padding: 12, background: '#F8F9FA', borderRadius: 6 }}>
                    <p style={{ margin: 0, fontSize: 14, color: '#2C3E50' }}><strong>{preview.clientName}</strong> ({preview.ownerName}) vous confie : {typesLabel(preview.documentTypes)}</p>
                    <p style={{ margin: '4px 0 8px', fontSize: 13, color: '#6C757D' }}>{preview.buildings.map((b: any) => `${b.name} — ${b.address}`).join(' · ')}</p>
                    {preview.note && <p style={{ margin: '0 0 8px', fontSize: 13, color: '#2C3E50' }}>{preview.note}</p>}
                    <button type="button" style={button()} onClick={() => run(async () => { await api.post('/partner-mandates/accept', { code: invitation }); setInvitation(''); setPreview(null); toast('Mandat accepté. Associez maintenant chaque bâtiment.'); })}>Accepter le mandat</button>
                  </div>
                )}
              </div>
            )}
            {received.length === 0 && <div style={{ ...card, color: '#6C757D', fontSize: 14 }}>Aucun mandat reçu.</div>}
            {received.map((m) => (
              <div key={m.id} style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#2C3E50' }}>{m.clientName} <span style={{ fontWeight: 400, color: '#6C757D' }}>({m.ownerName})</span></p>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6C757D' }}>{typesLabel(m.documentTypes)} · accepté le {date(m.acceptedAt)}</p>
                    {m.note && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#2C3E50' }}>{m.note}</p>}
                    {m.closingReason && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6C757D' }}>Fermé le {date(m.closedAt)} par {m.closedByName} · {m.closingReason}</p>}
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                    <Status status={m.status} />
                    {admin && m.status === 'ACTIVE' && closing !== m.id && (
                      <button type="button" style={button('#FFFFFF', '#C0392B')} onClick={() => setClosing(m.id)}>Mettre fin</button>
                    )}
                  </div>
                </div>
                <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
                  {m.buildings.map((b: any) => (
                    <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 6, background: b.producerBuildingId ? '#EAFAF1' : '#FEF5E7' }}>
                      <span style={{ fontSize: 13, color: '#2C3E50' }}>
                        <strong>{b.name}</strong> — {b.address}
                        <br />
                        {b.producerBuildingId ? `Associé à votre bâtiment « ${b.producerBuildingName ?? ''} »` : 'À associer à un bâtiment de votre organisation'}
                      </span>
                      {admin && m.status === 'ACTIVE' && (
                        <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <select style={input} value={links[b.id] ?? ''} onChange={(e) => setLinks((prev) => ({ ...prev, [b.id]: e.target.value }))}>
                            <option value="">{b.producerBuildingId ? 'Changer de bâtiment' : 'Choisir un bâtiment'}</option>
                            {ownBuildings.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                          </select>
                          <button type="button" disabled={!links[b.id]} style={button('#FFFFFF', '#2C3E50')} onClick={() => run(async () => { await api.put(`/partner-mandates/${m.id}/buildings/${b.id}`, { producerBuildingId: links[b.id] }); toast('Bâtiment associé'); })}>Associer</button>
                          {!b.producerBuildingId && (
                            <button type="button" style={button()} onClick={() => run(async () => { await api.put(`/partner-mandates/${m.id}/buildings/${b.id}`, { create: true }); toast('Bâtiment créé dans votre organisation à partir de la fiche du client'); })}>Créer depuis la fiche du client</button>
                          )}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                {closing === m.id && (
                  <CloseForm label="Confirmer la fin du mandat" onCancel={() => setClosing(null)} onSubmit={(reason) => run(async () => { await api.put(`/partner-mandates/${m.id}/end`, { reason }); setClosing(null); toast('Mandat terminé'); })} />
                )}
                <Journal events={m.events} />
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
