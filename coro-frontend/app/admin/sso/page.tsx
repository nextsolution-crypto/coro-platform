'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';

/** Connexion unique (OIDC) par organisation : Okta, Entra ID, Google… Super-admin seulement. */

interface SsoConfig {
  providerLabel: string;
  issuer: string;
  clientId: string;
  tokenAuthMethod: string;
  emailDomains: string[];
  enabled: boolean;
  enforced: boolean;
  sessionHours: number;
  hasClientSecret: boolean;
  updatedAt: string;
}

const C = { text: '#2C3E50', muted: '#6C757D', faint: '#ADB5BD', border: '#DEE2E6', red: '#C0392B', green: '#1E8449' };

type ApiErrorBody = { message?: string | string[] };
const apiError = (error: unknown, fallback: string) => {
  const data = (error as { response?: { data?: ApiErrorBody } })?.response?.data;
  return (Array.isArray(data?.message) ? data?.message.join(' ') : data?.message) || fallback;
};

const EMPTY_FORM = {
  providerLabel: 'Okta',
  issuer: '',
  clientId: '',
  clientSecret: '',
  tokenAuthMethod: 'client_secret_basic',
  domains: '',
  enabled: false,
  enforced: false,
  sessionHours: 12,
  reason: '',
};

export default function SsoAdminPage() {
  const router = useRouter();
  const { user, isAuthenticated, isInitialized, initAuth } = useAuthStore();
  const [organizations, setOrganizations] = useState<Array<{ id: string; name: string }>>([]);
  const [organizationId, setOrganizationId] = useState('');
  const [redirectUri, setRedirectUri] = useState('');
  const [existing, setExisting] = useState<SsoConfig | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (!isInitialized) return;
    if (!isAuthenticated) {
      router.push('/login');
      return;
    }
    if (user?.role !== 'SUPER_ADMIN') {
      router.push('/dashboard');
      return;
    }
    api
      .get('/organizations')
      .then((res) =>
        setOrganizations(
          [...(res.data || [])].sort((a: { name: string }, b: { name: string }) =>
            a.name.localeCompare(b.name, 'fr'),
          ),
        ),
      )
      .catch(() => undefined);
  }, [isInitialized, isAuthenticated, user, router]);

  const load = async (orgId: string) => {
    setOrganizationId(orgId);
    setMessage(null);
    setExisting(null);
    setForm(EMPTY_FORM);
    if (!orgId) return;
    try {
      const res = await api.get(`/admin/v1/organizations/${orgId}/sso`);
      setRedirectUri(res.data.redirectUri);
      const config: SsoConfig | null = res.data.config;
      setExisting(config);
      if (config)
        setForm({
          providerLabel: config.providerLabel,
          issuer: config.issuer,
          clientId: config.clientId,
          clientSecret: '',
          tokenAuthMethod: config.tokenAuthMethod,
          domains: config.emailDomains.join(', '),
          enabled: config.enabled,
          enforced: config.enforced,
          sessionHours: config.sessionHours,
          reason: '',
        });
    } catch (err) {
      setMessage({ ok: false, text: apiError(err, 'Chargement impossible.') });
    }
  };

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.put(`/admin/v1/organizations/${organizationId}/sso`, {
        providerLabel: form.providerLabel,
        issuer: form.issuer,
        clientId: form.clientId,
        ...(form.clientSecret ? { clientSecret: form.clientSecret } : {}),
        tokenAuthMethod: form.tokenAuthMethod,
        emailDomains: form.domains.split(/[,\s;]+/).filter(Boolean),
        enabled: form.enabled,
        enforced: form.enforced,
        sessionHours: Number(form.sessionHours),
        reason: form.reason,
      });
      setExisting(res.data);
      setForm((f) => ({ ...f, clientSecret: '', reason: '' }));
      setMessage({ ok: true, text: 'Configuration enregistrée.' });
    } catch (err) {
      setMessage({ ok: false, text: apiError(err, 'Enregistrement impossible.') });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.post(`/admin/v1/organizations/${organizationId}/sso/test`);
      setMessage({ ok: true, text: `Émetteur joignable (${res.data.issuer}) et secret lisible.` });
    } catch (err) {
      setMessage({ ok: false, text: apiError(err, 'Test impossible.') });
    } finally {
      setBusy(false);
    }
  };

  const field = { border: '1px solid #CED4DA', color: C.text, backgroundColor: '#FFFFFF' };
  const set = (key: keyof typeof EMPTY_FORM) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const canSave = Boolean(
    organizationId &&
      form.issuer &&
      form.clientId &&
      form.domains &&
      form.reason.trim() &&
      (existing?.hasClientSecret || form.clientSecret),
  );

  return (
    <AppLayout>
      <div className="mb-5">
        <h2 className="text-2xl font-semibold" style={{ color: C.text }}>
          Connexion unique (SSO)
        </h2>
        <p className="text-sm mt-1" style={{ color: C.muted }}>
          Permet aux conseillers d’une organisation de se connecter avec leur fournisseur d’identité
          (Okta, Entra ID, Google…) en OpenID Connect. Aucun compte n’est créé automatiquement : la
          personne doit déjà exister et être active dans CORO.
        </p>
      </div>

      <label className="block text-sm mb-4" style={{ color: C.muted }}>
        Organisation
        <select
          value={organizationId}
          onChange={(e) => load(e.target.value)}
          className="mt-1 block w-full md:w-1/2 rounded px-3 py-2 text-sm"
          style={field}
        >
          <option value="">— Choisir —</option>
          {organizations.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>

      {organizationId && (
        <section className="rounded-md p-5" style={{ backgroundColor: '#FFFFFF', border: `1px solid ${C.border}` }}>
          <div
            className="rounded px-4 py-3 mb-4 text-sm"
            style={{ backgroundColor: '#EBF5FB', border: '1px solid #AED6F1', color: C.text }}
          >
            À donner à l’équipe TI pour l’application OIDC « Web » (code d’autorisation) :
            <div className="mt-1">
              URI de redirection : <code className="break-all">{redirectUri}</code>
            </div>
            <div>
              Portées : <code>openid email profile</code>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm" style={{ color: C.muted }}>
              Nom affiché
              <input value={form.providerLabel} onChange={set('providerLabel')} maxLength={40}
                className="mt-1 block w-full rounded px-3 py-2 text-sm" style={field} />
            </label>
            <label className="text-sm" style={{ color: C.muted }}>
              Émetteur (issuer)
              <input value={form.issuer} onChange={set('issuer')} placeholder="https://garda.okta.com/oauth2/default"
                className="mt-1 block w-full rounded px-3 py-2 text-sm" style={field} />
            </label>
            <label className="text-sm" style={{ color: C.muted }}>
              Identifiant client (client ID)
              <input value={form.clientId} onChange={set('clientId')}
                className="mt-1 block w-full rounded px-3 py-2 text-sm" style={field} />
            </label>
            <label className="text-sm" style={{ color: C.muted }}>
              Secret client{' '}
              {existing?.hasClientSecret && (
                <span style={{ color: C.green }}>(enregistré — laisser vide pour le garder)</span>
              )}
              <input type="password" autoComplete="new-password" value={form.clientSecret} onChange={set('clientSecret')}
                className="mt-1 block w-full rounded px-3 py-2 text-sm" style={field} />
            </label>
            <label className="text-sm" style={{ color: C.muted }}>
              Domaines de courriel (séparés par des virgules)
              <input value={form.domains} onChange={set('domains')} placeholder="garda.com, garda.ca"
                className="mt-1 block w-full rounded px-3 py-2 text-sm" style={field} />
            </label>
            <label className="text-sm" style={{ color: C.muted }}>
              Authentification du client
              <select value={form.tokenAuthMethod} onChange={set('tokenAuthMethod')}
                className="mt-1 block w-full rounded px-3 py-2 text-sm" style={field}>
                <option value="client_secret_basic">client_secret_basic (défaut Okta)</option>
                <option value="client_secret_post">client_secret_post</option>
              </select>
            </label>
            <label className="text-sm" style={{ color: C.muted }}>
              Durée maximale d’une session SSO (heures)
              <input type="number" min={1} max={24} value={form.sessionHours} onChange={set('sessionHours')}
                className="mt-1 block w-full rounded px-3 py-2 text-sm" style={field} />
            </label>
          </div>

          <div className="mt-4 grid gap-2 text-sm" style={{ color: C.text }}>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.enabled}
                onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked, enforced: e.target.checked && f.enforced }))} />
              Activer la connexion unique pour ces domaines
            </label>
            <label className="flex items-center gap-2" style={{ opacity: form.enabled ? 1 : 0.5 }}>
              <input type="checkbox" disabled={!form.enabled} checked={form.enforced}
                onChange={(e) => setForm((f) => ({ ...f, enforced: e.target.checked }))} />
              Imposer la connexion unique (le mot de passe CORO est refusé pour ces domaines)
            </label>
          </div>

          <label className="block text-sm mt-4" style={{ color: C.muted }}>
            Raison de la modification (journal d’administration)
            <input value={form.reason} onChange={set('reason')} maxLength={500}
              className="mt-1 block w-full rounded px-3 py-2 text-sm" style={field} />
          </label>

          {message && (
            <p className="text-sm mt-3" style={{ color: message.ok ? C.green : C.red }} role="status">
              {message.text}
            </p>
          )}

          <div className="mt-4 flex gap-3">
            <button type="button" onClick={save} disabled={busy || !canSave} className="px-4 py-2 rounded text-sm font-medium"
              style={{ backgroundColor: canSave && !busy ? C.text : '#E9ECEF', color: canSave && !busy ? '#FFFFFF' : C.faint }}>
              Enregistrer
            </button>
            <button type="button" onClick={test} disabled={busy || !existing} className="px-4 py-2 rounded text-sm font-medium"
              style={{ border: `1px solid ${C.border}`, color: existing ? C.text : C.faint, backgroundColor: '#FFFFFF' }}>
              Tester l’émetteur
            </button>
          </div>
        </section>
      )}
    </AppLayout>
  );
}
