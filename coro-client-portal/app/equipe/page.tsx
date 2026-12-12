'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldCheck, UserPlus, Users } from 'lucide-react';
import PortalLayout from '../components/PortalLayout';
import { apiGet, apiPost, apiPut } from '../store/auth';

type Building = { id: string; name: string };
type RoleOption = { code: string; label: string };
type Member = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  securityRole: string | null;
  jobTitle: string | null;
  buildingIds: string[];
  isActive: boolean;
  manageable: boolean;
};
type RegistryPerson = {
  id: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  poste?: string | null;
  floor?: string | null;
  emergencyRoles?: Array<{ role: string }>;
};
type Form = {
  id?: string;
  email: string;
  firstName: string;
  lastName: string;
  jobTitle: string;
  securityRole: string;
  buildingIds: string[];
};

const C = { card: '#FFFFFF', border: '#DEE2E6', red: '#C0392B', redHover: '#A93226', text: '#2C3E50', muted: '#6C757D', soft: '#ADB5BD' };
const EMPTY: Form = { email: '', firstName: '', lastName: '', jobTitle: '', securityRole: 'SECURITY_AGENT', buildingIds: [] };

const EMERGENCY_ROLE_LABELS: Record<string, string> = {
  COORDINATOR: 'Coordonnateur',
  EPI: 'Équipe de première intervention',
  ASSEMBLY_WARDEN: 'Responsable du point de rassemblement',
  SEARCHER: 'Chercheur',
  EXIT_WARDEN: 'Responsable d’issue',
  PNA_ESCORT: 'Accompagnateur PNA',
  FIRST_AIDER: 'Secouriste',
  SECTOR_WARDEN: 'Responsable de secteur ou d’étage',
  BRIGADIER: 'Brigadier',
  MECHANICAL_LEAD: 'Responsable mécanique du bâtiment',
};

const inputStyle: React.CSSProperties = {
  width: '100%', minHeight: 40, padding: '8px 10px', borderRadius: 4,
  border: `1px solid ${C.border}`, fontSize: 14, color: C.text, background: '#FFFFFF', boxSizing: 'border-box',
};

/**
 * Équipe de sécurité : le client crée et gère lui-même les comptes de ses
 * agents, superviseurs (sergents, lieutenants) et responsables de la
 * sécurité. Un compte = une personne, limité aux bâtiments choisis et aux
 * fonctions opérationnelles (console, registre, incidents, poste, CORO AI).
 */
export default function TeamPage() {
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [registryBuilding, setRegistryBuilding] = useState('');
  const [registry, setRegistry] = useState<RegistryPerson[] | null>(null);
  const [registryPick, setRegistryPick] = useState<RegistryPerson | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiGet('/client-portal/team');
      setBuildings(result.buildings ?? []);
      setRoles(result.roles ?? []);
      setMembers(result.members ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible de charger l’équipe.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!registryBuilding) {
      setRegistry(null);
      return;
    }
    let active = true;
    apiGet(`/client-portal/buildings/${registryBuilding}/sentinelle/employees`)
      .then((list: RegistryPerson[]) => active && setRegistry(Array.isArray(list) ? list : []))
      .catch(() => active && setRegistry([]));
    return () => {
      active = false;
    };
  }, [registryBuilding]);

  const buildingName = useMemo(() => Object.fromEntries(buildings.map((b) => [b.id, b.name])), [buildings]);
  const roleLabel = useMemo(() => Object.fromEntries(roles.map((r) => [r.code, r.label])), [roles]);
  const security = members.filter((m) => m.securityRole);
  const management = members.filter((m) => !m.securityRole);
  const existingEmails = useMemo(() => new Set(members.map((m) => m.email.toLowerCase())), [members]);

  const openCreate = () => {
    setForm({ ...EMPTY, buildingIds: buildings.length === 1 ? [buildings[0].id] : [] });
    setFormError('');
    setRegistryBuilding(buildings.length === 1 ? buildings[0].id : '');
    setRegistryPick(null);
  };

  const openEdit = (member: Member) => {
    setForm({
      id: member.id,
      email: member.email,
      firstName: member.firstName,
      lastName: member.lastName,
      jobTitle: member.jobTitle ?? '',
      securityRole: member.securityRole ?? 'SECURITY_AGENT',
      buildingIds: member.buildingIds,
    });
    setFormError('');
    setRegistryPick(null);
  };

  const pickFromRegistry = (personId: string) => {
    const person = registry?.find((p) => p.id === personId) ?? null;
    setRegistryPick(person);
    if (!person || !form) return;
    setForm({
      ...form,
      firstName: person.firstName,
      lastName: person.lastName,
      email: person.email ?? form.email,
      jobTitle: person.poste ?? form.jobTitle,
      buildingIds: form.buildingIds.includes(registryBuilding) ? form.buildingIds : [...form.buildingIds, registryBuilding],
    });
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setFormError('');
    try {
      const body = {
        firstName: form.firstName,
        lastName: form.lastName,
        jobTitle: form.jobTitle,
        securityRole: form.securityRole,
        buildingIds: form.buildingIds,
      };
      if (form.id) {
        await apiPut(`/client-portal/team/security-accounts/${form.id}`, body);
        setNotice('Compte mis à jour.');
      } else {
        const result = await apiPost('/client-portal/team/security-accounts', { ...body, email: form.email });
        setNotice(
          result?.invitationSent === false
            ? 'Compte créé, mais l’invitation n’a pas pu être envoyée. Utilisez « Mot de passe oublié » depuis la page de connexion.'
            : `Compte créé. Une invitation a été envoyée à ${form.email}.`,
        );
      }
      setForm(null);
      await load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (member: Member) => {
    setNotice('');
    try {
      await apiPut(`/client-portal/team/security-accounts/${member.id}`, { isActive: !member.isActive });
      setNotice(member.isActive ? 'Compte désactivé : ses sessions sont fermées.' : 'Compte réactivé.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Modification impossible.');
    }
  };

  return (
    <PortalLayout>
      <div style={{ maxWidth: 1100, margin: '0 auto', display: 'grid', gap: 18 }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 700, color: C.soft, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Gestion</p>
            <h1 style={{ margin: 0, fontSize: 'clamp(20px, 5vw, 26px)', fontWeight: 800, color: C.text, display: 'flex', alignItems: 'center', gap: 10 }}>
              <Users size={24} color={C.red} aria-hidden="true" /> Équipe de sécurité
            </h1>
            <p style={{ margin: '6px 0 0', fontSize: 14, color: C.muted, maxWidth: 760 }}>
              Un compte par personne. Les agents, superviseurs et responsables de la sécurité accèdent à la console du poste, au registre d’occupation, aux incidents, au poste de sécurité et à CORO AI, seulement pour les bâtiments que vous leur attribuez. Les autorisations CORO Incident sont données d’office selon le profil : tous peuvent consulter, participer et déclencher un incident (l’agent à la console est en première ligne) ; le superviseur gère aussi les tâches et les escalades ; le responsable peut en plus activer le PCA.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            disabled={loading || buildings.length === 0}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 40, padding: '8px 16px', borderRadius: 4, border: 'none', background: C.red, color: '#FFFFFF', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}
          >
            <UserPlus size={16} aria-hidden="true" /> Ajouter un compte
          </button>
        </header>

        {notice && <p role="status" style={{ margin: 0, padding: 12, borderRadius: 6, background: '#EAF7EF', color: '#1E8449' }}>{notice}</p>}
        {error && <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 6, background: '#FDEDEC', color: C.red }}>{error}</p>}
        {loading && <p role="status" style={{ color: C.muted }}>Chargement…</p>}

        {!loading && (
          <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, overflow: 'hidden' }}>
            <h2 style={{ margin: 0, padding: '14px 16px', fontSize: 15, color: C.text, borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} color={C.red} aria-hidden="true" /> Comptes sécurité ({security.length})
            </h2>
            {security.length === 0 ? (
              <p style={{ margin: 0, padding: 16, color: C.muted, fontSize: 14 }}>Aucun compte sécurité pour l’instant.</p>
            ) : (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {security.map((member) => (
                  <li key={member.id} style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px', borderTop: `1px solid #F1F3F5`, opacity: member.isActive ? 1 : 0.6 }}>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ color: C.text }}>{member.firstName} {member.lastName}</strong>
                      {member.jobTitle && <span style={{ color: C.muted }}> · {member.jobTitle}</span>}
                      {!member.isActive && <span style={{ marginLeft: 8, fontSize: 12, color: C.red, fontWeight: 700 }}>Désactivé</span>}
                      <div style={{ fontSize: 13, color: C.muted }}>
                        {roleLabel[member.securityRole ?? ''] ?? member.securityRole} · {member.email}
                      </div>
                      <div style={{ fontSize: 12, color: C.soft }}>
                        {member.buildingIds.map((id) => buildingName[id] ?? 'Bâtiment').join(', ')}
                      </div>
                    </div>
                    {member.manageable && (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" onClick={() => openEdit(member)} style={{ minHeight: 36, padding: '6px 12px', borderRadius: 4, border: `1px solid ${C.border}`, background: '#FFFFFF', color: C.text, cursor: 'pointer', fontSize: 13 }}>
                          Modifier
                        </button>
                        <button type="button" onClick={() => void toggleActive(member)} style={{ minHeight: 36, padding: '6px 12px', borderRadius: 4, border: `1px solid ${C.border}`, background: '#FFFFFF', color: member.isActive ? C.red : '#1E8449', cursor: 'pointer', fontSize: 13 }}>
                          {member.isActive ? 'Désactiver' : 'Réactiver'}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {!loading && management.length > 0 && (
          <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6 }}>
            <h2 style={{ margin: 0, padding: '14px 16px', fontSize: 15, color: C.text, borderBottom: `1px solid ${C.border}` }}>
              Comptes de gestion ({management.length})
            </h2>
            <p style={{ margin: 0, padding: '10px 16px 0', fontSize: 13, color: C.muted }}>
              Créés par votre conseiller ou par CORO. Pour en ajouter ou en retirer, écrivez à l’aide et support.
            </p>
            <ul style={{ listStyle: 'none', margin: 0, padding: '6px 0 8px' }}>
              {management.map((member) => (
                <li key={member.id} style={{ padding: '8px 16px', fontSize: 14, color: C.text }}>
                  {member.firstName} {member.lastName}
                  <span style={{ color: C.muted }}> · {member.role === 'CLIENT_CORPORATE' ? 'Responsable corporatif' : 'Gestionnaire'} · {member.email}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {form && (
        <div role="dialog" aria-modal="true" aria-label={form.id ? 'Modifier le compte' : 'Ajouter un compte sécurité'} style={{ position: 'fixed', inset: 0, background: 'rgba(44,62,80,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 200 }}>
          <div style={{ width: '100%', maxWidth: 560, maxHeight: '92vh', overflow: 'auto', background: '#FFFFFF', borderRadius: 6, padding: 20, display: 'grid', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18, color: C.text }}>{form.id ? 'Modifier le compte' : 'Ajouter un compte sécurité'}</h2>

            {!form.id && (
              <fieldset style={{ border: `1px solid ${C.border}`, borderRadius: 6, padding: 12, display: 'grid', gap: 8 }}>
                <legend style={{ fontSize: 13, color: C.muted, padding: '0 4px' }}>À partir du registre des personnes (facultatif)</legend>
                <select value={registryBuilding} onChange={(e) => { setRegistryBuilding(e.target.value); setRegistryPick(null); }} style={inputStyle} aria-label="Bâtiment du registre">
                  <option value="">Choisir un bâtiment…</option>
                  {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                {registry && (
                  <select value={registryPick?.id ?? ''} onChange={(e) => pickFromRegistry(e.target.value)} style={inputStyle} aria-label="Personne du registre">
                    <option value="">{registry.length ? 'Choisir une personne…' : 'Aucune personne inscrite'}</option>
                    {registry.map((p) => (
                      <option key={p.id} value={p.id} disabled={Boolean(p.email && existingEmails.has(p.email.toLowerCase()))}>
                        {p.firstName} {p.lastName}{p.poste ? ` — ${p.poste}` : ''}{p.email && existingEmails.has(p.email.toLowerCase()) ? ' (a déjà un compte)' : ''}
                      </option>
                    ))}
                  </select>
                )}
                {registryPick && (
                  <p style={{ margin: 0, fontSize: 12, color: C.muted }}>
                    {registryPick.floor ? `Étage ${registryPick.floor}` : 'Étage non précisé'}
                    {registryPick.emergencyRoles?.length
                      ? ` · Équipe d’urgence : ${registryPick.emergencyRoles.map((r) => EMERGENCY_ROLE_LABELS[r.role] ?? r.role).join(', ')}`
                      : ' · Pas de rôle dans l’équipe d’urgence'}
                  </p>
                )}
              </fieldset>
            )}

            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: '1fr 1fr' }}>
              <label style={{ fontSize: 13, color: C.muted }}>Prénom
                <input style={inputStyle} value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
              </label>
              <label style={{ fontSize: 13, color: C.muted }}>Nom
                <input style={inputStyle} value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
              </label>
            </div>
            <label style={{ fontSize: 13, color: C.muted }}>Courriel
              <input style={inputStyle} type="email" value={form.email} disabled={Boolean(form.id)} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </label>
            <label style={{ fontSize: 13, color: C.muted }}>Titre affiché (ex. Sergent, Lieutenant, Agent de console)
              <input style={inputStyle} value={form.jobTitle} maxLength={80} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} />
            </label>
            <label style={{ fontSize: 13, color: C.muted }}>Profil
              <select style={inputStyle} value={form.securityRole} onChange={(e) => setForm({ ...form, securityRole: e.target.value })}>
                {roles.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
              </select>
            </label>
            <p style={{ margin: 0, fontSize: 12, color: C.muted }}>
              {form.securityRole === 'SECURITY_AGENT'
                ? 'Incidents : consulter, participer aux tâches, déclencher et commander.'
                : form.securityRole === 'SECURITY_SUPERVISOR'
                  ? 'Incidents : comme l’agent, plus la supervision des tâches et des escalades. Gère aussi les personnes du registre.'
                  : 'Incidents : comme le superviseur, plus l’activation du PCA. Gère aussi les personnes du registre.'}
            </p>
            <fieldset style={{ border: `1px solid ${C.border}`, borderRadius: 6, padding: 12 }}>
              <legend style={{ fontSize: 13, color: C.muted, padding: '0 4px' }}>Bâtiments attribués</legend>
              <div style={{ display: 'grid', gap: 6 }}>
                {buildings.map((b) => (
                  <label key={b.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.text }}>
                    <input
                      type="checkbox"
                      checked={form.buildingIds.includes(b.id)}
                      onChange={(e) => setForm({ ...form, buildingIds: e.target.checked ? [...form.buildingIds, b.id] : form.buildingIds.filter((id) => id !== b.id) })}
                    />
                    {b.name}
                  </label>
                ))}
              </div>
            </fieldset>

            {formError && <p role="alert" style={{ margin: 0, color: C.red, fontSize: 13 }}>{formError}</p>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setForm(null)} style={{ minHeight: 40, padding: '8px 14px', borderRadius: 4, border: `1px solid ${C.border}`, background: '#FFFFFF', color: C.text, cursor: 'pointer' }}>
                Annuler
              </button>
              <button type="button" onClick={() => void save()} disabled={saving} style={{ minHeight: 40, padding: '8px 16px', borderRadius: 4, border: 'none', background: C.red, color: '#FFFFFF', fontWeight: 700, cursor: saving ? 'wait' : 'pointer' }}>
                {saving ? 'Enregistrement…' : form.id ? 'Enregistrer' : 'Créer et inviter'}
              </button>
            </div>
          </div>
        </div>
      )}
    </PortalLayout>
  );
}
