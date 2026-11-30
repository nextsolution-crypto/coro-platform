'use client';
import { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';
import { useAuthStore } from '@/stores/auth.store';
import { toast } from '@/lib/toast';
import { confirmAction } from '@/lib/confirm-dialog';

// CORO Network : le responsable désigné par CORO amorce le parc (portefeuille),
// le découpe en régions, y range les bâtiments et délègue la supervision aux
// utilisateurs des clients (portail client → CORO Network).
type Setup = {
  authority: { status: 'DRAFT' | 'ACTIVE' | 'REVOKED'; isResponsible: boolean } | null;
  permissions: { hierarchy: boolean; assignments: boolean };
  portfolios: Array<{
    id: string;
    code: string;
    name: string;
    regions: Array<{ id: string; name: string; buildings: Array<{ id: string; name: string }> }>;
  }>;
  regions: Array<{ id: string; code: string; name: string }>;
  assignments: Array<{
    id: string;
    subjectType: 'INTERNAL_USER' | 'CLIENT_USER' | 'OPERATOR_USER';
    subjectName: string;
    scope: 'PORTFOLIO' | 'REGION' | 'BUILDING';
    targetName: string;
    permissions: string[];
    lockVersion: number;
  }>;
  candidates: {
    buildings: Array<{ id: string; name: string; clientName: string }>;
    clientUsers: Array<{ id: string; name: string; email: string; clientName: string }>;
  };
};

const card: React.CSSProperties = { background: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, padding: 20 };
const button = (bg = '#C0392B', color = '#FFFFFF'): React.CSSProperties => ({
  background: bg, color, border: bg === '#FFFFFF' ? '1px solid #CED4DA' : 'none', borderRadius: 4, padding: '7px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
});
const input: React.CSSProperties = { border: '1px solid #CED4DA', borderRadius: 4, padding: '7px 10px', fontSize: 14, color: '#2C3E50' };
const muted: React.CSSProperties = { fontSize: 13, color: '#6C757D' };
const SCOPE: Record<string, string> = { PORTFOLIO: 'Portefeuille', REGION: 'Région', BUILDING: 'Bâtiment' };
const PERMISSIONS: Record<string, string> = {
  NETWORK_SUPERVISION_READ: 'Supervision',
  NETWORK_HIERARCHY_MANAGE: 'Organisation du parc',
  NETWORK_ASSIGNMENT_MANAGE: 'Délégations',
};
const message = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(' · ') : m || 'Opération impossible. Réessayez.';
};
const toCode = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'PARC';

export default function NetworkSetupPage() {
  const { user } = useAuthStore();
  const organizationId = user?.organizationId;
  const base = organizationId ? `/admin/v1/customer-network/${organizationId}` : '';
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [portfolioName, setPortfolioName] = useState('');
  const [regionName, setRegionName] = useState('');
  const [regionPortfolioId, setRegionPortfolioId] = useState('');
  const [building, setBuilding] = useState({ portfolioId: '', regionId: '', buildingId: '' });
  const [delegation, setDelegation] = useState({
    clientUserId: '',
    scope: 'PORTFOLIO' as 'PORTFOLIO' | 'REGION' | 'BUILDING',
    targetId: '',
    manage: false,
  });

  const load = useCallback(async () => {
    if (!base) return;
    try {
      const { data } = await api.get(`${base}/setup`);
      setSetup(data as Setup);
      setError('');
    } catch (e) {
      setError(message(e));
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(path: string, body: Record<string, unknown>, success: string) {
    setBusy(true);
    try {
      await api.post(`${base}/${path}`, body);
      toast(success);
      await load();
      return true;
    } catch (e) {
      toast(message(e), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const authority = setup?.authority;
  const portfolios = setup?.portfolios ?? [];
  const regionsOf = (portfolioId: string) => portfolios.find((p) => p.id === portfolioId)?.regions ?? [];
  const placed = new Set(portfolios.flatMap((p) => p.regions.flatMap((r) => r.buildings.map((b) => b.id))));
  const targets =
    delegation.scope === 'PORTFOLIO'
      ? portfolios.map((p) => ({ id: p.id, name: p.name }))
      : delegation.scope === 'REGION'
        ? (setup?.regions ?? []).map((r) => ({ id: r.id, name: r.name }))
        : (setup?.candidates.buildings ?? [])
            .filter((b) => placed.has(b.id))
            .map((b) => ({ id: b.id, name: `${b.name} (${b.clientName})` }));

  return (
    <AppLayout>
      <div style={{ maxWidth: 1100, margin: '0 auto', padding: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: '#2C3E50', margin: 0 }}>CORO Network</h1>
        <p style={{ ...muted, marginTop: 6 }}>
          Organisez le parc de bâtiments de vos clients et déléguez sa supervision. Les personnes déléguées voient le
          parc dans le portail client, menu « CORO Network ».
        </p>

        {error && <div style={{ ...card, marginTop: 16, color: '#C0392B' }}>{error}</div>}

        {setup && (!authority || authority.status !== 'ACTIVE') && (
          <div style={{ ...card, marginTop: 16 }}>
            <strong>CORO Network n’est pas encore activé pour votre organisation.</strong>
            <p style={muted}>
              L’activation est faite par CORO, qui désigne un responsable dans votre organisation. Écrivez-nous au
              Centre d’aide pour l’activer.
            </p>
          </div>
        )}

        {authority?.status === 'ACTIVE' && portfolios.length === 0 && (
          <div style={{ ...card, marginTop: 16 }}>
            <h2 style={{ fontSize: 17, margin: 0 }}>1. Créer le parc</h2>
            {authority.isResponsible ? (
              <>
                <p style={muted}>Donnez un nom à votre parc (par exemple « Parc Québec »). Vous en serez le gestionnaire.</p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input style={{ ...input, minWidth: 260 }} value={portfolioName} placeholder="Nom du parc" onChange={(e) => setPortfolioName(e.target.value)} />
                  <button
                    style={button()}
                    disabled={busy || portfolioName.trim().length < 2}
                    onClick={() =>
                      post(
                        'authority/bootstrap-portfolio',
                        {
                          code: toCode(portfolioName),
                          name: portfolioName.trim(),
                          permissions: ['NETWORK_SUPERVISION_READ', 'NETWORK_HIERARCHY_MANAGE', 'NETWORK_ASSIGNMENT_MANAGE'],
                          reason: 'Création initiale du parc CORO Network',
                        },
                        'Parc créé.',
                      ).then((ok) => ok && setPortfolioName(''))
                    }
                  >
                    Créer le parc
                  </button>
                </div>
              </>
            ) : (
              <p style={muted}>Seul le responsable désigné par CORO peut créer le parc.</p>
            )}
          </div>
        )}

        {authority?.status === 'ACTIVE' && portfolios.length > 0 && (
          <>
            <div style={{ ...card, marginTop: 16 }}>
              <h2 style={{ fontSize: 17, margin: 0 }}>Parc</h2>
              {portfolios.map((portfolio) => (
                <div key={portfolio.id} style={{ marginTop: 12 }}>
                  <strong>{portfolio.name}</strong>
                  {portfolio.regions.length === 0 && <p style={muted}>Aucune région pour l’instant.</p>}
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 14 }}>
                    {portfolio.regions.map((region) => (
                      <li key={region.id}>
                        {region.name} — {region.buildings.length} bâtiment{region.buildings.length > 1 ? 's' : ''}
                        {region.buildings.length > 0 && (
                          <span style={muted}> : {region.buildings.map((b) => b.name).join(', ')}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            {setup?.permissions.hierarchy && (
              <div style={{ ...card, marginTop: 16, display: 'grid', gap: 16 }}>
                <div>
                  <h2 style={{ fontSize: 17, margin: 0 }}>Ajouter une région</h2>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                    <select style={input} value={regionPortfolioId} onChange={(e) => setRegionPortfolioId(e.target.value)}>
                      <option value="">Parc…</option>
                      {portfolios.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                    <input style={input} value={regionName} placeholder="Nom de la région (ex. Montréal)" onChange={(e) => setRegionName(e.target.value)} />
                    <button
                      style={button()}
                      disabled={busy || !regionPortfolioId || regionName.trim().length < 2}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const { data } = await api.post(`${base}/regions`, {
                            code: toCode(regionName),
                            name: regionName.trim(),
                            reason: 'Création d’une région du parc CORO Network',
                          });
                          await api.post(`${base}/portfolios/${regionPortfolioId}/regions`, {
                            regionId: data.id,
                            reason: 'Rattachement de la région au parc CORO Network',
                          });
                          toast('Région ajoutée.');
                          setRegionName('');
                          await load();
                        } catch (e) {
                          toast(message(e), 'error');
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Ajouter
                    </button>
                  </div>
                </div>
                <div>
                  <h2 style={{ fontSize: 17, margin: 0 }}>Ranger un bâtiment</h2>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                    <select style={input} value={building.portfolioId} onChange={(e) => setBuilding({ portfolioId: e.target.value, regionId: '', buildingId: building.buildingId })}>
                      <option value="">Parc…</option>
                      {portfolios.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                    <select style={input} value={building.regionId} onChange={(e) => setBuilding({ ...building, regionId: e.target.value })}>
                      <option value="">Région…</option>
                      {regionsOf(building.portfolioId).map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                    <select style={{ ...input, minWidth: 260 }} value={building.buildingId} onChange={(e) => setBuilding({ ...building, buildingId: e.target.value })}>
                      <option value="">Bâtiment…</option>
                      {(setup?.candidates.buildings ?? [])
                        .filter((b) => !placed.has(b.id))
                        .map((b) => (
                          <option key={b.id} value={b.id}>{b.name} ({b.clientName})</option>
                        ))}
                    </select>
                    <button
                      style={button()}
                      disabled={busy || !building.portfolioId || !building.regionId || !building.buildingId}
                      onClick={() =>
                        post(
                          `portfolios/${building.portfolioId}/buildings`,
                          { regionId: building.regionId, buildingId: building.buildingId, reason: 'Ajout du bâtiment au parc CORO Network' },
                          'Bâtiment ajouté au parc.',
                        ).then((ok) => ok && setBuilding({ ...building, buildingId: '' }))
                      }
                    >
                      Ajouter
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div style={{ ...card, marginTop: 16 }}>
              <h2 style={{ fontSize: 17, margin: 0 }}>Délégations</h2>
              <p style={muted}>Qui voit quoi dans le portail client.</p>
              {setup?.permissions.assignments && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>
                  <select style={{ ...input, minWidth: 240 }} value={delegation.clientUserId} onChange={(e) => setDelegation({ ...delegation, clientUserId: e.target.value })}>
                    <option value="">Utilisateur du client…</option>
                    {(setup?.candidates.clientUsers ?? []).map((u) => (
                      <option key={u.id} value={u.id}>{u.name} — {u.clientName}</option>
                    ))}
                  </select>
                  <select style={input} value={delegation.scope} onChange={(e) => setDelegation({ ...delegation, scope: e.target.value as 'PORTFOLIO', targetId: '' })}>
                    <option value="PORTFOLIO">Tout un parc</option>
                    <option value="REGION">Une région</option>
                    <option value="BUILDING">Un bâtiment</option>
                  </select>
                  <select style={{ ...input, minWidth: 220 }} value={delegation.targetId} onChange={(e) => setDelegation({ ...delegation, targetId: e.target.value })}>
                    <option value="">{SCOPE[delegation.scope]}…</option>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                  <label style={{ ...muted, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={delegation.manage} onChange={(e) => setDelegation({ ...delegation, manage: e.target.checked })} />
                    Peut déléguer à son tour
                  </label>
                  <button
                    style={button()}
                    disabled={busy || !delegation.clientUserId || !delegation.targetId}
                    onClick={() =>
                      post(
                        'assignments',
                        {
                          subjectType: 'CLIENT_USER',
                          clientUserId: delegation.clientUserId,
                          scope: delegation.scope,
                          portfolioId: delegation.scope === 'PORTFOLIO' ? delegation.targetId : undefined,
                          regionId: delegation.scope === 'REGION' ? delegation.targetId : undefined,
                          buildingId: delegation.scope === 'BUILDING' ? delegation.targetId : undefined,
                          permissions: delegation.manage
                            ? ['NETWORK_SUPERVISION_READ', 'NETWORK_ASSIGNMENT_MANAGE']
                            : ['NETWORK_SUPERVISION_READ'],
                          reason: 'Délégation de supervision CORO Network',
                        },
                        'Délégation créée.',
                      ).then((ok) => ok && setDelegation({ ...delegation, clientUserId: '', targetId: '' }))
                    }
                  >
                    Déléguer
                  </button>
                </div>
              )}
              <table style={{ width: '100%', fontSize: 14, borderCollapse: 'collapse' }}>
                <tbody>
                  {(setup?.assignments ?? []).map((a) => (
                    <tr key={a.id} style={{ borderTop: '1px solid #E9ECEF' }}>
                      <td style={{ padding: '8px 4px' }}>{a.subjectName}</td>
                      <td style={{ padding: '8px 4px' }}>{SCOPE[a.scope]} : {a.targetName}</td>
                      <td style={{ padding: '8px 4px', ...muted }}>{a.permissions.map((p) => PERMISSIONS[p] ?? p).join(', ')}</td>
                      <td style={{ padding: '8px 4px', textAlign: 'right' }}>
                        {setup?.permissions.assignments && a.subjectType === 'CLIENT_USER' && (
                          <button
                            style={button('#FFFFFF', '#2C3E50')}
                            disabled={busy}
                            onClick={async () => {
                              const ok = await confirmAction({
                                title: 'Retirer la délégation',
                                message: `${a.subjectName} ne verra plus ${a.targetName} dans CORO Network.`,
                                confirmLabel: 'Retirer',
                                danger: true,
                              });
                              if (ok)
                                await post(
                                  `assignments/${a.id}/revoke`,
                                  { lockVersion: a.lockVersion, reason: 'Retrait de la délégation CORO Network' },
                                  'Délégation retirée.',
                                );
                            }}
                          >
                            Retirer
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
}
