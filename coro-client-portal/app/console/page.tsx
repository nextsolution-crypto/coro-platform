'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BookOpen,
  ClipboardCheck,
  ClipboardList,
  History,
  Mail,
  RefreshCw,
  ScreenShare,
  Siren,
  Sparkles,
  Users,
} from 'lucide-react';
import PortalLayout from '../components/PortalLayout';
import { apiGet, getUser } from '../store/auth';
import OpsRoutinesPanel from '../components/ops/OpsRoutinesPanel';
import { pickActiveBuilding, writeActiveBuilding } from '../components/active-building';
import { withOrigin } from '../components/BackLink';

type BuildingSummary = { id: string; name: string; address?: string | null; city?: string | null };
type Occupancy = { total?: number; byType?: Record<string, number> };
type Evacuation = { id?: string; accounted?: number; totalPresent?: number; missing?: number } | null;
type Incident = {
  id: string;
  type: string;
  status: string;
  isExercise?: boolean;
  triggeredAt?: string;
  triggeredBy?: string;
};

const C = {
  card: '#FFFFFF',
  border: '#DEE2E6',
  red: '#C0392B',
  text: '#2C3E50',
  muted: '#6C757D',
  soft: '#ADB5BD',
  green: '#1E8449',
};

const INCIDENT_LABELS: Record<string, string> = {
  SMOKE_DISCOVERY: 'Découverte de fumée',
  FIRE_ALERT: 'Alerte incendie',
  FIRE_ALARM: 'Alarme incendie générale',
  GAS_LEAK: 'Fuite de gaz',
  ACTIVE_THREAT: 'Menace active / confinement',
  MEDICAL: 'Urgence médicale',
  TOXIC_GAS: 'Gaz toxique',
  SUSPICIOUS_PACKAGE: 'Colis suspect',
  POWER_OUTAGE: 'Panne de courant',
  HAZMAT: 'Matières dangereuses',
  BOMB_THREAT: 'Alerte à la bombe',
  FLOODING: 'Inondation',
  ELEVATOR_ENTRAPMENT: 'Personne coincée dans un ascenseur',
};

const STATUS_LABELS: Record<string, string> = {
  PRE_ALERT: 'Pré-alerte',
  ACTIVE: 'En cours',
  CONTAINED: 'Sous contrôle',
  RESOLVED: 'Résolu',
};

/**
 * Console du poste : page d'accueil de l'équipe de sécurité.
 * Tout ce qu'il faut à la console, pour le bâtiment de travail choisi :
 * présences, évacuation, incidents en cours et accès directs.
 */
export default function ConsolePage() {
  const [buildings, setBuildings] = useState<BuildingSummary[]>([]);
  const [building, setBuilding] = useState<BuildingSummary | null>(null);
  const [occupancy, setOccupancy] = useState<Occupancy | null | undefined>(undefined);
  const [evacuation, setEvacuation] = useState<Evacuation | undefined>(undefined);
  const [incidents, setIncidents] = useState<Incident[] | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState<Date | null>(null);
  const [jobTitle, setJobTitle] = useState<string | null>(null);
  // Sentinelle est une option : sans contrat, la console garde incidents,
  // poste de sécurité, CORO AI et plans, sans registre ni évacuation.
  const [registryOn, setRegistryOn] = useState(true);
  useEffect(() => {
    apiGet('/client-portal/entitlements')
      .then((result: { hideOutsideContract?: boolean; families?: Record<string, boolean> | null }) =>
        setRegistryOn(!(result?.hideOutsideContract === true && result.families?.SENTINELLE === false)),
      )
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setJobTitle(getUser()?.jobTitle ?? null);
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const loadBuilding = useCallback(async (target: BuildingSummary) => {
    setOccupancy(undefined);
    setEvacuation(undefined);
    setIncidents(undefined);
    const base = `/client-portal/buildings/${target.id}`;
    const [occ, evac, active] = await Promise.all([
      apiGet(`${base}/sentinelle/occupancy/current`).catch(() => null),
      apiGet(`${base}/sentinelle/evacuation/active`).catch(() => null),
      apiGet(`/client-portal/incidents/buildings/${target.id}/active-all`).catch(() => null),
    ]);
    setOccupancy(occ as Occupancy | null);
    setEvacuation((evac as Evacuation) ?? null);
    setIncidents(
      Array.isArray(active)
        ? (active as Incident[]).filter((incident) => incident.status !== 'RESOLVED')
        : null,
    );
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = (await apiGet('/client-portal/buildings')) as BuildingSummary[];
      setBuildings(list);
      const chosen = pickActiveBuilding(list);
      setBuilding(chosen);
      if (chosen) await loadBuilding(chosen);
    } catch {
      setError('Impossible de charger la console.');
    } finally {
      setLoading(false);
    }
  }, [loadBuilding]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  // Rafraîchissement automatique toutes les 30 secondes.
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(() => void loadBuilding(building), 30_000);
    return () => clearInterval(timer);
  }, [building, loadBuilding]);

  const choose = (buildingId: string) => {
    const next = buildings.find((item) => item.id === buildingId) ?? null;
    if (!next) return;
    writeActiveBuilding(next.id);
    setBuilding(next);
    void loadBuilding(next);
  };

  const id = building?.id ?? '';
  const registry = `/sentinelle/${id}`;
  const evacuationActive = Boolean(evacuation && (evacuation.id || evacuation.totalPresent !== undefined));

  return (
    <PortalLayout>
      <div style={{ maxWidth: 1200, margin: '0 auto', display: 'grid', gap: 18 }}>
        <header style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 700, color: C.soft, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Opérations{jobTitle ? ` · ${jobTitle}` : ''}
            </p>
            <h1 style={{ margin: 0, fontSize: 'clamp(20px, 5vw, 26px)', fontWeight: 800, color: C.text, display: 'flex', alignItems: 'center', gap: 10 }}>
              <ScreenShare size={24} color={C.red} aria-hidden="true" /> Console du poste
            </h1>
            {now && (
              <p style={{ margin: '6px 0 0', fontSize: 13, color: C.muted }}>
                {now.toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' })} ·{' '}
                {now.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })}
              </p>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {buildings.length > 1 && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: C.muted }}>
                Bâtiment
                <select
                  value={id}
                  onChange={(event) => choose(event.target.value)}
                  style={{ minHeight: 40, padding: '6px 10px', borderRadius: 4, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: 14, fontWeight: 600 }}
                >
                  {buildings.map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
              </label>
            )}
            {buildings.length === 1 && building && (
              <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{building.name}</span>
            )}
            <button
              type="button"
              onClick={() => building && void loadBuilding(building)}
              aria-label="Actualiser la console"
              style={{ minHeight: 40, minWidth: 40, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 4, border: `1px solid ${C.border}`, background: C.card, color: C.muted, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}
            >
              <RefreshCw size={14} aria-hidden="true" /> Actualiser
            </button>
          </div>
        </header>

        {error && <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 6, background: '#FDEDEC', color: C.red }}>{error}</p>}
        {loading && <p role="status" style={{ color: C.muted }}>Chargement de la console…</p>}
        {!loading && !error && !building && (
          <p style={{ color: C.muted }}>Aucun bâtiment n’est associé à votre compte. Demandez à votre gestionnaire de vous en attribuer un.</p>
        )}

        {building && (
          <>
            {/* ── État du bâtiment ── */}
            <section aria-label="État du bâtiment" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))' }}>
              {registryOn && <Link href={withOrigin(registry, 'console')} style={{ textDecoration: 'none', background: C.text, color: '#FFFFFF', borderRadius: 6, padding: '18px 20px', display: 'grid', gap: 4 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#D5D8DC' }}><Users size={16} aria-hidden="true" /> Personnes présentes</span>
                <strong style={{ fontSize: 40, lineHeight: 1 }}>
                  {occupancy === undefined ? '…' : occupancy === null ? '—' : occupancy.total ?? 0}
                </strong>
                <span style={{ fontSize: 12, color: '#D5D8DC' }}>
                  {occupancy === null ? 'Registre non activé' : 'Ouvrir le registre d’occupation →'}
                </span>
              </Link>}

              {registryOn && <Link
                href={withOrigin(`/sentinelle/${id}/evacuation`, 'console')}
                style={{ textDecoration: 'none', background: evacuationActive ? '#FDEDEC' : C.card, border: `${evacuationActive ? 2 : 1}px solid ${evacuationActive ? C.red : C.border}`, color: C.text, borderRadius: 6, padding: '18px 20px', display: 'grid', gap: 4 }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: evacuationActive ? C.red : C.muted }}><AlertTriangle size={16} aria-hidden="true" /> Évacuation</span>
                {evacuationActive ? (
                  <>
                    <strong style={{ fontSize: 22, color: C.red }}>En cours</strong>
                    <span style={{ fontSize: 13, color: C.text }}>
                      {evacuation?.accounted ?? 0} / {evacuation?.totalPresent ?? 0} comptabilisés · {evacuation?.missing ?? 0} manquant{(evacuation?.missing ?? 0) > 1 ? 's' : ''}
                    </span>
                  </>
                ) : (
                  <>
                    <strong style={{ fontSize: 22, color: C.green }}>{evacuation === undefined ? '…' : 'Aucune'}</strong>
                    <span style={{ fontSize: 12, color: C.muted }}>Le déclenchement se fait depuis le registre.</span>
                  </>
                )}
              </Link>}

              <Link
                href={withOrigin(`/sentinelle/${id}/incident`, 'console')}
                style={{ textDecoration: 'none', background: incidents && incidents.length ? '#FEF5E7' : C.card, border: `1px solid ${incidents && incidents.length ? '#E67E22' : C.border}`, color: C.text, borderRadius: 6, padding: '18px 20px', display: 'grid', gap: 4 }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: C.muted }}><Siren size={16} aria-hidden="true" /> Incidents en cours</span>
                <strong style={{ fontSize: 40, lineHeight: 1, color: incidents && incidents.length ? '#B9770E' : C.text }}>
                  {incidents === undefined ? '…' : incidents === null ? '—' : incidents.length}
                </strong>
                <span style={{ fontSize: 12, color: C.muted }}>
                  {incidents === null ? 'Accès aux incidents non accordé' : 'Gérer ou déclencher une urgence →'}
                </span>
              </Link>
            </section>

            {incidents && incidents.length > 0 && (
              <section aria-label="Incidents en cours" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 16 }}>
                <h2 style={{ margin: '0 0 10px', fontSize: 15, color: C.text }}>Incidents en cours</h2>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
                  {incidents.map((incident) => (
                    <li key={incident.id}>
                      <Link
                        href={withOrigin(`/sentinelle/${id}/incident`, 'console')}
                        style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '10px 12px', borderRadius: 4, background: '#F8F9FA', textDecoration: 'none', color: C.text }}
                      >
                        <span>
                          {incident.isExercise && <strong style={{ color: '#B9770E', marginRight: 6 }}>EXERCICE</strong>}
                          <strong>{INCIDENT_LABELS[incident.type] ?? 'Incident'}</strong>
                          {incident.triggeredBy ? <span style={{ color: C.muted }}> · {incident.triggeredBy}</span> : null}
                        </span>
                        <span style={{ color: C.muted, fontSize: 13 }}>
                          {STATUS_LABELS[incident.status] ?? incident.status}
                          {incident.triggeredAt ? ` · ${new Date(incident.triggeredAt).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })}` : ''}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {id && <OpsRoutinesPanel buildingId={id} />}

            {/* ── Accès directs ── */}
            <section aria-label="Accès directs">
              <h2 style={{ margin: '0 0 10px', fontSize: 15, color: C.text }}>Accès directs</h2>
              <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 230px), 1fr))' }}>
                {registryOn && <>
                <Shortcut href={withOrigin(registry, 'console')} icon={<ClipboardList size={18} />} title="Registre d’occupation" text="Présences, pointage, évacuation" />
                <Shortcut href={withOrigin(`/sentinelle/${id}/invitations`, 'console')} icon={<Mail size={18} />} title="Invitations visiteurs" text="Préinscrire un visiteur ou un entrepreneur" />
                <Shortcut href={withOrigin(`/sentinelle/${id}/historique`, 'console')} icon={<History size={18} />} title="Historique des présences" text="Entrées et sorties des derniers jours" />
                </>}
                <Shortcut href={withOrigin(`/sentinelle/${id}/incidents`, 'console')} icon={<Siren size={18} />} title="Historique des urgences" text="Incidents passés et retours d’expérience" />
                <Shortcut href="/security-workstation" icon={<ClipboardCheck size={18} />} title="Poste de sécurité" text="Quart, journal, rapports d’incident, consignes" />
                <Shortcut href="/knowledge" icon={<Sparkles size={18} />} title="CORO AI" text="Questions sur les procédures du bâtiment" />
                <Shortcut href="/offline-documents" icon={<BookOpen size={18} />} title="Plans hors ligne" text="Plans et procédures disponibles sans réseau" />
              </div>
            </section>

            <p style={{ margin: 0, fontSize: 13, color: C.muted }}>
              En cas de danger immédiat, composez le 911.{registryOn ? ' Le bouton URGENCE du registre d’occupation déclenche la menace active en un geste.' : ''}
            </p>
          </>
        )}
      </div>
    </PortalLayout>
  );
}

function Shortcut({ href, icon, title, text }: { href: string; icon: React.ReactNode; title: string; text: string }) {
  return (
    <Link
      href={href}
      style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '14px 16px', borderRadius: 6, background: C.card, border: `1px solid ${C.border}`, textDecoration: 'none', color: C.text, minHeight: 72 }}
    >
      <span style={{ width: 36, height: 36, borderRadius: 6, background: '#FDEDEC', color: C.red, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }} aria-hidden="true">
        {icon}
      </span>
      <span>
        <strong style={{ display: 'block', fontSize: 14 }}>{title}</strong>
        <small style={{ color: C.muted }}>{text}</small>
      </span>
    </Link>
  );
}
