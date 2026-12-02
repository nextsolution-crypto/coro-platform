'use client';

import { useState, useEffect } from 'react';
import { Plus, Pencil, Check, X, ChevronDown, ChevronUp, ArrowUp, ArrowDown, EyeOff } from 'lucide-react';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';

// Étapes dans l'ordre réel d'un mandat (et non alphabétique).
const STEP_ORDER = [
  'PRÉPARATION',
  'OPÉRATION',
  'VÉRIFICATIONS INTERNES',
  'APPROBATION CLIENT',
  'IMPRESSION / LIVRAISON / INSTALLATION',
  'MANUTENTION',
  'ADMINISTRATION',
];

const LIST_KIND: Record<string, string> = {
  DOCUMENT: 'Production documentaire',
  ACTIVITE: 'Activité terrain',
};

interface Template {
  id: string;
  taskListId: string | null;
  categoryName: string;
  taskTitle: string;
  order: number;
  documentTypes: string[];
}

interface TaskList {
  id: string;
  name: string;
  description?: string | null;
  category: string;
  documentTypes: string[];
  isDefault: boolean;
  templates: Template[];
  activityTypeLinks?: { policy: { activityType: { id: string; nameFR: string } } }[];
}

const stepRank = (c: string) => {
  const i = STEP_ORDER.indexOf(c);
  return i === -1 ? STEP_ORDER.length : i;
};

function groupBySteps(templates: Template[]) {
  const grouped: Record<string, Template[]> = {};
  templates.forEach(t => { (grouped[t.categoryName] ||= []).push(t); });
  Object.values(grouped).forEach(arr => arr.sort((a, b) => a.order - b.order || a.taskTitle.localeCompare(b.taskTitle, 'fr')));
  return Object.keys(grouped)
    .sort((a, b) => stepRank(a) - stepRank(b) || a.localeCompare(b, 'fr'))
    .map(step => ({ step, tasks: grouped[step] }));
}

const inputStyle = { border: '1px solid #CED4DA', color: '#2C3E50', backgroundColor: '#FFFFFF' };

export default function GlobalTaskListsPage() {
  const [lists, setLists] = useState<TaskList[]>([]);
  const [orphans, setOrphans] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  const [editingTask, setEditingTask] = useState<string | null>(null);
  const [taskDraft, setTaskDraft] = useState({ taskTitle: '', categoryName: '' });
  const [confirmDisableTask, setConfirmDisableTask] = useState<string | null>(null);

  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [newTask, setNewTask] = useState({ categoryName: 'PRÉPARATION', taskTitle: '' });

  const [editingList, setEditingList] = useState<string | null>(null);
  const [listDraft, setListDraft] = useState({ name: '', description: '', category: 'DOCUMENT' });
  const [confirmDisableList, setConfirmDisableList] = useState<string | null>(null);
  const [showNewList, setShowNewList] = useState(false);
  const [newList, setNewList] = useState({ name: '', description: '', category: 'ACTIVITE' });

  useEffect(() => { fetchAll(); }, []);

  const fetchAll = async () => {
    try {
      const [l, t] = await Promise.all([api.get('/task-lists/global'), api.get('/task-templates')]);
      const loaded: TaskList[] = l.data || [];
      setLists(loaded);
      const listIds = new Set(loaded.map(x => x.id));
      setOrphans((t.data?.templates || []).filter((x: Template) => !x.taskListId || !listIds.has(x.taskListId)));
    } catch (err) {
      console.error(err);
      setError('Impossible de charger les listes de tâches.');
    } finally {
      setLoading(false);
    }
  };

  const run = async (fn: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await fetchAll();
      return true;
    } catch (err: any) {
      setError(err?.response?.data?.message || failure);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addTask = async (listId: string) => {
    if (!newTask.taskTitle.trim() || !newTask.categoryName.trim()) return;
    const ok = await run(() => api.post('/task-templates', {
      taskListId: listId,
      categoryName: newTask.categoryName.trim().toUpperCase(),
      taskTitle: newTask.taskTitle.trim(),
    }), 'Impossible d’ajouter la tâche.');
    if (ok) setNewTask({ categoryName: newTask.categoryName, taskTitle: '' });
  };

  const saveTask = async (id: string) => {
    if (!taskDraft.taskTitle.trim()) return;
    const ok = await run(() => api.put(`/task-templates/${id}`, {
      taskTitle: taskDraft.taskTitle.trim(),
      categoryName: taskDraft.categoryName.trim().toUpperCase(),
    }), 'Impossible d’enregistrer la tâche.');
    if (ok) setEditingTask(null);
  };

  // Échange l'ordre de deux tâches voisines de la même étape (numérotation 1..n réécrite).
  const move = async (tasks: Template[], index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= tasks.length) return;
    const reordered = [...tasks];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    await run(async () => {
      for (let i = 0; i < reordered.length; i++) {
        if (reordered[i].order !== i + 1) await api.put(`/task-templates/${reordered[i].id}`, { order: i + 1 });
      }
    }, 'Impossible de réordonner.');
  };

  const saveList = async (id: string) => {
    if (!listDraft.name.trim()) return;
    const ok = await run(() => api.put(`/task-lists/global/${id}`, {
      name: listDraft.name.trim(),
      description: listDraft.description.trim(),
      category: listDraft.category,
    }), 'Impossible d’enregistrer la liste.');
    if (ok) setEditingList(null);
  };

  const createList = async () => {
    if (!newList.name.trim()) return;
    const ok = await run(() => api.post('/task-lists/global', {
      name: newList.name.trim(),
      description: newList.description.trim() || undefined,
      category: newList.category,
    }), 'Impossible de créer la liste.');
    if (ok) { setShowNewList(false); setNewList({ name: '', description: '', category: 'ACTIVITE' }); }
  };

  if (loading) return (
    <AppLayout>
      <div className="flex items-center justify-center py-24">
        <p className="text-sm animate-pulse" style={{ color: '#ADB5BD' }}>Chargement...</p>
      </div>
    </AppLayout>
  );

  const totalTasks = lists.reduce((s, l) => s + l.templates.length, 0);
  const sortedLists = [...lists].sort((a, b) =>
    (a.category === b.category ? 0 : a.category === 'DOCUMENT' ? -1 : 1) || a.name.localeCompare(b.name, 'fr'));

  return (
    <AppLayout>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: '#ADB5BD' }}>Super admin</p>
          <h1 className="text-2xl font-black" style={{ color: '#2C3E50' }}>Listes de tâches CORO</h1>
          <div className="h-1 w-16 mt-2" style={{ backgroundColor: '#C0392B' }} />
          <p className="text-sm mt-3" style={{ color: '#6C757D', maxWidth: 760 }}>
            {lists.length} listes modèles, {totalTasks} tâches, proposées à toutes les organisations : un conseiller les importe
            dans un projet (onglet « Listes de tâches »), et chaque service vendu (type d’activité, réglé dans Paramètres → Types d’activités) copie automatiquement les siennes dans ses activités. Chaque import crée une copie :
            modifier une liste ici ne change pas les projets déjà en cours. Les organisations peuvent aussi créer leurs propres listes.
          </p>
        </div>
        <button onClick={() => setShowNewList(v => !v)}
          className="w-full sm:w-auto justify-center text-white text-sm font-medium px-4 py-2 rounded flex items-center gap-2"
          style={{ backgroundColor: '#C0392B', whiteSpace: 'nowrap' }}>
          <Plus size={15} /> Nouvelle liste
        </button>
      </div>

      {error && (
        <div className="mb-4 px-4 py-3 rounded text-sm" style={{ backgroundColor: '#FDEDEC', color: '#C0392B', border: '1px solid #F1948A' }}>{error}</div>
      )}

      {showNewList && (
        <div className="rounded-md p-4 mb-4" style={{ backgroundColor: '#FFFFFF', border: '1px solid #AED6F1' }}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input value={newList.name} onChange={e => setNewList({ ...newList, name: e.target.value })}
              placeholder="Nom de la liste (ex. Audit de sécurité physique)" className="text-sm px-3 py-2 rounded focus:outline-none" style={inputStyle} />
            <select value={newList.category} onChange={e => setNewList({ ...newList, category: e.target.value })}
              className="text-sm px-3 py-2 rounded focus:outline-none" style={inputStyle}>
              <option value="ACTIVITE">Activité terrain</option>
              <option value="DOCUMENT">Production documentaire</option>
            </select>
            <input value={newList.description} onChange={e => setNewList({ ...newList, description: e.target.value })}
              placeholder="Description (facultative)" className="text-sm px-3 py-2 rounded focus:outline-none" style={inputStyle} />
          </div>
          <div className="flex gap-2 mt-3">
            <button onClick={createList} disabled={busy || !newList.name.trim()}
              className="text-sm px-4 py-2 rounded text-white disabled:opacity-50" style={{ backgroundColor: '#C0392B' }}>Créer la liste</button>
            <button onClick={() => setShowNewList(false)} className="text-sm px-4 py-2 rounded" style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}>Annuler</button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {sortedLists.map(list => {
          const isOpen = !!open[list.id];
          const groups = groupBySteps(list.templates);
          const steps = Array.from(new Set([...STEP_ORDER, ...list.templates.map(t => t.categoryName)]));
          return (
            <div key={list.id} className="rounded-md overflow-hidden" style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF' }}>
              {/* En-tête de liste */}
              {editingList === list.id ? (
                <div className="p-4" style={{ backgroundColor: '#F8F9FA' }}>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <input value={listDraft.name} onChange={e => setListDraft({ ...listDraft, name: e.target.value })}
                      className="text-sm px-3 py-2 rounded focus:outline-none" style={inputStyle} />
                    <select value={listDraft.category} onChange={e => setListDraft({ ...listDraft, category: e.target.value })}
                      className="text-sm px-3 py-2 rounded focus:outline-none" style={inputStyle}>
                      <option value="ACTIVITE">Activité terrain</option>
                      <option value="DOCUMENT">Production documentaire</option>
                    </select>
                    <input value={listDraft.description} onChange={e => setListDraft({ ...listDraft, description: e.target.value })}
                      placeholder="Description" className="text-sm px-3 py-2 rounded focus:outline-none" style={inputStyle} />
                  </div>
                  <div className="flex gap-2 mt-3">
                    <button onClick={() => saveList(list.id)} disabled={busy} className="text-sm px-3 py-1.5 rounded text-white" style={{ backgroundColor: '#27AE60' }}>Enregistrer</button>
                    <button onClick={() => setEditingList(null)} className="text-sm px-3 py-1.5 rounded" style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}>Annuler</button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer"
                  onClick={() => setOpen({ ...open, [list.id]: !isOpen })}>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold" style={{ color: '#2C3E50' }}>{list.name}</span>
                      <span className="text-xs px-2 py-0.5 rounded" style={{ backgroundColor: list.category === 'DOCUMENT' ? '#EBF5FB' : '#EAFAF1', color: list.category === 'DOCUMENT' ? '#2980B9' : '#1E8449' }}>
                        {LIST_KIND[list.category] || list.category}
                      </span>
                      <span className="text-xs" style={{ color: '#ADB5BD' }}>{list.templates.length} tâche{list.templates.length > 1 ? 's' : ''} · {groups.length} étape{groups.length > 1 ? 's' : ''}</span>
                    </div>
                    {list.description && <p className="text-xs mt-0.5" style={{ color: '#6C757D' }}>{list.description}</p>}
                    <p className="text-xs mt-0.5" style={{ color: (list.activityTypeLinks || []).length ? '#2C3E50' : '#B9770E' }}>
                      {(list.activityTypeLinks || []).length
                        ? <>Copiée automatiquement par : {(list.activityTypeLinks || []).map(l => l.policy.activityType.nameFR).join(' · ')}</>
                        : 'Reliée à aucun service : elle ne s’ajoute que si un conseiller l’importe à la main.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0" onClick={e => e.stopPropagation()}>
                    {confirmDisableList === list.id ? (
                      <span className="flex items-center gap-2 text-xs" style={{ color: '#C0392B' }}>
                        Retirer cette liste ? Les projets qui l’ont importée gardent leurs tâches.
                        <button onClick={() => run(() => api.delete(`/task-lists/global/${list.id}`), 'Impossible de retirer la liste.').then(() => setConfirmDisableList(null))}
                          className="px-2 py-1 rounded text-white" style={{ backgroundColor: '#C0392B' }}>Retirer</button>
                        <button onClick={() => setConfirmDisableList(null)} className="px-2 py-1 rounded" style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}>Annuler</button>
                      </span>
                    ) : (
                      <>
                        <button title="Modifier la liste" onClick={() => { setEditingList(list.id); setListDraft({ name: list.name, description: list.description || '', category: list.category }); }}
                          className="p-1.5 rounded" style={{ color: '#2980B9' }}><Pencil size={14} /></button>
                        <button title="Retirer la liste" onClick={() => setConfirmDisableList(list.id)}
                          className="p-1.5 rounded" style={{ color: '#C0392B' }}><EyeOff size={14} /></button>
                      </>
                    )}
                    <button onClick={() => setOpen({ ...open, [list.id]: !isOpen })} className="p-1.5" style={{ color: '#6C757D' }}>
                      {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                  </div>
                </div>
              )}

              {isOpen && (
                <div style={{ borderTop: '1px solid #E9ECEF' }}>
                  {groups.length === 0 && (
                    <p className="px-4 py-4 text-sm" style={{ color: '#ADB5BD' }}>Aucune tâche dans cette liste.</p>
                  )}
                  {groups.map(({ step, tasks }) => (
                    <div key={step}>
                      <div className="px-4 py-2 text-xs font-bold uppercase tracking-wide" style={{ backgroundColor: '#F8F9FA', color: '#6C757D' }}>
                        {step} <span style={{ color: '#ADB5BD', fontWeight: 400 }}>({tasks.length})</span>
                      </div>
                      {tasks.map((t, idx) => (
                        <div key={t.id} className="flex items-center gap-3 px-4 py-2" style={{ borderTop: '1px solid #F1F3F5' }}>
                          <span className="text-xs w-5 text-right" style={{ color: '#ADB5BD' }}>{idx + 1}.</span>
                          {editingTask === t.id ? (
                            <div className="flex-1 flex flex-col md:flex-row gap-2">
                              <input value={taskDraft.taskTitle} onChange={e => setTaskDraft({ ...taskDraft, taskTitle: e.target.value })}
                                className="flex-1 text-sm px-2 py-1 rounded focus:outline-none" style={inputStyle} />
                              <select value={taskDraft.categoryName} onChange={e => setTaskDraft({ ...taskDraft, categoryName: e.target.value })}
                                className="text-sm px-2 py-1 rounded focus:outline-none" style={inputStyle}>
                                {steps.map(s => <option key={s} value={s}>{s}</option>)}
                              </select>
                              <button onClick={() => saveTask(t.id)} disabled={busy} className="p-1.5 rounded" style={{ color: '#27AE60' }} title="Enregistrer"><Check size={15} /></button>
                              <button onClick={() => setEditingTask(null)} className="p-1.5 rounded" style={{ color: '#6C757D' }} title="Annuler"><X size={15} /></button>
                            </div>
                          ) : (
                            <>
                              <span className="flex-1 text-sm" style={{ color: '#2C3E50' }}>{t.taskTitle}</span>
                              {confirmDisableTask === t.id ? (
                                <span className="flex items-center gap-2 text-xs" style={{ color: '#C0392B' }}>
                                  Retirer ?
                                  <button onClick={() => run(() => api.delete(`/task-templates/${t.id}`), 'Impossible de retirer la tâche.').then(() => setConfirmDisableTask(null))}
                                    className="px-2 py-0.5 rounded text-white" style={{ backgroundColor: '#C0392B' }}>Oui</button>
                                  <button onClick={() => setConfirmDisableTask(null)} className="px-2 py-0.5 rounded" style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}>Non</button>
                                </span>
                              ) : (
                                <span className="flex items-center gap-0.5">
                                  <button disabled={busy || idx === 0} onClick={() => move(tasks, idx, -1)} className="p-1 rounded disabled:opacity-30" style={{ color: '#6C757D' }} title="Monter"><ArrowUp size={13} /></button>
                                  <button disabled={busy || idx === tasks.length - 1} onClick={() => move(tasks, idx, 1)} className="p-1 rounded disabled:opacity-30" style={{ color: '#6C757D' }} title="Descendre"><ArrowDown size={13} /></button>
                                  <button onClick={() => { setEditingTask(t.id); setTaskDraft({ taskTitle: t.taskTitle, categoryName: t.categoryName }); }} className="p-1 rounded" style={{ color: '#2980B9' }} title="Modifier"><Pencil size={13} /></button>
                                  <button onClick={() => setConfirmDisableTask(t.id)} className="p-1 rounded" style={{ color: '#C0392B' }} title="Retirer"><X size={13} /></button>
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}

                  {/* Ajout d'une tâche */}
                  {addingTo === list.id ? (
                    <div className="flex flex-col md:flex-row gap-2 px-4 py-3" style={{ borderTop: '1px solid #E9ECEF', backgroundColor: '#F8F9FA' }}>
                      <select value={newTask.categoryName} onChange={e => setNewTask({ ...newTask, categoryName: e.target.value })}
                        className="text-sm px-2 py-1.5 rounded focus:outline-none" style={inputStyle}>
                        {steps.map(s => <option key={s} value={s}>{s}</option>)}
                      </select>
                      <input value={newTask.taskTitle} onChange={e => setNewTask({ ...newTask, taskTitle: e.target.value })}
                        onKeyDown={e => { if (e.key === 'Enter') addTask(list.id); }}
                        placeholder="Intitulé de la tâche" className="flex-1 text-sm px-2 py-1.5 rounded focus:outline-none" style={inputStyle} />
                      <button onClick={() => addTask(list.id)} disabled={busy || !newTask.taskTitle.trim()}
                        className="text-sm px-3 py-1.5 rounded text-white disabled:opacity-50" style={{ backgroundColor: '#C0392B' }}>Ajouter</button>
                      <button onClick={() => setAddingTo(null)} className="text-sm px-3 py-1.5 rounded" style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}>Fermer</button>
                    </div>
                  ) : (
                    <button onClick={() => { setAddingTo(list.id); setNewTask({ categoryName: 'PRÉPARATION', taskTitle: '' }); }}
                      className="w-full text-left text-sm px-4 py-2.5 flex items-center gap-1.5" style={{ borderTop: '1px solid #E9ECEF', color: '#C0392B' }}>
                      <Plus size={13} /> Ajouter une tâche à « {list.name} »
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {orphans.length > 0 && (
        <div className="rounded-md p-4 mt-6" style={{ backgroundColor: '#FEF9E7', border: '1px solid #FAD7A0' }}>
          <p className="text-sm font-semibold mb-1" style={{ color: '#B9770E' }}>
            {orphans.length} tâche{orphans.length > 1 ? 's' : ''} sans liste
          </p>
          <p className="text-xs mb-2" style={{ color: '#6C757D' }}>Elles ne sont importées dans aucun projet. Retirez-les ou recréez-les dans une liste.</p>
          {orphans.map(t => (
            <div key={t.id} className="flex items-center justify-between text-sm py-1" style={{ color: '#2C3E50' }}>
              <span>{t.categoryName} — {t.taskTitle}</span>
              <button onClick={() => run(() => api.delete(`/task-templates/${t.id}`), 'Impossible de retirer la tâche.')}
                className="text-xs px-2 py-0.5 rounded" style={{ border: '1px solid #F1948A', color: '#C0392B' }}>Retirer</button>
            </div>
          ))}
        </div>
      )}
    </AppLayout>
  );
}
