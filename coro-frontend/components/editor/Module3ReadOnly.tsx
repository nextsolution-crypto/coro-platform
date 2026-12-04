'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import Module3OrgChart, { OrgRole } from './Module3OrgChart';
import { shiftLabel } from '@/lib/module3-shifts';

/**
 * Module 3 en lecture seule (document approuvé ou en révision) : organigramme
 * et liste des membres tels qu'ils figurent au PDF (rôles actifs seulement).
 */
export default function Module3ReadOnly({
  projectId,
  fallbackRoles,
  fallbackMembers,
  language = 'fr',
}: {
  projectId: string;
  fallbackRoles: OrgRole[];
  fallbackMembers: any[];
  language?: 'fr' | 'en';
}) {
  const [roles, setRoles] = useState<OrgRole[]>(fallbackRoles);
  const [members, setMembers] = useState<any[]>(fallbackMembers);
  const isFr = language === 'fr';

  useEffect(() => {
    api
      .get(`/projects/${projectId}/module3`)
      .then((res) => {
        const saved = res.data?.module3;
        if (saved?.orgRoles?.length) {
          setRoles(saved.orgRoles);
          setMembers(saved.members || []);
        }
      })
      .catch(() => undefined);
  }, [projectId]);

  const hasWeekend = members.some((m) => m.schedule === 'weekend' && (m.personneDesignee || m.substitut));
  const visible = members.filter((m) => hasWeekend || m.schedule !== 'weekend');
  const cell: React.CSSProperties = { border: '1px solid #DEE2E6', padding: '6px 8px', textAlign: 'left', verticalAlign: 'top' };

  return (
    <div className="space-y-4">
      <section className="rounded-md p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
        <Module3OrgChart roles={roles} language={language} readOnly />
      </section>
      {visible.length > 0 && (
        <section className="rounded-md p-5" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
          <h3 className="mb-3 font-semibold" style={{ color: '#2C3E50' }}>
            {isFr ? 'Liste des membres de l’équipe d’urgence' : 'Emergency team member list'}
          </h3>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, color: '#2C3E50' }}>
              <thead>
                <tr style={{ background: '#F8F9FA' }}>
                  {(isFr ? ['Rôle', 'Horaire', 'Quart', 'Personne désignée', 'Substitut'] : ['Role', 'Schedule', 'Shift', 'Designated person', 'Substitute']).map((h) => (
                    <th key={h} style={cell}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((m) => (
                  <tr key={m.id}>
                    <td style={{ ...cell, fontWeight: 600 }}>{isFr ? m.roleLabel : m.roleLabel_en}</td>
                    <td style={cell}>{m.schedule === 'weekend' ? (isFr ? 'Fin de semaine' : 'Weekend') : (isFr ? 'Semaine' : 'Weekday')}</td>
                    <td style={cell}>{shiftLabel(m, language)}</td>
                    <td style={cell}>{m.personneDesignee || '—'}</td>
                    <td style={cell}>{m.substitut || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
