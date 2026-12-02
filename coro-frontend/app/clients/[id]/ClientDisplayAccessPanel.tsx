'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';

interface ClientUserDisplay {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  isActive: boolean;
  displayPermissions?: string[];
  displayBuildingIds?: string[];
}

/** Accès CORO Display (plans d'évacuation des écrans) par compte du portail client. */
export default function ClientDisplayAccessPanel({ clientId }: { clientId: string }) {
  const [users, setUsers] = useState<ClientUserDisplay[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const res = await api.get(`/clients/${clientId}/client-users`);
      setUsers(res.data || []);
    } catch {
      setError('Impossible de charger les comptes du portail.');
    }
  };
  useEffect(() => { load(); }, [clientId]);

  const toggle = async (u: ClientUserDisplay, enabled: boolean) => {
    setBusy(u.id); setError('');
    try {
      await api.put(`/clients/${clientId}/client-users/${u.id}/display-access`, { enabled });
      await load();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Modification impossible.');
    } finally {
      setBusy(null);
    }
  };

  if (users.length === 0 && !error) return null;

  return (
    <div className="rounded-md p-5 mt-6" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
      <h3 className="font-semibold" style={{ color: '#2C3E50' }}>Accès CORO Display</h3>
      <p className="text-xs mt-1 mb-3" style={{ color: '#6C757D' }}>
        Permet au compte de voir, dans le portail, les plans d’évacuation publiés sur les écrans des bâtiments du client
        et de signaler une correction. Le menu « CORO Display » apparaît à sa prochaine connexion.
      </p>
      {error && <p className="text-sm mb-2" style={{ color: '#C0392B' }}>{error}</p>}
      <div className="space-y-2">
        {users.filter(u => u.isActive).map(u => {
          const on = (u.displayPermissions || []).includes('DISPLAY_CLIENT_PLAN_READ');
          return (
            <label key={u.id} className="flex items-center justify-between gap-3 text-sm" style={{ color: '#2C3E50' }}>
              <span>
                {u.firstName} {u.lastName} <span style={{ color: '#ADB5BD' }}>· {u.email}</span>
                {on && <span className="ml-2 text-xs" style={{ color: '#6C757D' }}>({(u.displayBuildingIds || []).length} bâtiment{(u.displayBuildingIds || []).length > 1 ? 's' : ''})</span>}
              </span>
              <input type="checkbox" checked={on} disabled={busy === u.id} onChange={e => toggle(u, e.target.checked)} />
            </label>
          );
        })}
      </div>
    </div>
  );
}
