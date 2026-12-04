'use client';
import { sessionMarker } from '@/lib/session';

import { useState, useEffect, useRef } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useAuthStore } from '@/stores/auth.store';
import api from '@/lib/api';
import AppLayout from '@/components/layout/AppLayout';
import { toast } from '@/lib/toast';
import { confirmAction } from '@/lib/confirm-dialog';
import { groupAuditLogs } from '@/lib/auditLabels';
import { PageTitle } from '@/components/ui/Typography';
import ExportModal from '@/components/ExportModal';
import EngagementPanel from '@/components/EngagementPanel';
import ProjectFiles from '@/components/ProjectFiles';

interface Project {
  id: string;
  name: string;
  documentType: string;
  status: string;
  year: number;
  progress: number;
  configData?: Record<string, unknown> | null;
  updatedAt: string;
  clientId: string;
  buildingId: string;
  client: { id: string; name: string };
  building: { id: string; name: string; address: string };
  user: { id: string; firstName: string; lastName: string; email?: string };
  canWrite?: boolean;
  submittedById?: string | null;
  approvedById?: string | null;
  approvedAt?: string | null;
  approvedBy?: { firstName: string; lastName: string } | null;
  officialPdfFr?: string | null;
  officialPdfEn?: string | null;
  exportedPdfFr?: string | null;
  exportedPdfEn?: string | null;
}

const statusColors: Record<string, { bg: string; text: string; border: string }> = {
  DRAFT:       { bg: '#F8F9FA', text: '#6C757D', border: '#DEE2E6' },
  IN_PROGRESS: { bg: '#EBF5FB', text: '#2980B9', border: '#AED6F1' },
  REVIEW:      { bg: '#FEF9E7', text: '#F39C12', border: '#FAD7A0' },
  VALIDATED:   { bg: '#EAFAF1', text: '#27AE60', border: '#A9DFBF' },
  EXPORTED:    { bg: '#F4ECF7', text: '#8E44AD', border: '#D2B4DE' },
  ARCHIVED:    { bg: '#FDEDEC', text: '#C0392B', border: '#F1948A' },
};

const statusLabels: Record<string, string> = {
  DRAFT:       'Brouillon',
  IN_PROGRESS: 'En cours',
  REVIEW:      'En révision',
  VALIDATED:   'Validé',
  EXPORTED:    'Exporté',
  ARCHIVED:    'Archivé',
};

const docTypeColors: Record<string, string> = {
  PSI: '#C0392B', PMU: '#2980B9', PCA: '#27AE60',
  PGC: '#8E44AD', PRA: '#F39C12', PUE: '#E67E22',
};

// Les observations gardent la référence technique « Module N » ; l'affichage donne le nom
// du module, car sa position dans le document suit l'ordre CORO.
const OBSERVATION_MODULE_TITLES: Record<string, string> = {
  'Module 1': 'Introduction', 'Module 2': 'Liste téléphonique', 'Module 3': 'Rôles et responsabilités',
  'Module 4': 'Procédures', 'Module 6': 'Plans techniques', 'Module 7': 'Description du site', 'Module 8': 'Registres et annexes',
};
function observationModuleLabel(value: string, documentType?: string) {
  if (documentType === 'PCA') return value;
  return OBSERVATION_MODULE_TITLES[value] ?? value;
}

export default function ProjectDetailPage() {
  const router    = useRouter();
  const params    = useParams();
  const projectId = params?.id as string;
  const { user: authUser, isAuthenticated, initAuth } = useAuthStore();

  const [project,     setProject]     = useState<Project | null>(null);
  const isAdmin = authUser?.role === 'ADMIN' || authUser?.role === 'SUPER_ADMIN';
  const [orgUsers, setOrgUsers] = useState<Array<{ id: string; firstName?: string; lastName?: string; email: string; isActive?: boolean; role?: string }>>([]);
  const [ownerSaving, setOwnerSaving] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || !isAdmin) return;
    api.get('/users/organization')
      .then(res => setOrgUsers((res.data || []).filter((u: any) => u.isActive !== false && ['ADMIN', 'SUPER_ADMIN', 'OPERATOR'].includes(u.role))))
      .catch(() => setOrgUsers([]));
  }, [isAuthenticated, isAdmin]);

  const changeOwner = async (userId: string) => {
    if (!project || !userId || userId === project.user?.id) return;
    const next = orgUsers.find(u => u.id === userId);
    const name = next ? `${next.firstName ?? ''} ${next.lastName ?? ''}`.trim() || next.email : 'ce conseiller';
    const ok = await confirmAction({
      title: 'Changer le propriétaire',
      message: `${name} deviendra propriétaire du projet et pourra le modifier et le soumettre.`,
      confirmLabel: 'Changer',
    });
    if (!ok) return;
    setOwnerSaving(true);
    try {
      await api.patch(`/projects/${project.id}/owner`, { userId });
      toast(`Propriétaire changé : ${name}`, 'success');
      await fetchData();
    } catch (err: any) {
      toast(err?.response?.data?.message || 'Le propriétaire n\'a pas pu être changé.', 'error');
    } finally {
      setOwnerSaving(false);
    }
  };
  const [loading,     setLoading]     = useState(true);
  const [loadError, setLoadError] = useState<{ kind: 'not-found' | 'forbidden' | 'session' | 'unavailable'; message: string } | null>(null);
  const [secondaryWarning, setSecondaryWarning] = useState(false);
  const [versionConflict, setVersionConflict] = useState(false);
  const requestSequence = useRef(0);
  const [generating,  setGenerating]  = useState(false);
  const [hasDocument, setHasDocument] = useState(false);
  // Réponses du configurateur déjà enregistrées : suffisent pour créer un modèle.
  const hasConfig = !!project?.configData && typeof project.configData === 'object' && Object.keys(project.configData).length > 0;
  const [documentVersion, setDocumentVersion] = useState(0);
  const [justGenerated, setJustGenerated] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [exportingGuide, setExportingGuide] = useState(false);
  const handleExportGuide = async (language: 'fr' | 'en' | 'both') => {
    setExportingGuide(true);
    try {
      const token = sessionMarker();
      const safeName = (project?.name || 'guide').replace(/[^a-z0-9]/gi, '-');

      if (language === 'both') {
        // Exporter FR et EN séparément
        for (const lang of ['fr', 'en'] as const) {
          const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/projects/${projectId}/guide/export`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ language: lang }),
          });
          if (!res.ok) throw new Error('Erreur export guide');
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${safeName}-Guide-${lang.toUpperCase()}.pdf`;
          a.click();
          URL.revokeObjectURL(url);
        }
      } else {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/projects/${projectId}/guide/export`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ language }),
        });
        if (!res.ok) throw new Error('Erreur export guide');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeName}-Guide-${language.toUpperCase()}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      }
      setShowGuideModal(false);
    } catch (err) { console.error(err); }
    finally { setExportingGuide(false); }
  };
  const [showFlipchartModal, setShowFlipchartModal] = useState(false);
  const [exportingFlipchart, setExportingFlipchart] = useState(false);
  const [flipchartError, setFlipchartError] = useState('');
  const handleExportFlipchart = async (language: 'fr' | 'en') => {
    setExportingFlipchart(true);
    setFlipchartError('');
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/projects/${projectId}/export/flipchart/${language}`, {
        headers: { 'Authorization': `Bearer ${sessionMarker()}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.message || 'Le flipchart n’a pas pu être produit.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(project?.name || 'plan').replace(/[^a-z0-9]/gi, '-')}-Flipchart-${language.toUpperCase()}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setShowFlipchartModal(false);
    } catch (err: any) {
      setFlipchartError(err?.message || 'Le flipchart n’a pas pu être produit.');
    } finally {
      setExportingFlipchart(false);
    }
  };
  const [hasPlans, setHasPlans] = useState(false);
  const [statusChanging, setStatusChanging] = useState(false);
  const [validations, setValidations] = useState<any[]>([]);
  const [qualityScore, setQualityScore] = useState<any>(null);

  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateDesc, setTemplateDesc] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateSaved, setTemplateSaved] = useState(false);

  const [showAudit, setShowAudit] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const [showApprovalModal, setShowApprovalModal] = useState<'approve' | 'reject' | 'request-revision' | null>(null);
  const [approvalComment, setApprovalComment] = useState('');
  const [processingApproval, setProcessingApproval] = useState(false);
  const [observations, setObservations] = useState<any[]>([]);
  // Dernier retour (conseiller) ou refus (client) : affiché quand le plan revient « En cours ».
  const [lastReturn, setLastReturn] = useState<null | { type: 'INTERNAL_RETURN' | 'CLIENT_REFUSED' | 'REOPENED'; by: string | null; at: string; reason: string }>(null);
  const [showObservations, setShowObservations] = useState(false);
  const [newObservation, setNewObservation] = useState('');
  const [newObsModule, setNewObsModule] = useState('');
  const [addingObs, setAddingObs] = useState(false);
  const [canApprove, setCanApprove] = useState(false);
  const [reviewRequest, setReviewRequest] = useState<any>(null);
  const [previewing, setPreviewing] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [projectComments,  setProjectComments]  = useState<any[]>([]);
  const [versionHistory,   setVersionHistory]   = useState<any[]>([]);
  const [showVersions,     setShowVersions]     = useState(false);

  useEffect(() => { initAuth(); }, []);

  useEffect(() => {
    if (isAuthenticated) fetchData();
    else {
      const token = sessionMarker();
      if (!token) router.push('/login');
    }
  }, [isAuthenticated, projectId]);

  // Retour sur l'onglet : relire l'état (soumission, retour, observations
  // d'un collègue) pour ne pas travailler sur une page périmée.
  useEffect(() => {
    if (!isAuthenticated) return;
    const onVisible = () => {
      // Rafraîchissement discret : pas d'écran de chargement, rien de perdu.
      if (document.visibilityState === 'visible' && !showApprovalModal) fetchData(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [isAuthenticated, projectId, showApprovalModal]);

  const fetchData = async (silent = false) => {
  if (!projectId) return;
  const sequence = ++requestSequence.current;
  if (!silent) setLoading(true);
  setLoadError(null);
  setSecondaryWarning(false);
  try {
      const [projectRes, docRes, plansRes] = await Promise.all([
        api.get(`/projects/${projectId}`),
        api.get(`/generator/document/${projectId}`).catch(() => ({ data: null })),
        api.get(`/projects/${projectId}/building-plans`).catch(() => ({ data: [] })),
      ]);
      if (sequence !== requestSequence.current) return;
      setProject(projectRes.data);
      setHasDocument(!!docRes.data);
      setDocumentVersion(Number(docRes.data?.version ?? 0));
      setHasPlans((plansRes.data || []).length > 0);

      if (docRes.data) {
        try {
          const [valRes, scoreRes] = await Promise.all([
            api.get(`/generator/validate/${projectId}`),
            api.get(`/projects/${projectId}/quality-score`),
          ]);
          setValidations(valRes.data || []);
          setQualityScore(scoreRes.data || null);
        } catch {
          if (sequence === requestSequence.current) {
            setValidations([]);
            setSecondaryWarning(true);
          }
        }
      }

      // Observations et permission d'approuver
      try {
        const [obsRes, canRes, commentsRes, returnRes] = await Promise.allSettled([
          api.get(`/approval/${projectId}/observations`),
          api.get(`/approval/${projectId}/can-approve`),
          api.get(`/projects/${projectId}/comments`),
          api.get(`/approval/${projectId}/last-return`),
        ]);
        if (sequence !== requestSequence.current) return;
        if (obsRes.status === 'fulfilled') setObservations(obsRes.value.data || []);
        if (canRes.status === 'fulfilled') {
          setCanApprove(canRes.value.data?.canApprove || false);
          setReviewRequest(canRes.value.data?.reviewRequest || null);
        }
        setProjectComments(commentsRes.status === 'fulfilled' ? commentsRes.value.data || [] : []);
        setLastReturn(returnRes.status === 'fulfilled' ? returnRes.value.data || null : null);
        if (obsRes.status === 'rejected' || canRes.status === 'rejected') setSecondaryWarning(true);
      } catch { if (sequence === requestSequence.current) setSecondaryWarning(true); }

      try {
        const versRes = await api.get(`/projects/${projectId}/versions`);
        const versions = (versRes.data || []).map((v: any) => ({
          versionNumber: v.versionNumber,
          label:         v.label || `v${v.versionNumber}`,
          createdAt:     v.createdAt,
          approvedBy:    v.approvedBy    ?? null,
          approvedAt:    v.approvedAt    ?? null,
          signedBy:      v.signedBy      ?? null,
          signedAt:      v.signedAt      ?? null,
          signedEmail:   v.signedEmail   ?? null,
          decision:      v.decision      ?? null,
        }));
        setVersionHistory(versions);
      } catch { if (sequence === requestSequence.current) setSecondaryWarning(true); }
    } catch (err: any) {
      if (sequence !== requestSequence.current) return;
      console.error(err);
      setProject(null);
      const status = err?.response?.status;
      if (status === 404) setLoadError({ kind: 'not-found', message: 'Projet introuvable.' });
      else if (status === 401) setLoadError({ kind: 'session', message: 'Votre session a expiré. Reconnectez-vous pour continuer.' });
      else if (status === 403) setLoadError({ kind: 'forbidden', message: 'Ce projet est introuvable ou inaccessible.' });
      else setLoadError({ kind: 'unavailable', message: 'Impossible de charger le projet pour le moment.' });
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  };

  const handleChangeStatus = async (newStatus: string) => {
    setStatusChanging(true);
    try {
      await api.put(`/projects/${projectId}`, { status: newStatus, expectedUpdatedAt: project?.updatedAt });
      await fetchData();
      setVersionConflict(false);
      toast(newStatus === 'ARCHIVED' ? 'Projet archivé.' : 'Statut mis à jour.');
    } catch (err: any) {
      if (err?.response?.status === 409) {
        setVersionConflict(true);
        toast('Le projet a été modifié dans une autre session. Rechargez la version actuelle.', 'error');
      } else toast('Erreur lors du changement de statut.', 'error');
    } finally {
      setStatusChanging(false);
    }
  };

  const handleGenerate = async () => {
    if (
      hasDocument &&
      !(await confirmAction({
        title: 'Régénérer le document ?',
        message:
          'Le contenu sera recalculé à partir du configurateur.\n\n' +
          'Conservés : les textes que vous avez modifiés dans l’éditeur, les contacts du module 2, ' +
          'l’organigramme, les plans, les photos et la description du site, les registres et les procédures ajoutées.\n\n' +
          'Recalculés : les autres textes, les procédures et les sections applicables.',
        confirmLabel: 'Régénérer',
      }))
    )
      return;
    setGenerating(true);
    const intentStorageKey = `coro_generation_intent_${projectId}`;
    try {
      const configStr = localStorage.getItem(`coro_config_${projectId}`);
      const config = configStr ? JSON.parse(configStr) : {};
      const signature = JSON.stringify({ documentVersion, config });
      let intent: { key: string; signature: string } | null = null;
      try {
        intent = JSON.parse(sessionStorage.getItem(intentStorageKey) || 'null');
      } catch {
        sessionStorage.removeItem(intentStorageKey);
      }
      if (!intent || intent.signature !== signature) {
        intent = { key: crypto.randomUUID(), signature };
        sessionStorage.setItem(intentStorageKey, JSON.stringify(intent));
      }
      await api.post(`/generator/generate/${projectId}`, config, {
        headers: {
          'Idempotency-Key': intent.key,
          'X-Expected-Document-Version': String(documentVersion),
        },
      });
      sessionStorage.removeItem(intentStorageKey);
      setHasDocument(true);
      await fetchData();
      setJustGenerated(true);
      setTimeout(() => setJustGenerated(false), 5000);
    } catch (err: any) {
      if (err?.response?.status === 409) {
        sessionStorage.removeItem(intentStorageKey);
        await fetchData();
        toast('Le projet ou le document a changé. Les données actuelles ont été rechargées.', 'error');
      } else {
        toast('La génération a échoué. Vous pouvez réessayer sans créer de doublon.', 'error');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveAsTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTemplate(true);
    try {
      await api.post(`/templates/from-project/${projectId}`, {
        name: templateName,
        description: templateDesc,
      });
      setTemplateSaved(true);
      setShowTemplateModal(false);
      setTemplateName('');
      setTemplateDesc('');
      setTimeout(() => setTemplateSaved(false), 4000);
      toast('Modèle enregistré avec succès.');
    } catch (err) {
      toast('Erreur lors de l\'enregistrement du modèle.', 'error');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDuplicate = async () => {
    const nextYear = (project?.year ?? new Date().getFullYear()) + 1;
    const ok = await confirmAction({
      title: `Créer le projet ${nextYear}`,
      message: `Un nouveau projet ${nextYear} sera créé pour le même bâtiment, avec les réponses du configurateur, la configuration PCA et les procédures propres à ce projet. La date du relevé technique est laissée vide. Le mandat, les activités, les tâches et le temps ne sont pas copiés.`,
      confirmLabel: `Créer ${nextYear}`,
    });
    if (!ok) return;
    try {
      const res = await api.post(`/projects/${projectId}/duplicate`);
      toast(`Projet ${res.data.year} créé : ${res.data.name}`, 'success');
      router.push(`/projects/${res.data.id}`);
    } catch (err: any) {
      const message = err?.response?.data?.message || 'Impossible de créer le projet de l’année suivante.';
      toast(Array.isArray(message) ? message[0] : message, 'error');
    }
  };

  const handleShowAudit = async () => {
    setShowAudit(true);
    setLoadingAudit(true);
    try {
      const res = await api.get(`/audit/project/${projectId}`);
      setAuditLogs(res.data || []);
    } catch { setAuditLogs([]); }
    finally { setLoadingAudit(false); }
  };

  const handleApproval = async (action: 'submit' | 'approve' | 'request-revision') => {
    setProcessingApproval(true);
    try {
      if (action === 'submit') {
        await api.post(`/approval/${projectId}/submit`);
      } else if (action === 'approve') {
        const open = observations.filter(o => o.statut === 'OUVERTE').length;
        if (open > 0) {
          const ok = await confirmAction({
            title: 'Observations non réglées',
            message: `${open} observation${open > 1 ? 's' : ''} ${open > 1 ? 'sont encore ouvertes' : 'est encore ouverte'}. Approuver quand même ?`,
            confirmLabel: 'Approuver quand même',
          });
          if (!ok) return;
        }
        await api.post(`/approval/${projectId}/approve`, approvalComment.trim() ? { commentaire: approvalComment.trim() } : {});
      } else {
        await api.post(`/approval/${projectId}/request-revision`, { commentaire: approvalComment });
      }
      setShowApprovalModal(null);
      setApprovalComment('');
      await fetchData();
      if (action === 'submit') toast('Document soumis pour approbation.');
      else if (action === 'approve') toast('Document approuvé.');
      else toast('Document retourné pour révision.');
    } catch (err) {
      console.error('Erreur workflow approbation:', err);

      // Un appel peut avoir été appliqué côté serveur avant qu'une opération
      // secondaire (notification, réponse HTTP, proxy, etc.) échoue.
      // On relit donc l'état réel avant d'inviter l'utilisateur à recliquer.
      try {
        const stateRes = await api.get(`/projects/${projectId}`);
        const actualStatus = stateRes.data?.status;

        if (action === 'submit' && actualStatus === 'REVIEW') {
          await fetchData();
          toast('Document soumis pour approbation.');
          return;
        }
        if (action === 'approve' && ['VALIDATED', 'EXPORTED'].includes(actualStatus)) {
          await fetchData();
          toast('Document approuvé.');
          return;
        }
        if (action === 'request-revision' && actualStatus === 'IN_PROGRESS') {
          await fetchData();
          toast('Document retourné pour révision.');
          return;
        }
      } catch (stateErr) {
        console.error('Impossible de réconcilier l’état d’approbation:', stateErr);
      }

      // Message métier du serveur (ex. plan incomplet, plan verrouillé).
      const serverMessage = (err as any)?.response?.data?.message;
      if (typeof serverMessage === 'string' && serverMessage.trim()) {
        toast(serverMessage, 'error');
        return;
      }
      toast('Erreur lors du traitement. L’état du projet n’a pas pu être confirmé.', 'error');
    } finally {
      setProcessingApproval(false);
    }
  };

  const handlePreview = async () => {
    setPreviewing(true);
    try {
      const token = sessionMarker();
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/projects/${projectId}/export`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          selectedModules: project?.documentType === 'PCA' ? [1, 2, 3, 4, 5, 6, 7, 8] : [2, 6, 3, 4, 7, 1, 8],
          moduleOrder: project?.documentType === 'PCA' ? [1, 2, 3, 4, 5, 6, 7, 8] : [2, 6, 3, 4, 7, 1, 8],
          language: 'fr',
          isPreview: true,
        }),
      });
      if (!res.ok) throw new Error('Erreur prévisualisation');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      toast('Erreur lors de la prévisualisation.', 'error');
    } finally {
      setPreviewing(false);
    }
  };

  const handleOfficialDownload = async (lang: 'fr' | 'en') => {
    const hasOfficialPdf =
      lang === 'fr' ? project?.officialPdfFr : project?.officialPdfEn;

    if (!hasOfficialPdf) {
      toast('Le PDF officiel signé n’est pas encore disponible.', 'error');
      return;
    }

    try {
      const response = await api.get(
        `/projects/${projectId}/export/official/${lang}`,
        { responseType: 'blob' },
      );

      const disposition = response.headers['content-disposition'] || '';
      const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
      const simpleMatch = disposition.match(/filename="?([^";]+)"?/i);
      const filename = utf8Match?.[1]
        ? decodeURIComponent(utf8Match[1])
        : simpleMatch?.[1] || `document-${lang.toUpperCase()}-OFFICIEL.pdf`;

      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      toast('Erreur lors du téléchargement du PDF officiel.', 'error');
    }
  };

  const handleAddObservation = async () => {
    if (!newObservation.trim()) return;
    setAddingObs(true);
    try {
      const res = await api.post(`/approval/${projectId}/observations`, {
        texte: newObservation,
        module: newObsModule || undefined,
      });
      setObservations(prev => [res.data, ...prev]);
      setNewObservation('');
      setNewObsModule('');
    } catch (err) { console.error(err); }
    finally { setAddingObs(false); }
  };

  const handleToggleObservation = async (id: string, currentStatut: string) => {
    try {
      const newStatut = currentStatut === 'OUVERTE' ? 'TRAITEE' : 'OUVERTE';
      await api.put(`/approval/observations/${id}`, { statut: newStatut });
      setObservations(prev => prev.map(o =>
        o.id === id ? { ...o, statut: newStatut } : o
      ));
    } catch (err) { console.error(err); }
  };

  const handleDeleteObservation = async (id: string) => {
    const ok = await confirmAction({
      title: 'Supprimer l\'observation',
      message: 'Cette observation sera supprimée définitivement.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/approval/observations/${id}`);
      setObservations(prev => prev.filter(o => o.id !== id));
    } catch (err) { console.error(err); }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await api.delete(`/projects/${projectId}`);
      router.push('/projects');
    } catch (err) {
      toast('Erreur lors de la suppression du projet.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center"
      style={{ backgroundColor: '#F8F9FA' }}>
      <p className="text-sm animate-pulse" style={{ color: '#ADB5BD' }}>
        Chargement...
      </p>
    </div>
  );

  if (loadError) return (
    <div className="min-h-screen flex items-center justify-center"
      style={{ backgroundColor: '#F8F9FA' }}>
      <div role="alert" className="max-w-md rounded-md border p-6 text-center" style={{ backgroundColor: '#FFFFFF', borderColor: '#F1948A' }}>
        <p className="font-semibold" style={{ color: '#C0392B' }}>{loadError.message}</p>
        {loadError.kind === 'unavailable' && (
          <button type="button" onClick={() => void fetchData()} className="mt-4 rounded px-4 py-2 text-sm font-medium text-white" style={{ backgroundColor: '#C0392B' }}>
            Réessayer
          </button>
        )}
      </div>
    </div>
  );

  if (!project) return null;

  const sc  = statusColors[project.status] || statusColors.DRAFT;
  const dc  = docTypeColors[project.documentType] || '#6C757D';

  // Une URL officialPdf* peut appartenir à une ancienne version du projet.
  // On n'affiche la version officielle que si la version documentaire courante
  // (la plus récente) porte réellement une signature client.
  const latestVersion = versionHistory.length > 0
    ? versionHistory.reduce((latest, current) =>
        Number(current.versionNumber) > Number(latest.versionNumber) ? current : latest
      )
    : null;
  const currentVersionIsSigned = Boolean(latestVersion?.signedAt);
  const canShowOfficialSignedPdf =
    ['VALIDATED', 'EXPORTED'].includes(project.status) &&
    currentVersionIsSigned &&
    Boolean(project.officialPdfFr || project.officialPdfEn);

  // Règle unique des écritures documentaires (audit M1-02) : en révision,
  // validé ou exporté, le plan est en lecture seule jusqu'au retour en révision.
  // Écriture : propriétaire du projet ou administrateur. Les autres conseillers
  // de l'organisation consultent le projet en lecture seule.
  const canWrite = project.canWrite !== false;
  const ownerName = project.user ? `${project.user.firstName ?? ''} ${project.user.lastName ?? ''}`.trim() : '';
  const planIsEditable = canWrite && ['DRAFT', 'IN_PROGRESS'].includes(project.status);
  const lockedLabel = canWrite ? 'Verrouillé (plan soumis ou approuvé)' : 'Lecture seule';

  const steps = [
    {
      num: 1,
      title: 'Configuration',
      desc: 'Configurer le bâtiment et activer les procédures',
      done: project.progress >= 25,
      enabled: planIsEditable,
      label: !planIsEditable
        ? lockedLabel
        : project.progress >= 25 ? 'Modifier la config' : 'Configurer',
      action: () => {
        if (project.documentType === 'PCA') {
          router.push(`/configurator/pca/${project.id}`);
        } else {
          router.push(`/configurator/${project.id}`);
        }
      },
    },
    {
      num: 2,
      title: 'Génération',
      desc: 'Générer la structure du document automatiquement',
      done: project.progress >= 50,
      enabled: planIsEditable && project.progress >= 25,
      label: !planIsEditable
        ? lockedLabel
        : generating ? 'Génération...' : hasDocument ? 'Régénérer' : 'Générer le document',
      action: handleGenerate,
      loading: generating,
    },
    {
      num: 3,
      title: 'Éditeur',
      desc: 'Éditer et personnaliser le document généré',
      done: false,
      enabled: hasDocument,
      label: hasDocument ? 'Ouvrir l\'éditeur' : 'Disponible après génération',
      action: () => router.push(`/editor/${project.id}`),
    },
  ];

  return (
    <AppLayout>
      {/* Breadcrumb */}
      <button
        onClick={() => router.push('/projects')}
        className="text-sm mb-4 flex items-center gap-1 transition-colors"
        style={{ color: '#6C757D' }}
        onMouseEnter={e => (e.currentTarget.style.color = '#2C3E50')}
        onMouseLeave={e => (e.currentTarget.style.color = '#6C757D')}
      >
        ← Retour aux projets
      </button>

      {!canWrite && (
        <div className="rounded-md px-4 py-3 mb-4 text-sm" style={{ backgroundColor: '#EBF5FB', border: '1px solid #AED6F1', color: '#2C3E50' }}>
          <strong>Lecture seule.</strong> Ce projet appartient à {ownerName || 'un autre conseiller'}. Seul son propriétaire ou un administrateur peut le modifier ou le soumettre.
        </div>
      )}

      {/* Header projet */}
      <div className="flex flex-col lg:flex-row items-start justify-between gap-4 mb-8">
        <div>
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <span className="text-white text-sm font-bold px-3 py-1 rounded"
              style={{ backgroundColor: dc }}>
              {project.documentType}
            </span>
            <h2 className="text-2xl font-semibold" style={{ color: '#2C3E50' }}>
              {project.name}
            </h2>
            <span className="text-xs px-2.5 py-1 rounded-full font-medium"
              style={{
                backgroundColor: sc.bg,
                color: sc.text,
                border: `1px solid ${sc.border}`,
              }}>
              {statusLabels[project.status]}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm" style={{ color: '#6C757D' }}>
            <span>{project.client.name}</span>
            <span style={{ color: '#DEE2E6' }}>•</span>
            <span>{project.building.name}</span>
            <span style={{ color: '#DEE2E6' }}>•</span>
            <span>{project.year}</span>
          </div>
        </div>

        {project.status !== 'ARCHIVED' && (
          <div className="flex w-full lg:w-auto items-center gap-2 flex-wrap">

            {/* Soumettre pour approbation */}
            {project.status === 'IN_PROGRESS' && hasDocument && canWrite && (
              <button
                onClick={() => handleApproval('submit')}
                disabled={statusChanging || processingApproval}
                className="text-sm font-medium px-4 py-2 rounded transition-colors disabled:opacity-50"
                style={{ border: '1px solid #A9DFBF', color: '#27AE60' }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#EAFAF1'}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
              >
                ✓ Soumettre pour approbation
              </button>
            )}

            {/* Approuver / Retourner */}
            {project.status === 'REVIEW' && canApprove && (
              <>
                <button
                  onClick={() => setShowApprovalModal('approve')}
                  className="text-sm font-medium px-4 py-2 rounded transition-colors text-white"
                  style={{ backgroundColor: '#27AE60' }}
                  onMouseEnter={e => e.currentTarget.style.backgroundColor = '#1E8449'}
                  onMouseLeave={e => e.currentTarget.style.backgroundColor = '#27AE60'}
                >
                  ✓ Approuver
                </button>
                <button
                  onClick={() => setShowApprovalModal('reject')}
                  className="text-sm font-medium px-4 py-2 rounded transition-colors"
                  style={{ border: '1px solid #F1948A', color: '#C0392B' }}
                  onMouseEnter={e => e.currentTarget.style.backgroundColor = '#FDEDEC'}
                  onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                >
                  ↩ Retourner
                </button>
              </>
            )}

            {project.status === 'REVIEW' && project.submittedById === authUser?.id && (
              <span className="text-xs px-3 py-1.5 rounded"
                style={{ backgroundColor: '#FEF9E7', color: '#F39C12', border: '1px solid #FAD7A0' }}>
                ⏳ En attente d'approbation par un collègue
              </span>
            )}

            <button onClick={handleShowAudit}
              className="text-sm font-medium px-4 py-2 rounded transition-colors"
              style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
              📋 Journal
            </button>

            <button
              onClick={() => router.push(`/projects/${projectId}/activities`)}
              className="text-sm font-medium px-4 py-2 rounded transition-colors flex items-center gap-2"
              style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
            >
              📅 Activités
            </button>

            <button onClick={handleDuplicate}
              className="text-sm font-medium px-4 py-2 rounded transition-colors"
              style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
              title="Créer le projet de l’année suivante pour ce bâtiment"
              onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
              ⧉ Dupliquer pour {(project.year ?? new Date().getFullYear()) + 1}
            </button>

            <button onClick={() => setShowTemplateModal(true)} disabled={!hasDocument && !hasConfig}
              title="Réutiliser les réponses du configurateur pour un autre bâtiment"
              className="text-sm font-medium px-4 py-2 rounded transition-colors disabled:opacity-50"
              style={{ border: '1px solid #AED6F1', color: '#2980B9' }}
              onMouseEnter={e => { if (hasDocument || hasConfig) e.currentTarget.style.backgroundColor = '#EBF5FB'; }}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
              💾 Modèle
            </button>

            <button
              onClick={() => router.push(`/projects/${projectId}/visite`)}
              className="text-sm font-medium px-4 py-2 rounded transition-colors flex items-center gap-2"
              style={{ border: '1px solid #F5B7B1', color: '#C0392B' }}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = '#FDEDEC'}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
            >
              📷 Visite terrain
            </button>

            <button
              onClick={() => router.push(`/projects/${projectId}/procedures`)}
              className="text-sm font-medium px-4 py-2 rounded transition-colors flex items-center gap-2"
              style={{ border: '1px solid #D2B4DE', color: '#8E44AD' }}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F4ECF7'}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
            >
              ✨ Procédures IA
            </button>

            <button
              onClick={() => router.push(`/projects/${projectId}/mandate`)}
              className="text-sm font-medium px-4 py-2 rounded transition-colors flex items-center gap-2"
              style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
            >
              💼 Mandat
            </button>

            {project.status !== 'VALIDATED' && (
              <button onClick={() => handleChangeStatus('ARCHIVED')} disabled={statusChanging}
                className="text-sm font-medium px-4 py-2 rounded transition-colors disabled:opacity-50"
                style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                Archiver
              </button>
            )}

            <button onClick={() => { setShowDeleteModal(true); setDeleteConfirmText(''); }}
              className="text-sm font-medium px-4 py-2 rounded transition-colors"
              style={{ border: '1px solid #F1948A', color: '#C0392B' }}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = '#FDEDEC'}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
              🗑 Supprimer
            </button>
          </div>
        )}
      </div>

      {versionConflict && (
        <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border p-4" style={{ backgroundColor: '#FEF9E7', borderColor: '#F5CBA7', color: '#7D6608' }}>
          <span>Une version plus récente du projet existe. Vos données n'ont pas écrasé cette version.</span>
          <button type="button" onClick={() => { setVersionConflict(false); void fetchData(); }} className="rounded border px-3 py-2 text-sm font-medium" style={{ borderColor: '#B7950B' }}>
            Recharger la version actuelle
          </button>
        </div>
      )}

      {secondaryWarning && (
        <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border p-4" style={{ backgroundColor: '#FEF9E7', borderColor: '#F5CBA7', color: '#7D6608' }}>
          <span>Certaines informations complémentaires sont temporairement indisponibles.</span>
          <button type="button" onClick={() => void fetchData()} className="rounded border px-3 py-2 text-sm font-medium" style={{ borderColor: '#B7950B' }}>Réessayer</button>
        </div>
      )}

{/* Corrections demandées : motif du dernier retour ou refus + observations ouvertes */}
      {['DRAFT', 'IN_PROGRESS'].includes(project.status) && (lastReturn || observations.some(o => o.statut === 'OUVERTE')) && (
        <div className="rounded-md mb-6 p-4" style={{ backgroundColor: '#FDEDEC', border: '1px solid #F1948A' }}>
          <p className="text-sm font-semibold" style={{ color: '#C0392B' }}>
            {lastReturn?.type === 'CLIENT_REFUSED' ? '✕ Document refusé par le client — corrections demandées'
              : lastReturn?.type === 'REOPENED' ? '✏️ Document déverrouillé pour mise à jour'
              : '↩ Document retourné pour corrections'}
          </p>
          {lastReturn && (
            <div className="mt-2 text-sm" style={{ color: '#2C3E50' }}>
              <p>
                <strong>Motif :</strong> {lastReturn.reason || '—'}
              </p>
              <p className="text-xs mt-1" style={{ color: '#6C757D' }}>
                {lastReturn.by ? `${lastReturn.by} · ` : ''}
                {new Date(lastReturn.at).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
          )}
          {observations.some(o => o.statut === 'OUVERTE') && (
            <div className="mt-3">
              <p className="text-xs font-semibold mb-1.5" style={{ color: '#495057' }}>
                Observations ouvertes du réviseur
              </p>
              <ul className="space-y-1.5">
                {observations.filter(o => o.statut === 'OUVERTE').map(obs => (
                  <li key={obs.id} className="text-sm rounded px-3 py-2" style={{ backgroundColor: '#FFFFFF', border: '1px solid #F5B7B1', color: '#2C3E50' }}>
                    {obs.module && (
                      <span className="text-xs font-bold px-1.5 py-0.5 rounded mr-2" style={{ backgroundColor: '#EBF5FB', color: '#2980B9' }}>
                        {observationModuleLabel(obs.module, project?.documentType)}
                      </span>
                    )}
                    {obs.texte}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

{/* Bannière statut approbation */}
      {project.status === 'REVIEW' && (
        <div className="rounded-md mb-6 overflow-hidden"
          style={{ border: '1px solid #FAD7A0' }}>
          {/* En-tête */}
          <div className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
            style={{ backgroundColor: '#FEF9E7' }}>
            <div className="flex items-center gap-3">
              <span style={{ fontSize: '20px' }}>⏳</span>
              <div>
                <p className="text-sm font-semibold" style={{ color: '#F39C12' }}>
                  Document en attente d'approbation
                </p>
                <p className="text-xs mt-0.5" style={{ color: '#6C757D' }}>
                  L'éditeur est en lecture seule. {observations.length > 0 && `${observations.filter(o => o.statut === 'OUVERTE').length} observation(s) ouverte(s).`}
                </p>
              </div>
            </div>
            <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
              <button
                onClick={handlePreview}
                disabled={previewing || !hasDocument}
                className="text-xs font-medium px-3 py-1.5 rounded transition-colors disabled:opacity-50"
                style={{ border: '1px solid #AED6F1', color: '#2980B9' }}
                onMouseEnter={e => { if (!previewing) e.currentTarget.style.backgroundColor = '#EBF5FB'; }}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                {previewing ? '⏳ Génération...' : '👁 Prévisualiser'}
              </button>
              <button
                onClick={() => setShowObservations(!showObservations)}
                className="text-xs font-medium px-3 py-1.5 rounded transition-colors"
                style={{ border: '1px solid #FAD7A0', color: '#F39C12' }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#FDEBD0'}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                {showObservations ? '▲ Masquer' : `📝 Observations (${observations.length})`}
              </button>
            </div>
          </div>

          {/* Panneau observations */}
          {showObservations && (
            <div className="p-4" style={{ backgroundColor: '#FFFFFF', borderTop: '1px solid #FAD7A0' }}>

              {reviewRequest && (
                <div className="mb-4 rounded p-3 text-xs" style={{ backgroundColor: '#EBF5FB', border: '1px solid #AED6F1', color: '#2C3E50' }}>
                  <strong>Version soumise :</strong> document v{reviewRequest.documentVersion}
                  <span className="ml-2" title={reviewRequest.contentHash}>
                    Empreinte {String(reviewRequest.contentHash).slice(0, 12)}…
                  </span>
                </div>
              )}

              {/* Ajouter observation — visible pour le réviseur */}
              {canApprove && (
                <div className="mb-4 p-3 rounded"
                  style={{ backgroundColor: '#F8F9FA', border: '1px solid #E9ECEF' }}>
                  <p className="text-xs font-medium mb-2" style={{ color: '#495057' }}>
                    ➕ Ajouter une observation
                  </p>
                  <div className="flex gap-2 mb-2">
                    <select
                      value={newObsModule}
                      onChange={e => setNewObsModule(e.target.value)}
                      className="rounded px-2 py-1.5 text-xs focus:outline-none"
                      style={{ border: '1px solid #CED4DA', color: '#6C757D', minWidth: '120px' }}>
                      <option value="">Module (optionnel)</option>
                      {(project.documentType === 'PCA'
                        ? [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ value: `Module ${n}`, label: `Module ${n}` }))
                        : [[2, 'Liste téléphonique'], [6, 'Plans techniques'], [3, 'Rôles et responsabilités'], [4, 'Procédures'], [7, 'Description du site'], [1, 'Introduction'], [8, 'Registres et annexes']]
                            .map(([n, title]) => ({ value: `Module ${n}`, label: String(title) }))
                      ).map(m => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newObservation}
                      onChange={e => setNewObservation(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') handleAddObservation(); }}
                      placeholder="Décrivez l'observation ou la correction requise..."
                      className="flex-1 rounded px-3 py-1.5 text-sm focus:outline-none"
                      style={{ border: '1px solid #CED4DA', color: '#2C3E50' }} />
                    <button
                      onClick={handleAddObservation}
                      disabled={addingObs || !newObservation.trim()}
                      className="text-white text-xs font-medium px-3 py-1.5 rounded disabled:opacity-50"
                      style={{ backgroundColor: '#F39C12' }}>
                      {addingObs ? '...' : 'Ajouter'}
                    </button>
                  </div>
                </div>
              )}

              {/* Liste observations */}
              {observations.length === 0 ? (
                <p className="text-sm text-center py-4" style={{ color: '#ADB5BD' }}>
                  Aucune observation pour l'instant
                </p>
              ) : (
                <div className="space-y-2">
                  {observations.map(obs => (
                    <div key={obs.id}
                      className="flex items-start gap-3 p-3 rounded"
                      style={{
                        backgroundColor: obs.statut === 'TRAITEE' ? '#EAFAF1' : '#FDEDEC',
                        border: `1px solid ${obs.statut === 'TRAITEE' ? '#A9DFBF' : '#F1948A'}`,
                      }}>
                      <button
                        onClick={() => handleToggleObservation(obs.id, obs.statut)}
                        className="flex-shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center mt-0.5 transition-colors"
                        style={{
                          backgroundColor: obs.statut === 'TRAITEE' ? '#27AE60' : '#FFFFFF',
                          borderColor: obs.statut === 'TRAITEE' ? '#27AE60' : '#F1948A',
                        }}>
                        {obs.statut === 'TRAITEE' && <span className="text-white text-xs">✓</span>}
                      </button>
                      <div className="flex-1 min-w-0">
                        {obs.module && (
                          <span className="text-xs font-bold px-1.5 py-0.5 rounded mr-2"
                            style={{ backgroundColor: '#EBF5FB', color: '#2980B9' }}>
                            {observationModuleLabel(obs.module, project?.documentType)}
                          </span>
                        )}
                        <span className="text-sm" style={{
                          color: obs.statut === 'TRAITEE' ? '#27AE60' : '#2C3E50',
                          textDecoration: obs.statut === 'TRAITEE' ? 'line-through' : 'none',
                        }}>
                          {obs.texte}
                        </span>
                        <p className="text-xs mt-0.5" style={{ color: '#ADB5BD' }}>
                          {obs.createdBy?.firstName} {obs.createdBy?.lastName}
                          {obs.statut === 'TRAITEE' && obs.treatedBy && ` — Traité par ${obs.treatedBy.firstName} ${obs.treatedBy.lastName}`}
                        </p>
                      </div>
                      {canApprove && (
                        <button
                          onClick={() => handleDeleteObservation(obs.id)}
                          className="text-xs flex-shrink-0"
                          style={{ color: '#ADB5BD' }}
                          onMouseEnter={e => e.currentTarget.style.color = '#C0392B'}
                          onMouseLeave={e => e.currentTarget.style.color = '#ADB5BD'}>
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Commentaires clients */}
              {projectComments.filter(c => c.contenu?.startsWith('[Refus client')).length > 0 && (
                <div className="mt-4 p-3 rounded" style={{ backgroundColor: '#FDEDEC', border: '1px solid #F1948A' }}>
                  <p className="text-xs font-semibold mb-2" style={{ color: '#C0392B' }}>
                    💬 Commentaires du client
                  </p>
                  {projectComments.filter(c => c.contenu?.startsWith('[Refus client')).map((c: any) => (
                    <div key={c.id} className="mb-2 p-2 rounded" style={{ backgroundColor: '#FFFFFF', border: '1px solid #F1948A' }}>
                      <p className="text-xs" style={{ color: '#2C3E50' }}>{c.contenu.replace(/^\[Refus client[^\]]*\]\s*/, '')}</p>
                      <p className="text-xs mt-1" style={{ color: '#ADB5BD' }}>
                        {new Date(c.createdAt).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Boutons décision finale — réservés au réviseur */}
              {canApprove && (
                <div className="flex gap-3 mt-4 pt-4" style={{ borderTop: '1px solid #E9ECEF' }}>
                  <button
                    onClick={() => setShowApprovalModal('approve')}
                    className="flex-1 text-white font-medium py-2.5 rounded text-sm"
                    style={{ backgroundColor: '#27AE60' }}
                    onMouseEnter={e => e.currentTarget.style.backgroundColor = '#1E8449'}
                    onMouseLeave={e => e.currentTarget.style.backgroundColor = '#27AE60'}>
                    ✅ Approuver le document
                  </button>
                  <button
                    onClick={() => setShowApprovalModal('reject')}
                    className="flex-1 font-medium py-2.5 rounded text-sm transition-colors"
                    style={{ border: '1px solid #F1948A', color: '#C0392B' }}
                    onMouseEnter={e => e.currentTarget.style.backgroundColor = '#FDEDEC'}
                    onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                    🔄 Retourner pour correction
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {['VALIDATED', 'EXPORTED'].includes(project.status) && (
        <div className="rounded-md p-4 mb-6 flex items-center justify-between gap-3"
          style={{
            backgroundColor: project.progress === 100 ? '#EBF5FB' : '#EAFAF1',
            border: `1px solid ${project.progress === 100 ? '#AED6F1' : '#A9DFBF'}`,
          }}>
          <div className="flex items-center gap-3">
            <span style={{ fontSize: '20px' }}>
              {project.progress === 100 ? '✍️' : '✓'}
            </span>
            <div>
              <p className="text-sm font-semibold"
                style={{ color: project.progress === 100 ? '#2980B9' : '#27AE60' }}>
                {project.progress === 100
                  ? 'Document signé et complété'
                  : 'Document approuvé et verrouillé'}
              </p>
              <p className="text-xs mt-0.5" style={{ color: '#6C757D' }}>
                {project.approvedBy
                  ? `Approuvé par ${project.approvedBy.firstName} ${project.approvedBy.lastName}${project.approvedAt ? ` le ${new Date(project.approvedAt).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}`
                  : 'Ce document a été validé officiellement. Il est en lecture seule.'}
                {project.progress === 100 && ' · Signature client reçue ✓'}
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowApprovalModal('request-revision')}
            className="text-xs font-medium px-3 py-1.5 rounded transition-colors flex-shrink-0"
            style={{
              border: `1px solid ${project.progress === 100 ? '#AED6F1' : '#A9DFBF'}`,
              color: project.progress === 100 ? '#2980B9' : '#27AE60',
            }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = project.progress === 100 ? '#D6EAF8' : '#D5F5E3'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
          >
            ✏️ Apporter une mise à jour
          </button>
        </div>
      )}

      {justGenerated && (
        <div className="rounded-md p-4 mb-6 flex items-center gap-3"
          style={{
            backgroundColor: '#EAFAF1',
            border: '1px solid #A9DFBF',
          }}>
          <span style={{ color: '#27AE60', fontSize: '20px' }}>✓</span>
          <p className="text-sm font-medium" style={{ color: '#1E8449' }}>
            Document généré avec succès. Vous pouvez maintenant ouvrir l'éditeur ou tester l'export PDF.
          </p>
        </div>
      )}

      {templateSaved && (
        <div className="rounded-md p-4 mb-6 flex items-center gap-3"
          style={{ backgroundColor: '#EBF5FB', border: '1px solid #AED6F1' }}>
          <span style={{ color: '#2980B9', fontSize: '20px' }}>✓</span>
          <p className="text-sm font-medium" style={{ color: '#1A5276' }}>
            Modèle enregistré avec succès. Il sera disponible à la création d'un nouveau projet.
          </p>
        </div>
      )}

      {/* Bannière contextuelle guidante */}
      {!justGenerated && !templateSaved &&
        project.status !== 'REVIEW' &&
        project.status !== 'VALIDATED' &&
        project.status !== 'ARCHIVED' && (() => {
          // Étape 1 — Pas encore configuré
          if (project.progress === 0) return (
            <div className="rounded-md p-4 mb-6 flex items-center justify-between gap-3"
              style={{ backgroundColor: '#EBF5FB', border: '1px solid #AED6F1' }}>
              <div className="flex items-center gap-3">
                <span style={{ fontSize: '20px' }}>👋</span>
                <div>
                  <p className="text-sm font-semibold" style={{ color: '#2980B9' }}>
                    Première étape — Configurer le bâtiment
                  </p>
                  <p className="text-xs mt-0.5" style={{ color: '#6C757D' }}>
                    Renseignez les informations du bâtiment pour que CORO génère automatiquement votre document.
                  </p>
                </div>
              </div>
              <button
                onClick={() => router.push(`/configurator/${project.id}`)}
                className="text-sm font-medium px-4 py-2 rounded flex-shrink-0 text-white"
                style={{ backgroundColor: '#2980B9' }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#2471A3'}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = '#2980B9'}
              >
                Configurer →
              </button>
            </div>
          );
          // Étape 2 — Configuré mais pas de document
          if (project.progress >= 25 && !hasDocument) return (
            <div className="rounded-md p-4 mb-6 flex items-center justify-between gap-3"
              style={{ backgroundColor: '#EBF5FB', border: '1px solid #AED6F1' }}>
              <div className="flex items-center gap-3">
                <span style={{ fontSize: '20px' }}>⚡</span>
                <div>
                  <p className="text-sm font-semibold" style={{ color: '#2980B9' }}>
                    Configuration complète — Générez votre document
                  </p>
                  <p className="text-xs mt-0.5" style={{ color: '#6C757D' }}>
                    CORO va créer automatiquement la structure complète de votre {project.documentType} en quelques secondes.
                  </p>
                </div>
              </div>
              <button
                onClick={handleGenerate}
                disabled={generating}
                className="text-sm font-medium px-4 py-2 rounded flex-shrink-0 text-white disabled:opacity-50"
                style={{ backgroundColor: '#2980B9' }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#2471A3'}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = '#2980B9'}
              >
                {generating ? '⏳ Génération...' : 'Générer →'}
              </button>
            </div>
          );
          // Étape 3 — Document généré, score < 60
          if (hasDocument && qualityScore && qualityScore.score < 60) return (
            <div className="rounded-md p-4 mb-6 flex items-center justify-between gap-3"
              style={{ backgroundColor: '#FEF9E7', border: '1px solid #FAD7A0' }}>
              <div className="flex items-center gap-3">
                <span style={{ fontSize: '20px' }}>📝</span>
                <div>
                  <p className="text-sm font-semibold" style={{ color: '#F39C12' }}>
                    Document généré — Complétez l'éditeur
                  </p>
                  <p className="text-xs mt-0.5" style={{ color: '#6C757D' }}>
                    Ajoutez les contacts téléphoniques, complétez l'organigramme et téléversez les plans pour atteindre un score de qualité optimal.
                  </p>
                </div>
              </div>
              <button
                onClick={() => router.push(`/editor/${project.id}`)}
                className="text-sm font-medium px-4 py-2 rounded flex-shrink-0 text-white"
                style={{ backgroundColor: '#F39C12' }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#D68910'}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = '#F39C12'}
              >
                Ouvrir l'éditeur →
              </button>
            </div>
          );
          // Étape 4 — Score ≥ 60, prêt pour approbation
          if (hasDocument && qualityScore && qualityScore.score >= 60 && project.status === 'IN_PROGRESS') return (
            <div className="rounded-md p-4 mb-6 flex items-center justify-between gap-3"
              style={{ backgroundColor: '#EAFAF1', border: '1px solid #A9DFBF' }}>
              <div className="flex items-center gap-3">
                <span style={{ fontSize: '20px' }}>🎯</span>
                <div>
                  <p className="text-sm font-semibold" style={{ color: '#27AE60' }}>
                    Document prêt — Soumettez pour approbation
                  </p>
                  <p className="text-xs mt-0.5" style={{ color: '#6C757D' }}>
                    Score de qualité {qualityScore.score}/100. Faites réviser le document par un collègue avant l'export final.
                  </p>
                </div>
              </div>
              <button
                onClick={() => handleApproval('submit')}
                disabled={processingApproval}
                className="text-sm font-medium px-4 py-2 rounded flex-shrink-0 text-white disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ backgroundColor: '#27AE60' }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#1E8449'}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = '#27AE60'}
              >
                Soumettre →
              </button>
            </div>
          );
          return null;
        })()
      }

      {/* Progression déclarée */}
      <div className="rounded-md p-6 mb-6"
        style={{
          backgroundColor: '#FFFFFF',
          border: '1px solid #E9ECEF',
          boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
        }}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold" style={{ color: '#2C3E50' }} title="Valeur manuelle persistée pour ce projet. Elle n’est ni calculée depuis les documents ni confondue avec le score qualité.">Progression déclarée ⓘ</h3>
          <span className="font-bold" style={{ color: '#C0392B' }}>
            {project.progress}%
          </span>
        </div>
        <div className="w-full rounded-full h-2" style={{ backgroundColor: '#E9ECEF' }}>
          <div className="h-2 rounded-full transition-all"
            style={{
              width: `${project.progress}%`,
              backgroundColor: project.progress === 100 ? '#27AE60' : '#C0392B',
            }} />
        </div>
      </div>

      {/* 3 Étapes */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        {steps.map(step => (
          <div key={step.num} className="rounded-md p-6"
            style={{
              backgroundColor: '#FFFFFF',
              border: `1px solid ${step.done ? '#A9DFBF' : step.enabled ? '#F1948A' : '#E9ECEF'}`,
              boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
            }}>
            <div className="flex items-center gap-3 mb-3">
              <div className="w-8 h-8 rounded-full flex items-center justify-center
                text-sm font-bold"
                style={{
                  backgroundColor: step.done ? '#EAFAF1' : step.enabled ? '#FDEDEC' : '#F8F9FA',
                  color: step.done ? '#27AE60' : step.enabled ? '#C0392B' : '#ADB5BD',
                }}>
                {step.done ? '✓' : step.num}
              </div>
              <h3 className="font-semibold"
                style={{ color: step.enabled ? '#2C3E50' : '#ADB5BD' }}>
                {step.title}
              </h3>
            </div>
            <p className="text-sm mb-4" style={{ color: '#6C757D' }}>
              {step.desc}
            </p>
            <button
              onClick={step.action}
              disabled={!step.enabled || step.loading}
              className="w-full text-sm font-medium py-2 rounded transition-colors"
              style={{
                backgroundColor: step.enabled ? '#C0392B' : '#F8F9FA',
                color: step.enabled ? '#FFFFFF' : '#ADB5BD',
                cursor: step.enabled ? 'pointer' : 'not-allowed',
                border: step.enabled ? 'none' : '1px solid #E9ECEF',
              }}
              onMouseEnter={e => {
                if (step.enabled) e.currentTarget.style.backgroundColor = '#A93226';
              }}
              onMouseLeave={e => {
                if (step.enabled) e.currentTarget.style.backgroundColor = '#C0392B';
              }}
            >
              {step.label}
            </button>
          </div>
        ))}
      </div>

{/* Score de qualité */}
      {qualityScore && (
        <div className="rounded-md p-6 mb-6"
          style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF', boxShadow: '0 1px 4px rgba(0,0,0,0.05)' }}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold" style={{ color: '#2C3E50' }}>Score de qualité documentaire</h3>
            <div className="flex items-center gap-2">
              <span className="text-3xl font-black"
                style={{
                  color: qualityScore.level === 'EXCELLENT' ? '#27AE60' :
                         qualityScore.level === 'BON' ? '#2980B9' :
                         qualityScore.level === 'A_AMELIORER' ? '#F39C12' : '#C0392B',
                }}>
                {qualityScore.score}
              </span>
              <span className="text-sm" style={{ color: '#ADB5BD' }}>/100</span>
              <span className="text-sm font-bold px-3 py-1 rounded-full"
                style={{
                  backgroundColor: qualityScore.level === 'EXCELLENT' ? '#EAFAF1' :
                                   qualityScore.level === 'BON' ? '#EBF5FB' :
                                   qualityScore.level === 'A_AMELIORER' ? '#FEF9E7' : '#FDEDEC',
                  color: qualityScore.level === 'EXCELLENT' ? '#27AE60' :
                         qualityScore.level === 'BON' ? '#2980B9' :
                         qualityScore.level === 'A_AMELIORER' ? '#F39C12' : '#C0392B',
                }}>
                {qualityScore.level === 'EXCELLENT' ? '⭐ Excellent' :
                 qualityScore.level === 'BON' ? '✓ Bon' :
                 qualityScore.level === 'A_AMELIORER' ? '⚠ À améliorer' : '✗ Incomplet'}
              </span>
            </div>
          </div>

          {/* Barre globale */}
          <div className="w-full rounded-full h-2 mb-5" style={{ backgroundColor: '#E9ECEF' }}>
            <div className="h-2 rounded-full transition-all"
              style={{
                width: `${qualityScore.score}%`,
                backgroundColor: qualityScore.level === 'EXCELLENT' ? '#27AE60' :
                                 qualityScore.level === 'BON' ? '#2980B9' :
                                 qualityScore.level === 'A_AMELIORER' ? '#F39C12' : '#C0392B',
              }} />
          </div>

          {/* Détail des critères */}
          <div className="space-y-2">
            {qualityScore.details?.map((d: any) => (
              <div key={d.label} className="flex items-center justify-between py-2"
                style={{ borderBottom: '1px solid #F8F9FA' }}>
                <div className="flex items-center gap-2">
                  <span style={{ color: d.ok ? '#27AE60' : d.earned > 0 ? '#F39C12' : '#C0392B', fontSize: '13px' }}>
                    {d.ok ? '✓' : d.earned > 0 ? '◐' : '✗'}
                  </span>
                  <span className="text-sm" style={{ color: d.ok ? '#2C3E50' : '#6C757D' }}>
                    {d.label}
                  </span>
                </div>
                <span className="text-xs font-bold"
                  style={{ color: d.ok ? '#27AE60' : d.earned > 0 ? '#F39C12' : '#ADB5BD' }}>
                  {d.earned}/{d.points} pts
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Export PDF */}
      <div className="rounded-md p-6 mb-6"
        style={{
          backgroundColor: '#FFFFFF',
          border: '1px solid #E9ECEF',
          boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
        }}>
        <h3 className="font-semibold mb-2" style={{ color: '#2C3E50' }}>
          Export PDF
        </h3>
        <p className="text-sm mb-4" style={{ color: '#6C757D' }}>
          Choisissez les modules à inclure, leur ordre, et la langue du document.
        </p>
        {validations.some(v => v.level === 'CRITIQUE') && (
          <div className="rounded p-3 mb-4 flex items-start gap-2"
            style={{ backgroundColor: '#FDEDEC', border: '1px solid #F1948A' }}>
            <span style={{ color: '#C0392B', flexShrink: 0 }}>🔴</span>
            <div>
              <p className="text-sm font-semibold" style={{ color: '#C0392B' }}>
                Export bloqué — {validations.filter(v => v.level === 'CRITIQUE').length} erreur(s) critique(s)
              </p>
              {validations.filter(v => v.level === 'CRITIQUE').map(v => (
                <p key={v.id} className="text-xs mt-1" style={{ color: '#922B21' }}>
                  • {v.message}
                </p>
              ))}
              <p className="text-xs mt-2" style={{ color: '#6C757D' }}>
                Corrigez ces erreurs dans l'éditeur avant d'exporter.
              </p>
            </div>
          </div>
        )}
        {canShowOfficialSignedPdf && (
          <div className="rounded p-3 mb-4"
            style={{ backgroundColor: '#F4ECF7', border: '1px solid #D2B4DE' }}>
            <p className="text-sm font-semibold mb-1" style={{ color: '#8E44AD' }}>
              ✍️ Version officielle signée
            </p>
            <p className="text-xs mb-3" style={{ color: '#6C757D' }}>
              Téléchargez ici le même artefact officiel que celui disponible au client. Aucun nouveau rendu PDF n'est lancé.
            </p>
            <div className="flex flex-wrap gap-2">
              {project.officialPdfFr && (
                <button
                  onClick={() => handleOfficialDownload('fr')}
                  className="text-xs font-medium px-3 py-2 rounded"
                  style={{ backgroundColor: '#8E44AD', color: '#FFFFFF' }}>
                  Télécharger officiel FR
                </button>
              )}
              {project.officialPdfEn && (
                <button
                  onClick={() => handleOfficialDownload('en')}
                  className="text-xs font-medium px-3 py-2 rounded"
                  style={{ backgroundColor: '#2980B9', color: '#FFFFFF' }}>
                  Télécharger officiel EN
                </button>
              )}
            </div>
          </div>
        )}

        <button
          onClick={handlePreview}
          disabled={!hasDocument || previewing}
          className="mr-3 text-sm font-medium px-4 py-2 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            border: '1px solid #AED6F1',
            color: '#2980B9',
            backgroundColor: 'transparent',
          }}
          onMouseEnter={e => { if (hasDocument) e.currentTarget.style.backgroundColor = '#EBF5FB'; }}
          onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
        >
          {previewing ? '⏳ Génération...' : '👁 Aperçu PDF'}
        </button>

        <button
          onClick={() => setShowExportModal(true)}
          disabled={!hasDocument || validations.some(v => v.level === 'CRITIQUE') || project.status === 'REVIEW' || !['VALIDATED', 'EXPORTED'].includes(project.status)}
          title={validations.some(v => v.level === 'CRITIQUE') ? 'Corrigez les erreurs critiques avant d\'exporter' : ''}
          className="text-white text-sm font-medium px-4 py-2 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            backgroundColor: hasDocument && !validations.some(v => v.level === 'CRITIQUE') ? '#C0392B' : '#F8F9FA',
            color: hasDocument && !validations.some(v => v.level === 'CRITIQUE') ? '#FFFFFF' : '#ADB5BD',
          }}
          onMouseEnter={e => { if (hasDocument && !validations.some(v => v.level === 'CRITIQUE')) e.currentTarget.style.backgroundColor = '#A93226'; }}
          onMouseLeave={e => { if (hasDocument && !validations.some(v => v.level === 'CRITIQUE')) e.currentTarget.style.backgroundColor = '#C0392B'; }}
        >
          Exporter le document
        </button>

        <button
          onClick={() => setShowGuideModal(true)}
          disabled={!hasDocument || project.status === 'REVIEW' || !['VALIDATED', 'EXPORTED'].includes(project.status)}
          className="ml-3 text-sm font-medium px-4 py-2 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            border: '1px solid #2980B9',
            color: '#2980B9',
            backgroundColor: 'transparent',
          }}
          onMouseEnter={e => { if (hasDocument) e.currentTarget.style.backgroundColor = '#EBF5FB'; }}
          onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
        >
          📋 Exporter Guide locataire
        </button>

        {['PMU', 'PSI'].includes(project.documentType) && (
          <button
            onClick={() => { setFlipchartError(''); setShowFlipchartModal(true); }}
            disabled={!hasDocument}
            title="Flipchart 11 × 17 du coordonnateur, à onglets en escalier"
            className="ml-3 text-sm font-medium px-4 py-2 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ border: '1px solid #2C3E50', color: '#2C3E50', backgroundColor: 'transparent' }}
            onMouseEnter={e => { if (hasDocument) e.currentTarget.style.backgroundColor = '#F1F3F5'; }}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
          >
            🗂️ Flipchart du coordonnateur
          </button>
        )}
        {project.status === 'REVIEW' && (
          <p className="text-xs mt-3" style={{ color: '#F39C12' }}>
            ⏳ Export désactivé — le document est en attente d'approbation par un collègue.
          </p>
        )}
        {project.status !== 'VALIDATED' && project.status !== 'REVIEW' && hasDocument && (
          <p className="text-xs mt-3" style={{ color: '#6C757D' }}>
            🔒 L'export est disponible uniquement après approbation du document par un collègue.
          </p>
        )}
      </div>

      {showExportModal && project && (
        <ExportModal
          projectId={project.id}
          projectName={project.name}
          documentType={project.documentType}
          hasPlans={hasPlans}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {/* ── Engagement client ── */}
      {(project.status === 'VALIDATED' || project.status === 'EXPORTED') && (
        <EngagementPanel projectId={project.id} />
      )}

      {/* ── Historique des versions et signatures ── */}
      {versionHistory.length > 0 && (
        <div className="rounded-md mb-6 overflow-hidden"
          style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF', boxShadow: '0 1px 4px rgba(0,0,0,0.05)' }}>
          <button
            onClick={() => setShowVersions(!showVersions)}
            className="w-full flex items-center justify-between px-6 py-4 transition-colors"
            style={{ backgroundColor: '#FAFAFA', borderBottom: showVersions ? '1px solid #E9ECEF' : 'none' }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F3F4F6'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = '#FAFAFA'}
          >
            <div className="flex items-center gap-3">
              <span style={{ fontSize: '16px' }}>📋</span>
              <span className="font-semibold text-sm" style={{ color: '#2C3E50' }}>
                Historique des versions et signatures
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full font-medium"
                style={{ backgroundColor: '#EBF5FB', color: '#2980B9', border: '1px solid #AED6F1' }}>
                {versionHistory.length} version{versionHistory.length > 1 ? 's' : ''}
              </span>
            </div>
            <span style={{ color: '#ADB5BD', fontSize: '12px' }}>
              {showVersions ? '▲' : '▼'}
            </span>
          </button>

          {showVersions && (
            <div className="p-6 space-y-3">
              {versionHistory.map(v => (
                <div key={v.versionNumber} className="rounded-md p-4"
                  style={{
                    border: `1px solid ${v.signedAt ? '#D2B4DE' : '#E9ECEF'}`,
                    backgroundColor: v.signedAt ? '#F9F5FB' : '#F8F9FA',
                  }}>
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-bold px-2.5 py-1 rounded-full"
                        style={{
                          backgroundColor: v.signedAt ? '#8E44AD' : '#2980B9',
                          color: '#FFFFFF',
                        }}>
                        v{v.versionNumber}
                      </span>
                      <span className="text-xs font-medium"
                        style={{ color: v.signedAt ? '#8E44AD' : '#2980B9' }}>
                        {v.signedAt
                          ? '✍️ Signé'
                          : v.decision?.type === 'CLIENT_REFUSED'
                            ? '✕ Refusé par le client'
                            : v.decision
                              ? '↺ Retiré pour mise à jour'
                              : '⏳ En attente de signature'}
                      </span>
                    </div>
                    <span className="text-xs" style={{ color: '#ADB5BD' }}>
                      {new Date(v.createdAt).toLocaleDateString('fr-CA', {
                        day: 'numeric', month: 'long', year: 'numeric',
                      })}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {v.approvedBy && (
                      <div className="rounded px-3 py-2"
                        style={{ backgroundColor: '#EAFAF1', border: '1px solid #A9DFBF' }}>
                        <p className="text-xs font-semibold" style={{ color: '#27AE60' }}>
                          ✓ Approuvé par
                        </p>
                        <p className="text-sm font-bold mt-0.5" style={{ color: '#1E8449' }}>
                          {v.approvedBy}
                        </p>
                        {v.approvedAt && (
                          <p className="text-xs mt-0.5" style={{ color: '#6C757D' }}>
                            {new Date(v.approvedAt).toLocaleDateString('fr-CA', {
                              day: 'numeric', month: 'long', year: 'numeric',
                            })}
                          </p>
                        )}
                      </div>
                    )}

                    {v.signedBy ? (
                      <div className="rounded px-3 py-2"
                        style={{ backgroundColor: '#F4ECF7', border: '1px solid #D2B4DE' }}>
                        <p className="text-xs font-semibold" style={{ color: '#8E44AD' }}>
                          ✍️ Signé par
                        </p>
                        <p className="text-sm font-bold mt-0.5" style={{ color: '#6C3483' }}>
                          {v.signedBy}
                        </p>
                        <p className="text-xs mt-0.5" style={{ color: '#6C757D' }}>
                          {v.signedEmail}
                        </p>
                        {v.signedAt && (
                          <p className="text-xs mt-0.5" style={{ color: '#ADB5BD' }}>
                            {new Date(v.signedAt).toLocaleDateString('fr-CA', {
                              day: 'numeric', month: 'long', year: 'numeric',
                              hour: '2-digit', minute: '2-digit',
                            })}
                          </p>
                        )}
                      </div>
                    ) : v.decision ? (
                      <div className="rounded px-3 py-2"
                        style={{
                          backgroundColor: v.decision.type === 'CLIENT_REFUSED' ? '#FDEDEC' : '#F8F9FA',
                          border: `1px solid ${v.decision.type === 'CLIENT_REFUSED' ? '#F1948A' : '#DEE2E6'}`,
                        }}>
                        <p className="text-xs font-semibold" style={{ color: v.decision.type === 'CLIENT_REFUSED' ? '#C0392B' : '#6C757D' }}>
                          {v.decision.type === 'CLIENT_REFUSED' ? '✕ Refusé par le client' : '↺ Retiré pour mise à jour'}
                          {v.decision.by ? ` — ${v.decision.by}` : ''}
                        </p>
                        {v.decision.reason && (
                          <p className="text-xs mt-0.5" style={{ color: '#2C3E50' }}>Motif : {v.decision.reason}</p>
                        )}
                        <p className="text-xs mt-0.5" style={{ color: '#ADB5BD' }}>
                          {new Date(v.decision.at).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                    ) : (
                      <div className="rounded px-3 py-2"
                        style={{ backgroundColor: '#FEF9E7', border: '1px solid #FAD7A0' }}>
                        <p className="text-xs font-semibold" style={{ color: '#F39C12' }}>
                          ⏳ Signature client
                        </p>
                        <p className="text-xs mt-0.5" style={{ color: '#ADB5BD' }}>
                          En attente
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Espace de fichiers ── */}
      <div className="rounded-md p-6 mb-6"
        style={{ backgroundColor: '#FFFFFF', border: '1px solid #E9ECEF', boxShadow: '0 1px 4px rgba(0,0,0,0.05)' }}>
        <ProjectFiles projectId={project.id} />
      </div>

      {/* Infos projet */}
      <div className="rounded-md p-6"
        style={{
          backgroundColor: '#FFFFFF',
          border: '1px solid #E9ECEF',
          boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
        }}>
        <h3 className="font-semibold mb-4" style={{ color: '#2C3E50' }}>
          Informations du projet
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <p className="text-xs" style={{ color: '#ADB5BD' }}>Propriétaire</p>
            {isAdmin && orgUsers.length > 0 ? (
              <select
                value={project.user?.id || ''}
                disabled={ownerSaving}
                onChange={e => changeOwner(e.target.value)}
                className="text-sm mt-1 font-medium rounded px-2 py-1"
                style={{ color: '#2C3E50', border: '1px solid #CED4DA', backgroundColor: '#FFFFFF' }}
              >
                {orgUsers.map(u => (
                  <option key={u.id} value={u.id}>{`${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email}</option>
                ))}
              </select>
            ) : (
              <p className="text-sm mt-1 font-medium" style={{ color: '#2C3E50' }}>{ownerName || '—'}</p>
            )}
          </div>
          {[
            { label: 'Client',            value: project.client.name },
            { label: 'Bâtiment',          value: project.building.name },
            { label: 'Adresse',           value: project.building.address },
            { label: 'Type de document',  value: project.documentType },
            { label: 'Année',             value: project.year.toString() },
          ].map(info => (
            <div key={info.label}>
              <p className="text-xs" style={{ color: '#ADB5BD' }}>{info.label}</p>
              <p className="text-sm mt-1 font-medium" style={{ color: '#2C3E50' }}>
                {info.value}
              </p>
            </div>
          ))}
        </div>
      </div>

{/* Modal approbation/rejet */}
      {showApprovalModal && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-md rounded-md p-8"
            style={{ backgroundColor: '#FFFFFF', boxShadow: '0 8px 32px rgba(0,0,0,0.15)' }}>
            <h3 className="font-semibold text-lg mb-2" style={{ color: '#2C3E50' }}>
              {showApprovalModal === 'approve' ? '✓ Approuver le document' :
               showApprovalModal === 'reject' ? '↩ Retourner pour corrections' :
               '✏️ Apporter une mise à jour'}
            </h3>
            <p className="text-sm mb-6" style={{ color: '#6C757D' }}>
              {showApprovalModal === 'approve'
                ? 'Le document sera verrouillé en lecture seule après approbation.'
                : showApprovalModal === 'reject'
                ? 'Le document revient « En cours ». Le propriétaire voit le motif et les observations ouvertes.'
                : 'Le document sera déverrouillé pour modification et devra être soumis à nouveau pour approbation.'}
            </p>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1.5" style={{ color: '#495057' }}>
                  {showApprovalModal === 'approve' ? 'Commentaire (optionnel)' :
                   showApprovalModal === 'reject' ? 'Motif du retour *' :
                   'Raison de la mise à jour *'}
                </label>
                <textarea
                  value={approvalComment}
                  onChange={e => setApprovalComment(e.target.value)}
                  placeholder={showApprovalModal === 'approve'
                    ? 'Ex: Document conforme aux exigences réglementaires'
                    : 'Ex. : liste téléphonique incomplète, il manque les numéros d’urgence'}
                  rows={4}
                  className="w-full rounded px-4 py-2.5 text-sm focus:outline-none resize-none"
                  style={{ border: '1px solid #CED4DA', color: '#2C3E50' }}
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => { setShowApprovalModal(null); setApprovalComment(''); }}
                  className="flex-1 font-medium py-2.5 rounded text-sm transition-colors"
                  style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
                  onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
                  onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                  Annuler
                </button>
                <button
                  onClick={() => handleApproval(showApprovalModal === 'reject' ? 'request-revision' : showApprovalModal)}
                  disabled={processingApproval || (showApprovalModal !== 'approve' && !approvalComment.trim())}
                  className="flex-1 text-white font-medium py-2.5 rounded text-sm disabled:opacity-50"
                  style={{
                    backgroundColor: showApprovalModal === 'approve' ? '#27AE60' :
                                     showApprovalModal === 'request-revision' ? '#2980B9' : '#C0392B'
                  }}>
                  {processingApproval ? 'Traitement...' :
                   showApprovalModal === 'approve' ? '✓ Approuver' :
                   showApprovalModal === 'request-revision' ? '✏️ Déverrouiller pour mise à jour' :
                   '↩ Retourner pour corrections'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showTemplateModal && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-md rounded-md p-8"
            style={{ backgroundColor: '#FFFFFF', boxShadow: '0 8px 32px rgba(0,0,0,0.15)' }}>
            <h3 className="font-semibold text-lg mb-2" style={{ color: '#2C3E50' }}>
              Enregistrer comme modèle
            </h3>
            <p className="text-sm mb-6" style={{ color: '#6C757D' }}>
              Les réponses du configurateur seront sauvegardées comme point de départ pour un autre bâtiment du même type. Le responsable, la date du relevé, la version et l’historique ne sont pas repris. Vos modèles se gèrent dans Bibliothèque → Modèles de projet.
            </p>
            <form onSubmit={handleSaveAsTemplate} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1.5" style={{ color: '#495057' }}>
                  Nom du modèle *
                </label>
                <input type="text" required value={templateName}
                  onChange={e => setTemplateName(e.target.value)}
                  placeholder="Ex: PMU Tour à bureaux standard"
                  className="w-full rounded px-4 py-2.5 text-sm focus:outline-none"
                  style={{ border: '1px solid #CED4DA', color: '#2C3E50' }}
                  onFocus={e => e.target.style.borderColor = '#2980B9'}
                  onBlur={e => e.target.style.borderColor = '#CED4DA'} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5" style={{ color: '#495057' }}>
                  Description (optionnel)
                </label>
                <textarea value={templateDesc}
                  onChange={e => setTemplateDesc(e.target.value)}
                  placeholder="Ex: Pour les tours à bureaux de plus de 20 étages avec double signal"
                  rows={3}
                  className="w-full rounded px-4 py-2.5 text-sm focus:outline-none resize-none"
                  style={{ border: '1px solid #CED4DA', color: '#2C3E50' }}
                  onFocus={e => e.target.style.borderColor = '#2980B9'}
                  onBlur={e => e.target.style.borderColor = '#CED4DA'} />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowTemplateModal(false)}
                  className="flex-1 font-medium py-2.5 rounded text-sm transition-colors"
                  style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
                  onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
                  onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                  Annuler
                </button>
                <button type="submit" disabled={savingTemplate}
                  className="flex-1 text-white font-medium py-2.5 rounded text-sm disabled:opacity-50"
                  style={{ backgroundColor: '#2980B9' }}>
                  {savingTemplate ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Panneau journal d'audit */}
      {showAudit && (
        <div className="fixed inset-0 flex items-center justify-end z-50"
          style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}
          onClick={e => { if (e.target === e.currentTarget) setShowAudit(false); }}>
          <div className="h-full w-full max-w-lg flex flex-col"
            style={{ backgroundColor: '#FFFFFF', boxShadow: '-4px 0 24px rgba(0,0,0,0.12)' }}>

            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4"
              style={{ borderBottom: '1px solid #E9ECEF' }}>
              <div>
                <h3 className="font-semibold" style={{ color: '#2C3E50' }}>Journal d'audit</h3>
                <p className="text-xs mt-0.5" style={{ color: '#ADB5BD' }}>
                  Historique de toutes les actions sur ce projet
                </p>
              </div>
              <button onClick={() => setShowAudit(false)}
                className="p-1 rounded" style={{ color: '#6C757D' }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                ✕
              </button>
            </div>

            {/* Contenu */}
            <div className="flex-1 overflow-y-auto p-4">
              {loadingAudit ? (
                <p className="text-sm text-center py-8 animate-pulse" style={{ color: '#ADB5BD' }}>
                  Chargement...
                </p>
              ) : auditLogs.length === 0 ? (
                <div className="text-center py-12">
                  <p className="text-sm" style={{ color: '#ADB5BD' }}>Aucune action enregistrée</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {groupAuditLogs(auditLogs).map(log => {
                    const when = (value: string) => new Date(value).toLocaleDateString('fr-CA', {
                      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
                    });
                    return (
                      <div key={log.id} className="flex items-start gap-3 p-3 rounded-md"
                        style={{ backgroundColor: '#F8F9FA', border: '1px solid #E9ECEF' }}>
                        <span className="text-base flex-shrink-0 mt-0.5" aria-hidden="true">{log.icon}</span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium" style={{ color: '#2C3E50' }}>
                            {log.label}
                            {log.count > 1 && (
                              <span className="ml-2 text-xs px-1.5 py-0.5 rounded"
                                style={{ backgroundColor: '#E9ECEF', color: '#6C757D' }}>
                                × {log.count}
                              </span>
                            )}
                          </p>
                          <p className="text-xs mt-0.5" style={{ color: '#6C757D' }}>
                            {`${log.user?.firstName ?? ''} ${log.user?.lastName ?? ''}`.trim() || 'Système'}
                          </p>
                        </div>
                        <div className="flex-shrink-0 text-right">
                          <p className="text-xs" style={{ color: '#ADB5BD' }}>
                            {log.count > 1 ? `${when(log.firstAt)} → ${when(log.createdAt)}` : when(log.createdAt)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {showFlipchartModal && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-sm rounded-md p-6"
            style={{ backgroundColor: '#FFFFFF', boxShadow: '0 8px 32px rgba(0,0,0,0.15)' }}>
            <h3 className="font-semibold text-lg mb-2" style={{ color: '#2C3E50' }}>
              🗂️ Flipchart du coordonnateur
            </h3>
            <p className="text-sm mb-4" style={{ color: '#6C757D' }}>
              Format 11 × 17 à onglets en escalier, tiré de la dernière version approuvée du plan.
              {!['VALIDATED', 'EXPORTED'].includes(project.status) && ' Le plan n’est pas encore approuvé : le flipchart sera marqué « Aperçu ».'}
            </p>
            <div className="flex gap-2 mb-4">
              {([{ value: 'fr', label: 'Français' }, { value: 'en', label: 'English' }] as const).map(opt => (
                <button
                  key={opt.value}
                  onClick={() => !exportingFlipchart && handleExportFlipchart(opt.value)}
                  disabled={exportingFlipchart}
                  className="flex-1 py-2.5 rounded text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ backgroundColor: '#C0392B', color: '#FFFFFF' }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {exportingFlipchart && <p className="text-xs mb-3" style={{ color: '#6C757D' }}>Production en cours (environ 20 secondes)…</p>}
            {flipchartError && <p className="text-xs mb-3" style={{ color: '#C0392B' }}>{flipchartError}</p>}
            <button
              onClick={() => setShowFlipchartModal(false)}
              disabled={exportingFlipchart}
              className="w-full py-2 rounded text-sm disabled:opacity-50"
              style={{ border: '1px solid #DEE2E6', color: '#6C757D', backgroundColor: 'transparent' }}
            >
              Fermer
            </button>
          </div>
        </div>
      )}
      {showGuideModal && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-sm rounded-md p-6"
            style={{ backgroundColor: '#FFFFFF', boxShadow: '0 8px 32px rgba(0,0,0,0.15)' }}>
            <h3 className="font-semibold text-lg mb-4" style={{ color: '#2C3E50' }}>
              📋 Exporter le Guide du locataire
            </h3>
            <p className="text-sm mb-4" style={{ color: '#6C757D' }}>
              Choisissez la langue du document.
            </p>
            <div className="flex gap-2 mb-6">
              {([
                { value: 'fr', label: 'Français' },
                { value: 'en', label: 'English' },
                { value: 'both', label: 'Les deux' },
              ] as const).map(opt => (
                <button
                  key={opt.value}
                  onClick={() => !exportingGuide && handleExportGuide(opt.value)}
                  disabled={exportingGuide}
                  className="flex-1 py-2.5 rounded text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: '#F8F9FA',
                    color: '#2980B9',
                    border: '1px solid #AED6F1',
                  }}
                  onMouseEnter={e => { if (!exportingGuide) e.currentTarget.style.backgroundColor = '#EBF5FB'; }}
                  onMouseLeave={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
                >
                  {exportingGuide ? '⏳ Génération...' : opt.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => { if (!exportingGuide) setShowGuideModal(false); }}
              disabled={exportingGuide}
              className="w-full py-2.5 rounded text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
            >
              {exportingGuide ? 'Génération en cours...' : 'Annuler'}
            </button>
          </div>
        </div>
      )}
      {/* Modal suppression */}
      {showDeleteModal && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
          <div className="w-full max-w-md rounded-md p-8"
            style={{ backgroundColor: '#FFFFFF', boxShadow: '0 8px 32px rgba(0,0,0,0.15)' }}>
            <div className="flex items-center gap-3 mb-4">
              <span style={{ fontSize: '24px' }}>⚠️</span>
              <h3 className="font-semibold text-lg" style={{ color: '#C0392B' }}>
                Supprimer le projet
              </h3>
            </div>
            <p className="text-sm mb-2" style={{ color: '#2C3E50' }}>
              Cette action est <strong>irréversible</strong>. Le projet, son document et toutes ses données associées seront supprimés définitivement.
            </p>
            <p className="text-sm mb-6" style={{ color: '#6C757D' }}>
              Pour confirmer, tapez le nom du projet :
              <span className="font-bold" style={{ color: '#2C3E50' }}> {project.name}</span>
            </p>
            <div className="mb-6">
              <input
                type="text"
                value={deleteConfirmText}
                onChange={e => setDeleteConfirmText(e.target.value)}
                placeholder={project.name}
                className="w-full rounded px-4 py-2.5 text-sm focus:outline-none"
                style={{ border: '1px solid #F1948A', color: '#2C3E50' }}
                autoFocus
              />
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => { setShowDeleteModal(false); setDeleteConfirmText(''); }}
                className="flex-1 font-medium py-2.5 rounded text-sm transition-colors"
                style={{ border: '1px solid #DEE2E6', color: '#6C757D' }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#F8F9FA'}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                Annuler
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting || deleteConfirmText !== project.name}
                className="flex-1 text-white font-medium py-2.5 rounded text-sm disabled:opacity-50"
                style={{ backgroundColor: '#C0392B' }}>
                {deleting ? 'Suppression...' : '🗑 Supprimer définitivement'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
