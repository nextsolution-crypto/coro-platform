'use client';

import { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';
import { PROCEDURE_ACTIVATION_RULES, PROCEDURE_RULE_GROUPS, PROCEDURE_DOCUMENT_TYPES } from '@/lib/procedure-activation-rules';
import { Plus, Trash2, ChevronDown, ChevronUp, ArrowLeft, Save } from 'lucide-react';

// ============================================================
// TYPES
// ============================================================

interface ProcedureStep {
  id: string;
  textFR: string;
  textEN: string;
  isBold?: boolean;
  isRed?: boolean;
  isCommentable?: boolean;
  isList?: boolean;
  subSteps?: ProcedureStep[];
}

interface RoleSection {
  roleCode: string;
  roleLabelFR: string;
  roleLabelEN: string;
  headerColor: string;
  steps: ProcedureStep[];
}

interface ProcedureContent {
  id: string;
  code: string;
  titleFR: string;
  titleEN: string;
  headerColor: string;
  icon?: string;
  phase?: string;
  activationRule: string;
  documentTypes: string[];
  directivesGenerales?: ProcedureStep[];
  roleSections: RoleSection[];
}

// ============================================================
// HELPERS
// ============================================================

function generateId() {
  return `step_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// ============================================================
// COMPOSANT ÉTAPE
// ============================================================

function StepEditor({
  step,
  onUpdate,
  onDelete,
  depth = 0,
}: {
  step: ProcedureStep;
  onUpdate: (updated: ProcedureStep) => void;
  onDelete: () => void;
  depth?: number;
}) {
  const [expanded, setExpanded] = useState(true);

  const addSubStep = () => {
    onUpdate({
      ...step,
      subSteps: [...(step.subSteps || []), {
        id: generateId(), textFR: '', textEN: '', isList: true,
      }],
    });
  };

  const updateSubStep = (idx: number, updated: ProcedureStep) => {
    const subSteps = [...(step.subSteps || [])];
    subSteps[idx] = updated;
    onUpdate({ ...step, subSteps });
  };

  const deleteSubStep = (idx: number) => {
    const subSteps = (step.subSteps || []).filter((_, i) => i !== idx);
    onUpdate({ ...step, subSteps });
  };

  return (
    <div className="rounded mb-2" style={{
      border: '1px solid #E9ECEF',
      marginLeft: depth > 0 ? 'clamp(8px, 2vw, 24px)' : '0',
      backgroundColor: depth > 0 ? '#F8F9FA' : '#FFFFFF',
    }}>
      <div className="p-3">
        <div className="flex items-start gap-2 mb-2">
          <button onClick={() => setExpanded(!expanded)} className="flex-shrink-0 mt-1">
            {expanded ? <ChevronUp size={14} style={{ color: '#ADB5BD' }} /> : <ChevronDown size={14} style={{ color: '#ADB5BD' }} />}
          </button>
          <div className="flex-1 min-w-0 grid grid-cols-1 lg:grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Texte FR</label>
              <textarea
                value={step.textFR}
                onChange={e => onUpdate({ ...step, textFR: e.target.value })}
                rows={2}
                className="w-full text-sm rounded px-2 py-1.5 focus:outline-none resize-vertical"
                style={{ border: '1px solid #DEE2E6', color: '#2C3E50' }}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Texte EN</label>
              <textarea
                value={step.textEN}
                onChange={e => onUpdate({ ...step, textEN: e.target.value })}
                rows={2}
                className="w-full text-sm rounded px-2 py-1.5 focus:outline-none resize-vertical"
                style={{ border: '1px solid #DEE2E6', color: '#2C3E50' }}
              />
            </div>
          </div>
          <button onClick={onDelete} className="flex-shrink-0 mt-1 p-1 rounded transition-colors"
            style={{ color: '#ADB5BD' }}
            onMouseEnter={e => e.currentTarget.style.color = '#C0392B'}
            onMouseLeave={e => e.currentTarget.style.color = '#ADB5BD'}>
            <Trash2 size={14} />
          </button>
        </div>

        {expanded && (
          <div className="flex flex-wrap gap-3 ml-0 sm:ml-6">
            {[
              { key: 'isBold', label: 'Gras' },
              { key: 'isRed', label: 'Rouge' },
              { key: 'isCommentable', label: 'Commentable' },
              { key: 'isList', label: 'Liste' },
            ].map(({ key, label }) => (
              <label key={key} className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!(step as any)[key]}
                  onChange={e => onUpdate({ ...step, [key]: e.target.checked })}
                  style={{ accentColor: '#C0392B' }}
                />
                <span className="text-xs" style={{ color: '#495057' }}>{label}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      {/* Sous-étapes */}
      {expanded && (
        <div className="px-3 pb-3 ml-0 sm:ml-6">
          {(step.subSteps || []).map((sub, idx) => (
            <StepEditor
              key={sub.id}
              step={sub}
              onUpdate={u => updateSubStep(idx, u)}
              onDelete={() => deleteSubStep(idx)}
              depth={depth + 1}
            />
          ))}
          <button
            onClick={addSubStep}
            className="text-xs flex items-center gap-1 mt-1 transition-colors"
            style={{ color: '#ADB5BD' }}
            onMouseEnter={e => e.currentTarget.style.color = '#2C3E50'}
            onMouseLeave={e => e.currentTarget.style.color = '#ADB5BD'}
          >
            <Plus size={12} /> Ajouter une sous-étape
          </button>
        </div>
      )}
    </div>
  );
}

// ============================================================
// COMPOSANT SECTION DE RÔLE
// ============================================================

function RoleSectionEditor({
  section,
  onUpdate,
  onDelete,
}: {
  section: RoleSection;
  onUpdate: (updated: RoleSection) => void;
  onDelete: () => void;
}) {
  const [expanded, setExpanded] = useState(true);

  const addStep = () => {
    onUpdate({
      ...section,
      steps: [...section.steps, { id: generateId(), textFR: '', textEN: '' }],
    });
  };

  const updateStep = (idx: number, updated: ProcedureStep) => {
    const steps = [...section.steps];
    steps[idx] = updated;
    onUpdate({ ...section, steps });
  };

  const deleteStep = (idx: number) => {
    onUpdate({ ...section, steps: section.steps.filter((_, i) => i !== idx) });
  };

  return (
    <div className="rounded-md mb-4" style={{ border: '1px solid #DEE2E6' }}>
      {/* Header section rôle */}
      <div className="flex items-start justify-between gap-3 px-3 sm:px-4 py-3 rounded-t-md"
        style={{ backgroundColor: '#F8F9FA', borderLeft: `4px solid ${section.headerColor}` }}>
        <button onClick={() => setExpanded(!expanded)} className="flex items-start gap-2 flex-1 min-w-0 text-left">
          {expanded ? <ChevronUp size={14} style={{ color: '#ADB5BD' }} /> : <ChevronDown size={14} style={{ color: '#ADB5BD' }} />}
          <span className="text-sm font-bold break-words" style={{ color: '#2C3E50' }}>
            {section.roleCode} — {section.roleLabelFR}
          </span>
          <span className="hidden sm:inline text-xs whitespace-nowrap" style={{ color: '#ADB5BD' }}>({section.steps.length} étapes)</span>
        </button>
        <button onClick={onDelete} className="p-1 rounded transition-colors"
          style={{ color: '#ADB5BD' }}
          onMouseEnter={e => e.currentTarget.style.color = '#C0392B'}
          onMouseLeave={e => e.currentTarget.style.color = '#ADB5BD'}>
          <Trash2 size={14} />
        </button>
      </div>

      {expanded && (
        <div className="p-4">
          {/* Infos du rôle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 mb-4">
            <div>
              <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Code rôle</label>
              <input type="text" value={section.roleCode}
                onChange={e => onUpdate({ ...section, roleCode: e.target.value })}
                className="w-full text-sm rounded px-2 py-1.5 focus:outline-none"
                style={{ border: '1px solid #DEE2E6', color: '#2C3E50' }} />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Label FR</label>
              <input type="text" value={section.roleLabelFR}
                onChange={e => onUpdate({ ...section, roleLabelFR: e.target.value })}
                className="w-full text-sm rounded px-2 py-1.5 focus:outline-none"
                style={{ border: '1px solid #DEE2E6', color: '#2C3E50' }} />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Label EN</label>
              <input type="text" value={section.roleLabelEN}
                onChange={e => onUpdate({ ...section, roleLabelEN: e.target.value })}
                className="w-full text-sm rounded px-2 py-1.5 focus:outline-none"
                style={{ border: '1px solid #DEE2E6', color: '#2C3E50' }} />
            </div>
          </div>

          {/* Étapes */}
          {section.steps.map((step, idx) => (
            <StepEditor
              key={step.id}
              step={step}
              onUpdate={u => updateStep(idx, u)}
              onDelete={() => deleteStep(idx)}
            />
          ))}

          <button onClick={addStep}
            className="flex items-center gap-1.5 text-sm mt-2 px-3 py-1.5 rounded transition-colors"
            style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
            onMouseEnter={e => e.currentTarget.style.borderColor = '#C0392B'}
            onMouseLeave={e => e.currentTarget.style.borderColor = '#DEE2E6'}>
            <Plus size={13} /> Ajouter une étape
          </button>
        </div>
      )}
    </div>
  );
}

// ============================================================
// PAGE PRINCIPALE
// ============================================================

export default function ProcedureEditPage() {
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;
  const { user, isAuthenticated, initAuth } = useAuthStore();

  const [content, setContent] = useState<ProcedureContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [overrides, setOverrides] = useState(0);
  const [confirmRetire, setConfirmRetire] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { initAuth(); }, []);

  useEffect(() => {
    if (isAuthenticated && user?.role === 'SUPER_ADMIN' && id) fetchData();
    else if (isAuthenticated && user?.role !== 'SUPER_ADMIN') router.push('/dashboard');
  }, [isAuthenticated, user, id]);

  const fetchData = async () => {
    try {
      // Modèle CORO commun, jamais la version personnalisée d'une organisation.
      const res = await api.get(`/procedures/${id}/default`);
      setContent(res.data.content as ProcedureContent);
      setIsActive(res.data.isActive !== false);
      setOverrides(res.data.overrides || 0);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const handleSave = async () => {
    if (!content) return;
    if (!content.documentTypes || content.documentTypes.length === 0) {
      setError('Choisissez au moins un type de document.');
      return;
    }
    if (!PROCEDURE_ACTIVATION_RULES[content.activationRule]) {
      setError('Choisissez une condition d’inclusion valide.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.put(`/procedures/${id}/default`, { content });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  };

  const addRoleSection = () => {
    if (!content) return;
    setContent({
      ...content,
      roleSections: [...content.roleSections, {
        roleCode: 'NOUVEAU',
        roleLabelFR: 'Nouveau rôle',
        roleLabelEN: 'New role',
        headerColor: '#7F8C8D',
        steps: [],
      }],
    });
  };

  const updateRoleSection = (idx: number, updated: RoleSection) => {
    if (!content) return;
    const roleSections = [...content.roleSections];
    roleSections[idx] = updated;
    setContent({ ...content, roleSections });
  };

  const deleteRoleSection = (idx: number) => {
    if (!content) return;
    setContent({ ...content, roleSections: content.roleSections.filter((_, i) => i !== idx) });
  };

  const addDirective = () => {
    if (!content) return;
    setContent({
      ...content,
      directivesGenerales: [...(content.directivesGenerales || []), {
        id: generateId(), textFR: '', textEN: '', isBold: false,
      }],
    });
  };

  const updateDirective = (idx: number, updated: ProcedureStep) => {
    if (!content) return;
    const directives = [...(content.directivesGenerales || [])];
    directives[idx] = updated;
    setContent({ ...content, directivesGenerales: directives });
  };

  const deleteDirective = (idx: number) => {
    if (!content) return;
    setContent({ ...content, directivesGenerales: (content.directivesGenerales || []).filter((_, i) => i !== idx) });
  };

  if (loading) {
    return <AppLayout><div className="text-center py-12"><p className="text-sm animate-pulse" style={{ color: '#ADB5BD' }}>Chargement...</p></div></AppLayout>;
  }

  if (!content) {
    return <AppLayout><div className="text-center py-12"><p className="text-sm" style={{ color: '#C0392B' }}>Procédure introuvable.</p></div></AppLayout>;
  }

  return (
    <AppLayout>
      {/* En-tête */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 mb-8">
        <div className="flex items-start gap-3 min-w-0">
          <button onClick={() => router.push('/admin/procedures')}
            className="p-2 rounded transition-colors"
            style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
            <ArrowLeft size={16} />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold font-mono px-2 py-0.5 rounded"
                style={{ backgroundColor: '#F8F9FA', color: '#6C757D', border: '1px solid #DEE2E6' }}>
                {content.code}
              </span>
              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: content.headerColor }} />
            </div>
            <h2 className="text-xl font-semibold mt-1 break-words" style={{ color: '#2C3E50' }}>{content.titleFR}</h2>
            <p className="text-sm break-words" style={{ color: '#ADB5BD' }}>{content.titleEN}</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 w-full xl:w-auto">
          {error && <p className="text-sm" style={{ color: '#C0392B' }}>{error}</p>}
          {saved && <p className="text-sm" style={{ color: '#27AE60' }}>✓ Sauvegardé</p>}
          {isActive ? (
            confirmRetire ? (
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 px-3 py-2 rounded text-sm"
                style={{ backgroundColor: '#FDEDEC', border: '1px solid #F1948A', color: '#2C3E50' }}>
                <span>Retirer de la bibliothèque ? Elle ne sera plus incluse dans les nouveaux plans (réversible).</span>
                <button type="button" disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await api.delete(`/procedures/${id}/default`);
                      setIsActive(false);
                      setConfirmRetire(false);
                    } catch (err: any) {
                      setError(err.response?.data?.message || 'Erreur lors du retrait.');
                    } finally { setBusy(false); }
                  }}
                  className="px-3 py-1 rounded text-white text-sm" style={{ backgroundColor: '#C0392B' }}>
                  Retirer
                </button>
                <button type="button" onClick={() => setConfirmRetire(false)}
                  className="px-3 py-1 rounded text-sm" style={{ border: '1px solid #DEE2E6', color: '#6C757D', backgroundColor: '#FFFFFF' }}>
                  Annuler
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmRetire(true)}
                className="w-full sm:w-auto justify-center flex items-center gap-2 px-3 py-2 rounded text-sm transition-colors"
                style={{ border: '1px solid #DEE2E6', color: '#C0392B' }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#FDEDEC'}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                Retirer de la bibliothèque
              </button>
            )
          ) : (
            <button type="button" disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api.post(`/procedures/${id}/default/restore`);
                  setIsActive(true);
                } catch (err: any) {
                  setError(err.response?.data?.message || 'Erreur lors de la remise en service.');
                } finally { setBusy(false); }
              }}
              className="w-full sm:w-auto justify-center flex items-center gap-2 px-3 py-2 rounded text-sm"
              style={{ border: '1px solid #A9DFBF', color: '#1E8449', backgroundColor: '#EAFAF1' }}>
              Remettre dans la bibliothèque
            </button>
          )}
          <button onClick={handleSave} disabled={saving}
            className="w-full sm:w-auto justify-center flex items-center gap-2 px-4 py-2 rounded text-white text-sm font-medium disabled:opacity-50"
            style={{ backgroundColor: '#C0392B' }}
            onMouseEnter={e => { if (!saving) e.currentTarget.style.backgroundColor = '#A93226'; }}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = '#C0392B'}>
            <Save size={14} />
            {saving ? 'Sauvegarde...' : 'Sauvegarder'}
          </button>
        </div>
      </div>

      {!isActive && (
        <div className="rounded p-3 mb-4 text-sm" style={{ backgroundColor: '#F8F9FA', color: '#6C757D', border: '1px solid #DEE2E6' }}>
          Procédure retirée : elle n’est plus proposée ni incluse dans les plans générés. Son contenu et les personnalisations sont conservés.
        </div>
      )}
      <p className="text-xs mb-4" style={{ color: '#6C757D' }}>
        Vous modifiez le <strong>modèle CORO</strong> commun. Il s’applique aux prochains plans générés.
        {overrides > 0
          ? ` ${overrides} personnalisation${overrides > 1 ? 's' : ''} (organisation ou projet) de cette procédure reste${overrides > 1 ? 'nt' : ''} prioritaire${overrides > 1 ? 's' : ''} et ne ${overrides > 1 ? 'sont' : 'est'} pas modifiée${overrides > 1 ? 's' : ''}.`
          : ' Aucune organisation ne l’a personnalisée.'}
      </p>

      {/* Infos générales */}
      <div className="rounded-md p-4 sm:p-6 mb-6" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
        <h3 className="font-semibold mb-4" style={{ color: '#2C3E50' }}>Informations générales</h3>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Titre FR</label>
            <input type="text" value={content.titleFR}
              onChange={e => setContent({ ...content, titleFR: e.target.value })}
              className="w-full text-sm rounded px-3 py-2 focus:outline-none"
              style={{ border: '1px solid #DEE2E6', color: '#2C3E50' }} />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Titre EN</label>
            <input type="text" value={content.titleEN}
              onChange={e => setContent({ ...content, titleEN: e.target.value })}
              className="w-full text-sm rounded px-3 py-2 focus:outline-none"
              style={{ border: '1px solid #DEE2E6', color: '#2C3E50' }} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Couleur (hex)</label>
            <div className="flex items-center gap-2">
              <input type="color" value={content.headerColor}
                onChange={e => setContent({ ...content, headerColor: e.target.value })}
                className="w-10 h-9 rounded cursor-pointer border-0" />
              <input type="text" value={content.headerColor}
                onChange={e => setContent({ ...content, headerColor: e.target.value })}
                className="flex-1 text-sm rounded px-3 py-2 focus:outline-none font-mono"
                style={{ border: '1px solid #DEE2E6', color: '#2C3E50' }} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Icône (emoji)</label>
            <input type="text" value={content.icon || ''}
              onChange={e => setContent({ ...content, icon: e.target.value })}
              className="w-full text-sm rounded px-3 py-2 focus:outline-none"
              style={{ border: '1px solid #DEE2E6', color: '#2C3E50' }} />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Phase</label>
            <input type="text" value={content.phase || ''}
              onChange={e => setContent({ ...content, phase: e.target.value })}
              placeholder="ex: alerte, alarme..."
              className="w-full text-sm rounded px-3 py-2 focus:outline-none"
              style={{ border: '1px solid #DEE2E6', color: '#2C3E50' }} />
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
          <div>
            <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Incluse automatiquement quand…</label>
            <select value={PROCEDURE_ACTIVATION_RULES[content.activationRule] ? content.activationRule : ''}
              onChange={e => setContent({ ...content, activationRule: e.target.value })}
              className="w-full text-sm rounded px-3 py-2 focus:outline-none"
              style={{ border: `1px solid ${PROCEDURE_ACTIVATION_RULES[content.activationRule] ? '#DEE2E6' : '#C0392B'}`, color: '#2C3E50', backgroundColor: '#FFFFFF' }}>
              {!PROCEDURE_ACTIVATION_RULES[content.activationRule] && (
                <option value="" disabled>Règle inconnue ({content.activationRule || 'aucune'}) — à corriger</option>
              )}
              {PROCEDURE_RULE_GROUPS.map(g => (
                <optgroup key={g.label} label={g.label}>
                  {g.keys.map(k => <option key={k} value={k}>{PROCEDURE_ACTIVATION_RULES[k]}</option>)}
                </optgroup>
              ))}
            </select>
            <p className="text-xs mt-1" style={{ color: '#ADB5BD' }}>Selon la configuration du bâtiment ou du plan. Le conseiller peut toujours l’ajouter ou la retirer manuellement dans un projet.</p>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1 uppercase" style={{ color: '#6C757D' }}>Types de document</label>
            <div className="flex flex-wrap gap-3 pt-1.5">
              {PROCEDURE_DOCUMENT_TYPES.map(t => {
                const list = content.documentTypes || [];
                return (
                  <label key={t} className="flex items-center gap-1.5 text-sm" style={{ color: '#2C3E50' }}>
                    <input type="checkbox" checked={list.includes(t)}
                      onChange={e => setContent({ ...content, documentTypes: e.target.checked ? [...list, t] : list.filter(x => x !== t) })} />
                    {t}
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Directives générales */}
      <div className="rounded-md p-4 sm:p-6 mb-6" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <h3 className="font-semibold" style={{ color: '#2C3E50' }}>Directives générales</h3>
          <button onClick={addDirective}
            className="w-full sm:w-auto justify-center flex items-center gap-1.5 text-sm px-3 py-1.5 rounded transition-colors"
            style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
            onMouseEnter={e => e.currentTarget.style.borderColor = '#C0392B'}
            onMouseLeave={e => e.currentTarget.style.borderColor = '#DEE2E6'}>
            <Plus size={13} /> Ajouter
          </button>
        </div>
        {(content.directivesGenerales || []).length === 0 && (
          <p className="text-sm" style={{ color: '#ADB5BD' }}>Aucune directive générale pour cette procédure.</p>
        )}
        {(content.directivesGenerales || []).map((step, idx) => (
          <StepEditor key={step.id} step={step}
            onUpdate={u => updateDirective(idx, u)}
            onDelete={() => deleteDirective(idx)} />
        ))}
      </div>

      {/* Sections de rôles */}
      <div className="rounded-md p-4 sm:p-6 mb-6" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <h3 className="font-semibold" style={{ color: '#2C3E50' }}>
            Sections de rôles ({content.roleSections.length})
          </h3>
          <button onClick={addRoleSection}
            className="w-full sm:w-auto justify-center flex items-center gap-1.5 text-sm px-3 py-1.5 rounded transition-colors"
            style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
            onMouseEnter={e => e.currentTarget.style.borderColor = '#C0392B'}
            onMouseLeave={e => e.currentTarget.style.borderColor = '#DEE2E6'}>
            <Plus size={13} /> Ajouter un rôle
          </button>
        </div>
        {content.roleSections.map((section, idx) => (
          <RoleSectionEditor key={`${section.roleCode}-${idx}`} section={section}
            onUpdate={u => updateRoleSection(idx, u)}
            onDelete={() => deleteRoleSection(idx)} />
        ))}
      </div>

    </AppLayout>
  );
}