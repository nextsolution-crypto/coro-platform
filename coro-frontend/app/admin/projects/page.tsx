'use client';
import { sessionMarker } from '@/lib/session';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';

interface GlobalProject {
  id: string;
  name: string;
  documentType: string;
  status: string;
  year: number;
  progress: number;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string | null;
  organization: { id: string; name: string; isInternal: boolean };
  client: { id: string; name: string } | null;
  building: { id: string; name: string; city?: string | null } | null;
  user: { id: string; firstName: string; lastName: string; email: string } | null;
  mandate?: { dateLimite?: string | null } | null;
}

const statusColors: Record<string, { bg: string; text: string; border: string }> = {
  DRAFT:       { bg: '#F8F9FA', text: '#6C757D', border: '#DEE2E6' },
  IN_PROGRESS: { bg: '#EBF5FB', text: '#2980B9', border: '#AED6F1' },
  REVIEW:      { bg: '#FEF9E7', text: '#B9770E', border: '#FAD7A0' },
  VALIDATED:   { bg: '#EAFAF1', text: '#1E8449', border: '#A9DFBF' },
  EXPORTED:    { bg: '#F4ECF7', text: '#8E44AD', border: '#D2B4DE' },
  ARCHIVED:    { bg: '#FDEDEC', text: '#C0392B', border: '#F1948A' },
};

const statusLabels: Record<string, string> = {
  DRAFT: 'Brouillon', IN_PROGRESS: 'En cours', REVIEW: 'En révision',
  VALIDATED: 'Validé', EXPORTED: 'Exporté', ARCHIVED: 'Archivé',
};

const typeLabels: Record<string, string> = {
  PMU: 'Plan de mesures d’urgence',
  PSI: 'Plan de sécurité incendie',
  PCA: 'Plan de continuité des activités',
  PGC: 'Plan de gestion de crise',
  PRA: 'Plan de reprise des activités',
  PUE: 'Plan d’urgence environnementale',
};

const OPEN_STATUSES = ['DRAFT', 'IN_PROGRESS', 'REVIEW'];
const DAY = 24 * 60 * 60 * 1000;

function fmtDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' });
}

function sinceLabel(value: string) {
  const days = Math.floor((Date.now() - new Date(value).getTime()) / DAY);
  if (days <= 0) return 'aujourd’hui';
  if (days === 1) return 'hier';
  if (days < 30) return `il y a ${days} j`;
  const months = Math.floor(days / 30);
  return months < 12 ? `il y a ${months} mois` : `il y a ${Math.floor(months / 12)} an${months >= 24 ? 's' : ''}`;
}

function deadlineState(p: GlobalProject): 'OVERDUE' | 'SOON' | 'OK' | 'NONE' {
  const d = p.mandate?.dateLimite;
  if (!d || !OPEN_STATUSES.includes(p.status)) return 'NONE';
  const delta = new Date(d).getTime() - Date.now();
  if (delta < 0) return 'OVERDUE';
  if (delta < 14 * DAY) return 'SOON';
  return 'OK';
}

export default function AllProjectsAdminPage() {
  const router = useRouter();
  const { user, isAuthenticated, initAuth } = useAuthStore();

  const [projects, setProjects] = useState<GlobalProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [orgFilter, setOrgFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [onlyAttention, setOnlyAttention] = useState(false);

  useEffect(() => { initAuth(); }, []);

  useEffect(() => {
    if (isAuthenticated) {
      if (user?.role !== 'SUPER_ADMIN') {
        router.push('/dashboard');
        return;
      }
      fetchData();
    } else {
      const token = sessionMarker();
      if (!token) router.push('/login');
    }
  }, [isAuthenticated, user]);

  const fetchData = async () => {
    try {
      const res = await api.get('/organizations/admin/all-projects');
      setProjects(res.data || []);
    } catch (err) {
      console.error(err);
      setError('Impossible de charger les projets.');
    } finally {
      setLoading(false);
    }
  };

  const organizations = useMemo(() => Array.from(
    new Map(projects.map(p => [p.organization.id, p.organization])).values()
  ).sort((a, b) => a.name.localeCompare(b.name, 'fr')), [projects]);

  const years = useMemo(() => Array.from(new Set(projects.map(p => p.year))).sort((a, b) => b - a), [projects]);
  const types = useMemo(() => Array.from(new Set(projects.map(p => p.documentType))).sort(), [projects]);

  const needsAttention = (p: GlobalProject) => {
    const dl = deadlineState(p);
    const stale = OPEN_STATUSES.includes(p.status) && Date.now() - new Date(p.updatedAt).getTime() > 30 * DAY;
    return dl === 'OVERDUE' || dl === 'SOON' || p.status === 'REVIEW' || stale;
  };

  // Base des compteurs : tous les filtres sauf le statut, pour que les compteurs servent de filtre.
  const baseFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter(p =>
      (orgFilter === 'all' || p.organization.id === orgFilter) &&
      (typeFilter === 'all' || p.documentType === typeFilter) &&
      (yearFilter === 'all' || String(p.year) === yearFilter) &&
      (!onlyAttention || needsAttention(p)) &&
      (!q || [p.name, p.client?.name, p.building?.name, p.building?.city, p.organization.name,
        p.user ? `${p.user.firstName} ${p.user.lastName}` : '']
        .some(v => (v || '').toLowerCase().includes(q)))
    );
  }, [projects, orgFilter, typeFilter, yearFilter, search, onlyAttention]);

  const filteredProjects = statusFilter === 'all'
    ? baseFiltered
    : baseFiltered.filter(p => p.status === statusFilter);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of baseFiltered) c[p.status] = (c[p.status] || 0) + 1;
    return c;
  }, [baseFiltered]);

  const attentionCount = useMemo(() => projects.filter(needsAttention).length, [projects]);
  const hasFilters = orgFilter !== 'all' || typeFilter !== 'all' || statusFilter !== 'all' || yearFilter !== 'all' || search || onlyAttention;

  const resetFilters = () => {
    setOrgFilter('all'); setTypeFilter('all'); setStatusFilter('all'); setYearFilter('all'); setSearch(''); setOnlyAttention(false);
  };

  const selectStyle = { border: '1px solid #CED4DA', color: '#2C3E50', backgroundColor: '#FFFFFF' };

  if (loading) {
    return (
      <AppLayout>
        <div className="text-center py-12">
          <p className="text-sm animate-pulse" style={{ color: '#ADB5BD' }}>Chargement...</p>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="mb-5">
        <h2 className="text-2xl font-semibold" style={{ color: '#2C3E50' }}>Tous les projets</h2>
        <p className="text-sm mt-1" style={{ color: '#6C757D' }}>
          Supervision des projets documentaires de toutes les organisations. Lecture seule : seuls les
          projets de votre propre organisation s’ouvrent ; ceux des clients restent confidentiels.
        </p>
      </div>

      {error && (
        <div className="mb-4 px-4 py-3 rounded text-sm" style={{ backgroundColor: '#FDEDEC', color: '#C0392B', border: '1px solid #F1948A' }}>
          {error}
        </div>
      )}

      {/* Compteurs par statut (cliquables) */}
      <div className="flex flex-wrap gap-2 mb-4">
        {[{ key: 'all', label: 'Tous', value: baseFiltered.length, color: '#2C3E50' },
          ...['DRAFT', 'IN_PROGRESS', 'REVIEW', 'VALIDATED', 'EXPORTED', 'ARCHIVED']
            .filter(s => counts[s])
            .map(s => ({ key: s, label: statusLabels[s], value: counts[s], color: statusColors[s].text })),
        ].map(k => {
          const active = statusFilter === k.key;
          return (
            <button key={k.key} type="button" onClick={() => setStatusFilter(k.key)}
              className="rounded-md px-4 py-2.5 text-left"
              style={{
                backgroundColor: '#FFFFFF', minWidth: 110, cursor: 'pointer',
                border: active ? `2px solid ${k.color}` : '1px solid #E9ECEF',
              }}>
              <div className="text-xl font-bold" style={{ color: k.color }}>{k.value}</div>
              <div className="text-xs" style={{ color: '#6C757D' }}>{k.label}</div>
            </button>
          );
        })}
        <button type="button" onClick={() => setOnlyAttention(v => !v)}
          className="rounded-md px-4 py-2.5 text-left"
          title="Échéance dépassée ou dans moins de 14 jours, en révision, ou sans activité depuis 30 jours"
          style={{
            backgroundColor: onlyAttention ? '#FDEDEC' : '#FFFFFF', minWidth: 140, cursor: 'pointer',
            border: onlyAttention ? '2px solid #C0392B' : '1px solid #E9ECEF',
          }}>
          <div className="text-xl font-bold" style={{ color: '#C0392B' }}>{attentionCount}</div>
          <div className="text-xs" style={{ color: '#6C757D' }}>À surveiller</div>
        </button>
      </div>

      {/* Filtres */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <input
          type="search" value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Rechercher un projet, client, bâtiment, ville, responsable…"
          className="text-sm px-3 py-2 rounded focus:outline-none"
          style={{ ...selectStyle, minWidth: 320, flex: '1 1 320px' }}
        />
        <select value={orgFilter} onChange={e => setOrgFilter(e.target.value)} className="text-sm px-3 py-2 rounded focus:outline-none" style={selectStyle}>
          <option value="all">Toutes les organisations</option>
          {organizations.map(org => (
            <option key={org.id} value={org.id}>{org.name}{org.isInternal ? ' (interne)' : ''}</option>
          ))}
        </select>
        <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="text-sm px-3 py-2 rounded focus:outline-none" style={selectStyle}>
          <option value="all">Tous les types</option>
          {types.map(t => <option key={t} value={t}>{t} — {typeLabels[t] || t}</option>)}
        </select>
        <select value={yearFilter} onChange={e => setYearFilter(e.target.value)} className="text-sm px-3 py-2 rounded focus:outline-none" style={selectStyle}>
          <option value="all">Toutes les années</option>
          {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
        </select>
        {hasFilters && (
          <button type="button" onClick={resetFilters} className="text-sm px-3 py-2 rounded"
            style={{ color: '#C0392B', border: '1px solid #F1948A', backgroundColor: '#FFFFFF', cursor: 'pointer' }}>
            Effacer les filtres
          </button>
        )}
      </div>

      <p className="text-xs mb-2" style={{ color: '#6C757D' }}>
        {filteredProjects.length} projet{filteredProjects.length !== 1 ? 's' : ''} affiché{filteredProjects.length !== 1 ? 's' : ''} sur {projects.length} — triés par dernière activité
      </p>

      <div className="rounded-md overflow-x-auto" style={{ border: '1px solid #E9ECEF', backgroundColor: '#FFFFFF' }}>
        <table className="w-full text-sm">
          <thead>
            <tr style={{ backgroundColor: '#F8F9FA' }}>
              {['Projet', 'Organisation', 'Client / Bâtiment', 'Responsable', 'Statut', 'Progression déclarée', 'Échéance', 'Dernière activité'].map(col => (
                <th key={col} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide"
                  style={{ color: '#6C757D', borderBottom: '1px solid #E9ECEF', whiteSpace: 'nowrap' }}>
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredProjects.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm" style={{ color: '#ADB5BD' }}>
                  Aucun projet ne correspond à ces filtres.
                </td>
              </tr>
            )}
            {filteredProjects.map((p, idx) => {
              const sc = statusColors[p.status] || statusColors.DRAFT;
              const openable = !!user?.organizationId && p.organization.id === user.organizationId;
              const dl = deadlineState(p);
              const stale = OPEN_STATUSES.includes(p.status) && Date.now() - new Date(p.updatedAt).getTime() > 30 * DAY;
              return (
                <tr key={p.id}
                  onClick={openable ? () => router.push(`/projects/${p.id}`) : undefined}
                  title={openable ? 'Ouvrir le projet' : 'Projet d’une autre organisation : consultation réservée à ses membres'}
                  style={{ backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8F9FA', cursor: openable ? 'pointer' : 'default' }}>
                  <td className="px-4 py-3" style={{ color: '#2C3E50', fontWeight: 600 }}>
                    {p.name}
                    <div className="text-xs mt-0.5" style={{ color: '#ADB5BD', fontWeight: 400 }}>
                      {p.documentType} — {typeLabels[p.documentType] || p.documentType} · {p.year}
                    </div>
                  </td>
                  <td className="px-4 py-3" style={{ color: '#495057' }}>
                    {p.organization.name}
                    {p.organization.isInternal && (
                      <span className="ml-1.5 text-xs px-1.5 py-0.5 rounded" style={{ backgroundColor: '#2C3E50', color: '#FFFFFF' }}>
                        Interne
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3" style={{ color: '#495057' }}>
                    {p.client?.name || '—'}
                    <div className="text-xs" style={{ color: '#ADB5BD' }}>
                      {p.building?.name || '—'}{p.building?.city ? ` · ${p.building.city}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3" style={{ color: '#6C757D' }}>
                    {p.user ? `${p.user.firstName} ${p.user.lastName}` : '—'}
                    {p.user?.email && <div className="text-xs" style={{ color: '#ADB5BD' }}>{p.user.email}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-xs px-2.5 py-1 rounded-full font-medium"
                      style={{ backgroundColor: sc.bg, color: sc.text, border: `1px solid ${sc.border}`, whiteSpace: 'nowrap' }}>
                      {statusLabels[p.status] || p.status}
                    </span>
                    {p.approvedAt && (
                      <div className="text-xs mt-1" style={{ color: '#ADB5BD' }}>le {fmtDate(p.approvedAt)}</div>
                    )}
                  </td>
                  <td className="px-4 py-3" style={{ color: '#6C757D', minWidth: 120 }}>
                    <div className="flex items-center gap-2">
                      <div style={{ width: 60, height: 6, borderRadius: 3, backgroundColor: '#E9ECEF', overflow: 'hidden' }}>
                        <div style={{ width: `${Math.min(Math.max(p.progress, 0), 100)}%`, height: '100%', backgroundColor: sc.text }} />
                      </div>
                      <span className="text-xs">{p.progress} %</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs" style={{ whiteSpace: 'nowrap' }}>
                    {p.mandate?.dateLimite ? (
                      <span style={{
                        color: dl === 'OVERDUE' ? '#C0392B' : dl === 'SOON' ? '#B9770E' : '#6C757D',
                        fontWeight: dl === 'OVERDUE' || dl === 'SOON' ? 700 : 400,
                      }}>
                        {fmtDate(p.mandate.dateLimite)}
                        {dl === 'OVERDUE' && <div>Dépassée</div>}
                        {dl === 'SOON' && <div>Dans moins de 14 j</div>}
                      </span>
                    ) : <span style={{ color: '#ADB5BD' }}>—</span>}
                  </td>
                  <td className="px-4 py-3 text-xs" style={{ color: stale ? '#C0392B' : '#6C757D', whiteSpace: 'nowrap' }}>
                    {sinceLabel(p.updatedAt)}
                    {stale && <div>Sans activité depuis 30 j</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </AppLayout>
  );
}
