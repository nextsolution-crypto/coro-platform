'use client';

import { useState, useCallback } from 'react';
import { Plus, Trash2, ChevronUp, ChevronDown, Eye, EyeOff, Settings } from 'lucide-react';

export interface OrgRole {
  id: string;
  roleCode?: string;
  label: string;
  label_en: string;
  note?: string;
  note_en?: string;
  color: string;
  textColor?: string;
  borderColor?: string;
  level: number;
  column: 'left' | 'right' | 'top' | 'full';
  isActive: boolean;
  isSystem: boolean;
  source: 'system' | 'custom';
  order: number;
}

interface Module3OrgChartProps {
  roles: OrgRole[];
  onChange?: (roles: OrgRole[]) => void;
  language?: 'fr' | 'en';
  /** Lecture seule (document approuvé ou en révision) : rôles actifs seulement, sans boutons. */
  readOnly?: boolean;
}

const COLORS = [
  { label: 'Rouge',      value: '#C0392B', text: '#FFFFFF' },
  { label: 'Gris',       value: '#BDC3C7', text: '#2C3E50' },
  { label: 'Vert',       value: '#82B366', text: '#FFFFFF' },
  { label: 'Beige',      value: '#FFE6CC', text: '#2C3E50' },
  { label: 'Blanc',      value: '#FFFFFF',  text: '#2C3E50' },
  { label: 'Bleu',       value: '#2980B9', text: '#FFFFFF' },
  { label: 'Noir',       value: '#2C3E50', text: '#FFFFFF' },
  { label: 'Orange',     value: '#E67E22', text: '#FFFFFF' },
  { label: 'Vert foncé', value: '#1E8449', text: '#FFFFFF' },
  { label: 'Violet',     value: '#8E44AD', text: '#FFFFFF' },
];

function uid() { return Math.random().toString(36).slice(2, 9); }

// ============================================================
// ORGBOX
// ============================================================

const actionBtn = (danger = false): React.CSSProperties => ({
  width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center',
  borderRadius: 4, border: '1px solid #DEE2E6', background: '#FFFFFF',
  color: danger ? '#C0392B' : '#495057', cursor: 'pointer', padding: 0,
});

function OrgBox({
  role, onToggle, onEdit, onDelete, onMoveUp, onMoveDown,
  language, isFirst, isLast, readOnly,
}: {
  role: OrgRole;
  onToggle: (id: string) => void;
  onEdit: (role: OrgRole) => void;
  onDelete: (id: string) => void;
  onMoveUp: (id: string) => void;
  onMoveDown: (id: string) => void;
  language: 'fr' | 'en';
  isFirst: boolean;
  isLast: boolean;
  readOnly?: boolean;
}) {
  const label = language === 'fr' ? role.label : role.label_en;
  const note  = language === 'fr' ? role.note  : role.note_en;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        width: '100%',
        marginBottom: '6px',
      }}
    >
      {/* Boîte colorée */}
      <div style={{
  flex: 1,
  backgroundColor: role.isActive ? role.color : '#F1F3F5',
  color: role.isActive ? (role.textColor || '#FFFFFF') : '#868E96',
  border: role.borderColor
    ? `2px solid ${role.borderColor}`
    : '1px solid rgba(75,85,99,0.3)',
  opacity: role.isActive ? 1 : 0.85,
  borderStyle: role.isActive ? 'solid' : 'dashed',
  borderRadius: '4px',
  padding: '6px 10px',
  textAlign: 'center',
  fontSize: '11px',
  fontWeight: 'bold',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  lineHeight: '1.3',
  minHeight: '44px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
}}>
        {label}
        {!role.isActive && <div style={{ fontSize: '10px', fontWeight: 'normal', textTransform: 'none' }}>(inactif — absent du PDF)</div>}
        {note && (
          <div style={{
            fontSize: '10px',
            fontWeight: 'normal',
            textTransform: 'none',
            opacity: 0.85,
            marginTop: '2px',
          }}>
            {note}
          </div>
        )}
      </div>

      {/* Boutons d'action : toujours visibles, utilisables au doigt (tablette) */}
      {!readOnly && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 32px)', gap: '4px', flexShrink: 0 }}>
          <button type="button" onClick={() => onToggle(role.id)} title={role.isActive ? 'Désactiver' : 'Activer'}
            aria-label={`${role.isActive ? 'Désactiver' : 'Activer'} ${label}`} style={actionBtn()}>
            {role.isActive ? <Eye size={16} /> : <EyeOff size={16} />}
          </button>
          <button type="button" onClick={() => onEdit(role)} title="Modifier" aria-label={`Modifier ${label}`} style={actionBtn()}>
            <Settings size={16} />
          </button>
          <button type="button" onClick={() => onMoveUp(role.id)} disabled={isFirst} title="Monter" aria-label={`Monter ${label}`}
            style={{ ...actionBtn(), opacity: isFirst ? 0.35 : 1, cursor: isFirst ? 'default' : 'pointer' }}>
            <ChevronUp size={16} />
          </button>
          <button type="button" onClick={() => onMoveDown(role.id)} disabled={isLast} title="Descendre" aria-label={`Descendre ${label}`}
            style={{ ...actionBtn(), opacity: isLast ? 0.35 : 1, cursor: isLast ? 'default' : 'pointer' }}>
            <ChevronDown size={16} />
          </button>
          {!role.isSystem && (
            <button type="button" onClick={() => { if (window.confirm(`Supprimer le rôle « ${label} » ?`)) onDelete(role.id); }}
              title="Supprimer" aria-label={`Supprimer ${label}`} style={{ ...actionBtn(true), gridColumn: 'span 2', width: '100%' }}>
              <Trash2 size={16} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================
// MODAL ÉDITION
// ============================================================

function EditRoleModal({
  role, onSave, onClose,
}: {
  role: OrgRole;
  onSave: (updated: OrgRole) => void;
  onClose: () => void;
  language: 'fr' | 'en';
}) {
  const [form, setForm] = useState({ ...role });
  const update = (field: string, value: any) =>
    setForm(f => ({ ...f, [field]: value }));
  const input: React.CSSProperties = { width: '100%', minHeight: 40, border: '1px solid #CED4DA', borderRadius: 4, padding: '8px 10px', fontSize: 14, color: '#2C3E50', background: '#FFFFFF' };
  const lbl: React.CSSProperties = { display: 'block', fontSize: 12, fontWeight: 600, color: '#6C757D', marginBottom: 4 };
  const swatch = (selected: boolean): React.CSSProperties => ({ width: 36, height: 36, borderRadius: 4, cursor: 'pointer', border: selected ? '3px solid #2C3E50' : '1px solid #CED4DA' });

  return (
    <div role="dialog" aria-modal="true" aria-label={role.isSystem ? 'Modifier le rôle' : 'Rôle personnalisé'}
      style={{ position: 'fixed', inset: 0, background: 'rgba(44,62,80,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }}>
      <div style={{ background: '#FFFFFF', border: '1px solid #E9ECEF', borderRadius: 6, width: '100%', maxWidth: 520, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 12px 32px rgba(0,0,0,0.18)' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #E9ECEF' }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#2C3E50' }}>
            {role.isSystem ? 'Modifier le rôle' : 'Rôle personnalisé'}
          </h3>
        </div>
        <div style={{ padding: 20, display: 'grid', gap: 14 }}>
          <div><label style={lbl}>Nom FR *</label>
            <input type="text" value={form.label} style={input} onChange={e => update('label', e.target.value.toUpperCase())} /></div>
          <div><label style={lbl}>Nom EN *</label>
            <input type="text" value={form.label_en} style={input} onChange={e => update('label_en', e.target.value.toUpperCase())} /></div>
          <div><label style={lbl}>Note FR (optionnel)</label>
            <input type="text" value={form.note || ''} placeholder="Sous-titre sous le nom" style={input} onChange={e => update('note', e.target.value)} /></div>
          <div><label style={lbl}>Note EN (optionnel)</label>
            <input type="text" value={form.note_en || ''} style={input} onChange={e => update('note_en', e.target.value)} /></div>
          <div><label style={lbl}>Position</label>
            <select value={form.column} style={input} onChange={e => update('column', e.target.value)}>
              <option value="top">Haut (pleine largeur)</option>
              <option value="left">Colonne gauche — responsabilité du gestionnaire</option>
              <option value="right">Colonne droite — responsabilité du locataire</option>
              <option value="full">Pleine largeur (intermédiaire)</option>
            </select></div>
          <div><label style={lbl}>Couleur</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {COLORS.map(c => (
                <button key={c.value} type="button" aria-label={c.label} title={c.label}
                  onClick={() => { update('color', c.value); update('textColor', c.text); }}
                  style={{ ...swatch(form.color === c.value), backgroundColor: c.value }} />
              ))}
            </div></div>
          <div><label style={lbl}>Couleur de bordure (optionnel)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <button type="button" onClick={() => update('borderColor', undefined)}
                style={{ minHeight: 36, padding: '0 12px', borderRadius: 4, fontSize: 13, cursor: 'pointer', background: '#FFFFFF', color: '#2C3E50', border: !form.borderColor ? '3px solid #2C3E50' : '1px solid #CED4DA' }}>
                Aucune
              </button>
              {['#C0392B', '#2C3E50', '#2980B9', '#1E8449'].map(c => (
                <button key={c} type="button" aria-label={`Bordure ${c}`} onClick={() => update('borderColor', c)}
                  style={{ ...swatch(form.borderColor === c), backgroundColor: c }} />
              ))}
            </div></div>
          <div><label style={lbl}>Aperçu</label>
            <div style={{ backgroundColor: form.color, color: form.textColor || '#FFFFFF', border: form.borderColor ? `2px solid ${form.borderColor}` : '1px solid #DEE2E6', borderRadius: 4, padding: 8, textAlign: 'center', fontSize: 11, fontWeight: 'bold', textTransform: 'uppercase' }}>
              {form.label || 'NOM DU RÔLE'}
              {form.note && <div style={{ fontWeight: 'normal', textTransform: 'none', fontSize: 10, opacity: 0.85 }}>{form.note}</div>}
            </div></div>
        </div>
        <div style={{ padding: '14px 20px', borderTop: '1px solid #E9ECEF', display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose}
            style={{ minHeight: 40, padding: '0 16px', borderRadius: 4, border: '1px solid #DEE2E6', background: '#FFFFFF', color: '#6C757D', fontWeight: 600, cursor: 'pointer' }}>
            Annuler
          </button>
          <button type="button" onClick={() => onSave(form)} disabled={!form.label || !form.label_en}
            style={{ minHeight: 40, padding: '0 16px', borderRadius: 4, border: 0, background: '#C0392B', color: '#FFFFFF', fontWeight: 600, cursor: 'pointer', opacity: !form.label || !form.label_en ? 0.5 : 1 }}>
            Enregistrer
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// COMPOSANT PRINCIPAL
// ============================================================

export default function Module3OrgChart({
  roles, onChange: onChangeProp, language = 'fr', readOnly = false,
}: Module3OrgChartProps) {
  const onChange = useCallback((next: OrgRole[]) => onChangeProp?.(next), [onChangeProp]);

  const [editingRole, setEditingRole] = useState<OrgRole | null>(null);
  const [showInactiveState, setShowInactive] = useState(true);
  const showInactive = readOnly ? false : showInactiveState;
  const isFr = language === 'fr';

  const topRoles   = roles.filter(r => r.column === 'top' && (showInactive || r.isActive)).sort((a,b) => a.order - b.order);
  const fullRoles  = roles.filter(r => r.column === 'full').sort((a,b) => a.order - b.order);
  const leftRoles  = roles.filter(r => r.column === 'left').sort((a,b) => a.order - b.order);
  const rightRoles = roles.filter(r => r.column === 'right').sort((a,b) => a.order - b.order);

  const displayLeft  = showInactive ? leftRoles  : leftRoles.filter(r => r.isActive);
  const displayRight = showInactive ? rightRoles : rightRoles.filter(r => r.isActive);
  const displayFull  = showInactive ? fullRoles  : fullRoles.filter(r => r.isActive);

  const handleToggle = useCallback((id: string) => {
    onChange(roles.map(r => r.id === id ? { ...r, isActive: !r.isActive } : r));
  }, [roles, onChange]);

  const handleMoveUp = useCallback((id: string) => {
    const col = roles.find(r => r.id === id)?.column;
    const colRoles = roles.filter(r => r.column === col).sort((a,b) => a.order - b.order);
    const colIdx = colRoles.findIndex(r => r.id === id);
    if (colIdx <= 0) return;
    const prev = colRoles[colIdx - 1];
    const currOrder = roles.find(r => r.id === id)!.order;
    onChange(roles.map(r => {
      if (r.id === id)      return { ...r, order: prev.order };
      if (r.id === prev.id) return { ...r, order: currOrder };
      return r;
    }));
  }, [roles, onChange]);

  const handleMoveDown = useCallback((id: string) => {
    const col = roles.find(r => r.id === id)?.column;
    const colRoles = roles.filter(r => r.column === col).sort((a,b) => a.order - b.order);
    const colIdx = colRoles.findIndex(r => r.id === id);
    if (colIdx >= colRoles.length - 1) return;
    const next = colRoles[colIdx + 1];
    const currOrder = roles.find(r => r.id === id)!.order;
    onChange(roles.map(r => {
      if (r.id === id)      return { ...r, order: next.order };
      if (r.id === next.id) return { ...r, order: currOrder };
      return r;
    }));
  }, [roles, onChange]);

  const handleDelete   = useCallback((id: string) => {
    onChange(roles.filter(r => r.id !== id));
  }, [roles, onChange]);

  const handleEdit     = useCallback((role: OrgRole) => setEditingRole(role), []);

  const handleSaveEdit = useCallback((updated: OrgRole) => {
    onChange(roles.map(r => r.id === updated.id ? updated : r));
    setEditingRole(null);
  }, [roles, onChange]);

  const handleAddRole = useCallback((column: 'left' | 'right' | 'full') => {
    const maxOrder = Math.max(0, ...roles.map(r => r.order)) + 1;
    const newRole: OrgRole = {
      id: `custom_${uid()}`,
      label: 'NOUVEAU RÔLE',
      label_en: 'NEW ROLE',
      color: '#C0392B',
      textColor: '#FFFFFF',
      level: 3,
      column,
      isActive: true,
      isSystem: false,
      source: 'custom',
      order: maxOrder,
    };
    onChange([...roles, newRole]);
    setEditingRole(newRole);
  }, [roles, onChange]);

  const renderRole = (role: OrgRole, colRoles: OrgRole[]) => {
    const sorted = [...colRoles].sort((a,b) => a.order - b.order);
    const idx = sorted.findIndex(r => r.id === role.id);
    return (
      <OrgBox
        key={role.id}
        role={role}
        onToggle={handleToggle}
        onEdit={handleEdit}
        onDelete={handleDelete}
        onMoveUp={handleMoveUp}
        onMoveDown={handleMoveDown}
        language={language}
        isFirst={idx === 0}
        isLast={idx === sorted.length - 1}
        readOnly={readOnly}
      />
    );
  };

  const addBtn = (col: 'left' | 'right' | 'full') => readOnly ? null : (
    <button
      onClick={() => handleAddRole(col)}
      style={{
        width: '100%',
        minHeight: '36px',
        fontSize: '12px',
        borderRadius: '4px',
        border: '1px dashed #9CA3AF',
        background: 'transparent',
        color: '#9CA3AF',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '4px',
        marginTop: '2px',
      }}
    >
      <Plus size={11} /> Ajouter
    </button>
  );

  return (
    <div>
      {/* En-tête */}
      <div className="mb-4">
        <div className="flex items-start gap-2 mb-1">
          <div className="w-6 h-6 bg-gray-200 rounded flex items-center justify-center
            text-xs font-bold text-gray-500 mt-1 flex-shrink-0">
            3.1
          </div>
          <div>
            <p className="text-sm font-semibold text-gray-500 uppercase tracking-wider">
              {isFr ? 'ORGANIGRAMME DE' : 'ORGANIZATIONAL CHART OF'}
            </p>
            <h2 className="text-2xl font-black text-gray-900 uppercase">
              {isFr ? 'L\'ÉQUIPE D\'URGENCE' : 'THE EMERGENCY TEAM'}
            </h2>
          </div>
        </div>
        <div className="h-0.5 bg-red-600 mt-1 mb-4" />
      </div>

      {/* Contrôles */}
      {!readOnly && <div className="flex items-center gap-3 mb-4 flex-wrap">
        <button onClick={() => setShowInactive(!showInactive)}
          className="flex items-center gap-1.5 text-xs px-3 rounded border transition-colors"
          style={{ minHeight: 40, borderColor: '#DEE2E6', color: '#2C3E50', background: showInactive ? '#F8F9FA' : '#FFFFFF' }}>
          {showInactive ? <Eye size={12} /> : <EyeOff size={12} />}
          {showInactive ? 'Masquer rôles inactifs' : 'Afficher rôles inactifs'}
        </button>
        <span className="text-gray-600 text-xs">|</span>
        <button onClick={() => handleAddRole('left')}
          className="flex items-center gap-1.5 text-xs px-3 rounded border transition-colors"
          style={{ minHeight: 40, borderColor: '#DEE2E6', color: '#2C3E50', background: '#FFFFFF' }}>
          <Plus size={12} /> Ajouter colonne gauche
        </button>
        <button onClick={() => handleAddRole('right')}
          className="flex items-center gap-1.5 text-xs px-3 rounded border transition-colors"
          style={{ minHeight: 40, borderColor: '#DEE2E6', color: '#2C3E50', background: '#FFFFFF' }}>
          <Plus size={12} /> Ajouter colonne droite
        </button>
        <button onClick={() => handleAddRole('full')}
          className="flex items-center gap-1.5 text-xs px-3 rounded border transition-colors"
          style={{ minHeight: 40, borderColor: '#DEE2E6', color: '#2C3E50', background: '#FFFFFF' }}>
          <Plus size={12} /> Ajouter pleine largeur
        </button>
      </div>}

      {/* Légende */}
      {!readOnly && <div className="flex gap-4 mb-4 text-xs text-gray-500 flex-wrap">
        <span className="flex items-center gap-1"><Eye size={11} /> Actif</span>
        <span className="flex items-center gap-1"><EyeOff size={11} /> Inactif</span>
        <span className="flex items-center gap-1"><Settings size={11} /> Modifier</span>
        <span className="flex items-center gap-1 text-red-400">
          <Trash2 size={11} /> Supprimer (personnalisés seulement)
        </span>
      </div>}

      {/* ORGANIGRAMME — CSS inline pur */}
      <div style={{
        border: '1px solid #D1D5DB',
        borderRadius: '8px',
        padding: '10px',
        background: '#FFFFFF',
        boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
      }}>

        {/* TOP */}
        <div style={{ marginBottom: '8px' }}>
          {topRoles.map(r => renderRole(r, topRoles))}
        </div>

        {/* FULL */}
        {displayFull.length > 0 && (
          <div style={{
            borderTop: '1px solid #E5E7EB',
            paddingTop: '8px',
            marginBottom: '8px',
          }}>
            {displayFull.map(r => renderRole(r, fullRoles))}
          </div>
        )}

        {/* COLONNES */}
        {(displayLeft.length > 0 || displayRight.length > 0) && (
          <div style={{ borderTop: '1px solid #E5E7EB', paddingTop: '8px' }}>

            {/* Headers colonnes */}
            {displayRight.length > 0 && (
              <div style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '8px',
                marginBottom: '8px',
              }}>
                <div style={{
                  textAlign: 'center',
                  fontSize: '11px',
                  fontWeight: '600',
                  color: '#6B7280',
                  background: '#F3F4F6',
                  borderRadius: '4px',
                  padding: '3px 0',
                }}>
                  {isFr ? 'Responsabilité du gestionnaire' : 'Management responsibility'}
                </div>
                <div style={{
                  textAlign: 'center',
                  fontSize: '11px',
                  fontWeight: '600',
                  color: '#6B7280',
                  background: '#F3F4F6',
                  borderRadius: '4px',
                  padding: '3px 0',
                }}>
                  {isFr ? 'Responsabilité du locataire' : 'Tenant responsibility'}
                </div>
              </div>
            )}

            {/* Deux colonnes indépendantes */}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>

              {/* Colonne GAUCHE */}
              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0px' }}>
    {displayLeft.map(r => renderRole(r, leftRoles))}
    {addBtn('left')}
  </div>
  {displayRight.length > 0 && (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0px' }}>
      {displayRight.map(r => renderRole(r, rightRoles))}
      {addBtn('right')}
    </div>
  )}
</div>

            </div>
          </div>
        )}
      </div>

      {/* Modal */}
      {editingRole && (
        <EditRoleModal
          role={editingRole}
          onSave={handleSaveEdit}
          onClose={() => setEditingRole(null)}
          language={language}
        />
      )}
    </div>
  );
}