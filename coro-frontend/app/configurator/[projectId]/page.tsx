'use client';
import { sessionMarker } from '@/lib/session';

import { useState, useEffect, useRef } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import MapPicker from '@/components/MapPicker';
import DangerousSubstanceSearch from '@/components/configurator/DangerousSubstanceSearch';

interface SchemaField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'boolean' | 'checkbox_group' | 'date' | 'time';
  options?: string[];
  checkboxOptions?: string[];
}

interface Field {
  key: string;
  label: string;
  type: 'boolean' | 'text' | 'number' | 'select' | 'dynamic_list' | 'checkbox_group' | 'date' | 'schedule_grid';
  options?: string[];
  checkboxOptions?: string[];
  schema?: SchemaField[];
  tooltip?: string;
}

interface Section {
  id: string;
  title: string;
  icon: string;
  fields: Field[];
}

interface ValidationResult {
  type: 'INFO' | 'RECOMMANDATION' | 'AVERTISSEMENT' | 'ERREUR' | 'CRITIQUE';
  code: string;
  message: string;
  reference?: string;
}

interface ProfilReglementaire {
  referentielCNB: string;
  referentielAnnee: string;
  codeSurveillance: string;
  periodeTransitoire: string;
  exceptionS1001: string;
  psiRequis: 'OUI' | 'EXEMPTE' | 'VERIFICATION_REQUISE';
  psiRaisonCode: string;
  psiRaisonMessage: string;
  frequenceExercices: string;
  frequenceExercicesBase: string;
}

interface AnalysisResult {
  rolesActives: string[];
  rolesRecommandes: string[];
  proceduresActives: string[];
  sectionsDocument: string[];
  validations: ValidationResult[];
  score: number;
  scoreCompletude: number;
  champsObligatoiresManquants?: { key: string; label: string }[];
  profilReglementaire?: ProfilReglementaire;
}

const validationStyles: Record<string, { bg: string; text: string; border: string; icon: string }> = {
  INFO:           { bg: '#EBF5FB', text: '#2980B9', border: '#AED6F1', icon: 'ℹ' },
  RECOMMANDATION: { bg: '#F4ECF7', text: '#8E44AD', border: '#D2B4DE', icon: '💡' },
  AVERTISSEMENT:  { bg: '#FEF9E7', text: '#F39C12', border: '#FAD7A0', icon: '⚠' },
  ERREUR:         { bg: '#FDEDEC', text: '#C0392B', border: '#F1948A', icon: '✖' },
  CRITIQUE:       { bg: '#FADBD8', text: '#922B21', border: '#F1948A', icon: '🚨' },
};

// ── Normalisation province ───────────────────────────────────

function normalizeProvince(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (v === 'qc' || v === 'québec' || v === 'quebec') return 'Quebec';
  if (v === 'on' || v === 'ontario') return 'Ontario';
  if (v === 'ab' || v === 'alberta') return 'Alberta';
  return raw; // valeur inconnue, laissée telle quelle (le select affichera vide)
}

function hasValue(value: any): boolean {
  return value !== undefined && value !== null && value !== '';
}

function parseOptionalNumber(raw: string): number | '' {
  if (raw === '') return '';
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : '';
}

function isFilled(value: any, type?: Field['type']): boolean {
  if (type === 'boolean') return value === true || value === false;
  if (Array.isArray(value)) return value.length > 0;
  return hasValue(value);
}

// ── DynamicListEditor ────────────────────────────────────────

function DynamicListEditor({ field, items, onChange, autoExpandIdx }: {
  field: Field;
  items: any[];
  onChange: (items: any[]) => void;
  autoExpandIdx?: number | null;
}) {
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  useEffect(() => {
    if (autoExpandIdx !== null && autoExpandIdx !== undefined) {
      setExpandedIdx(autoExpandIdx);
    }
  }, [autoExpandIdx]);
  const schema = field.schema || [];

  const initItem = () => {
    const item: Record<string, any> = {};
    schema.forEach(f => {
      if (f.type === 'boolean') item[f.key] = false;
      else if (f.type === 'number') item[f.key] = '';
      else item[f.key] = '';
    });
    return item;
  };

  const handleAdd = () => {
    const newItems = [...items, initItem()];
    onChange(newItems);
    setExpandedIdx(newItems.length - 1);
  };

  const handleUpdate = (idx: number, key: string, value: any) => {
    const updated = [...items];
    updated[idx] = { ...updated[idx], [key]: value };
    onChange(updated);
  };

  const handleDelete = (idx: number) => {
    onChange(items.filter((_, i) => i !== idx));
    if (expandedIdx === idx) setExpandedIdx(null);
    else if (expandedIdx !== null && expandedIdx > idx) setExpandedIdx(expandedIdx - 1);
  };

  const getSummary = (item: any) => {
    const base = schema.filter(sf =>
      sf.type === 'boolean'
        ? item[sf.key] === true
        : hasValue(item[sf.key])
    )
      .map(sf => sf.type === 'boolean' ? (item[sf.key] ? sf.label : null) : item[sf.key])
      .filter(Boolean).join(' — ');
    return base;
  };

  const inputCls = "w-full rounded px-3 py-2 text-sm focus:outline-none";
  const inputSty = { border: '1px solid #CED4DA', color: '#2C3E50', backgroundColor: '#FFFFFF' };

  return (
    <div className="space-y-2">
      {items.map((item, idx) => (
        <div key={idx} className="rounded overflow-hidden"
          style={{ border: '1px solid #DEE2E6', backgroundColor: '#FFFFFF' }}>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-3 sm:px-4 py-3">
            <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
              <span className="text-white text-xs font-bold w-6 h-6 rounded flex items-center
                justify-center flex-shrink-0"
                style={{ backgroundColor: '#C0392B' }}>
                {idx + 1}
              </span>
              <div className="flex items-center gap-2 flex-1 min-w-0">
                {item._placardCode && (
                  <div className="flex-shrink-0 w-7 h-7 rounded flex items-center justify-center font-black text-xs text-white"
                    style={{
                      backgroundColor: item._placardCode === '3' ? '#FF0000' : item._placardCode === '8' ? '#000000' : item._placardCode === '2_1' ? '#FF0000' : item._placardCode === '2_2' ? '#00AA00' : item._placardCode === '2_3' ? '#FFFFFF' : item._placardCode === '6_1' ? '#FFFFFF' : item._placardCode === '5_1' ? '#FFD700' : item._placardCode === '9' ? '#FFFFFF' : '#6C757D',
                      color: ['2_2', '5_1'].includes(item._placardCode) ? '#000000' : '#FFFFFF',
                      transform: 'rotate(45deg)',
                      border: '1px solid rgba(0,0,0,0.2)',
                    }}>
                    <span style={{ transform: 'rotate(-45deg)', fontSize: '9px' }}>
                      {item._tmdClass?.split('.')?.[0] || ''}
                    </span>
                  </div>
                )}
                <span className="text-sm truncate" style={{ color: '#495057' }}>
                  {getSummary(item) || 'Nouveau — cliquer pour modifier'}
                </span>
              </div>
            </div>
            <div className="flex gap-3 flex-shrink-0 self-end sm:self-auto">
              <button onClick={() => setExpandedIdx(expandedIdx === idx ? null : idx)}
                className="text-xs font-medium transition-colors"
                style={{ color: '#2980B9' }}>
                {expandedIdx === idx ? 'Fermer' : 'Modifier'}
              </button>
              <button onClick={() => handleDelete(idx)}
                className="text-xs font-medium transition-colors"
                style={{ color: '#C0392B' }}>
                Supprimer
              </button>
            </div>
          </div>

          {expandedIdx === idx && (
            <div className="px-4 py-4 space-y-3"
              style={{ borderTop: '1px solid #E9ECEF', backgroundColor: '#F8F9FA' }}>
              {schema.map(sf => (
                <div key={sf.key}>
                  <label className="text-xs font-medium mb-1.5 block"
                    style={{ color: '#495057' }}>{sf.label}</label>
                  {sf.type === 'select' && (
                    <select value={item[sf.key] || ''}
                      onChange={e => handleUpdate(idx, sf.key, e.target.value)}
                      className={inputCls} style={inputSty}>
                      <option value="">Sélectionner...</option>
                      {sf.options?.map(o => <option key={o} value={o}>{o}</option>)}
                    </select>
                  )}
                  {sf.type === 'text' && sf.key === 'lieu' && (
                    <textarea value={item[sf.key] || ''}
                      onChange={e => handleUpdate(idx, sf.key, e.target.value)}
                      rows={3}
                      className={inputCls} style={{ ...inputSty, resize: 'vertical' }}
                      placeholder="Ex: SS1, SS2&#10;Rampe d'accès&#10;Étages RDC au 12ème" />
                  )}
                  {sf.type === 'text' && sf.key !== 'lieu' && (
                    <input type="text" value={item[sf.key] || ''}
                      onChange={e => handleUpdate(idx, sf.key, e.target.value)}
                      className={inputCls} style={inputSty}
                      placeholder="Entrer une valeur..." />
                  )}
                  {sf.type === 'date' && (
                    <input type="date" value={item[sf.key] || ''}
                      onChange={e => handleUpdate(idx, sf.key, e.target.value)}
                      className={inputCls} style={inputSty} />
                  )}

                  {sf.type === 'time' && (
                    <input type="time" value={item[sf.key] || ''}
                      onChange={e => handleUpdate(idx, sf.key, e.target.value)}
                      className={inputCls} style={inputSty} />
                  )}

                  {sf.type === 'number' && (
                    <input type="number"
                      value={hasValue(item[sf.key]) ? item[sf.key] : ''}
                      onChange={e => handleUpdate(idx, sf.key, parseOptionalNumber(e.target.value))}
                      className={inputCls} style={inputSty} />
                  )}

                  {sf.type === 'boolean' && (
                    <div className="flex gap-2">
                      {[true, false].map(val => (
                        <button key={String(val)}
                          onClick={() => handleUpdate(idx, sf.key, val)}
                          className="flex-1 py-1.5 rounded text-xs font-medium transition-colors"
                          style={{
                            backgroundColor: item[sf.key] === val
                              ? (val ? '#EAFAF1' : '#FDEDEC')
                              : '#F8F9FA',
                            color: item[sf.key] === val
                              ? (val ? '#27AE60' : '#C0392B')
                              : '#6C757D',
                            border: `1px solid ${item[sf.key] === val
                              ? (val ? '#A9DFBF' : '#F1948A')
                              : '#DEE2E6'}`,
                          }}>
                          {val ? 'Oui' : 'Non'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
      <button onClick={handleAdd}
        className="w-full text-sm py-3 rounded transition-all flex items-center
          justify-center gap-2 font-medium"
        style={{
          border: '2px dashed #F1948A',
          color: '#C0392B',
          backgroundColor: 'transparent',
        }}
        onMouseEnter={e => e.currentTarget.style.backgroundColor = '#FDEDEC'}
        onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
      >
        + Ajouter un élément
      </button>
    </div>
  );
}

// ── CheckboxGroupField ───────────────────────────────────────

function CheckboxGroupField({ field, value, onChange }: {
  field: Field;
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const toggle = (opt: string) =>
    onChange(value.includes(opt) ? value.filter(v => v !== opt) : [...value, opt]);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {field.checkboxOptions?.map(opt => {
        const checked = value.includes(opt);
        return (
          <label key={opt}
            className="flex items-center gap-2.5 p-2.5 rounded cursor-pointer
              transition-colors"
            style={{
              backgroundColor: checked ? '#FDEDEC' : '#F8F9FA',
              border: `1px solid ${checked ? '#F1948A' : '#DEE2E6'}`,
            }}
            onClick={() => toggle(opt)}
          >
            <div className="w-4 h-4 rounded border-2 flex items-center justify-center
              flex-shrink-0 transition-colors"
              style={{
                backgroundColor: checked ? '#C0392B' : '#FFFFFF',
                borderColor: checked ? '#C0392B' : '#CED4DA',
              }}>
              {checked && <span className="text-white text-xs font-bold">✓</span>}
            </div>
            <span className="text-xs font-medium"
              style={{ color: checked ? '#C0392B' : '#495057' }}>
              {opt}
            </span>
          </label>
        );
      })}
    </div>
  );
}

// ── ScheduleGrid ─────────────────────────────────────────────

interface ScheduleCell { heure: string; occupants: string; }
interface ScheduleData {
  jour:  { semaine: ScheduleCell; samedi: ScheduleCell; dimanche: ScheduleCell };
  soir:  { semaine: ScheduleCell; samedi: ScheduleCell; dimanche: ScheduleCell };
  nuit:  { semaine: ScheduleCell; samedi: ScheduleCell; dimanche: ScheduleCell };
}

const emptyCell = (): ScheduleCell => ({ heure: '', occupants: '' });
const defaultSchedule = (): ScheduleData => ({
  jour:  { semaine: emptyCell(), samedi: emptyCell(), dimanche: emptyCell() },
  soir:  { semaine: emptyCell(), samedi: emptyCell(), dimanche: emptyCell() },
  nuit:  { semaine: emptyCell(), samedi: emptyCell(), dimanche: emptyCell() },
});

function ScheduleGrid({ value, onChange }: {
  value: ScheduleData;
  onChange: (value: ScheduleData) => void;
}) {
  const data = value && value.jour ? value : defaultSchedule();

  const rows: { key: 'jour' | 'soir' | 'nuit'; label: string }[] = [
    { key: 'jour', label: 'Jour (6h00 – 18h00)' },
    { key: 'soir', label: 'Soir (18h00 – 24h00)' },
    { key: 'nuit', label: 'Nuit (00h00 – 06h00)' },
  ];
  const cols: { key: 'semaine' | 'samedi' | 'dimanche'; label: string }[] = [
    { key: 'semaine', label: 'Semaine' },
    { key: 'samedi', label: 'Samedi' },
    { key: 'dimanche', label: 'Dimanche' },
  ];

  const updateCell = (rowKey: 'jour' | 'soir' | 'nuit', colKey: 'semaine' | 'samedi' | 'dimanche', field: 'heure' | 'occupants', val: string) => {
    onChange({
      ...data,
      [rowKey]: {
        ...data[rowKey],
        [colKey]: { ...data[rowKey][colKey], [field]: val },
      },
    });
  };

  const cellInputStyle = {
    width: '100%',
    border: '1px solid #DEE2E6',
    borderRadius: '4px',
    padding: '4px 6px',
    fontSize: '12px',
    color: '#2C3E50',
    backgroundColor: '#FFFFFF',
    marginBottom: '4px',
  };

  return (
    <div className="overflow-x-auto rounded" style={{ border: '1px solid #DEE2E6' }}>
      <table className="w-full min-w-[720px] text-sm" style={{ borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ backgroundColor: '#F8F9FA' }}>
            <th className="px-3 py-2 text-left font-semibold" style={{ border: '1px solid #E9ECEF', color: '#495057' }}>
              Quart de travail
            </th>
            {cols.map(c => (
              <th key={c.key} className="px-3 py-2 text-center font-semibold" style={{ border: '1px solid #E9ECEF', color: '#495057' }}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.key}>
              <td className="px-3 py-2 font-medium" style={{ border: '1px solid #E9ECEF', color: '#2C3E50' }}>
                {r.label}
              </td>
              {cols.map(c => (
                <td key={c.key} className="px-2 py-2" style={{ border: '1px solid #E9ECEF' }}>
                  <input type="text" placeholder="Heure (ex: 6h-18h)"
                    value={data[r.key][c.key].heure}
                    onChange={e => updateCell(r.key, c.key, 'heure', e.target.value)}
                    style={cellInputStyle} />
                  <input type="number" placeholder="Nb occupants"
                    value={data[r.key][c.key].occupants}
                    onChange={e => updateCell(r.key, c.key, 'occupants', e.target.value)}
                    style={cellInputStyle} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── ProfilReglementaireCard ──────────────────────────────────

function ProfilReglementaireCard({ profil }: { profil: ProfilReglementaire }) {
  const psiConfig: Record<string, { bg: string; text: string; border: string; label: string; icon: string }> = {
    OUI:                  { bg: '#EAFAF1', text: '#27AE60', border: '#A9DFBF', label: 'PSI requis',   icon: '✓' },
    EXEMPTE:              { bg: '#EBF5FB', text: '#2980B9', border: '#AED6F1', label: 'PSI exempté',  icon: '○' },
    VERIFICATION_REQUISE: { bg: '#FEF9E7', text: '#F39C12', border: '#FAD7A0', label: 'À vérifier',   icon: '?' },
  };
  const psi = psiConfig[profil.psiRequis] || psiConfig['VERIFICATION_REQUISE'];

  return (
    <div className="rounded-md overflow-hidden mb-4" style={{ border: '1px solid #CED4DA' }}>
      {/* En-tête */}
      <div className="px-3 py-2 flex items-center gap-2" style={{ backgroundColor: '#2C3E50' }}>
        <span style={{ color: '#ADB5BD', fontSize: '13px' }}>⚖</span>
        <div>
          <p className="text-xs font-bold text-white">Profil réglementaire</p>
          <p style={{ color: '#ADB5BD', fontSize: '10px' }}>CNPI 2020 modifié Québec</p>
        </div>
      </div>

      <div className="p-3 space-y-2.5" style={{ backgroundColor: '#FAFAFA' }}>
        {/* Référentiel CNB */}
        <div>
          <p style={{ color: '#6C757D', fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '2px' }}>
            Référentiel de construction
          </p>
          <p className="text-xs font-semibold" style={{ color: '#2C3E50' }}>{profil.referentielCNB}</p>
          <p style={{ color: '#ADB5BD', fontSize: '10px' }}>{profil.referentielAnnee}</p>
        </div>

        {/* Période transitoire */}
        <div className="rounded px-2 py-1.5" style={{ backgroundColor: '#EBF5FB', border: '1px solid #AED6F1' }}>
          <p style={{ color: '#2980B9', fontSize: '11px', fontWeight: 500 }}>⏱ {profil.periodeTransitoire}</p>
        </div>

        {/* PSI */}
        <div>
          <p style={{ color: '#6C757D', fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
            Plan de sécurité incendie
          </p>
          <div className="rounded px-2 py-1.5" style={{ backgroundColor: psi.bg, border: `1px solid ${psi.border}` }}>
            <p className="text-xs font-bold" style={{ color: psi.text }}>{psi.icon} {psi.label}</p>
            <p style={{ color: psi.text, fontSize: '11px', opacity: 0.85, marginTop: '2px' }}>{profil.psiRaisonMessage}</p>
          </div>
        </div>

        {/* Fréquence exercices */}
        <div>
          <p style={{ color: '#6C757D', fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '2px' }}>
            Exercices d'incendie
          </p>
          <p className="text-xs font-semibold" style={{ color: '#2C3E50' }}>{profil.frequenceExercices}</p>
          <p style={{ color: '#ADB5BD', fontSize: '10px' }}>{profil.frequenceExercicesBase}</p>
        </div>

        {/* S1001 */}
        <div className="rounded px-2 py-1.5" style={{ backgroundColor: '#F4ECF7', border: '1px solid #D2B4DE' }}>
          <p style={{ color: '#8E44AD', fontSize: '11px', fontWeight: 500 }}>🔗 {profil.exceptionS1001}</p>
        </div>
      </div>
    </div>
  );
}

// ── PAGE PRINCIPALE ──────────────────────────────────────────

export default function ConfiguratorPage() {
  const router    = useRouter();
  const params    = useParams();
  const projectId = params.projectId as string;
  const { isAuthenticated, initAuth } = useAuthStore();

  const [sections,      setSections]      = useState<Section[]>([]);
  const [activeSection, setActiveSection] = useState(0);
  const [config,        setConfig]        = useState<Record<string, any>>({});
  const [lists,         setLists]         = useState<Record<string, any[]>>({});
  const [analysis,      setAnalysis]      = useState<AnalysisResult | null>(null);
  const [loading,       setLoading]       = useState(true);
  const [analyzing,     setAnalyzing]     = useState(false);
  const [saving,        setSaving]        = useState(false);
  const [saved,         setSaved]         = useState(false);
  const [projectName,   setProjectName]   = useState('');
  const [buildingAddress, setBuildingAddress] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ fieldsFound: number } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [navPanelOpen, setNavPanelOpen] = useState(false);
  const [analysisPanelOpen, setAnalysisPanelOpen] = useState(false);
  // Sauvegarde automatique et verrou d'état (audit M1-08, M1-02).
  const [projectStatus, setProjectStatus] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const editVersion = useRef(0);
  const planIsEditable = projectStatus === '' || ['DRAFT', 'IN_PROGRESS'].includes(projectStatus);
  const markDirty = () => {
    editVersion.current += 1;
    setDirty(true);
  };

  useEffect(() => { initAuth(); }, []);

  useEffect(() => {
    if (isAuthenticated) fetchData();
    else {
      const token = sessionMarker();
      if (!token) router.push('/login');
    }
  }, [isAuthenticated]);

  const fetchData = async () => {
    try {
      const [questionsRes, projectRes, savedConfigRes] = await Promise.all([
        api.get('/configurator/questions'),
        api.get(`/projects/${projectId}`),
        api.get(`/configurator/load/${projectId}`).catch(() => ({ data: {} })),
      ]);
      setSections(questionsRes.data.sections);
      const usageField = questionsRes.data.sections
        .flatMap((s: Section) => s.fields)
        .find((f: Field) => f.key === 'usagePrincipal');
      setProjectName(projectRes.data.name);
      setProjectStatus(projectRes.data.status || '');

      const b = projectRes.data.building;
      if (b) setBuildingAddress(`${b.address || ''}, ${b.city || ''}, ${b.province || ''}, Canada`);

      const savedConfig = savedConfigRes.data || {};

      // Pré-remplit les champs déjà connus depuis la fiche bâtiment, si pas encore configurés
      const building = projectRes.data.building;
      if (building) {
        if (!savedConfig.buildingType && building.buildingType) {
          // Normalisation pour correspondre aux options du configurateur
          const buildingTypeMap: Record<string, string> = {
            'tour a bureaux': 'Tour à bureaux',
            'tour à bureaux': 'Tour à bureaux',
            'immeuble residentiel': 'Immeuble résidentiel',
            'immeuble résidentiel': 'Immeuble résidentiel',
            'industriel': 'Industriel',
            'commercial': 'Commercial',
            'institutionnel': 'Institutionnel',
            'hotel': 'Hôtel',
            'hôtel': 'Hôtel',
            'centre commercial': 'Centre commercial',
            'autre': 'Autre',
          };
          const normalized = buildingTypeMap[building.buildingType.toLowerCase()] || building.buildingType;
          savedConfig.buildingType = normalized;
        }
        if (!savedConfig.province && building.province) {
          savedConfig.province = normalizeProvince(building.province);
        }
        if (!savedConfig.responsableNom && (building.responsableFirstName || building.responsableLastName)) {
          savedConfig.responsableNom = `${building.responsableFirstName || ''} ${building.responsableLastName || ''}`.trim();
        }
        if (!savedConfig.responsableTitre && building.responsableTitre) {
          savedConfig.responsableTitre = building.responsableTitre;
        }
        if (!savedConfig.responsableEmail && building.responsableEmail) {
          savedConfig.responsableEmail = building.responsableEmail;
        }
        if (!savedConfig.responsableTelephone && building.responsablePhone) {
          savedConfig.responsableTelephone = building.responsablePhone;
        }
        if (!savedConfig.floors && building.floors) {
          savedConfig.floors = building.floors;
        }
      }

      // Pré-remplir le type de document depuis le projet
      if (!savedConfig.typeDocument && projectRes.data.documentType) {
        savedConfig.typeDocument = projectRes.data.documentType;
      }
      // Pré-remplir la date de relevé avec la date courante si vide
      if (!savedConfig.dateReleve) {
        savedConfig.dateReleve = new Date().toISOString().split('T')[0];
      }

      // Compatibilite ascendante : les anciens snapshots peuvent encore contenir
      // certaines cles legacy. On les lit comme fallback uniquement lorsque la cle
      // canonique actuelle est absente. Un false explicite de la nouvelle cle reste
      // donc prioritaire.
      if (savedConfig.palettierPresent === undefined && savedConfig.palettiers !== undefined) {
        savedConfig.palettierPresent = savedConfig.palettiers;
      }
      if (savedConfig.mezzaninePresent === undefined && savedConfig.mezzanine !== undefined) {
        savedConfig.mezzaninePresent = savedConfig.mezzanine;
      }
      if (savedConfig.chariotsPresent === undefined && savedConfig.chariotsElevateurs !== undefined) {
        savedConfig.chariotsPresent = savedConfig.chariotsElevateurs;
      }

      const defaults: Record<string, any> = {};
      const defaultLists: Record<string, any[]> = {};
      questionsRes.data.sections.forEach((s: Section) => {
        s.fields.forEach((f: Field) => {
          if (f.type === 'dynamic_list') {
            defaultLists[f.key] = savedConfig[f.key] !== undefined ? savedConfig[f.key] : [];
          } else if (f.type === 'boolean') {
            defaults[f.key] = savedConfig[f.key] !== undefined ? savedConfig[f.key] : false;
          } else if (f.type === 'number') {
            defaults[f.key] = savedConfig[f.key] !== undefined ? savedConfig[f.key] : '';
          } else if (f.type === 'checkbox_group') {
            defaults[f.key] = savedConfig[f.key] !== undefined ? savedConfig[f.key] : [];
          } else {
            defaults[f.key] = savedConfig[f.key] !== undefined ? savedConfig[f.key] : '';
          }
        });
      });
      // Récupérer les coords et snapshots des cartes
      const mapKeys = ['pointRassemblement', 'pointRassemblement2', 'lieuAccueilTemporaire'];
      mapKeys.forEach(key => {
        if (savedConfig[`${key}_coords`]) defaults[`${key}_coords`] = savedConfig[`${key}_coords`];
        if (savedConfig[`${key}_snapshot`]) defaults[`${key}_snapshot`] = savedConfig[`${key}_snapshot`];
      });
      setConfig(defaults);
      setLists(defaultLists);

      if (Object.keys(savedConfig).length > 0) {
        triggerAnalysis(defaults, defaultLists);
      }
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const triggerAnalysis = async (newConfig: Record<string, any>, newLists: Record<string, any[]>) => {
    setAnalyzing(true);
    try {
      const res = await api.post('/configurator/analyze', { ...newConfig, ...newLists });
      setAnalysis(res.data);
    } catch (err) { console.error(err); }
    finally { setAnalyzing(false); }
  };

  const formatPhone = (value: string): string => {
    const digits = value.replace(/\D/g, '');
    
    if (digits.length === 11 && digits.startsWith('1')) {
      const d = digits.substring(1);
      return `1 (${d.substring(0, 3)}) ${d.substring(3, 6)}-${d.substring(6)}`;
    }
    
    if (digits.length === 10) {
      return `(${digits.substring(0, 3)}) ${digits.substring(3, 6)}-${digits.substring(6)}`;
    }
    
    const d = digits.substring(0, 11);
    if (d.length === 0) return '';
    if (d.startsWith('1')) {
      if (d.length <= 1) return '1';
      if (d.length <= 4) return `1 (${d.substring(1)}`;
      if (d.length <= 7) return `1 (${d.substring(1, 4)}) ${d.substring(4)}`;
      if (d.length <= 11) return `1 (${d.substring(1, 4)}) ${d.substring(4, 7)}-${d.substring(7)}`;
    }
    if (d.length <= 3) return `(${d}`;
    if (d.length <= 6) return `(${d.substring(0, 3)}) ${d.substring(3)}`;
    return `(${d.substring(0, 3)}) ${d.substring(3, 6)}-${d.substring(6, 10)}`;
  };

  const phoneKeys = ['centraleTelephone'];

  const updateConfig = (key: string, value: any) => {
    const formatted = phoneKeys.includes(key) && typeof value === 'string' ? formatPhone(value) : value;
    const newConfig = { ...config, [key]: formatted };
    setConfig(newConfig);
    markDirty();
    triggerAnalysis(newConfig, lists);
  };

  const updateList = (key: string, items: any[]) => {
    const newLists = { ...lists, [key]: items };
    setLists(newLists);
    markDirty();
    triggerAnalysis(config, newLists);
  };

  const handleSave = async (options: { silent?: boolean } = {}): Promise<boolean> => {
    if (!planIsEditable) return false;
    const version = editVersion.current;
    setSaving(true);
    try {
      const payload = { ...config, ...lists };
      await api.post(`/configurator/save/${projectId}`, payload);
      localStorage.setItem(`coro_config_${projectId}`, JSON.stringify(payload));
      if (editVersion.current === version) setDirty(false);
      setSaveError(null);
      setLastSavedAt(new Date());
      if (!options.silent) {
        setSaved(true);
        setTimeout(() => setSaved(false), 3000);
      }
      return true;
    } catch (err: any) {
      console.error(err);
      const message = err?.response?.data?.message;
      setSaveError(
        typeof message === 'string' && message.trim()
          ? message
          : 'La sauvegarde a échoué. Vos modifications sont conservées sur cette page.',
      );
      if (err?.response?.status === 409) setProjectStatus('REVIEW');
      return false;
    } finally {
      setSaving(false);
    }
  };

  // Sauvegarde automatique 4 s après la dernière modification.
  useEffect(() => {
    if (!dirty || saving || !planIsEditable || loading) return;
    const timer = setTimeout(() => { void handleSave({ silent: true }); }, 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, saving, planIsEditable, loading, config, lists]);

  // Alerte du navigateur si l'on quitte avec des modifications non enregistrées.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const leaveTo = async (path: string) => {
    if (dirty && planIsEditable) {
      const ok = await handleSave({ silent: true });
      if (!ok) return; // l'erreur est affichée, on reste sur la page
    }
    router.push(path);
  };

  const handleImportWord = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          const base64 = ev.target?.result as string;
          const res = await api.post('/configurator/import-word', { base64 });
          const { config: importedConfig, fieldsFound } = res.data;

          const newConfig = { ...config };
          const newLists = { ...lists };

          Object.entries(importedConfig).forEach(([key, value]) => {
            if (Array.isArray(value)) {
              newLists[key] = value as any[];
            } else {
              newConfig[key] = value;
            }
          });

          // Normaliser usagePrincipal
          if (newConfig.usagePrincipal) {
            const usageOptions = [
              'A1 - Etablissements de reunion - Spectacle',
              'A2 - Etablissements de reunion - Education, culte, divertissement, restauration',
              'A3 - Etablissements de reunion de type arena',
              'A4 - Etablissements de reunion en plein air',
              'B1 - Etablissements de detention',
              'B2 - Etablissements de traitement',
              'B3 - Etablissements de soins',
              'C - Etablissements d habitation',
              'D - Etablissements d affaires',
              'E - Etablissements commerciaux',
              'F1 - Etablissement industriel a risques tres eleves',
              'F2 - Etablissement industriel a risques moyens',
              'F3 - Etablissement industriel a risques faibles',
            ];
            const normalize = (s: string) => s.toLowerCase()
              .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
              .replace(/s\b/g, '')
              .replace(/[^a-z0-9]/g, '');
            const match = usageOptions.find(opt =>
              normalize(opt) === normalize(newConfig.usagePrincipal)
            );
            if (match) newConfig.usagePrincipal = match;
          }

          setConfig(newConfig);
          setLists(newLists);
          markDirty();
          setImportResult({ fieldsFound });
          
          // Sauvegarder aussi dans localStorage comme le fait handleSave
          const projectIdStr = projectId as string;
          const storageKey = `coro_config_${projectIdStr}`;
          const stored = JSON.parse(localStorage.getItem(storageKey) || '{}');
          localStorage.setItem(
            storageKey,
            JSON.stringify({ ...stored, ...newConfig, ...newLists }),
          );
          
          triggerAnalysis(newConfig, newLists);

          if (importInputRef.current) importInputRef.current.value = '';
        } catch (err) {
          console.error(err);
          const message = (err as any)?.response?.data?.message;
          setSaveError(typeof message === 'string' && message.trim() ? message : 'Erreur lors de l\'import du document.');
        } finally {
          setImporting(false);
        }
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.error(err);
      setImporting(false);
    }
  };

  const isIndustrialContext =
    config['buildingType'] === 'Industriel' ||
    String(config['usagePrincipal'] || '').startsWith('F');

  const isFieldVisible = (field: Field): boolean => {
    if (field.key === 'zoneConfinement' || field.key === 'zoneRafraichissement') return config['certBOMA'] === true;
    if (field.key === 'certBOMANiveau') return config['certBOMA'] === true;
    if (field.key === 'certLEEDNiveau') return config['certLEED'] === true;
    if (field.key === 'nbLocataires') return config['multiLocataires'] === true;
    if (field.key === 'panneauAnnonciateurLieu') return config['panneauAnnonciateurDistance'] === true;
    if (field.key === 'heuresFonctionnement') return config['panneauType'] === 'DOUBLE';
    if (['centraleSurveillance','centraleTelephone','centraleCodeClient'].includes(field.key)) return config['teleSurveillance'] === true;
    if (['nbAscenseurs','typeAscenseur','salleAscenseur','ascenseurPompier','rappelAscenseursLieu','telephoneAscenseurs','fonctionneSecours'].includes(field.key)) return config['ascenseurs'] === true;
    if (field.key === 'ascenseurPompierLequel') return config['ascenseurPompier'] === true;
    if (field.key === 'pompeIncendieLieu' || field.key === 'gapmUsgpm') return config['gicleurs'] === true && config['pompeIncendie'] === true;
    if (field.key === 'raccordPompierLieu') return config['gicleurs'] === true && config['raccordPompier'] === true;
    if (field.key === 'bornesFontaineLieu') return config['gicleurs'] === true && config['bornesFontaine'] === true;
    if (field.key === 'vannesIsolementLieu') return config['gicleurs'] === true && config['vannesIsolement'] === true;
    if (field.key === 'valve2_5Lieu') return config['gicleurs'] === true && config['valve2_5'] === true;
    if (field.key === 'valve1_5Lieu') return config['gicleurs'] === true && config['valve1_5'] === true;
    if (['gicleursSystemes','salleGicleurs','pompeIncendie','boyauIncendie','boyauCabinet','priseRefoulement','raccordPompier','bornesFontaine','vannesIsolement','valve2_5','valve1_5'].includes(field.key)) return config['gicleurs'] === true;
    if (field.key === 'extincteursList') return config['extincteurPortatif'] === true;
    if (field.key === 'systemeExtinctionFixeLieu') return config['systemeExtinctionFixe'] === true;
    if (field.key === 'systemePreActionLieu') return config['systemePreAction'] === true;
    if (field.key === 'systemeHalogenLieu') return config['systemeHalogen'] === true;
    if (field.key === 'systemeCO2Lieu') return config['systemeCO2'] === true;
    if (['cvacType','cvacLocalisation'].includes(field.key)) return config['cvac'] === true;
    if (field.key === 'desenfumageLieu') return config['desenfumage'] === true;
    if (['nbGeneratrices','generatriceNom','generatriceLieu','generatriceCarburant','autonomieGeneratrice','capaciteReservoir','reservoirsAuxiliaires','generatriceEquipements','generatriceEquipementsPersonnalises'].includes(field.key)) return config['generatrice'] === true;
    if (['reservoirsAuxiliairesLieu','reservoirsAuxiliairesCapacite','autonomieTotale'].includes(field.key)) return config['generatrice'] === true && config['reservoirsAuxiliaires'] === true;
    if (['generatriceEquipementsPersonnalises'].includes(field.key)) return config['generatrice'] === true;
    if (field.key === 'trousseDeversementListe') return config['trousseDeversement'] === true;
    if (field.key === 'trousseClesPompierLieu') {
      return (config['trousseClePompier'] ?? config['trousseClesPompier']) === true;
    }
    if (field.key === 'compacteurGicleurs') return config['compacteur'] === true;
    if (['compacteurGicleursType','compacteurVanneIsolement'].includes(field.key)) return config['compacteur'] === true && config['compacteurGicleurs'] === true;
    if (field.key === 'gazNaturelLieu') return config['gazNaturel'] === true;
    if (field.key === 'propaneLieu') return config['propane'] === true;
    if (['detecteurCOSeuil1','detecteurCOSeuil2','detecteurCOLieu'].includes(field.key)) return config['detecteurCO'] === true;
    if (field.key === 'detecteurGazNaturelLieu') return config['detecteurGazNaturel'] === true;
    if (['detecteurAmmoniacSeuil1','detecteurAmmoniacSeuil2'].includes(field.key)) return config['detecteurAmmoniac'] === true;
    if (field.key === 'matieresList') return config['matieresDangereuses'] === true;
    if (field.key === 'trousseDeversementLieu') return config['trousseDeversement'] === true;

    // Section industrielle — dependances sur les cles canoniques actuelles.
    if (field.key === 'espaceClosLieu') return config['espaceClos'] === true;

    if (['palettierAgencement', 'palettierGicleurs', 'palettierAlles'].includes(field.key)) {
      return config['palettierPresent'] === true;
    }

    if (['stockagePalettes', 'stockageEmplacement', 'stockageHauteur',
         'stockageLargeurAllee', 'stockageClassification'].includes(field.key)) {
      return config['stockagePresent'] === true;
    }
    if (field.key === 'stockagePalettesCombustible') {
      return config['stockagePresent'] === true && config['stockagePalettes'] === 'Oui';
    }

    if (['mezzanineGicle', 'mezzanineEncloisonnee', 'mezzanineLieu'].includes(field.key)) {
      return config['mezzaninePresent'] === true;
    }

    if (['chariotsNombre', 'chariotsType', 'chariotsEmplacementRecharge'].includes(field.key)) {
      return config['chariotsPresent'] === true;
    }

    if (['batteriesLithiumLocalEspace', 'batteriesLithiumLocalEspaceCommentaire',
         'batteriesLithiumDetection', 'batteriesLithiumDetectionCommentaire',
         'batteriesLithiumSignalisation', 'batteriesLithiumSignalisationCommentaire'].includes(field.key)) {
      return config['batteriesLithiumPresent'] === true;
    }

    if (field.key === 'procesDangereuxDetails') return config['procesDangereux'] === true;
    if (['systemePhonicType','messagesAutomatises'].includes(field.key)) return config['systemePhonic'] === true;
    if (field.key === 'nbRadios') return config['radiosCommunication'] === true;
    if (field.key === 'accesSousSolDetails') return (config['accesSousSol'] || []).length > 0;
    if (field.key === 'accesEtagesDetails') return (config['accesEtages'] || []).length > 0;
    if (field.key === 'infosBatiment') return config['treizeEtage'] === true;
    if (field.key === 'traitementsMedicauxSurPlace') {
      const usage: string = config['usagePrincipal'] || '';
      return usage.startsWith('D') || usage.startsWith('B');
    }
    // T5 — Systèmes intégrés S1001
    if (['s1001DernierEssai', 's1001RapportDisponible', 's1001Coordonnateur'].includes(field.key)) {
      return (config['s1001Interconnexions'] || []).length > 0;
    }
    // T10 — Matières dangereuses enrichies
    if (field.key === 'psiEntreePrincipale') {
      return config['matieresDangereuses'] === true;
    }
    // T9 — PPNAE enrichi
    if (['ppnaeTypesLimitations', 'ppnaeMesures', 'ppnaeRegistreAJour'].includes(field.key)) {
      return config['personnelHandicap'] === true;
    }
    // T6 — Travaux par points chauds
    if (['permisTravauxChauds', 'surveillanceIncendieTPC', 'responsableTravauxChauds',
         'inspectionFinaleDocumentee', 'methodeInspectionTPC', 'travauxToiture'].includes(field.key)) {
      const tpc: string = config['travauxPointsChauds'] || '';
      return tpc === 'Occasionnellement' || tpc === 'Régulièrement';
    }
    // T7 — Laboratoires
    if (['typeLaboratoire', 'gazComprimesPresents', 'gazToxiquesPresents',
         'detectionGazLabo', 'panneauxTMDLabo'].includes(field.key)) {
      return config['laboratoirePresent'] === true;
    }
    if (field.key === 'armireCabinetVentile') {
      return config['laboratoirePresent'] === true && config['gazComprimesPresents'] === true;
    }
    // T11 — Registres coupe-feu
    if (['registresCoupeFeuNombre', 'registresCoupeFeuDerniereInspection',
         'registresCoupeFeuRapport'].includes(field.key)) {
      return config['registresCoupeFeu'] === true;
    }
    // T12 — Signalisation d'issue
    if (['signalisationIssueType', 'signalisationIssueDerniereInspection'].includes(field.key)) {
      return config['signalisationIssue'] === true;
    }
    // T13 — Obstruction portes d'issue
    if (field.key === 'portesIssueMesure') {
      return config['portesIssueExposees'] === true;
    }
    return true;
  };

  // Complétion d'une section : parmi les champs visibles à saisir (hors cases oui/non, qui ont
  // toujours une valeur), combien sont renseignés. Une section de cases oui/non est « complète »
  // dès qu'une case est cochée, sinon elle n'affiche pas d'indicateur.
  const sectionCompletion = (section: Section): { filled: number; total: number; state: 'done' | 'partial' | 'empty' | 'none' } => {
    const visible = section.fields.filter(isFieldVisible);
    const inputs = visible.filter(field => field.type !== 'boolean');
    const isFilled = (value: unknown): boolean => {
      if (value === null || value === undefined) return false;
      if (typeof value === 'string') return value.trim().length > 0;
      if (typeof value === 'number') return Number.isFinite(value);
      if (Array.isArray(value)) return value.length > 0;
      if (typeof value === 'object') return Object.keys(value as object).length > 0;
      return value === true;
    };
    if (!inputs.length) {
      const anyChecked = visible.some(field => config[field.key] === true);
      return { filled: anyChecked ? 1 : 0, total: anyChecked ? 1 : 0, state: anyChecked ? 'done' : 'none' };
    }
    const filled = inputs.filter(field => isFilled(config[field.key])).length;
    return { filled, total: inputs.length, state: filled === 0 ? 'empty' : filled === inputs.length ? 'done' : 'partial' };
  };

  const currentSection  = sections[activeSection];
  const visibleFields   = currentSection ? currentSection.fields.filter(isFieldVisible) : [];
  const completedFields = visibleFields.filter(f => {
    if (f.type === 'dynamic_list') return (lists[f.key] || []).length > 0;
    return isFilled(config[f.key], f.type);
  }).length;

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center"
      style={{ backgroundColor: '#F8F9FA' }}>
      <p className="text-sm animate-pulse" style={{ color: '#ADB5BD' }}>
        Chargement du configurateur...
      </p>
    </div>
  );

  const inputCls = "w-full rounded px-3 py-2.5 text-sm focus:outline-none";
  const inputSty = { border: '1px solid #CED4DA', color: '#2C3E50', backgroundColor: '#FFFFFF' };

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#F8F9FA' }}>

      {/* Topbar */}
      <div
        className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 px-3 sm:px-4 lg:px-6 py-3 sm:py-4 sticky top-0 z-40"
        style={{
          backgroundColor: '#FFFFFF',
          borderBottom: '1px solid #DEE2E6',
          boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
        }}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 w-full xl:w-auto">
          <h1 className="text-xl font-bold cursor-pointer flex-shrink-0" style={{ color: '#2C3E50' }}
            onClick={() => void leaveTo('/dashboard')}>
            CO<span style={{ color: '#C0392B' }}>RO</span>
          </h1>
          <span className="hidden sm:inline" style={{ color: '#DEE2E6' }}>|</span>
          <span className="hidden sm:inline text-sm flex-shrink-0" style={{ color: '#6C757D' }}>Configurateur</span>
          <span className="hidden sm:inline" style={{ color: '#DEE2E6' }}>|</span>
          <span className="text-sm font-medium truncate min-w-0" style={{ color: '#C0392B' }}>
            {projectName}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full xl:w-auto">
          <input
            ref={importInputRef}
            type="file"
            accept=".docx"
            onChange={handleImportWord}
            className="hidden"
          />
          {analysis && (
            <div className="flex items-center gap-3 px-2 sm:px-3 py-1.5 rounded order-first xl:order-none"
              style={{ backgroundColor: '#F8F9FA', border: '1px solid #E9ECEF' }}>
              <div className="flex items-center gap-1.5">
                <span className="hidden sm:inline text-xs" style={{ color: '#6C757D' }}>Complétude</span>
                <span className="font-bold text-sm" style={{
                  color: analysis.scoreCompletude >= 80 ? '#2980B9' :
                         analysis.scoreCompletude >= 60 ? '#F39C12' : '#C0392B',
                }}>
                  {analysis.scoreCompletude}%
                </span>
              </div>
              <span style={{ color: '#DEE2E6', fontSize: '12px' }}>|</span>
              <div className="flex items-center gap-1.5">
                <span className="hidden sm:inline text-xs" title="Conformité réglementaire CNPI 2020 — pénalités selon critiques, erreurs et avertissements" style={{ color: '#6C757D', cursor: 'help' }}>Conformité ⓘ</span>
                <span className="font-bold text-sm" style={{
                  color: analysis.score >= 80 ? '#27AE60' :
                         analysis.score >= 60 ? '#F39C12' : '#C0392B',
                }}>
                  {analysis.score}/100
                </span>
              </div>
            </div>
          )}
          <button
            onClick={() => importInputRef.current?.click()}
            disabled={importing}
            className="flex-1 sm:flex-none justify-center text-xs sm:text-sm font-medium px-3 sm:px-4 py-2 rounded transition-colors disabled:opacity-50 flex items-center gap-2"
            style={{ border: '1px solid #AED6F1', color: '#2980B9', backgroundColor: 'transparent' }}
            onMouseEnter={e => { if (!importing) e.currentTarget.style.backgroundColor = '#EBF5FB'; }}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
          >
            {importing ? '⏳ Analyse...' : '📄 Importer PMU'}
          </button>
          <button
            onClick={() => void leaveTo(`/projects/${projectId}`)}
            className="flex-1 sm:flex-none text-xs sm:text-sm font-medium px-3 sm:px-4 py-2 rounded transition-colors"
            style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
          >
            Retour au projet
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving || !planIsEditable}
            className="flex-1 sm:flex-none text-white text-xs sm:text-sm font-medium px-3 sm:px-4 py-2 rounded transition-colors disabled:opacity-50"
            style={{ backgroundColor: saved ? '#27AE60' : '#C0392B' }}
            onMouseEnter={e => { if (!saving) e.currentTarget.style.backgroundColor = saved ? '#1E8449' : '#A93226'; }}
            onMouseLeave={e => { e.currentTarget.style.backgroundColor = saved ? '#27AE60' : '#C0392B'; }}
          >
            {!planIsEditable ? 'Verrouillé' : saving ? 'Sauvegarde...' : saved ? '✓ Sauvegardé !' : 'Sauvegarder'}
          </button>
          <span className="w-full xl:w-auto text-xs" aria-live="polite"
            style={{ color: saveError ? '#A93226' : '#6C757D' }}>
            {saveError
              ? ''
              : dirty && planIsEditable
                ? 'Modifications non enregistrées…'
                : lastSavedAt
                  ? `Enregistré à ${lastSavedAt.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })}`
                  : ''}
          </span>
        </div>
      </div>

      {!planIsEditable && (
        <div role="status" className="px-3 sm:px-4 lg:px-6 py-3 text-xs sm:text-sm"
          style={{ backgroundColor: '#FDF2E9', borderBottom: '1px solid #F5CBA7', color: '#935116' }}>
          Ce plan est soumis ou approuvé : la configuration est en lecture seule. Un administrateur doit d'abord le retourner en révision.
        </div>
      )}

      {saveError && (
        <div role="alert" className="px-3 sm:px-4 lg:px-6 py-3 flex items-start justify-between gap-3 text-xs sm:text-sm"
          style={{ backgroundColor: '#FDEDEC', borderBottom: '1px solid #F5B7B1', color: '#A93226' }}>
          <span>{saveError}</span>
          <button onClick={() => setSaveError(null)} className="text-xs" style={{ color: '#6C757D' }}>✕</button>
        </div>
      )}

      {planIsEditable && (analysis?.champsObligatoiresManquants?.length ?? 0) > 0 && (
        <div className="px-3 sm:px-4 lg:px-6 py-2 text-xs sm:text-sm"
          style={{ backgroundColor: '#FEF9E7', borderBottom: '1px solid #F9E79F', color: '#7D6608' }}>
          <strong>À compléter avant la soumission :</strong>{' '}
          {analysis!.champsObligatoiresManquants!.map(f => f.label).join(' · ')}
        </div>
      )}

      {importResult && (
        <div className="px-3 sm:px-4 lg:px-6 py-3 flex items-start justify-between gap-3"
          style={{ backgroundColor: '#EAFAF1', borderBottom: '1px solid #A9DFBF' }}>
          <p className="text-xs sm:text-sm font-medium min-w-0" style={{ color: '#1E8449' }}>
            ✓ Document analysé — {importResult.fieldsFound} champ{importResult.fieldsFound > 1 ? 's' : ''} pré-rempli{importResult.fieldsFound > 1 ? 's' : ''} automatiquement. Vérifiez et complétez les informations manquantes.
          </p>
          <button onClick={() => setImportResult(null)}
            className="text-xs" style={{ color: '#6C757D' }}>
            ✕
          </button>
        </div>
      )}

      <div className="flex min-w-0 xl:h-[calc(100vh-65px)]">

        {/* Sidebar nav */}
        {/* Colonne des sections : assez large pour les titres longs sur une seule ligne. */}
        <div className="hidden lg:block w-64 xl:w-72 overflow-y-auto flex-shrink-0"
          style={{
            backgroundColor: '#FFFFFF',
            borderRight: '1px solid #DEE2E6',
          }}>
          <div className="p-3">
            {(() => {
              const shown = sections.filter(section => section.id !== 'industriel' || isIndustrialContext);
              const states = shown.map(sectionCompletion).filter(item => item.state !== 'none');
              const done = states.filter(item => item.state === 'done').length;
              return (
                <div className="px-3 pb-3 mb-3" style={{ borderBottom: '1px solid #F1F3F5' }}>
                  <p className="text-xs" style={{ color: '#6C757D' }}>
                    <strong style={{ color: '#2C3E50' }}>{done}/{states.length}</strong> sections complètes
                  </p>
                  <p className="text-[11px] mt-1" style={{ color: '#ADB5BD' }}>
                    <span style={{ color: '#27AE60' }}>✓</span> complète · <span style={{ color: '#E67E22' }}>●</span> à compléter · ○ non commencée
                  </p>
                </div>
              );
            })()}
            {(() => {
              const GROUPS: { label: string; ids: string[] }[] = [
                { label: 'Général',           ids: ['infos_document', 'description', 'certifications', 'emplacements', 'historique'] },
                { label: 'Sécurité incendie', ids: ['alarme', 'gicleurs', 'systemes_integres', 'extincteurs', 'detecteurs'] },
                { label: 'Équipements',       ids: ['mecanique', 'communication', 'premiers_soins'] },
                { label: 'Risques',           ids: ['matieres', 'points_chauds', 'laboratoires'] },
                { label: 'Industriel',        ids: ['industriel'] },
              ];

              return GROUPS.map((group, groupIdx) => {
                const groupSections = sections
                  .map((s, idx) => ({ ...s, idx }))
                  .filter(s => group.ids.includes(s.id));

                if (groupSections.length === 0) return null;

                // Masquer le groupe Industriel si pas industriel
                if (group.ids.includes('industriel') && !isIndustrialContext) return null;

                return (
                  <div key={groupIdx} className="mb-3">
                    <p className="px-3 text-xs font-bold uppercase tracking-wider mb-1"
                      style={{ color: '#ADB5BD' }}>
                      {group.label}
                    </p>
                    {groupSections.map(section => {
                      const isActive = activeSection === section.idx;
                      return (
                        <button
                          key={section.id}
                          onClick={() => setActiveSection(section.idx)}
                          className="w-full text-left px-3 py-2 rounded text-[13px] leading-snug mb-0.5 transition-colors flex items-center gap-2 font-medium"
                          style={{
                            backgroundColor: isActive ? '#FDEDEC' : 'transparent',
                            color: isActive ? '#C0392B' : '#495057',
                            border: isActive ? '1px solid #F1948A' : '1px solid transparent',
                          }}
                          onMouseEnter={e => { if (!isActive) e.currentTarget.style.backgroundColor = '#F8F9FA'; }}
                          onMouseLeave={e => { if (!isActive) e.currentTarget.style.backgroundColor = 'transparent'; }}
                        >
                          <span>{section.icon}</span>
                          <span className="flex-1">{section.title}</span>
                          {(() => {
                            const completion = sectionCompletion(section);
                            if (completion.state === 'none') return null;
                            const look = completion.state === 'done'
                              ? { mark: '✓', color: '#27AE60', label: 'Section complète' }
                              : completion.state === 'partial'
                                ? { mark: '●', color: '#E67E22', label: `À compléter : ${completion.filled} champ(s) sur ${completion.total}` }
                                : { mark: '○', color: '#ADB5BD', label: 'Section non commencée' };
                            return <span aria-label={look.label} title={look.label}
                              style={{ color: look.color, fontWeight: 700, fontSize: 12, flexShrink: 0 }}>{look.mark}</span>;
                          })()}
                        </button>
                      );
                    })}
                  </div>
                );
              });
            })()}
          </div>
        </div>

        {/* Formulaire */}
        <div className="flex-1 min-w-0 xl:overflow-y-auto p-3 sm:p-4 lg:p-6">
          {currentSection && (
            <div>
              {/* Tablette en portrait et téléphone : la liste des sections est masquée, ce bouton l'ouvre. */}
              <button
                type="button"
                onClick={() => setNavPanelOpen(true)}
                className="lg:hidden w-full mb-4 flex items-center justify-between gap-3 rounded-md px-4 text-left"
                style={{ minHeight: 48, border: '1px solid #DEE2E6', background: '#FFFFFF', color: '#2C3E50' }}
                aria-haspopup="dialog"
                aria-expanded={navPanelOpen}
              >
                <span className="text-sm font-semibold">☰ Sections</span>
                <span className="text-sm" style={{ color: '#6C757D' }}>
                  {activeSection + 1} / {sections.length} — {currentSection.title}
                </span>
              </button>
              <div className="flex items-start gap-3 mb-5 sm:mb-6">
                <span className="text-2xl sm:text-3xl flex-shrink-0">{currentSection.icon}</span>
                <div>
                  <h2 className="text-xl font-semibold" style={{ color: '#2C3E50' }}>
                    {currentSection.title}
                  </h2>
                  <p className="text-sm" style={{ color: '#6C757D' }}>
                    Section {activeSection + 1} / {sections.length}
                    {visibleFields.length > 0 && (
                      <span className="ml-2 font-medium" style={{ color: '#C0392B' }}>
                        {completedFields}/{visibleFields.length} complétés
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 w-full max-w-3xl">
                {visibleFields.map(field => (
                  <div key={field.key} className="rounded-md p-3 sm:p-4 transition-all min-w-0"
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E9ECEF',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                    }}
                    onMouseEnter={e => e.currentTarget.style.borderColor = '#CED4DA'}
                    onMouseLeave={e => e.currentTarget.style.borderColor = '#E9ECEF'}
                  >
                    <label className="text-sm font-medium mb-2.5 flex items-start gap-2 min-w-0"
                      style={{ color: '#2C3E50' }}>
                      {field.label}
                      {field.tooltip && (
                        <span
                          title={field.tooltip}
                          className="inline-flex items-center justify-center w-4 h-4 rounded-full text-xs cursor-help flex-shrink-0"
                          style={{ backgroundColor: '#EBF5FB', color: '#2980B9', border: '1px solid #AED6F1', fontSize: '10px' }}
                        >
                          i
                        </span>
                      )}
                    </label>

                    {field.type === 'boolean' && (
                      <div className="flex gap-2 sm:gap-3">
                        {[true, false].map(val => (
                          <button key={String(val)}
                            onClick={() => updateConfig(field.key, val)}
                            className="flex-1 py-2 rounded text-sm font-medium transition-colors"
                            style={{
                              backgroundColor: config[field.key] === val
                                ? (val ? '#EAFAF1' : '#FDEDEC')
                                : '#F8F9FA',
                              color: config[field.key] === val
                                ? (val ? '#27AE60' : '#C0392B')
                                : '#6C757D',
                              border: `1px solid ${config[field.key] === val
                                ? (val ? '#A9DFBF' : '#F1948A')
                                : '#DEE2E6'}`,
                            }}>
                            {val ? 'Oui' : 'Non'}
                          </button>
                        ))}
                      </div>
                    )}

                    {field.type === 'number' && (
                      <input type="number"
                        value={hasValue(config[field.key]) ? config[field.key] : ''}
                        onChange={e => updateConfig(field.key, parseOptionalNumber(e.target.value))}
                        placeholder="0" min="0"
                        className={inputCls} style={inputSty}
                        onFocus={e => e.target.style.borderColor = '#C0392B'}
                        onBlur={e => e.target.style.borderColor = '#CED4DA'}
                      />
                    )}

                    {field.type === 'select' && (
                      <select value={config[field.key] || ''}
                        onChange={e => updateConfig(field.key, e.target.value)}
                        className={inputCls} style={inputSty}
                        onFocus={e => e.target.style.borderColor = '#C0392B'}
                        onBlur={e => e.target.style.borderColor = '#CED4DA'}
                      >
                        <option value="">Sélectionner...</option>
                        {field.options?.map(opt => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    )}

                    {field.type === 'text' && ['pointRassemblement', 'pointRassemblement2', 'lieuAccueilTemporaire'].includes(field.key) && (
                      <MapPicker
                        label={field.label}
                        value={config[field.key] || ''}
                        coords={config[`${field.key}_coords`] || null}
                        buildingAddress={buildingAddress}
                        onValueChange={val => updateConfig(field.key, val)}
                        onCoordsChange={coords => updateConfig(`${field.key}_coords`, coords)}
                        onMapSnapshot={snapshot => updateConfig(`${field.key}_snapshot`, snapshot)}
                      />
                    )}
                    {config[`${field.key}_snapshot`] && ['pointRassemblement', 'pointRassemblement2', 'lieuAccueilTemporaire'].includes(field.key) && (
                      <img src={config[`${field.key}_snapshot`]} style={{ width: '100%', marginTop: '8px', borderRadius: '4px' }} />
                    )}

                    {field.type === 'text' && !['pointRassemblement', 'pointRassemblement2', 'lieuAccueilTemporaire'].includes(field.key) && (
                      <input type="text"
                        value={config[field.key] || ''}
                        onChange={e => updateConfig(field.key, e.target.value)}
                        placeholder="Entrer une valeur..."
                        className={inputCls} style={inputSty}
                        onFocus={e => e.target.style.borderColor = '#C0392B'}
                        onBlur={e => e.target.style.borderColor = '#CED4DA'}
                      />
                    )}

                    {field.type === 'date' && (
                      <input type="date"
                        value={config[field.key] || ''}
                        onChange={e => updateConfig(field.key, e.target.value)}
                        className={inputCls} style={inputSty}
                        onFocus={e => e.target.style.borderColor = '#C0392B'}
                        onBlur={e => e.target.style.borderColor = '#CED4DA'}
                      />
                    )}

                    {field.type === 'checkbox_group' && (
                      <CheckboxGroupField
                        field={field}
                        value={config[field.key] || []}
                        onChange={val => updateConfig(field.key, val)}
                      />
                    )}

                    {field.type === 'dynamic_list' && (
                      <div className="space-y-3">
                        {/* Recherche REPTOX pour matières dangereuses */}
                        {field.key === 'matieresList' && (
                          <div>
                            <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                              🔍 Recherche rapide — Base CORO + REPTOX (CNESST)
                            </p>
                            <DangerousSubstanceSearch
                              onSelect={substance => {
                                const newItem = {
                                  nom: substance.nameFR,
                                  numeroUN: `UN${substance.unNumber}`,
                                  quantiteEmplacement: '',
                                  tmd: true,
                                  simdut: !!substance.simdutClass,
                                  _tmdClass: substance.tmdClass,
                                  _tmdClassLabel: substance.tmdClassLabel,
                                  _simdutClass: substance.simdutClass || '',
                                  _placardCode: substance.placardCode,
                                };
                                updateList(field.key, [...(lists[field.key] || []), newItem]);
                              }}
                            />
                            <p className="text-xs mt-1.5" style={{ color: '#ADB5BD' }}>
                              Tapez le nom (ex: Diesel) ou le numéro UN (ex: 1202) — ou ajoutez manuellement ci-dessous
                            </p>
                          </div>
                        )}
                        <DynamicListEditor
                          field={field}
                          items={lists[field.key] || []}
                          onChange={items => updateList(field.key, items)}
                          autoExpandIdx={field.key === 'matieresList' ? (lists[field.key] || []).length - 1 : null}
                        />
                      </div>
                    )}

                    {field.type === 'schedule_grid' && (
                      <ScheduleGrid
                        value={config[field.key]}
                        onChange={val => updateConfig(field.key, val)}
                      />
                    )}
                  </div>
                ))}
              </div>

              {/* Navigation */}
              <div className="flex flex-col sm:flex-row gap-3 mt-6 w-full max-w-3xl">
                {activeSection > 0 && (
                  <button onClick={() => {
                    let prev = activeSection - 1;
                    while (prev > 0 && sections[prev].id === 'industriel' && !isIndustrialContext) {
                      prev--;
                    }
                    setActiveSection(prev);
                  }}
                    className="flex-1 font-medium py-3 rounded-md text-sm transition-colors"
                    style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
                    onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
                    onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                  >
                    ← Précédent
                  </button>
                )}
                {activeSection < sections.length - 1 && (
                  <button onClick={() => {
                    let next = activeSection + 1;
                    while (next < sections.length - 1 && sections[next].id === 'industriel' && !isIndustrialContext) {
                      next++;
                    }
                    setActiveSection(next);
                  }}
                    className="flex-1 text-white font-medium py-3 rounded-md text-sm"
                    style={{ backgroundColor: '#C0392B' }}
                    onMouseEnter={e => e.currentTarget.style.backgroundColor = '#A93226'}
                    onMouseLeave={e => e.currentTarget.style.backgroundColor = '#C0392B'}
                  >
                    Suivant →
                  </button>
                )}
                {activeSection === sections.length - 1 && (
                  <button onClick={() => void handleSave()} disabled={!planIsEditable}
                    className="flex-1 text-white font-medium py-3 rounded-md text-sm disabled:opacity-50"
                    style={{ backgroundColor: '#27AE60' }}
                    onMouseEnter={e => e.currentTarget.style.backgroundColor = '#1E8449'}
                    onMouseLeave={e => e.currentTarget.style.backgroundColor = '#27AE60'}
                  >
                    Terminer la configuration ✓
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Panneau analyse */}
        <div className="hidden xl:block w-80 overflow-y-auto flex-shrink-0"
          style={{
            backgroundColor: '#FFFFFF',
            borderLeft: '1px solid #DEE2E6',
          }}>
          <div className="p-4">
            <div className="flex flex-col items-start gap-1 mb-4">
              <div className="flex items-center justify-between gap-3 w-full">
              <h3 className="font-semibold text-sm" style={{ color: '#2C3E50' }}>
                Analyse en temps réel
              </h3>
              {analyzing && (
                <span className="text-xs animate-pulse flex-shrink-0" style={{ color: '#C0392B' }}>
                  Analyse...
                </span>
              )}
              </div>
              <p className="text-xs mt-1" style={{ color: '#6C757D' }}>
                Le score de conformité évalue le respect des normes réglementaires, pas l'avancement de votre saisie.
              </p>
            </div>

            {!analysis ? (
              <div className="text-center py-8">
                <p className="text-xs" style={{ color: '#ADB5BD' }}>
                  Répondez aux questions pour voir l'analyse
                </p>
              </div>
            ) : (
              <div className="space-y-4">

                {/* Profil réglementaire CNPI 2020 */}
                {analysis.profilReglementaire && (
                  <ProfilReglementaireCard profil={analysis.profilReglementaire} />
                )}

                {/* Scores — Complétude + Conformité */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-md p-3"
                    style={{ backgroundColor: '#EBF5FB', border: '1px solid #AED6F1' }}>
                    <p className="text-xs mb-1" style={{ color: '#2980B9', fontWeight: 600 }}>Complétude</p>
                    <div className="flex items-end gap-1">
                      <span className="text-2xl font-bold" style={{
                        color: analysis.scoreCompletude >= 80 ? '#2980B9' :
                               analysis.scoreCompletude >= 60 ? '#F39C12' : '#C0392B',
                      }}>
                        {analysis.scoreCompletude}
                      </span>
                      <span className="text-xs mb-1" style={{ color: '#ADB5BD' }}>%</span>
                    </div>
                    <div className="w-full rounded-full h-1.5 mt-1.5" style={{ backgroundColor: '#D6EAF8' }}>
                      <div className="h-1.5 rounded-full transition-all" style={{
                        width: `${analysis.scoreCompletude}%`,
                        backgroundColor: '#2980B9',
                      }} />
                    </div>
                    <p style={{ color: '#85C1E9', fontSize: '9px', marginTop: '4px' }}>Champs clés remplis</p>
                  </div>
                  <div className="rounded-md p-3"
                    style={{ backgroundColor: '#F8F9FA', border: '1px solid #E9ECEF' }}>
                    <p className="text-xs mb-1" style={{ color: '#6C757D', fontWeight: 600 }}>Conformité</p>
                    <div className="flex items-end gap-1">
                      <span className="text-2xl font-bold" style={{
                        color: analysis.score >= 80 ? '#27AE60' :
                               analysis.score >= 60 ? '#F39C12' : '#C0392B',
                      }}>
                        {analysis.score}
                      </span>
                      <span className="text-xs mb-1" style={{ color: '#ADB5BD' }}>/100</span>
                    </div>
                    <div className="w-full rounded-full h-1.5 mt-1.5" style={{ backgroundColor: '#E9ECEF' }}>
                      <div className="h-1.5 rounded-full transition-all" style={{
                        width: `${analysis.score}%`,
                        backgroundColor: analysis.score >= 80 ? '#27AE60' :
                                         analysis.score >= 60 ? '#F39C12' : '#C0392B',
                      }} />
                    </div>
                    <p style={{ color: '#ADB5BD', fontSize: '9px', marginTop: '4px' }}>Réglementaire CNPI 2020</p>
                  </div>
                </div>

                {/* Rôles actifs */}
                {analysis.rolesActives.length > 0 && (
                  <div>
                    <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                      Rôles actifs ({analysis.rolesActives.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.rolesActives.map(role => (
                        <span key={role} className="text-xs px-2 py-1 rounded font-mono"
                          style={{
                            backgroundColor: '#FDEDEC',
                            color: '#C0392B',
                            border: '1px solid #F1948A',
                          }}>
                          {role}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Rôles recommandés */}
                {analysis.rolesRecommandes.length > 0 && (
                  <div>
                    <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                      Rôles recommandés ({analysis.rolesRecommandes.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.rolesRecommandes.map(role => (
                        <span key={role} className="text-xs px-2 py-1 rounded font-mono"
                          style={{
                            backgroundColor: '#F8F9FA',
                            color: '#495057',
                            border: '1px solid #DEE2E6',
                          }}>
                          {role}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Procédures */}
                {analysis.proceduresActives.length > 0 && (
                  <div>
                    <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                      Procédures ({analysis.proceduresActives.length})
                    </p>
                    <div className="space-y-1">
                      {analysis.proceduresActives.slice(0, 8).map(proc => (
                        <div key={proc} className="rounded px-2 py-1"
                          style={{ backgroundColor: '#F8F9FA', border: '1px solid #E9ECEF' }}>
                          <span className="text-xs font-mono" style={{ color: '#495057' }}>
                            {proc}
                          </span>
                        </div>
                      ))}
                      {analysis.proceduresActives.length > 8 && (
                        <p className="text-xs" style={{ color: '#ADB5BD' }}>
                          +{analysis.proceduresActives.length - 8} autres...
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Validations */}
                {analysis.validations.length > 0 && (
                  <div>
                    <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                      Validations ({analysis.validations.length})
                    </p>
                    <div className="space-y-2">
                      {analysis.validations.map((v, idx) => {
                        const vs = validationStyles[v.type] || validationStyles.INFO;
                        return (
                          <div key={idx} className="rounded p-2.5"
                            style={{
                              backgroundColor: vs.bg,
                              border: `1px solid ${vs.border}`,
                            }}>
                            <div className="flex items-start gap-2">
                              <span className="text-sm flex-shrink-0">{vs.icon}</span>
                              <div>
                                <p className="text-xs font-medium" style={{ color: vs.text }}>
                                  {v.type}
                                </p>
                                <p className="text-xs mt-0.5" style={{ color: vs.text, opacity: 0.85 }}>
                                  {v.message}
                                </p>
                                {v.reference && (
                                  <p className="text-xs mt-1 font-mono"
                                    style={{ color: vs.text, opacity: 0.6 }}>
                                    {v.reference}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sections document */}
                {analysis.sectionsDocument.length > 0 && (
                  <div>
                    <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                      Sections document ({analysis.sectionsDocument.length})
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {analysis.sectionsDocument.map(s => (
                        <span key={s} className="text-xs px-1.5 py-0.5 rounded font-mono"
                          style={{
                            backgroundColor: '#EBF5FB',
                            color: '#2980B9',
                            border: '1px solid #AED6F1',
                          }}>
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Navigation mobile/tablette */}
        {navPanelOpen && (
          <div className="fixed inset-0 z-[60] lg:hidden">
            <button
              type="button"
              aria-label="Fermer la navigation"
              onClick={() => setNavPanelOpen(false)}
              className="absolute inset-0 bg-black/30"
            />
            <div
              className="absolute left-0 top-0 bottom-0 w-[min(88vw,320px)] overflow-y-auto"
              style={{ backgroundColor: '#FFFFFF', boxShadow: '4px 0 18px rgba(0,0,0,0.15)' }}
            >
              <div
                className="sticky top-0 z-10 flex items-center justify-between px-4 py-3"
                style={{ backgroundColor: '#FFFFFF', borderBottom: '1px solid #E9ECEF' }}
              >
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider" style={{ color: '#ADB5BD' }}>
                    Configurateur
                  </p>
                  <p className="text-sm font-semibold" style={{ color: '#2C3E50' }}>
                    Sections
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setNavPanelOpen(false)}
                  className="w-9 h-9 rounded flex items-center justify-center"
                  style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
                >
                  ✕
                </button>
              </div>

              <div className="p-3">
                {(() => {
                  const GROUPS: { label: string; ids: string[] }[] = [
                    { label: 'Général', ids: ['infos_document', 'description', 'certifications', 'emplacements', 'historique'] },
                    { label: 'Sécurité incendie', ids: ['alarme', 'gicleurs', 'systemes_integres', 'extincteurs', 'detecteurs'] },
                    { label: 'Équipements', ids: ['mecanique', 'communication', 'premiers_soins'] },
                    { label: 'Risques', ids: ['matieres', 'points_chauds', 'laboratoires'] },
                    { label: 'Industriel', ids: ['industriel'] },
                  ];

                  return GROUPS.map((group, groupIdx) => {
                    const groupSections = sections
                      .map((s, idx) => ({ ...s, idx }))
                      .filter(s => group.ids.includes(s.id));

                    if (groupSections.length === 0) return null;
                    if (group.ids.includes('industriel') && !isIndustrialContext) return null;

                    return (
                      <div key={groupIdx} className="mb-3">
                        <p
                          className="px-3 text-xs font-bold uppercase tracking-wider mb-1"
                          style={{ color: '#ADB5BD' }}
                        >
                          {group.label}
                        </p>

                        {groupSections.map(section => {
                          const isActive = activeSection === section.idx;
                          return (
                            <button
                              key={section.id}
                              type="button"
                              onClick={() => {
                                setActiveSection(section.idx);
                                setNavPanelOpen(false);
                              }}
                              className="w-full text-left px-3 py-2.5 rounded text-xs mb-1 transition-colors flex items-center gap-2 font-medium"
                              style={{
                                backgroundColor: isActive ? '#FDEDEC' : 'transparent',
                                color: isActive ? '#C0392B' : '#495057',
                                border: isActive ? '1px solid #F1948A' : '1px solid transparent',
                              }}
                            >
                              <span className="flex-shrink-0">{section.icon}</span>
                              <span className="break-words flex-1">{section.title}</span>
                              {(() => {
                                const completion = sectionCompletion(section);
                                if (completion.state === 'none') return null;
                                const mark = completion.state === 'done' ? '✓' : completion.state === 'partial' ? '●' : '○';
                                const color = completion.state === 'done' ? '#27AE60' : completion.state === 'partial' ? '#E67E22' : '#ADB5BD';
                                return <span aria-label={completion.state === 'done' ? 'Section complète' : `${completion.filled} champ(s) sur ${completion.total}`}
                                  style={{ color, fontWeight: 700, flexShrink: 0 }}>{mark}</span>;
                              })()}
                            </button>
                          );
                        })}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
        )}

        {/* Analyse mobile/tablette */}
        {analysisPanelOpen && (
          <div className="fixed inset-0 z-[60] xl:hidden">
            <button
              type="button"
              aria-label="Fermer l'analyse"
              onClick={() => setAnalysisPanelOpen(false)}
              className="absolute inset-0 bg-black/30"
            />
            <div
              className="absolute right-0 top-0 bottom-0 w-[min(92vw,380px)] overflow-y-auto"
              style={{ backgroundColor: '#FFFFFF', boxShadow: '-4px 0 18px rgba(0,0,0,0.15)' }}
            >
              <div
                className="sticky top-0 z-10 flex items-center justify-between gap-3 px-4 py-3"
                style={{ backgroundColor: '#FFFFFF', borderBottom: '1px solid #E9ECEF' }}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold" style={{ color: '#2C3E50' }}>
                    Analyse en temps réel
                  </p>
                  {analyzing && (
                    <p className="text-xs animate-pulse" style={{ color: '#C0392B' }}>
                      Analyse...
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setAnalysisPanelOpen(false)}
                  className="w-9 h-9 rounded flex items-center justify-center flex-shrink-0"
                  style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
                >
                  ✕
                </button>
              </div>

              <div className="p-4">
                <p className="text-xs mb-4" style={{ color: '#ADB5BD' }}>
                  Le score de conformité évalue le respect des normes réglementaires, pas l'avancement de votre saisie.
                </p>

                {!analysis ? (
                  <div className="text-center py-8">
                    <p className="text-xs" style={{ color: '#ADB5BD' }}>
                      Répondez aux questions pour voir l'analyse
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Profil réglementaire CNPI 2020 */}
                    {analysis.profilReglementaire && (
                      <ProfilReglementaireCard profil={analysis.profilReglementaire} />
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-md p-3"
                        style={{ backgroundColor: '#EBF5FB', border: '1px solid #AED6F1' }}>
                        <p className="text-xs mb-1" style={{ color: '#2980B9', fontWeight: 600 }}>Complétude</p>
                        <div className="flex items-end gap-1">
                          <span className="text-2xl font-bold" style={{
                            color: analysis.scoreCompletude >= 80 ? '#2980B9' :
                                   analysis.scoreCompletude >= 60 ? '#F39C12' : '#C0392B',
                          }}>
                            {analysis.scoreCompletude}
                          </span>
                          <span className="text-xs mb-1" style={{ color: '#ADB5BD' }}>%</span>
                        </div>
                        <div className="w-full rounded-full h-1.5 mt-1.5" style={{ backgroundColor: '#D6EAF8' }}>
                          <div className="h-1.5 rounded-full transition-all" style={{
                            width: `${analysis.scoreCompletude}%`,
                            backgroundColor: '#2980B9',
                          }} />
                        </div>
                        <p style={{ color: '#85C1E9', fontSize: '9px', marginTop: '4px' }}>Champs clés remplis</p>
                      </div>
                      <div className="rounded-md p-3"
                        style={{ backgroundColor: '#F8F9FA', border: '1px solid #E9ECEF' }}>
                        <p className="text-xs mb-1" style={{ color: '#6C757D', fontWeight: 600 }}>Conformité</p>
                        <div className="flex items-end gap-1">
                          <span className="text-2xl font-bold" style={{
                            color: analysis.score >= 80 ? '#27AE60' :
                                   analysis.score >= 60 ? '#F39C12' : '#C0392B',
                          }}>
                            {analysis.score}
                          </span>
                          <span className="text-xs mb-1" style={{ color: '#ADB5BD' }}>/100</span>
                        </div>
                        <div className="w-full rounded-full h-1.5 mt-1.5" style={{ backgroundColor: '#E9ECEF' }}>
                          <div className="h-1.5 rounded-full transition-all" style={{
                            width: `${analysis.score}%`,
                            backgroundColor: analysis.score >= 80 ? '#27AE60' :
                                             analysis.score >= 60 ? '#F39C12' : '#C0392B',
                          }} />
                        </div>
                        <p style={{ color: '#ADB5BD', fontSize: '9px', marginTop: '4px' }}>Réglementaire CNPI 2020</p>
                      </div>
                    </div>

                    {analysis.rolesActives.length > 0 && (
                      <div>
                        <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                          Rôles actifs ({analysis.rolesActives.length})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {analysis.rolesActives.map(role => (
                            <span
                              key={role}
                              className="text-xs px-2 py-1 rounded font-mono"
                              style={{ backgroundColor: '#FDEDEC', color: '#C0392B', border: '1px solid #F1948A' }}
                            >
                              {role}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {analysis.rolesRecommandes.length > 0 && (
                      <div>
                        <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                          Rôles recommandés ({analysis.rolesRecommandes.length})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {analysis.rolesRecommandes.map(role => (
                            <span
                              key={role}
                              className="text-xs px-2 py-1 rounded font-mono"
                              style={{ backgroundColor: '#F8F9FA', color: '#495057', border: '1px solid #DEE2E6' }}
                            >
                              {role}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {analysis.proceduresActives.length > 0 && (
                      <div>
                        <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                          Procédures ({analysis.proceduresActives.length})
                        </p>
                        <div className="space-y-1">
                          {analysis.proceduresActives.slice(0, 8).map(proc => (
                            <div
                              key={proc}
                              className="rounded px-2 py-1"
                              style={{ backgroundColor: '#F8F9FA', border: '1px solid #E9ECEF' }}
                            >
                              <span className="text-xs font-mono break-all" style={{ color: '#495057' }}>
                                {proc}
                              </span>
                            </div>
                          ))}
                          {analysis.proceduresActives.length > 8 && (
                            <p className="text-xs" style={{ color: '#ADB5BD' }}>
                              +{analysis.proceduresActives.length - 8} autres...
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {analysis.validations.length > 0 && (
                      <div>
                        <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                          Validations ({analysis.validations.length})
                        </p>
                        <div className="space-y-2">
                          {analysis.validations.map((v, idx) => {
                            const vs = validationStyles[v.type] || validationStyles.INFO;
                            return (
                              <div
                                key={idx}
                                className="rounded p-2.5"
                                style={{ backgroundColor: vs.bg, border: `1px solid ${vs.border}` }}
                              >
                                <div className="flex items-start gap-2">
                                  <span className="text-sm flex-shrink-0">{vs.icon}</span>
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium" style={{ color: vs.text }}>
                                      {v.type}
                                    </p>
                                    <p className="text-xs mt-0.5 break-words" style={{ color: vs.text, opacity: 0.85 }}>
                                      {v.message}
                                    </p>
                                    {v.reference && (
                                      <p className="text-xs mt-1 font-mono break-all" style={{ color: vs.text, opacity: 0.6 }}>
                                        {v.reference}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {analysis.sectionsDocument.length > 0 && (
                      <div>
                        <p className="text-xs font-medium mb-2" style={{ color: '#6C757D' }}>
                          Sections document ({analysis.sectionsDocument.length})
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {analysis.sectionsDocument.map(s => (
                            <span
                              key={s}
                              className="text-xs px-1.5 py-0.5 rounded font-mono break-all"
                              style={{ backgroundColor: '#EBF5FB', color: '#2980B9', border: '1px solid #AED6F1' }}
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}