'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Plus, Trash2, Download, Copy } from 'lucide-react';
import api from '@/lib/api';
import { toast } from '@/lib/toast';
import { confirmAction } from '@/lib/confirm-dialog';
import { useAuthStore } from '@/stores/auth.store';
import ActivityTasksSection from '@/app/planning/ActivityTasksSection';
import { formatCivilDate } from '@/app/planning/time';
import { downloadActivityIcs } from '@/lib/download-ics';
import InfoTip from '@/components/ui/InfoTip';
import TrainingQuestionnaireModal from '@/components/TrainingQuestionnaireModal';

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  a_faire:  { label: 'À faire',  color: '#2980B9', bg: '#EBF5FB' },
  fait:     { label: 'Fait',     color: '#27AE60', bg: '#EAFAF1' },
  reporte:  { label: 'Reporté',  color: '#E67E22', bg: '#FEF9E7' },
  annule:   { label: 'Annulé',   color: '#95A5A6', bg: '#F8F9FA' },
  termine:  { label: 'Terminé',  color: '#1A5276', bg: '#D6EAF8' },
};

// Types réalisés au bureau du conseiller : le mode présentiel / Teams n'a pas de sens.
const DESK_TYPES = new Set(['creation_document', 'mise_a_jour_document']);

// Une activité planifiée porte son heure de début (UTC) ; une date seule est stockée à minuit UTC.
function formatActivityWhen(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  if (date.getUTCHours() === 0 && date.getUTCMinutes() === 0) return formatCivilDate(value);
  return date.toLocaleString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'America/Toronto' });
}

// « 3h00 » et « 3h » s'affichent pareil : « 3 h », ou « 2 h 30 ».
function formatDuration(value: string): string {
  const match = /^(\d+)\s*h\s*(\d{0,2})$/i.exec(value.trim());
  if (!match) return value;
  const minutes = Number(match[2] || 0);
  return minutes ? `${match[1]} h ${String(minutes).padStart(2, '0')}` : `${match[1]} h`;
}

type ActivityTeam = { bookings?: { assignments: { role: string; user: { firstName: string; lastName: string } }[] }[] };
function leadName(activity: ActivityTeam): string {
  const lead = activity.bookings?.[0]?.assignments.find(item => item.role === 'LEAD');
  return lead ? `${lead.user.firstName} ${lead.user.lastName}` : '';
}

export default function ActivitiesPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;
  const authUser = useAuthStore(state => state.user);
  const canManageTasks = ['ADMIN', 'SUPER_ADMIN', 'OPERATOR'].includes(authUser?.role ?? '');

  const [activities, setActivities] = useState<any[]>([]);
  // Numérote les activités homonymes (ex. 2 formations identiques vendues dans le mandat).
  const labelOf = (activity: any) => activity.customLabel || activity.label;
  const sameLabelCount = (label: string) => activities.filter(item => labelOf(item) === label).length;
  const sameLabelIndex = (id: string, label: string) =>
    activities.filter(item => labelOf(item) === label).findIndex(item => item.id === id) + 1;
  const [activityCatalog, setActivityCatalog] = useState<any[]>([]);
  const [advisors, setAdvisors] = useState<Array<{ id: string; email: string; firstName: string; lastName: string }>>([]);
  const [project, setProject] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [reportModal, setReportModal] = useState<any>(null);
  const [questionnaireActivity, setQuestionnaireActivity] = useState<{ id: string; label: string } | null>(null);
  const [duplicating, setDuplicating] = useState(false);

  const [form, setForm] = useState({
    type: '',
    customLabel: '',
    customDuration: '',
    mode: 'presentiel',
    scheduledDate: '',
    assigneeEmail: '',
    clientEmails: [''],
    notes: '',
  });

  useEffect(() => { fetchData(); }, [projectId]);

  const fetchData = async () => {
    try {
      const [projectRes, activitiesRes, catalogRes, advisorsRes] = await Promise.all([
        api.get(`/projects/${projectId}`),
        api.get(`/projects/${projectId}/activities`),
        api.get('/activities/catalog'),
        api.get('/users/organization/advisors').catch(() => ({ data: [] })),
      ]);
      setAdvisors(advisorsRes.data || []);
      setProject(projectRes.data);
      setActivities(activitiesRes.data);
      setActivityCatalog(catalogRes.data);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const resetForm = () => setForm({
    type: '', customLabel: '', customDuration: '', mode: 'presentiel',
    scheduledDate: '', assigneeEmail: '', clientEmails: [''], notes: '',
  });

  const handleAddActivity = async () => {
    if (!form.type) return;
    const catalog = activityCatalog.find(a => a.type === form.type);
    try {
      await api.post(`/projects/${projectId}/activities`, {
        type: form.type,
        activityTypeId: catalog?.activityTypeId,
        label: form.type === 'autre' ? (form.customLabel || 'Autre') : (catalog?.label || ''),
        duration: form.type === 'autre' ? form.customDuration : (catalog?.duration || ''),
        mode: form.mode,
        customLabel: form.type === 'autre' ? form.customLabel : null,
        customDuration: form.type === 'autre' ? form.customDuration : null,
        scheduledDate: form.scheduledDate || null,
        assigneeEmail: form.assigneeEmail || null,
        clientEmail: form.clientEmails.filter(e => e.trim()).join(','),
        notes: form.notes || null,
      });
      toast('Activité créée.');
      setShowAddModal(false);
      resetForm();
      fetchData();
    } catch (err) { console.error(err); toast('Impossible de créer l’activité.', 'error'); }
  };

  // Résumé calculé par le serveur (taskCount, taskCompletedCount, actualHours).
  const taskSummary = (activity: any) => {
    const total = activity.taskCount ?? (activity.tasks || []).length;
    const done = activity.taskCompletedCount ?? (activity.tasks || []).filter((task: any) => task.status === 'fait').length;
    const hours = activity.actualHours ?? 0;
    return { total, done, open: total - done, hours: Math.round(hours * 100) / 100 };
  };

  const handleStatusChange = async (activity: any, newStatus: string) => {
    if (newStatus === 'reporte') { setReportModal(activity); return; }
    if (newStatus === 'termine') {
      const summary = taskSummary(activity);
      const warnings: string[] = [];
      if (summary.open > 0) warnings.push(`${summary.open} tâche${summary.open > 1 ? 's' : ''} sur ${summary.total} ${summary.open > 1 ? 'sont' : 'est'} encore ouverte${summary.open > 1 ? 's' : ''}.`);
      if (summary.hours === 0) warnings.push('Aucun temps n’est saisi sur cette activité : pensez à « Enregistrer le temps de l’activité réalisée » dans ses tâches.');
      if (warnings.length) {
        const ok = await confirmAction({
          title: 'Terminer l’activité ?',
          message: warnings.join(' '),
          confirmLabel: 'Terminer quand même',
        });
        if (!ok) return;
      }
    }
    try {
      await api.put(`/activities/${activity.id}`, { status: newStatus, expectedUpdatedAt: activity.updatedAt });
      fetchData();
    } catch (err: any) {
      console.error(err);
      toast(err?.response?.data?.message || 'Impossible de changer le statut de l’activité.', 'error');
    }
  };

  const handleClientAccess = async (activity: any, field: 'clientVisible' | 'clientBookable', value: boolean) => {
    try {
      await api.put(`/activities/${activity.id}`, {
        [field]: value,
        expectedUpdatedAt: activity.updatedAt,
        ...(field === 'clientVisible' && !value ? { clientBookable: false } : {}),
      });
      fetchData();
    } catch (err) { console.error(err); }
  };

  const handleReportSubmit = async (newDate: string) => {
    if (!reportModal || !newDate) return;
    try {
      await api.put(`/activities/${reportModal.id}`, { status: 'reporte', reportedDate: newDate, expectedUpdatedAt: reportModal.updatedAt });
      setReportModal(null);
      fetchData();
    } catch (err) { console.error(err); }
  };

  const handleDelete = async (activityId: string) => {
    if (!confirm('Supprimer cette activité ?')) return;
    try {
      await api.delete(`/activities/${activityId}`);
      fetchData();
    } catch (err) { console.error(err); }
  };

  const handleDownloadIcs = async (activityId: string, label: string) => {
    try {
      await downloadActivityIcs(activityId, label);
    } catch {
      toast('Le calendrier n\'a pas pu être téléchargé. Réessayez.', 'error');
    }
  };

  const openExerciseReport = async (activity: any) => {
    try {
      const report = activity.exerciseReport ?? (await api.post(`/activities/${activity.id}/exercise-report`, {})).data;
      router.push(`/exercise-reports/${report.id}`);
    } catch { toast('Le rapport est disponible uniquement pour un exercice admissible.', 'error'); }
  };

  const handleDuplicate = async () => {
    if (!confirm('Dupliquer toutes les activités pour l\'année suivante (+12 mois) ?')) return;
    setDuplicating(true);
    try {
      await api.post(`/projects/${projectId}/activities/duplicate`);
      fetchData();
    } catch (err) { console.error(err); }
    finally { setDuplicating(false); }
  };

  const done = activities.filter(a => a.status === 'termine').length;
  const total = activities.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#F8F9FA' }}>
      <p className="text-sm animate-pulse" style={{ color: '#ADB5BD' }}>Chargement...</p>
    </div>
  );

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#F8F9FA' }}>

      {/* Topbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-4 sticky top-0 z-40"
        style={{ backgroundColor: '#FFFFFF', borderBottom: '1px solid #DEE2E6', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <h1 className="text-xl font-bold cursor-pointer" style={{ color: '#2C3E50' }}
            onClick={() => router.push('/dashboard')}>
            CO<span style={{ color: '#C0392B' }}>RO</span>
          </h1>
          <span style={{ color: '#DEE2E6' }}>|</span>
          <span className="text-sm cursor-pointer truncate min-w-0" style={{ color: '#6C757D' }} title={project?.name}
            onClick={() => router.push(`/projects/${projectId}`)}>
            {project?.name}
          </span>
          <span className="hidden sm:inline" style={{ color: '#DEE2E6' }}>|</span>
          <span className="hidden sm:inline text-sm font-medium whitespace-nowrap" style={{ color: '#C0392B' }}>Activités annuelles</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto">
          <button onClick={handleDuplicate} disabled={duplicating || activities.length === 0}
            className="text-sm px-3 sm:px-4 py-2 rounded flex flex-1 sm:flex-none items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap"
            style={{ border: '1px solid #DEE2E6', color: '#6C757D', minHeight: 40 }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
            <Copy size={14} />
            {duplicating ? 'Duplication...' : <><span className="sm:hidden">Dupliquer</span><span className="hidden sm:inline">Dupliquer pour l&apos;an prochain</span></>}
          </button>
          <button onClick={() => setShowAddModal(true)}
            className="text-white text-sm font-medium px-3 sm:px-4 py-2 rounded flex flex-1 sm:flex-none items-center justify-center gap-2 whitespace-nowrap"
            style={{ backgroundColor: '#C0392B', minHeight: 40 }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = '#A93226'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = '#C0392B'}>
            <Plus size={15} />
            <span className="sm:hidden">Ajouter</span><span className="hidden sm:inline">Ajouter une activité</span>
          </button>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-8">

        {/* Progression */}
        {total > 0 && (
          <div className="rounded-md p-5 mb-6" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-widest" style={{ color: '#ADB5BD' }}>Progression annuelle</p>
                <p className="text-lg sm:text-2xl font-black" style={{ color: '#2C3E50' }}>{done}/{total} activités terminées</p>
              </div>
              <span className="text-2xl sm:text-3xl font-black flex-shrink-0"
                style={{ color: pct === 100 ? '#27AE60' : pct > 50 ? '#F39C12' : '#C0392B' }}>
                {pct}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full" style={{ backgroundColor: '#E9ECEF' }}>
              <div className="h-2 rounded-full transition-all" style={{
                width: `${pct}%`,
                backgroundColor: pct === 100 ? '#27AE60' : pct > 50 ? '#F39C12' : '#C0392B',
              }} />
            </div>
          </div>
        )}

        {/* Liste activités */}
        {activities.length === 0 ? (
          <div className="text-center py-16 rounded-md" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
            <p className="text-4xl mb-4">📅</p>
            <p className="text-sm font-medium" style={{ color: '#6C757D' }}>Aucune activité planifiée</p>
            <p className="text-xs mt-1" style={{ color: '#ADB5BD' }}>Cliquez sur "Ajouter une activité" pour commencer</p>
          </div>
        ) : (
          <div className="space-y-3">
            {activities.map((activity) => {
              const status = STATUS_CONFIG[activity.status] || STATUS_CONFIG['a_faire'];
              const label = activity.customLabel || activity.label;
              return (
                <div key={activity.id} className="rounded-md p-3 sm:p-4"
                  style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 lg:gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="text-sm font-semibold" style={{ color: '#2C3E50' }}>{label}</span>
                        {sameLabelCount(label) > 1 && (
                          <span className="text-xs font-semibold" style={{ color: '#6C757D' }}>({sameLabelIndex(activity.id, label)}/{sameLabelCount(label)})</span>
                        )}
                        {activity.scheduledDate && (
                          <span className="text-xs font-semibold" style={{ color: '#6C757D' }}>📅 {formatActivityWhen(activity.scheduledDate)}</span>
                        )}
                        {leadName(activity) && (
                          <span className="text-xs font-semibold" style={{ color: '#6C757D' }}>👤 {leadName(activity)}</span>
                        )}
                        {!DESK_TYPES.has(activity.type) && <span className="text-xs px-2 py-0.5 rounded-full"
                          style={{ backgroundColor: activity.mode === 'teams' ? '#EBF5FB' : '#EAFAF1', color: activity.mode === 'teams' ? '#2980B9' : '#27AE60' }}>
                          {activity.mode === 'teams' ? '💻 Teams' : '📍 Présentiel'}
                        </span>}
                        {activity.duration && (
                          <span className="text-xs" style={{ color: '#ADB5BD' }}>⏱ {formatDuration(activity.duration)}</span>
                        )}
                        {!activity.scheduledDate && !['annule', 'termine', 'fait'].includes(activity.status) && (
                          <button type="button" onClick={() => router.push(`/planning?projectId=${projectId}&actions=UNPLANNED_ACTIVITY`)}
                            className="text-xs px-2 py-0.5 rounded font-semibold text-white" style={{ backgroundColor: '#C0392B' }}>
                            Planifier
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" style={{ color: '#6C757D' }}>
                        {activity.assigneeEmail && <span>👤 {(() => { const advisor = advisors.find(item => item.email.toLowerCase() === String(activity.assigneeEmail).toLowerCase()); return advisor ? `${advisor.firstName} ${advisor.lastName}`.trim() : activity.assigneeEmail; })()}</span>}
                        {activity.clientEmail && <span>🏢 {activity.clientEmail}</span>}
                        {taskSummary(activity).total > 0 && <span>☑ {taskSummary(activity).done}/{taskSummary(activity).total} tâches · {taskSummary(activity).hours} h saisies</span>}
                      </div>
                      {activity.notes && (
                        <p className="text-xs mt-1" style={{ color: '#6C757D' }}>{activity.notes}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 lg:flex-shrink-0 lg:justify-end">
                      <label className="text-xs inline-flex items-center gap-1 whitespace-nowrap" style={{ minHeight: 36 }}><input type="checkbox" checked={activity.clientVisible ?? true}
                        onChange={e => handleClientAccess(activity, 'clientVisible', e.target.checked)} /> Visible client</label>
                      <label className="text-xs inline-flex items-center gap-1 whitespace-nowrap" style={{ minHeight: 36 }}><input type="checkbox" checked={activity.clientBookable ?? false}
                        disabled={!activity.clientVisible}
                        onChange={e => handleClientAccess(activity, 'clientBookable', e.target.checked)} /> Réservable<InfoTip text="Le client peut choisir lui-même une date dans son portail. Sa demande arrive dans « Demandes client » du planning et devient confirmée quand le responsable accepte." manual="planning" /></label>
                      <select value={activity.status}
                        onChange={e => handleStatusChange(activity, e.target.value)}
                        className="text-xs px-2 py-1.5 rounded font-medium border-0 outline-none cursor-pointer"
                        style={{ backgroundColor: status.bg, color: status.color, minHeight: 36 }}>
                        {Object.entries(STATUS_CONFIG).map(([key, val]) => (
                          <option key={key} value={key}>{val.label}</option>
                        ))}
                      </select>
                      {activity.scheduledDate && (
                        <button onClick={() => handleDownloadIcs(activity.id, label)}
                          className="p-1.5 rounded transition-colors inline-flex items-center justify-center"
                          title="Télécharger invitation Outlook (.ics)" aria-label="Télécharger l’invitation Outlook"
                          style={{ color: '#2980B9', border: '1px solid #AED6F1', minWidth: 36, minHeight: 36 }}
                          onMouseEnter={e => e.currentTarget.style.backgroundColor = '#EBF5FB'}
                          onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                          <Download size={14} />
                        </button>
                      )}
                      {(activity.exerciseReport || ['exercice_table', 'exercice_evacuation'].includes(activity.type)) && (
                        <button onClick={() => void openExerciseReport(activity)} className="px-3 py-2 rounded text-xs font-bold whitespace-nowrap" style={{ color: '#245E4C', border: '1px solid #8FB5A7', minHeight: 36 }}>
                          {activity.exerciseReport ? 'Rapport d’exercice' : 'Créer le rapport'}
                        </button>
                      )}
                      {String(activity.type || '').startsWith('formation') && (
                        <button onClick={() => setQuestionnaireActivity({ id: activity.id, label })} className="px-3 py-2 rounded text-xs font-bold whitespace-nowrap" style={{ color: '#6C3483', border: '1px solid #D2B4DE', minHeight: 36 }}>
                          Questionnaire QR
                        </button>
                      )}
                      <button onClick={() => handleDelete(activity.id)}
                        className="p-1.5 rounded transition-colors inline-flex items-center justify-center" aria-label="Supprimer l’activité"
                        style={{ color: '#C0392B', border: '1px solid #F1948A', minWidth: 36, minHeight: 36 }}
                        onMouseEnter={e => e.currentTarget.style.backgroundColor = '#FDEDEC'}
                        onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <ActivityTasksSection projectId={projectId} activityId={activity.id} canMutate={canManageTasks} />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal ajout activité */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="rounded-lg p-6 w-full max-w-lg mx-4 overflow-y-auto"
            style={{ backgroundColor: '#FFFFFF', border: '1px solid #DEE2E6', maxHeight: '90vh' }}>
            <h2 className="text-lg font-bold mb-4" style={{ color: '#2C3E50' }}>Ajouter une activité</h2>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wide" style={{ color: '#6C757D' }}>Type d'activité</label>
                <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}
                  className="w-full px-3 py-2.5 text-sm rounded"
                  style={{ border: '1px solid #CED4DA', color: '#2C3E50', backgroundColor: '#FFFFFF' }}>
                  <option value="">Sélectionner...</option>
                  {activityCatalog.map(a => (
                    <option key={a.type} value={a.type}>{a.label} {a.duration ? `(${a.duration})` : ''}</option>
                  ))}
                </select>
              </div>

              {form.type === 'autre' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wide" style={{ color: '#6C757D' }}>Nom de l'activité</label>
                    <input type="text" value={form.customLabel}
                      onChange={e => setForm({ ...form, customLabel: e.target.value })}
                      placeholder="Ex: Formation spécifique client..."
                      className="w-full px-3 py-2.5 text-sm rounded"
                      style={{ border: '1px solid #CED4DA', color: '#2C3E50' }} />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wide" style={{ color: '#6C757D' }}>Durée</label>
                    <input type="text" value={form.customDuration}
                      onChange={e => setForm({ ...form, customDuration: e.target.value })}
                      placeholder="Ex: 2h00"
                      className="w-full px-3 py-2.5 text-sm rounded"
                      style={{ border: '1px solid #CED4DA', color: '#2C3E50' }} />
                  </div>
                </>
              )}

              {form.type && (
                <div>
                  <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wide" style={{ color: '#6C757D' }}>Mode de livraison</label>
                  <div className="flex gap-3">
                    {['presentiel', 'teams'].map(m => (
                      <button key={m} onClick={() => setForm({ ...form, mode: m })}
                        className="flex-1 py-2 rounded text-sm font-medium transition-colors"
                        style={{
                          backgroundColor: form.mode === m ? (m === 'teams' ? '#EBF5FB' : '#EAFAF1') : '#F8F9FA',
                          color: form.mode === m ? (m === 'teams' ? '#2980B9' : '#27AE60') : '#6C757D',
                          border: `1px solid ${form.mode === m ? (m === 'teams' ? '#AED6F1' : '#A9DFBF') : '#DEE2E6'}`,
                        }}>
                        {m === 'teams' ? '💻 Teams' : '📍 Présentiel'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wide" style={{ color: '#6C757D' }}>Date prévue</label>
                <input type="date" value={form.scheduledDate}
                  onChange={e => setForm({ ...form, scheduledDate: e.target.value })}
                  className="w-full px-3 py-2.5 text-sm rounded"
                  style={{ border: '1px solid #CED4DA', color: '#2C3E50' }} />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wide" style={{ color: '#6C757D' }}>Responsable</label>
                <select value={form.assigneeEmail}
                  onChange={e => setForm({ ...form, assigneeEmail: e.target.value })}
                  className="w-full px-3 py-2.5 text-sm rounded"
                  style={{ border: '1px solid #CED4DA', color: '#2C3E50', background: '#FFFFFF' }}>
                  <option value="">À affecter plus tard (depuis la planification)</option>
                  {advisors.map(advisor => (
                    <option key={advisor.id} value={advisor.email}>
                      {`${advisor.firstName} ${advisor.lastName}`.trim() || advisor.email}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wide" style={{ color: '#6C757D' }}>Courriels client(s)</label>
                <div className="space-y-2">
                  {form.clientEmails.map((email, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input type="email" value={email}
                        onChange={e => {
                          const updated = [...form.clientEmails];
                          updated[idx] = e.target.value;
                          setForm({ ...form, clientEmails: updated });
                        }}
                        placeholder="contact@client.com"
                        className="w-full px-3 py-2 text-sm rounded"
                        style={{ border: '1px solid #CED4DA', color: '#2C3E50' }} />
                      {form.clientEmails.length > 1 && (
                        <button
                          onClick={() => {
                            const updated = form.clientEmails.filter((_, i) => i !== idx);
                            setForm({ ...form, clientEmails: updated });
                          }}
                          className="flex-shrink-0 px-2 py-1.5 rounded text-xs"
                          style={{ color: '#C0392B', border: '1px solid #F1948A' }}>
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    onClick={() => setForm({ ...form, clientEmails: [...form.clientEmails, ''] })}
                    className="text-xs flex items-center gap-1 px-2 py-1 rounded transition-colors"
                    style={{ color: '#2980B9', border: '1px solid transparent' }}
                    onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#EBF5FB'; e.currentTarget.style.borderColor = '#AED6F1'; }}
                    onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.borderColor = 'transparent'; }}>
                    + Ajouter un courriel
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5 uppercase tracking-wide" style={{ color: '#6C757D' }}>Notes</label>
                <textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })}
                  rows={2} placeholder="Notes ou informations supplémentaires..."
                  className="w-full px-3 py-2 text-sm rounded resize-none"
                  style={{ border: '1px solid #CED4DA', color: '#2C3E50' }} />
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button onClick={() => { setShowAddModal(false); resetForm(); }}
                className="flex-1 py-2.5 rounded text-sm"
                style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}>
                Annuler
              </button>
              <button onClick={handleAddActivity} disabled={!form.type}
                className="flex-1 py-2.5 rounded text-sm text-white font-medium disabled:opacity-50"
                style={{ backgroundColor: '#C0392B' }}>
                Ajouter
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal reporté */}
      {reportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="rounded-lg p-6 w-full max-w-sm mx-4"
            style={{ backgroundColor: '#FFFFFF', border: '1px solid #DEE2E6' }}>
            <h2 className="text-base font-bold mb-2" style={{ color: '#2C3E50' }}>Activité reportée</h2>
            <p className="text-sm mb-4" style={{ color: '#6C757D' }}>Sélectionnez la nouvelle date :</p>
            <input type="date" id="reportDate"
              className="w-full px-3 py-2.5 text-sm rounded mb-4"
              style={{ border: '1px solid #CED4DA', color: '#2C3E50' }} />
            <div className="flex gap-3">
              <button onClick={() => setReportModal(null)}
                className="flex-1 py-2.5 rounded text-sm"
                style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}>
                Annuler
              </button>
              <button onClick={() => {
                const date = (document.getElementById('reportDate') as HTMLInputElement)?.value;
                handleReportSubmit(date);
              }}
                className="flex-1 py-2.5 rounded text-sm text-white font-medium"
                style={{ backgroundColor: '#E67E22' }}>
                Confirmer le report
              </button>
            </div>
          </div>
        </div>
      )}

      {questionnaireActivity && (
        <TrainingQuestionnaireModal
          activityId={questionnaireActivity.id}
          activityLabel={questionnaireActivity.label}
          onClose={() => setQuestionnaireActivity(null)}
        />
      )}
    </div>
  );
}
