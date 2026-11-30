'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Handshake } from 'lucide-react';
import { apiGet, apiPost, apiPut, getUser } from '../store/auth';
import PortalLayout from '../components/PortalLayout';
import { toast } from '../store/toast';

// Le client choisit qui produit ses documents de conformité : il confie un
// mandat à une organisation partenaire, qui publie ses plans approuvés dans
// les documents de ses bâtiments, sans changer de portail.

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
  ACCEPTED: 'Mandat accepté par le partenaire',
  BUILDING_LINKED: 'Bâtiment pris en charge',
  PUBLISHED: 'Plan publié dans vos documents',
  REVOKED: 'Mandat révoqué',
  ENDED: 'Mandat terminé par le partenaire',
};
const card: React.CSSProperties = { background: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 20 };
const button = (bg = '#C0392B', color = '#FFFFFF'): React.CSSProperties => ({
  background: bg, color, border: bg === '#FFFFFF' ? '1px solid #CED4DA' : 'none', borderRadius: 4, padding: '7px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
});
const input: React.CSSProperties = { border: '1px solid #CED4DA', borderRadius: 4, padding: '7px 10px', fontSize: 14, color: '#2C3E50' };
const date = (value?: string | null) => (value ? new Date(value).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const typesLabel = (types: string[]) => (types.length ? types.join(', ') : 'Tous les plans');
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Opération impossible. Réessayez.');

export default function PartnerMandatesPage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [mandates, setMandates] = useState<any[]>([]);
  const [buildings, setBuildings] = useState<any[]>([]);
  const [loadError, setLoadError] = useState('');
  const [creating, setCreating] = useState(false);
  const [buildingIds, setBuildingIds] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [code, setCode] = useState<{ code: string; expiresAt?: string } | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const corporate = user?.role === 'CLIENT_CORPORATE';

  const load = useCallback(async () => {
    try {
      setMandates((await apiGet('/client-portal/partner-mandates')) || []);
      setLoadError('');
    } catch {
      setLoadError('Impossible de charger les mandats. Réessayez après avoir vérifié votre connexion.');
    }
  }, []);
  useEffect(() => {
    const current = getUser();
    if (!current) { router.replace('/login'); return; }
    setUser(current);
    void load();
    apiGet('/client-portal/buildings').then((r: any) => setBuildings(Array.isArray(r) ? r : r?.buildings ?? [])).catch(() => undefined);
  }, [router, load]);

  const run = async (fn: () => Promise<void>) => {
    try { await fn(); await load(); } catch (e) { toast(errorText(e), 'error'); }
  };

  return (
    <PortalLayout>
      <div style={{ width: '100%' }}>
        <p className="coro-eyebrow" style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#6C757D' }}>Documents et partenaires</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
          <Handshake size={26} color="#C0392B" aria-hidden="true" />
          <h1 className="coro-title" style={{ margin: 0, fontSize: 'clamp(24px, 5vw, 30px)', fontWeight: 800, color: '#2C3E50', lineHeight: 1.2 }}>Mandats partenaires</h1>
        </div>
        <p style={{ margin: '6px 0 18px', fontSize: 14, color: '#6C757D', maxWidth: 760 }}>
          Vous choisissez qui produit vos documents de conformité. L’organisation que vous mandatez publie ses plans approuvés directement dans les documents de vos bâtiments : la version précédente est remplacée et CORO AI s’en sert aussitôt. Vous pouvez révoquer un mandat à tout moment ; les plans déjà publiés restent à vous.
        </p>
        {loadError && <p role="alert" style={{ color: '#C0392B' }}>{loadError}</p>}

        {code && (
          <div style={{ ...card, borderColor: '#F5B7B1', background: '#FDF2F0', marginBottom: 16 }}>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#2C3E50' }}>Code d’invitation à transmettre à votre partenaire</p>
            <p style={{ margin: '8px 0', fontSize: 22, fontWeight: 800, letterSpacing: 2, color: '#C0392B', fontFamily: 'monospace' }}>{code.code}</p>
            <p style={{ margin: '0 0 10px', fontSize: 13, color: '#6C757D' }}>Affiché une seule fois. Valable jusqu’au {date(code.expiresAt)}. Votre partenaire le saisit dans son application CORO, section Mandats partenaires.</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={button()} onClick={() => { void navigator.clipboard?.writeText(code.code); toast('Code copié'); }}>Copier le code</button>
              <button type="button" style={button('#FFFFFF', '#2C3E50')} onClick={() => setCode(null)}>J’ai transmis le code</button>
            </div>
          </div>
        )}

        {corporate && !creating && <div style={{ marginBottom: 12 }}><button type="button" style={button()} onClick={() => setCreating(true)}>Mandater un partenaire</button></div>}
        {creating && (
          <div style={{ ...card, marginBottom: 12 }}>
            <p style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 700, color: '#2C3E50' }}>Nouveau mandat</p>
            <fieldset style={{ border: 'none', padding: 0, margin: '0 0 10px' }}>
              <legend style={{ fontSize: 13, color: '#2C3E50', marginBottom: 4 }}>Bâtiments couverts</legend>
              {buildings.map((b) => (
                <label key={b.id} style={{ display: 'flex', gap: 6, fontSize: 14, color: '#2C3E50' }}>
                  <input type="checkbox" checked={buildingIds.includes(b.id)} onChange={(e) => setBuildingIds((prev) => (e.target.checked ? [...prev, b.id] : prev.filter((x) => x !== b.id)))} />
                  {b.name}
                </label>
              ))}
            </fieldset>
            <fieldset style={{ border: 'none', padding: 0, margin: '0 0 10px' }}>
              <legend style={{ fontSize: 13, color: '#2C3E50', marginBottom: 4 }}>Plans confiés (aucun coché : tous)</legend>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                {TYPES.map((t) => (
                  <label key={t} style={{ display: 'flex', gap: 4, fontSize: 14, color: '#2C3E50' }}>
                    <input type="checkbox" checked={types.includes(t)} onChange={(e) => setTypes((prev) => (e.target.checked ? [...prev, t] : prev.filter((x) => x !== t)))} />{t}
                  </label>
                ))}
              </div>
            </fieldset>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, color: '#2C3E50', marginBottom: 12 }}>
              Note pour le partenaire (facultative)
              <input style={input} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" disabled={!buildingIds.length} style={button()} onClick={() => run(async () => {
                const r: any = await apiPost('/client-portal/partner-mandates', { buildingIds, documentTypes: types, note });
                setCode({ code: r.invitationCode, expiresAt: r.invitationExpiresAt });
                setCreating(false); setBuildingIds([]); setTypes([]); setNote('');
              })}>Créer le mandat</button>
              <button type="button" style={button('#FFFFFF', '#2C3E50')} onClick={() => setCreating(false)}>Annuler</button>
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gap: 12 }}>
          {mandates.length === 0 && !loadError && (
            <div style={{ ...card, color: '#6C757D', fontSize: 14 }}>
              Aucun mandat. Vos documents sont produits par votre conseiller CORO.
              {!corporate && ' Le responsable corporatif de votre organisation peut mandater un partenaire.'}
            </div>
          )}
          {mandates.map((m) => (
            <div key={m.id} style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#2C3E50' }}>{m.partnerName ?? 'Partenaire à confirmer'}</p>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6C757D' }}>{typesLabel(m.documentTypes)} · {m.buildings.map((b: any) => b.name).join(', ')} · créé le {date(m.createdAt)}</p>
                  {m.closingReason && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6C757D' }}>Fermé le {date(m.closedAt)} · {m.closingReason}</p>}
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: (STATUS[m.status] ?? STATUS.PENDING).color, background: (STATUS[m.status] ?? STATUS.PENDING).bg, borderRadius: 4, padding: '3px 8px' }}>{(STATUS[m.status] ?? STATUS.PENDING).label}</span>
                  {corporate && m.status === 'PENDING' && (
                    <button type="button" style={button('#FFFFFF', '#2C3E50')} onClick={() => run(async () => {
                      const r: any = await apiPost(`/client-portal/partner-mandates/${m.id}/invitation-code`, {});
                      setCode({ code: r.invitationCode, expiresAt: r.invitationExpiresAt });
                    })}>Nouveau code</button>
                  )}
                  {corporate && (m.status === 'PENDING' || m.status === 'ACTIVE') && closing !== m.id && (
                    <button type="button" style={button('#FFFFFF', '#C0392B')} onClick={() => { setClosing(m.id); setReason(''); }}>Révoquer</button>
                  )}
                </div>
              </div>
              {closing === m.id && (
                <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <input style={{ ...input, flex: 1, minWidth: 220 }} placeholder="Motif (8 caractères au moins)" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <button type="button" disabled={reason.trim().length < 8} style={button()} onClick={() => run(async () => { await apiPut(`/client-portal/partner-mandates/${m.id}/revoke`, { reason }); setClosing(null); toast('Mandat révoqué. Les plans déjà publiés restent dans vos documents.'); })}>Confirmer la révocation</button>
                  <button type="button" style={button('#FFFFFF', '#2C3E50')} onClick={() => setClosing(null)}>Annuler</button>
                </div>
              )}
              {m.events?.length > 0 && (
                <details style={{ marginTop: 10 }}>
                  <summary style={{ fontSize: 13, color: '#6C757D', cursor: 'pointer' }}>Journal ({m.events.length})</summary>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, color: '#2C3E50' }}>
                    {m.events.map((e: any, i: number) => (
                      <li key={i}>{date(e.createdAt)} — {ACTIONS[e.action] ?? e.action}{e.documentName ? ` : ${e.documentName.replace(/\.pdf$/i, '')}` : ''} · {e.actorName}{e.reason ? ` · motif : ${e.reason}` : ''}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          ))}
        </div>
      </div>
    </PortalLayout>
  );
}
