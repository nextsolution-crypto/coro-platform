'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiDownload, apiGet, apiPost, getUser } from '../../store/auth';
import ExerciseReportsSection from './ExerciseReportsSection';
import { toast } from '../../store/toast';
import PortalLayout from '../../components/PortalLayout';
import styles from './document-detail.module.css';
import {
  Download,
  CheckCircle,
  MessageSquare,
  ArrowLeft,
  Clock,
  HelpCircle,
  Eye,
  PenLine,
  UploadCloud,
} from 'lucide-react';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002/api';

const STATUS_COLORS: Record<
  string,
  {
    bg: string;
    text: string;
    border: string;
    label: string;
  }
> = {
  DRAFT: {
    bg: '#F8F9FA',
    text: '#6C757D',
    border: '#DEE2E6',
    label: 'Brouillon',
  },

  IN_PROGRESS: {
    bg: '#EBF5FB',
    text: '#2980B9',
    border: '#AED6F1',
    label: 'En cours',
  },

  REVIEW: {
    bg: '#FEF9E7',
    text: '#F39C12',
    border: '#FAD7A0',
    label: 'En révision',
  },

  VALIDATED: {
    bg: '#EAFAF1',
    text: '#27AE60',
    border: '#A9DFBF',
    label: 'Validé',
  },

  EXPORTED: {
    bg: '#F4ECF7',
    text: '#8E44AD',
    border: '#D2B4DE',
    label: 'Exporté',
  },
  ARCHIVED: {
    bg: '#FDEDEC',
    text: '#C0392B',
    border: '#F1948A',
    label: 'Archivé',
  },
};

export default function DocumentDetailPage() {
  const router = useRouter();
  const params = useParams();

  const projectId = params?.id as string;

  const [user, setUser] = useState<any>(null);
  const [project, setProject] = useState<any>(null);
  // « Document consulté » : aperçu ouvert ou PDF téléchargé depuis l'approbation
  // de la version en cours (pas une consultation d'une version antérieure).
  const [lastConsultedAt, setLastConsultedAt] = useState<string | null>(null);
  const [consultedNow, setConsultedNow] = useState(false);
  const [comments, setComments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [newComment, setNewComment] = useState('');
  const [addingComment, setAddingComment] = useState(false);

  const [signing, setSigning] = useState(false);
  const [finalizingSignature, setFinalizingSignature] = useState(false);
  const [showSignModal, setShowSignModal] = useState(false);
  const [signName, setSignName] = useState('');
  const [signComment, setSignComment] = useState('');

  const [downloading, setDownloading] = useState(false);
  const [showPdfViewer, setShowPdfViewer] = useState(false);
  const [pdfViewerUrl, setPdfViewerUrl] = useState('');
  const [showRefuseModal, setShowRefuseModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [refuseComment, setRefuseComment] = useState('');
  const [refusing,        setRefusing]        = useState(false);
  const [versionHistory,  setVersionHistory]  = useState<any[]>([]);
  const [signatureStatus, setSignatureStatus] = useState<any>(null);
  const [pilotPolicy, setPilotPolicy] = useState<any>(null);

  useEffect(() => {
    const currentUser = getUser();

    if (!currentUser) {
      router.replace('/login');
      return;
    }

    setUser(currentUser);
    setSignName(
      `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim()
    );

    fetchData();
    trackOpen();
  }, [router, projectId]);

  const trackOpen = async () => {
    try {
      const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
      const isTablet = /iPad|Android(?!.*Mobile)/i.test(navigator.userAgent);
      const device = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';
      await apiPost(`/client-portal/projects/${projectId}/engagement`, { event: 'opened', device });
    } catch (err) { /* silencieux */ }
  };

  const fetchData = async () => {
  try {
    const pilotPolicyRes = await apiGet('/client-portal/pilot-policy');
    const [
      projectRes,
      commentsRes,
      versionsRes,
      engagementRes,
      signatureStatusRes,
    ] = await Promise.all([
      apiGet(`/client-portal/projects/${projectId}`),
      apiGet(`/client-portal/projects/${projectId}/comments`),
      apiGet(`/client-portal/projects/${projectId}/versions`).catch(() => []),
      apiGet(`/client-portal/projects/${projectId}/engagement`).catch(() => null),

      // IMPORTANT :
      // cet endpoint vérifie uniquement la signature liée à la
      // ProjectVersion courante.
      pilotPolicyRes.officialPdf === false
        ? Promise.resolve({
            status: 'NOT_SIGNED',
            signature: null,
            officialPdfFr: null,
            officialPdfEn: null,
          })
        : apiGet(`/client-portal/projects/${projectId}/sign-status`).catch(() => ({
            status: 'NOT_SIGNED',
            signature: null,
            officialPdfFr: null,
            officialPdfEn: null,
          })),
    ]);

    setProject(projectRes);
    setComments(commentsRes || []);
    setVersionHistory(versionsRes || []);
    setLastConsultedAt(engagementRes?.lastConsultedAt ?? null);
    setSignatureStatus(
      signatureStatusRes || {
        status: 'NOT_SIGNED',
        signature: null,
      },
    );
    setPilotPolicy(pilotPolicyRes);
  } catch (err) {
    console.error(err);
  } finally {
    setLoading(false);
  }
};

  // Tant que LA VERSION COURANTE est signée mais que les PDF officiels
// ne sont pas prêts, CORO vérifie silencieusement leur disponibilité.
useEffect(() => {
  if (!user || !project) return;

  if (signatureStatus?.status !== 'PROCESSING') {
    return;
  }

  const interval = window.setInterval(async () => {
    try {
      const status = await apiGet(
        `/client-portal/projects/${projectId}/sign-status`
      );

      setSignatureStatus(status);

      if (status?.status === 'READY') {
        window.clearInterval(interval);

        await fetchData();

        toast(
          'Les PDF officiels FR et EN sont maintenant disponibles.',
          'success'
        );
      }
    } catch (err) {
      // Vérification silencieuse :
      // la signature reste enregistrée même si le polling échoue.
      console.error('Vérification statut PDF officiel:', err);
    }
  }, 5000);

  return () => window.clearInterval(interval);
}, [
  projectId,
  signatureStatus?.status,
]);

  const handleSign = async () => {
    if (!signName.trim()) return;

    setSigning(true);

    try {
      await apiPost(
        `/client-portal/projects/${projectId}/sign`,
        {
          fullName: signName,
          comment: signComment || refuseComment,
        }
      );

      // La signature est l'action métier principale.
      // La génération FR/EN se poursuit côté serveur sans bloquer le client.
      await fetchData();
      setShowSignModal(false);
      setSignComment('');

      toast(
        'Document signé. CORO prépare maintenant les PDF officiels FR et EN en arrière-plan.',
        'success',
      );
    } catch (err) {
      console.error(err);

      // Réconciliation : si la réponse HTTP s'est perdue après l'enregistrement
      // de la signature, on recharge l'état réel avant d'afficher l'erreur.
      await fetchData().catch(() => {});

      toast(
        'Impossible de confirmer la réponse du serveur. Si votre signature apparaît, elle est bien enregistrée et vous ne devez pas signer de nouveau.',
        'error',
      );
    } finally {
      setSigning(false);
    }
  };

  const handleRetryOfficialPdf = async () => {
    setFinalizingSignature(true);

    try {
      await apiPost(`/client-portal/projects/${projectId}/sign/retry`, {});
      toast(
        'La préparation des PDF officiels a été relancée. Vous pouvez quitter cette page.',
        'info',
      );

      // Un simple rafraîchissement suffit; aucune attente bloquante.
      setTimeout(() => {
        fetchData().catch(() => {});
      }, 2500);
    } catch (err) {
      console.error(err);
      toast('Impossible de relancer la préparation du PDF officiel.', 'error');
    } finally {
      setFinalizingSignature(false);
    }
  };

  const handleAddComment = async () => {
    if (!newComment.trim()) {
      return;
    }

    setAddingComment(true);

    try {
      await apiPost(
        `/client-portal/projects/${projectId}/comments`,
        {
          contenu: newComment,
        }
      );

      setNewComment('');

      await fetchData();
    } catch (err) {
      console.error(err);
    } finally {
      setAddingComment(false);
    }
  };

const handleRefuse = async () => {
    if (!refuseComment.trim()) return;
    setRefusing(true);
    try {
      await apiPost(`/client-portal/projects/${projectId}/refuse`, {
        comment: refuseComment,
      });
      setShowRefuseModal(false);
      setRefuseComment('');
      await fetchData();
    } catch (err) {
      toast('Erreur lors du refus.', 'error');
    } finally {
      setRefusing(false);
    }
  };

  // Aperçu privé : lu par une route authentifiée, affiché depuis une URL locale du navigateur.
  const openPreview = async (lang: 'fr' | 'en') => {
    try {
      const { blob } = await apiDownload(`/client-portal/projects/${projectId}/preview/${lang}`);
      const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
      setPdfViewerUrl((previous) => {
        if (previous.startsWith('blob:')) URL.revokeObjectURL(previous);
        return url;
      });
      setShowPdfViewer(true);
      setConsultedNow(true);
      apiPost(`/client-portal/projects/${projectId}/engagement`, { event: 'viewed' }).catch(() => undefined);
    } catch {
      toast('Aperçu indisponible pour le moment. Réessayez dans un instant.', 'error');
    }
  };

  const [flipchartLoading, setFlipchartLoading] = useState(false);
  const handleFlipchart = async (lang: 'fr' | 'en') => {
    setFlipchartLoading(true);
    try {
      const token = localStorage.getItem('coro_client_token');
      const response = await fetch(`${API_URL}/client-portal/projects/${projectId}/flipchart/${lang}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error(`Flipchart indisponible (${response.status})`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `Flipchart-${lang.toUpperCase()}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      toast('Le flipchart n’a pas pu être produit. Réessayez dans un instant.', 'error');
    } finally {
      setFlipchartLoading(false);
    }
  };

  const handleDownload = async (lang: 'fr' | 'en' = 'fr') => {
    setDownloading(true);

    try {
      const hasOfficialPdf =
        lang === 'fr' ? project?.officialPdfFr : project?.officialPdfEn;

      if (!hasOfficialPdf) {
        toast(
          'Le PDF n\'est pas encore disponible. Veuillez contacter votre conseiller.',
          'info',
        );
        return;
      }

      const token = localStorage.getItem('coro_client_token');
      const response = await fetch(
        `${API_URL}/client-portal/projects/${projectId}/official/${lang}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error(`Téléchargement impossible (${response.status})`);
      }

      const blob = await response.blob();

      if (blob.type && blob.type !== 'application/pdf') {
        throw new Error('La réponse reçue n’est pas un PDF');
      }

      const disposition = response.headers.get('content-disposition') || '';
      const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
      const simpleMatch = disposition.match(/filename="?([^";]+)"?/i);
      const filename = utf8Match?.[1]
        ? decodeURIComponent(utf8Match[1])
        : simpleMatch?.[1] || `document-${lang.toUpperCase()}-OFFICIEL.pdf`;

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
      const device = isMobile ? 'mobile' : 'desktop';
      setConsultedNow(true);
      await apiPost(`/client-portal/projects/${projectId}/engagement`, {
        event: 'downloaded',
        device,
      });
    } catch (err) {
      console.error(err);
      toast('Erreur lors du téléchargement.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  if (loading || !user) {
    return (
      <PortalLayout>
        <div
          style={{
            minHeight: 300,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
          }}
        >
          <p
            className="animate-pulse"
            style={{
              margin: 0,
              color: '#ADB5BD',
              fontSize: 14,
            }}
          >
            Chargement...
          </p>
        </div>
      </PortalLayout>
    );
  }

  if (!project) {
    return (
      <PortalLayout>
        <div
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid #E9ECEF',
            borderRadius: 12,
            padding: 'clamp(20px, 6vw, 32px)',
            textAlign: 'center',
          }}
        >
          <p
            style={{
              margin: 0,
              color: '#ADB5BD',
              fontSize: 14,
            }}
          >
            Document introuvable.
          </p>
        </div>
      </PortalLayout>
    );
  }

  const sc =
    STATUS_COLORS[project.status] ||
    STATUS_COLORS.DRAFT;

  // Signature de l'utilisateur pour la VERSION COURANTE uniquement.
// /sign-status est désormais version-aware côté backend.
const documentConsulted =
  consultedNow ||
  Boolean(
    lastConsultedAt &&
      (!project?.approvedAt || new Date(lastConsultedAt) >= new Date(project.approvedAt)),
  );

const mySignature =
  signatureStatus?.status === 'NOT_SIGNED'
    ? null
    : signatureStatus?.signature || null;

  const isValidated =
    project.status === 'VALIDATED' || project.status === 'EXPORTED';

  return (
    <PortalLayout>
      <div className={styles.page}>
      {/* Retour */}
      <div className={styles.topActions}>
        <button
          type="button"
          onClick={() => router.push(`/files/${projectId}`)}
          style={{ minHeight: 40, display: 'inline-flex', alignItems: 'center', gap: 7, padding: '6px 14px', background: '#F8F9FA', border: '1px solid #E9ECEF', cursor: 'pointer', color: '#2C3E50', fontSize: 14, borderRadius: 7, fontWeight: 600 }}
          onMouseEnter={e => e.currentTarget.style.borderColor = '#C0392B'}
          onMouseLeave={e => e.currentTarget.style.borderColor = '#E9ECEF'}
        >
          📁 Espace de fichiers
        </button>

        {!mySignature && (
          <button
            type="button"
            onClick={() => setShowHelpModal(true)}
            style={{ minHeight: 40, display: 'inline-flex', alignItems: 'center', gap: 7, padding: '6px 14px', background: '#EBF5FB', border: '1px solid #AED6F1', cursor: 'pointer', color: '#2980B9', fontSize: 14, borderRadius: 7, fontWeight: 600 }}
            onMouseEnter={e => e.currentTarget.style.borderColor = '#2980B9'}
            onMouseLeave={e => e.currentTarget.style.borderColor = '#AED6F1'}
          >
            <HelpCircle size={16} />
            Besoin d&apos;aide ?
          </button>
        )}
      </div>

      <button
        className={styles.backLink}
        type="button"
        onClick={() => router.push('/documents')}
        style={{
          minHeight: 40,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 7,
          marginBottom: 20,
          padding: '6px 4px',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: '#6C757D',
          fontSize: 14,
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = '#2C3E50';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = '#6C757D';
        }}
      >
        <ArrowLeft size={17} />
        Retour aux documents
      </button>

      {/* En-tête document */}
      <section
        style={{
          minWidth: 0,
          backgroundColor: '#FFFFFF',
          borderRadius: 12,
          border: '1px solid #E9ECEF',
          padding: 'clamp(18px, 4vw, 28px)',
          marginBottom: 24,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 20,
          }}
        >
          {/* Informations */}
          <div
            style={{
              flex: '1 1 320px',
              minWidth: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginBottom: 10,
                flexWrap: 'wrap',
              }}
            >
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  color: '#FFFFFF',
                  backgroundColor: '#2980B9',
                  padding: '4px 10px',
                  borderRadius: 4,
                  whiteSpace: 'nowrap',
                }}
              >
                {project.documentType}
              </span>

              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  padding: '4px 10px',
                  borderRadius: 10,
                  backgroundColor: sc.bg,
                  color: sc.text,
                  border: `1px solid ${sc.border}`,
                  whiteSpace: 'nowrap',
                }}
              >
                {sc.label}
              </span>
            </div>

            <h1
              style={{
                margin: '0 0 8px',
                fontSize: 'clamp(20px, 5vw, 24px)',
                lineHeight: 1.3,
                fontWeight: 800,
                color: '#2C3E50',
                overflowWrap: 'anywhere',
              }}
            >
              {project.name}
            </h1>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '4px 8px',
                fontSize: 14,
                color: '#6C757D',
                lineHeight: 1.5,
              }}
            >
              {project.building?.name && (
                <span>
                  {project.building.name}
                </span>
              )}

              {project.building?.address && (
                <>
                  <span
                    aria-hidden="true"
                    style={{
                      color: '#CED4DA',
                    }}
                  >
                    ·
                  </span>

                  <span>
                    {project.building.address}
                  </span>
                </>
              )}

              {project.year && (
                <>
                  <span
                    aria-hidden="true"
                    style={{
                      color: '#CED4DA',
                    }}
                  >
                    ·
                  </span>

                  <span>
                    {project.year}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Actions */}
          {isValidated && (
            <div
              style={{
                width: '100%',
                maxWidth: 620,
                flex: '1 1 360px',
                minWidth: 0,
              }}
            >
              {/* a) Visualiser FR / EN */}
              {!mySignature && (project?.exportedPdfFr || project?.exportedPdfEn) && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      'repeat(auto-fit, minmax(min(180px, 100%), 1fr))',
                    gap: 10,
                    width: '100%',
                  }}
                >
                  {project?.exportedPdfFr && (
                    <button
                      type="button"
                      onClick={() => void openPreview('fr')}
                      style={{
                        minHeight: 46,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                        padding: '10px 16px',
                        borderRadius: 7,
                        fontSize: 14,
                        fontWeight: 600,
                        backgroundColor: '#FFFFFF',
                        color: '#2C3E50',
                        border: '2px solid #DEE2E6',
                        cursor: 'pointer',
                        width: '100%',
                        minWidth: 0,
                      }}
                    >
                      📄 Visualiser (FR)
                    </button>
                  )}

                  {project?.exportedPdfEn && (
                    <button
                      type="button"
                      onClick={() => void openPreview('en')}
                      style={{
                        minHeight: 46,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                        padding: '10px 16px',
                        borderRadius: 7,
                        fontSize: 14,
                        fontWeight: 600,
                        backgroundColor: '#FFFFFF',
                        color: '#2C3E50',
                        border: '2px solid #DEE2E6',
                        cursor: 'pointer',
                        width: '100%',
                        minWidth: 0,
                      }}
                    >
                      📄 Visualiser (EN)
                    </button>
                  )}
                </div>
              )}

              {/* b) Prévisualisation intégrée */}
              {showPdfViewer && pdfViewerUrl && (
                <div style={{
                  marginTop: 24,
                  borderRadius: 12,
                  overflow: 'hidden',
                  border: '1px solid #E9ECEF',
                  boxShadow: '0 4px 20px rgba(0,0,0,0.08)',
                }}>
                  <div style={{
                    backgroundColor: '#FEF9E7',
                    padding: '10px 20px',
                    borderBottom: '1px solid #FAD7A0',
                  }}>
                    <span style={{ color: '#B9770E', fontSize: 13, fontWeight: 700 }}>
                      ⚠️ APERÇU — Document non officiel
                    </span>
                  </div>
                  <div style={{
                    backgroundColor: '#2C3E50',
                    padding: '12px 20px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}>
                    <span style={{ color: '#FFFFFF', fontSize: 14, fontWeight: 600 }}>
                      📄 Prévisualisation du document
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                      <a
                        href={pdfViewerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: '#ADB5BD', fontSize: 13, textDecoration: 'none' }}
                        onMouseEnter={e => { e.currentTarget.style.color = '#FFFFFF'; }}
                        onMouseLeave={e => { e.currentTarget.style.color = '#ADB5BD'; }}
                      >
                        Ouvrir dans un nouvel onglet ↗
                      </a>
                      {pilotPolicy?.officialPdf !== false ? (
                      <button
                        onClick={() => setShowPdfViewer(false)}
                        style={{ background: 'none', border: 'none', color: '#ADB5BD', cursor: 'pointer', fontSize: 20 }}
                      >
                        ✕
                      </button>
                      ) : (
                        <p style={{ margin: '9px 0 0', fontSize: 12, color: '#7D6608', fontWeight: 600 }}>
                          La relance du PDF officiel est exclue de ce pilote.
                        </p>
                      )}
                    </div>
                  </div>
                  <iframe
                    src={pdfViewerUrl}
                    width="100%"
                    height="700px"
                    style={{ display: 'block', border: 'none' }}
                    title="Prévisualisation du document"
                  />
                </div>
              )}

              {/* c) Zone d'observations */}
              {!mySignature && (
                <div style={{ margin: '24px 0', padding: '20px', backgroundColor: '#F8F9FA', borderRadius: 12, border: '1px solid #E9ECEF' }}>
                  <label style={{ fontSize: 14, fontWeight: 700, color: '#2C3E50', display: 'block', marginBottom: 8 }}>
                    📝 Observations (optionnel)
                  </label>
                  <p style={{ fontSize: 13, color: '#6C757D', marginBottom: 12 }}>
                    Notez vos commentaires avant de signer ou de refuser le document. En cas de refus, ces observations seront transmises à l'équipe responsable.
                  </p>
                  <textarea
                    value={refuseComment}
                    onChange={(e) => setRefuseComment(e.target.value)}
                    placeholder="Ex: La section 3.2 doit être mise à jour avec les nouveaux contacts…"
                    rows={4}
                    style={{ width: '100%', padding: '12px', borderRadius: 8, border: '1px solid #DEE2E6', fontSize: 14, color: '#2C3E50', resize: 'vertical', fontFamily: 'inherit' }}
                  />
                  <p style={{ fontSize: 13, color: '#6C757D', margin: '10px 0 0' }}>
                    Besoin d&apos;annoter directement le PDF (surlignage, commentaires) ? Téléchargez-le puis déposez-le annoté dans l&apos;{' '}
                    <button
                      type="button"
                      onClick={() => router.push(`/files/${projectId}`)}
                      style={{ background: 'none', border: 'none', padding: 0, color: '#2980B9', fontSize: 13, fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}
                    >
                      espace de fichiers 📁
                    </button>
                    .
                  </p>
                </div>
              )}

              {mySignature && (project?.officialPdfFr || project?.officialPdfEn) && pilotPolicy?.officialPdf !== false && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      'repeat(auto-fit, minmax(min(180px, 100%), 1fr))',
                    gap: 10,
                    width: '100%',
                    marginTop: 24,
                  }}
                >
                  {project?.officialPdfFr && (
                    <button
                      type="button"
                      onClick={() => handleDownload('fr')}
                      disabled={downloading}
                      style={{
                        minHeight: 46,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                        padding: '10px 16px',
                        borderRadius: 7,
                        fontSize: 14,
                        fontWeight: 600,
                        backgroundColor: '#C0392B',
                        color: '#FFFFFF',
                        border: 'none',
                        cursor: downloading ? 'not-allowed' : 'pointer',
                        opacity: downloading ? 0.7 : 1,
                        width: '100%',
                        minWidth: 0,
                      }}
                    >
                      <Download size={16} />
                      {downloading ? 'Téléchargement…' : 'Télécharger PDF (FR)'}
                    </button>
                  )}

                  {project?.officialPdfEn && (
                    <button
                      type="button"
                      onClick={() => handleDownload('en')}
                      disabled={downloading}
                      style={{
                        minHeight: 46,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                        padding: '10px 16px',
                        borderRadius: 7,
                        fontSize: 14,
                        fontWeight: 600,
                        backgroundColor: '#2980B9',
                        color: '#FFFFFF',
                        border: 'none',
                        cursor: downloading ? 'not-allowed' : 'pointer',
                        opacity: downloading ? 0.7 : 1,
                        width: '100%',
                        minWidth: 0,
                      }}
                    >
                      <Download size={16} />
                      {downloading ? 'Downloading…' : 'Download PDF (EN)'}
                    </button>
                  )}

                </div>
              )}

              {['PMU', 'PSI'].includes(project?.documentType) && ['VALIDATED', 'EXPORTED'].includes(project?.status) && pilotPolicy?.officialPdf !== false && (
                <div style={{ width: '100%', marginTop: 16 }}>
                  <p style={{ margin: '0 0 8px', fontSize: 13, color: '#6C757D' }}>
                    Flipchart du coordonnateur d’urgence (11 × 17, onglets en escalier) — à imprimer autant de fois que nécessaire.
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: 10 }}>
                  {(['fr', 'en'] as const).map((lang) => (
                    <button
                      key={`flip-${lang}`}
                      type="button"
                      onClick={() => handleFlipchart(lang)}
                      disabled={flipchartLoading}
                      title={lang === 'fr' ? 'Flipchart 11 × 17 du coordonnateur d’urgence' : 'Emergency coordinator 11 × 17 flipchart'}
                      style={{
                        minHeight: 46,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                        padding: '10px 16px',
                        borderRadius: 7,
                        fontSize: 14,
                        fontWeight: 600,
                        backgroundColor: '#FFFFFF',
                        color: '#2C3E50',
                        border: '1px solid #2C3E50',
                        cursor: flipchartLoading ? 'not-allowed' : 'pointer',
                        opacity: flipchartLoading ? 0.7 : 1,
                        width: '100%',
                        minWidth: 0,
                      }}
                    >
                      <Download size={16} />
                      {flipchartLoading ? (lang === 'fr' ? 'Production…' : 'Preparing…') : lang === 'fr' ? 'Flipchart (FR)' : 'Flipchart (EN)'}
                    </button>
                  ))}
                  </div>
                </div>
              )}

              {mySignature && pilotPolicy?.officialPdf === false && (
                <div role="status" style={{ width: '100%', marginTop: 24, padding: '14px 16px', borderRadius: 7, backgroundColor: '#FEF9E7', border: '1px solid #F7DC6F' }}>
                  <p style={{ margin: 0, fontSize: 13, color: '#7D6608', fontWeight: 600 }}>
                    La récupération du PDF officiel est exclue de ce pilote. Les documents ordinaires autorisés restent téléchargeables depuis l’espace de fichiers.
                  </p>
                </div>
              )}

              {mySignature && (!project?.officialPdfFr || !project?.officialPdfEn) && (
                <div
                  style={{
                    width: '100%',
                    marginTop: 24,
                    padding: '14px 16px',
                    borderRadius: 7,
                    backgroundColor: '#FEF9E7',
                    border: '1px solid #FAD7A0',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        fontSize: 18,
                        lineHeight: 1.2,
                        color: '#F39C12',
                      }}
                    >
                      ⏳
                    </span>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p
                        style={{
                          margin: 0,
                          fontSize: 14,
                          fontWeight: 700,
                          color: '#B9770E',
                        }}
                      >
                        Document signé — PDF officiel en préparation
                      </p>

                      <p
                        style={{
                          margin: '4px 0 0',
                          fontSize: 12,
                          lineHeight: 1.5,
                          color: '#6C757D',
                        }}
                      >
                        Votre signature est enregistrée. CORO prépare les versions FR et EN en arrière-plan. Vous pouvez quitter cette page et revenir plus tard.
                      </p>

                      <button
                        type="button"
                        onClick={handleRetryOfficialPdf}
                        disabled={finalizingSignature}
                        style={{
                          marginTop: 9,
                          padding: 0,
                          border: 'none',
                          background: 'transparent',
                          color: '#B9770E',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: finalizingSignature ? 'not-allowed' : 'pointer',
                          opacity: finalizingSignature ? 0.6 : 1,
                          textDecoration: 'underline',
                        }}
                      >
                        {finalizingSignature
                          ? 'Relance en cours…'
                          : 'Relancer la préparation en cas de problème'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* d) Refuser + e) Signer */}
              {!mySignature && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      'repeat(auto-fit, minmax(min(180px, 100%), 1fr))',
                    gap: 10,
                    width: '100%',
                    marginTop: 24,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setShowRefuseModal(true)}
                    disabled={project.status === 'ARCHIVED' && pilotPolicy?.archivedProjectMutation === false}
                    style={{
                      minHeight: 46,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                      padding: '10px 16px',
                      borderRadius: 7,
                      fontSize: 14,
                      fontWeight: 600,
                      backgroundColor: '#FFFFFF',
                      color: '#C0392B',
                      border: '2px solid #C0392B',
                      cursor: project.status === 'ARCHIVED' && pilotPolicy?.archivedProjectMutation === false ? 'not-allowed' : 'pointer',
                      opacity: project.status === 'ARCHIVED' && pilotPolicy?.archivedProjectMutation === false ? 0.55 : 1,
                      width: '100%',
                      minWidth: 0,
                    }}
                  >
                    ✕ Refuser et commenter
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setShowSignModal(true)
                    }
                    disabled={pilotPolicy?.documentSignature === false}
                    title={pilotPolicy?.documentSignature === false ? 'Fonction exclue du pilote' : undefined}
                    style={{
                      minHeight: 46,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                      padding: '10px 16px',
                      borderRadius: 7,
                      fontSize: 14,
                      fontWeight: 600,
                      backgroundColor: pilotPolicy?.documentSignature === false ? '#ADB5BD' : '#27AE60',
                      color: '#FFFFFF',
                      border: 'none',
                      cursor: pilotPolicy?.documentSignature === false ? 'not-allowed' : 'pointer',
                      width: '100%',
                      minWidth: 0,
                    }}
                  >
                    {pilotPolicy?.documentSignature === false
                      ? 'Signature exclue du pilote'
                      : '✓ Signer le document'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Checklist de complétion ── */}
        {isValidated && (
          <div
            style={{
              marginTop: 20,
              padding: 'clamp(14px, 4vw, 20px)',
              borderRadius: 10,
              backgroundColor: '#F8F9FA',
              border: '1px solid #E9ECEF',
            }}
          >
            <p
              style={{
                margin: '0 0 12px',
                fontSize: 12,
                fontWeight: 700,
                color: '#ADB5BD',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
              }}
            >
              Progression
            </p>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns:
                  'repeat(auto-fit, minmax(min(145px, 100%), 1fr))',
                gap: 10,
              }}
            >
              {[
                { label: 'Document reçu', done: true, color: '#27AE60' },
                {
                  label: 'Document consulté',
                  done: documentConsulted,
                  color: documentConsulted ? '#27AE60' : '#ADB5BD',
                },
                {
                  label: 'Document signé',
                  done: !!mySignature,
                  color: mySignature ? '#8E44AD' : '#ADB5BD',
                },
              ].map((step) => (
                <div
                  key={step.label}
                  style={{
                    minWidth: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 8,
                    backgroundColor: '#FFFFFF',
                    border: `1px solid ${
                      step.done ? `${step.color}55` : '#E9ECEF'
                    }`,
                  }}
                >
                  <div
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: '50%',
                      flexShrink: 0,
                      backgroundColor: step.done ? step.color : '#E9ECEF',
                      color: step.done ? '#FFFFFF' : '#ADB5BD',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 13,
                      fontWeight: 800,
                      transition: 'all 0.3s',
                    }}
                  >
                    {step.done ? '✓' : '○'}
                  </div>

                  <span
                    style={{
                      minWidth: 0,
                      fontSize: 12,
                      lineHeight: 1.35,
                      fontWeight: 600,
                      color: step.done ? step.color : '#ADB5BD',
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {step.label}
                  </span>
                </div>
              ))}
            </div>

            {!mySignature && (
              <p
                style={{
                  margin: '12px 0 0',
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: '#ADB5BD',
                  textAlign: 'center',
                }}
              >
                Veuillez lire le document et cliquer sur &quot;Signer le document&quot; pour compléter le processus.
              </p>
            )}

            {mySignature && (
              <p
                style={{
                  margin: '12px 0 0',
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: '#8E44AD',
                  textAlign: 'center',
                  fontWeight: 600,
                }}
              >
                ✓ Processus complété — Signé le{' '}
                {new Date(mySignature.signedAt).toLocaleDateString('fr-CA', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
            )}
          </div>
        )}

        {/* Approbation */}
        {isValidated && project.approvedBy && (
          <div
            style={{
              marginTop: 18,
              padding: '12px 14px',
              borderRadius: 8,
              backgroundColor: '#EAFAF1',
              border: '1px solid #A9DFBF',
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
            }}
          >
            <CheckCircle
              size={17}
              color="#27AE60"
              style={{
                marginTop: 1,
                flexShrink: 0,
              }}
            />

            <p
              style={{
                margin: 0,
                fontSize: 13,
                lineHeight: 1.5,
                color: '#27AE60',
              }}
            >
              Approuvé par{' '}
              <strong>
                {project.approvedBy.firstName}{' '}
                {project.approvedBy.lastName}
              </strong>

              {project.approvedAt &&
                ` le ${new Date(
                  project.approvedAt
                ).toLocaleDateString('fr-CA', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}`}
            </p>
          </div>
        )}

        {/* Révision */}
        {project.status === 'REVIEW' && (
          <div
            style={{
              marginTop: 18,
              padding: '12px 14px',
              borderRadius: 8,
              backgroundColor: '#FEF9E7',
              border: '1px solid #FAD7A0',
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
            }}
          >
            <Clock
              size={17}
              color="#F39C12"
              style={{
                marginTop: 1,
                flexShrink: 0,
              }}
            />

            <p
              style={{
                margin: 0,
                fontSize: 13,
                lineHeight: 1.5,
                color: '#F39C12',
              }}
            >
              Ce document est en cours de
              révision par votre conseiller.
            </p>
          </div>
        )}
      </section>

      <ExerciseReportsSection projectId={projectId} />

      {/* Deux colonnes */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns:
            'repeat(auto-fit, minmax(min(360px, 100%), 1fr))',
          gap: 20,
          alignItems: 'start',
        }}
      >
        {/* Signatures */}
        <section
          style={{
            minWidth: 0,
            backgroundColor: '#FFFFFF',
            borderRadius: 12,
            border: '1px solid #E9ECEF',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '16px clamp(16px, 4vw, 24px)',
              borderBottom: '1px solid #E9ECEF',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: 16,
                fontWeight: 700,
                color: '#2C3E50',
              }}
            >
              Signatures (
              {project.signatures?.length || 0})
            </h2>
          </div>

          <div
            style={{
              padding: 'clamp(16px, 4vw, 24px)',
            }}
          >
            {mySignature && (
              <div
                style={{
                  backgroundColor: '#F4ECF7',
                  border: '1px solid #D2B4DE',
                  borderRadius: 8,
                  padding: '12px 14px',
                  marginBottom: 16,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                }}
              >
                <CheckCircle
                  size={16}
                  color="#8E44AD"
                  style={{
                    flexShrink: 0,
                    marginTop: 1,
                  }}
                />

                <p
                  style={{
                    margin: 0,
                    fontSize: 13,
                    lineHeight: 1.5,
                    color: '#8E44AD',
                    fontWeight: 600,
                  }}
                >
                  Vous avez signé ce document
                </p>
              </div>
            )}

            {!project.signatures ||
            project.signatures.length === 0 ? (
              <p
                style={{
                  margin: 0,
                  fontSize: 14,
                  color: '#ADB5BD',
                  textAlign: 'center',
                  padding: '16px 0',
                }}
              >
                Aucune signature pour
                l&apos;instant.
              </p>
            ) : (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                {project.signatures.map(
                  (sig: any) => (
                    <article
                      key={sig.id}
                      style={{
                        minWidth: 0,
                        padding: '12px 14px',
                        borderRadius: 8,
                        backgroundColor: '#F8F9FA',
                        border:
                          '1px solid #E9ECEF',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems:
                            'flex-start',
                          gap: 8,
                          marginBottom: 4,
                        }}
                      >
                        <CheckCircle
                          size={14}
                          color="#8E44AD"
                          style={{
                            flexShrink: 0,
                            marginTop: 2,
                          }}
                        />

                        <p
                          style={{
                            margin: 0,
                            fontSize: 14,
                            lineHeight: 1.4,
                            fontWeight: 700,
                            color: '#2C3E50',
                            overflowWrap:
                              'anywhere',
                          }}
                        >
                          {sig.fullName}
                        </p>
                      </div>

                      <p
                        style={{
                          margin: 0,
                          fontSize: 12,
                          color: '#6C757D',
                          overflowWrap:
                            'anywhere',
                        }}
                      >
                        {sig.email}
                      </p>

                      <p
                        style={{
                          margin: '4px 0 0',
                          fontSize: 12,
                          color: '#ADB5BD',
                        }}
                      >
                        {new Date(
                          sig.signedAt
                        ).toLocaleDateString(
                          'fr-CA',
                          {
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          }
                        )}
                      </p>

                      {sig.comment && (
                        <p
                          style={{
                            margin: '8px 0 0',
                            fontSize: 13,
                            lineHeight: 1.5,
                            color: '#6C757D',
                            fontStyle: 'italic',
                            overflowWrap:
                              'anywhere',
                          }}
                        >
                          « {sig.comment} »
                        </p>
                      )}
                    </article>
                  )
                )}
              </div>
            )}
          </div>
        </section>

        {/* Historique des versions */}
        {versionHistory.length > 0 && (
          <section
            style={{
              minWidth: 0,
              backgroundColor: '#FFFFFF',
              borderRadius: 12,
              border: '1px solid #E9ECEF',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '16px clamp(16px, 4vw, 24px)', borderBottom: '1px solid #E9ECEF' }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#2C3E50' }}>
                📋 Historique du document ({versionHistory.length} version{versionHistory.length > 1 ? 's' : ''})
              </h2>
            </div>
            <div style={{ padding: 'clamp(16px, 4vw, 24px)', display: 'flex', flexDirection: 'column', gap: 12 }}>
              {versionHistory.map((v: any) => (
                <div key={v.versionNumber}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 8,
                    border: `1px solid ${v.signedAt ? '#D2B4DE' : '#E9ECEF'}`,
                    backgroundColor: v.signedAt ? '#F9F5FB' : '#F8F9FA',
                  }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{
                        fontSize: 11, fontWeight: 800, color: '#FFFFFF',
                        backgroundColor: v.signedAt ? '#8E44AD' : '#2980B9',
                        padding: '2px 8px', borderRadius: 10,
                      }}>
                        v{v.versionNumber}
                      </span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: v.signedAt ? '#8E44AD' : v.decision?.type === 'CLIENT_REFUSED' ? '#C0392B' : v.decision ? '#6C757D' : '#F39C12' }}>
                        {v.signedAt
                          ? '✍️ Signé'
                          : v.decision?.type === 'CLIENT_REFUSED'
                            ? '✕ Refusé'
                            : v.decision
                              ? '↺ Retiré pour mise à jour'
                              : '⏳ En attente'}
                      </span>
                    </div>
                    <span style={{ fontSize: 11, color: '#ADB5BD' }}>
                      {new Date(v.createdAt).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  </div>

                  {v.approvedBy && (
                    <p style={{ margin: '0 0 4px', fontSize: 12, color: '#27AE60' }}>
                      ✓ Approuvé par <strong>{v.approvedBy}</strong>
                      {v.approvedAt && ` · ${new Date(v.approvedAt).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' })}`}
                    </p>
                  )}

                  {!v.signedAt && v.decision && (
                    <div style={{ marginTop: 6, padding: '8px 10px', borderRadius: 6, backgroundColor: v.decision.type === 'CLIENT_REFUSED' ? '#FDEDEC' : '#F8F9FA', border: `1px solid ${v.decision.type === 'CLIENT_REFUSED' ? '#F1948A' : '#DEE2E6'}` }}>
                      <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: v.decision.type === 'CLIENT_REFUSED' ? '#C0392B' : '#6C757D' }}>
                        {v.decision.type === 'CLIENT_REFUSED' ? 'Refusé' : 'Retiré pour mise à jour'}
                        {v.decision.by ? ` par ${v.decision.by}` : ''}
                        {` · ${new Date(v.decision.at).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' })}`}
                      </p>
                      {v.decision.reason && (
                        <p style={{ margin: '2px 0 0', fontSize: 12, color: '#2C3E50' }}>Motif : {v.decision.reason}</p>
                      )}
                    </div>
                  )}

                  {v.signedBy && (
                    <div style={{ marginTop: 6, padding: '8px 10px', borderRadius: 6, backgroundColor: '#F4ECF7', border: '1px solid #D2B4DE' }}>
                      <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#8E44AD' }}>
                        ✍️ {v.signedBy}
                      </p>
                      <p style={{ margin: '2px 0 0', fontSize: 11, color: '#6C757D' }}>
                        {v.signedEmail}
                        {v.signedAt && ` · ${new Date(v.signedAt).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Commentaires */}
        <section
          style={{
            minWidth: 0,
            backgroundColor: '#FFFFFF',
            borderRadius: 12,
            border: '1px solid #E9ECEF',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '16px clamp(16px, 4vw, 24px)',
              borderBottom: '1px solid #E9ECEF',
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: 16,
                fontWeight: 700,
                color: '#2C3E50',
              }}
            >
              Commentaires ({comments.length})
            </h2>
          </div>

          <div
            style={{
              padding: 'clamp(16px, 4vw, 24px)',
            }}
          >
            {/* Nouveau commentaire */}
            <div
              style={{
                marginBottom: 20,
              }}
            >
              <textarea
                value={newComment}
                onChange={(e) =>
                  setNewComment(e.target.value)
                }
                placeholder="Ajouter un commentaire…"
                rows={3}
                disabled={project.status === 'ARCHIVED' && pilotPolicy?.archivedProjectMutation === false}
                style={{
                  width: '100%',
                  minHeight: 96,
                  padding: '12px 14px',
                  borderRadius: 7,
                  border: '1px solid #DEE2E6',
                  fontSize: 16,
                  lineHeight: 1.5,
                  color: '#2C3E50',
                  resize: 'vertical',
                  outline: 'none',
                }}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor =
                    '#C0392B';
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor =
                    '#DEE2E6';
                }}
              />

              <button
                type="button"
                onClick={handleAddComment}
                disabled={
                  addingComment ||
                  !newComment.trim() ||
                  (project.status === 'ARCHIVED' && pilotPolicy?.archivedProjectMutation === false)
                }
                style={{
                  minHeight: 44,
                  marginTop: 8,
                  padding: '9px 16px',
                  borderRadius: 7,
                  backgroundColor: '#C0392B',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor:
                    addingComment ||
                    !newComment.trim() ||
                    (project.status === 'ARCHIVED' && pilotPolicy?.archivedProjectMutation === false)
                      ? 'not-allowed'
                      : 'pointer',
                  opacity:
                    addingComment ||
                    !newComment.trim() ||
                    (project.status === 'ARCHIVED' && pilotPolicy?.archivedProjectMutation === false)
                      ? 0.5
                      : 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  width: 'min(100%, 180px)',
                }}
              >
                <MessageSquare size={14} />

                {addingComment
                  ? 'Envoi…'
                  : 'Envoyer'}
              </button>
            </div>

            {/* Liste */}
            {comments.length === 0 ? (
              <p
                style={{
                  margin: 0,
                  fontSize: 14,
                  color: '#ADB5BD',
                  textAlign: 'center',
                  padding: '16px 0',
                }}
              >
                Aucun commentaire.
              </p>
            ) : (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                {comments.map((c: any) => (
                  <article
                    key={c.id}
                    style={{
                      minWidth: 0,
                      padding: '12px 14px',
                      borderRadius: 8,
                      backgroundColor: '#F8F9FA',
                      border:
                        '1px solid #E9ECEF',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent:
                          'space-between',
                        alignItems:
                          'flex-start',
                        gap: 12,
                        marginBottom: 6,
                      }}
                    >
                      <p
                        style={{
                          margin: 0,
                          minWidth: 0,
                          fontSize: 13,
                          lineHeight: 1.4,
                          fontWeight: 600,
                          color: '#2C3E50',
                          overflowWrap:
                            'anywhere',
                        }}
                      >
                        {c.user?.firstName}{' '}
                        {c.user?.lastName}

                        {c.user?.role &&
                          c.user.role !==
                            'CLIENT_MANAGER' &&
                          c.user.role !==
                            'CLIENT_CORPORATE' && (
                            <span
                              style={{
                                fontSize: 11,
                                color:
                                  '#ADB5BD',
                                marginLeft: 6,
                                whiteSpace:
                                  'nowrap',
                              }}
                            >
                              · Conseiller
                            </span>
                          )}
                      </p>

                      <p
                        style={{
                          margin: 0,
                          fontSize: 11,
                          color: '#ADB5BD',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        {new Date(
                          c.createdAt
                        ).toLocaleDateString(
                          'fr-CA',
                          {
                            day: 'numeric',
                            month: 'short',
                          }
                        )}
                      </p>
                    </div>

                    <p
                      style={{
                        margin: 0,
                        fontSize: 14,
                        lineHeight: 1.6,
                        color: '#495057',
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {c.contenu}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

{showHelpModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            backgroundColor: 'rgba(0,0,0,0.45)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            padding: 16,
            overflowY: 'auto',
          }}
          onClick={() => setShowHelpModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 540,
              maxHeight: 'calc(100dvh - 32px)',
              overflowY: 'auto',
              backgroundColor: '#FFFFFF',
              borderRadius: 12,
              padding: 'clamp(20px, 6vw, 36px)',
              boxShadow: '0 16px 48px rgba(0,0,0,0.15)',
              margin: 'auto 0',
            }}
          >
            <h3 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 700, color: '#2C3E50', display: 'flex', alignItems: 'center', gap: 8 }}>
              <HelpCircle size={22} color="#2980B9" />
              Comment ça fonctionne ?
            </h3>
            <p style={{ margin: '0 0 24px', fontSize: 14, lineHeight: 1.6, color: '#6C757D' }}>
              Trois étapes simples pour traiter ce document — pas besoin de contacter qui que ce soit.
            </p>

            {/* Étape 1 */}
            <div style={{ display: 'flex', gap: 14, marginBottom: 20 }}>
              <div style={{ flexShrink: 0, width: 36, height: 36, borderRadius: '50%', backgroundColor: '#EBF5FB', color: '#2980B9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Eye size={18} />
              </div>
              <div>
                <p style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700, color: '#2C3E50' }}>1. Consultez le document</p>
                <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: '#6C757D' }}>
                  Cliquez sur « Visualiser (FR) » ou « Visualiser (EN) » plus haut pour lire le document au complet avant de vous engager.
                </p>
              </div>
            </div>

            {/* Étape 2 */}
            <div style={{ display: 'flex', gap: 14, marginBottom: 20 }}>
              <div style={{ flexShrink: 0, width: 36, height: 36, borderRadius: '50%', backgroundColor: '#EAFAF1', color: '#27AE60', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <PenLine size={18} />
              </div>
              <div>
                <p style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700, color: '#2C3E50' }}>2. Si tout est conforme</p>
                <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: '#6C757D' }}>
                  Cliquez sur « ✓ Signer le document ». C&apos;est terminé — le document devient officiel.
                </p>
              </div>
            </div>

            {/* Étape 3 */}
            <div style={{ display: 'flex', gap: 14, marginBottom: 24 }}>
              <div style={{ flexShrink: 0, width: 36, height: 36, borderRadius: '50%', backgroundColor: '#FDEDEC', color: '#C0392B', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <UploadCloud size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <p style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700, color: '#2C3E50' }}>3. Si des corrections sont nécessaires</p>
                <p style={{ margin: '0 0 10px', fontSize: 13, lineHeight: 1.6, color: '#6C757D' }}>
                  Deux façons de le signaler, au choix — les deux avertissent automatiquement votre conseiller :
                </p>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7, color: '#6C757D' }}>
                  <li>Écrivez vos observations dans la zone de texte, puis cliquez « ✕ Refuser et commenter ».</li>
                  <li>Ou téléchargez le PDF, annotez-le directement dans votre lecteur habituel (surlignage, commentaires), puis déposez-le dans l&apos;« Espace de fichiers » — sans avoir à refuser le document.</li>
                </ul>
              </div>
            </div>

            <div style={{ padding: '14px 16px', borderRadius: 8, backgroundColor: '#F8F9FA', border: '1px solid #E9ECEF', marginBottom: 20 }}>
              <p style={{ margin: 0, fontSize: 13, color: '#6C757D', lineHeight: 1.6 }}>
                Toujours bloqué ? Écrivez-nous à{' '}
                <a href="mailto:info@getcoro.io" style={{ color: '#2980B9', fontWeight: 600 }}>info@getcoro.io</a>.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowHelpModal(false)}
              style={{
                width: '100%',
                minHeight: 46,
                padding: '12px',
                borderRadius: 7,
                backgroundColor: '#2C3E50',
                color: '#FFFFFF',
                border: 'none',
                fontSize: 14,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Compris
            </button>
          </div>
        </div>
      )}

      {showRefuseModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            backgroundColor: 'rgba(0,0,0,0.45)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            padding: 16,
            overflowY: 'auto',
          }}
          onClick={() => !refusing && setShowRefuseModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 480,
              maxHeight: 'calc(100dvh - 32px)',
              overflowY: 'auto',
              backgroundColor: '#FFFFFF',
              borderRadius: 12,
              padding: 'clamp(20px, 6vw, 40px)',
              boxShadow: '0 16px 48px rgba(0,0,0,0.15)',
              margin: 'auto 0',
            }}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 700, color: '#C0392B' }}>
              ✕ Refuser le document
            </h3>
            <p style={{ margin: '0 0 24px', fontSize: 14, lineHeight: 1.6, color: '#6C757D' }}>
              Décrivez les modifications requises. Votre conseiller recevra une notification et pourra apporter les corrections nécessaires.
            </p>
            <div style={{ marginBottom: 24 }}>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#495057', marginBottom: 6 }}>
                Commentaire *
              </label>
              <textarea
                value={refuseComment}
                onChange={(e) => setRefuseComment(e.target.value)}
                placeholder="Ex: La section 3.2 ne correspond pas à notre configuration actuelle. Le responsable incendie indiqué a changé."
                rows={4}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 7,
                  border: '1px solid #DEE2E6',
                  fontSize: 16,
                  lineHeight: 1.5,
                  color: '#2C3E50',
                  resize: 'vertical',
                  outline: 'none',
                }}
                onFocus={(e) => e.currentTarget.style.borderColor = '#C0392B'}
                onBlur={(e) => e.currentTarget.style.borderColor = '#DEE2E6'}
              />
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns:
                  'repeat(auto-fit, minmax(min(150px, 100%), 1fr))',
                gap: 10,
              }}
            >
              <button
                type="button"
                onClick={() => setShowRefuseModal(false)}
                disabled={refusing}
                style={{
                  minHeight: 48,
                  padding: '12px',
                  borderRadius: 7,
                  border: '1px solid #DEE2E6',
                  backgroundColor: '#FFFFFF',
                  color: '#6C757D',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: refusing ? 'not-allowed' : 'pointer',
                }}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleRefuse}
                disabled={refusing || !refuseComment.trim()}
                style={{
                  minHeight: 48,
                  padding: '12px',
                  borderRadius: 7,
                  backgroundColor: refusing || !refuseComment.trim() ? '#ADB5BD' : '#C0392B',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: refusing || !refuseComment.trim() ? 'not-allowed' : 'pointer',
                }}
              >
                {refusing ? 'Envoi…' : '✕ Refuser'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal signature */}
      {showSignModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sign-modal-title"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            backgroundColor:
              'rgba(0,0,0,0.45)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'center',
            padding: 16,
            overflowY: 'auto',
          }}
          onClick={() =>
            !signing &&
            setShowSignModal(false)
          }
        >
          <div
            onClick={(e) =>
              e.stopPropagation()
            }
            style={{
              width: '100%',
              maxWidth: 480,
              maxHeight:
                'calc(100dvh - 32px)',
              overflowY: 'auto',
              backgroundColor: '#FFFFFF',
              borderRadius: 12,
              padding:
                'clamp(22px, 6vw, 40px)',
              boxShadow:
                '0 16px 48px rgba(0,0,0,0.15)',
            }}
          >
            <h3
              id="sign-modal-title"
              style={{
                margin: '0 0 8px',
                fontSize: 20,
                lineHeight: 1.3,
                fontWeight: 700,
                color: '#2C3E50',
              }}
            >
              ✍️ Signer le document
            </h3>

            <p
              style={{
                margin: '0 0 24px',
                fontSize: 14,
                lineHeight: 1.6,
                color: '#6C757D',
              }}
            >
              En signant, vous confirmez
              avoir pris connaissance de ce
              document de conformité.
            </p>

            {/* Nom */}
            <div
              style={{
                marginBottom: 16,
              }}
            >
              <label
                htmlFor="sign-name"
                style={{
                  display: 'block',
                  fontSize: 13,
                  fontWeight: 600,
                  color: '#495057',
                  marginBottom: 6,
                }}
              >
                Nom complet *
              </label>

              <input
                id="sign-name"
                type="text"
                autoComplete="name"
                value={signName}
                onChange={(e) =>
                  setSignName(e.target.value)
                }
                style={{
                  width: '100%',
                  minHeight: 48,
                  padding: '12px 14px',
                  borderRadius: 7,
                  border:
                    '1px solid #DEE2E6',
                  fontSize: 16,
                  color: '#2C3E50',
                  outline: 'none',
                }}
                onFocus={(e) => {
                  e.currentTarget.style.borderColor =
                    '#8E44AD';
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor =
                    '#DEE2E6';
                }}
              />
            </div>

            {/* Commentaire */}
            <div
              style={{
                marginBottom: 24,
              }}
            >
              <label
                htmlFor="sign-comment"
                style={{
                  display: 'block',
                  fontSize: 13,
                  fontWeight: 600,
                  color: '#495057',
                  marginBottom: 6,
                }}
              >
                Commentaire (optionnel)
              </label>

              <textarea
                id="sign-comment"
                value={signComment}
                onChange={(e) =>
                  setSignComment(
                    e.target.value
                  )
                }
                placeholder="Ex: Document conforme à nos installations."
                rows={3}
                style={{
                  width: '100%',
                  minHeight: 96,
                  padding: '12px 14px',
                  borderRadius: 7,
                  border:
                    '1px solid #DEE2E6',
                  fontSize: 16,
                  lineHeight: 1.5,
                  color: '#2C3E50',
                  resize: 'vertical',
                  outline: 'none',
                }}
              />
            </div>

            {/* Information signature */}
            <div
              style={{
                backgroundColor: '#F4ECF7',
                border: '1px solid #D2B4DE',
                borderRadius: 8,
                padding: '12px 14px',
                marginBottom: 24,
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 13,
                  lineHeight: 1.6,
                  color: '#8E44AD',
                  overflowWrap: 'anywhere',
                }}
              >
                🔒 Cette signature sera
                enregistrée avec votre nom,
                courriel ({user.email}) et la
                date/heure actuelle.
              </p>
            </div>

            {/* Actions modal */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns:
                  'repeat(auto-fit, minmax(min(150px, 100%), 1fr))',
                gap: 10,
              }}
            >
              <button
                type="button"
                onClick={() =>
                  setShowSignModal(false)
                }
                disabled={signing}
                style={{
                  minHeight: 48,
                  padding: '12px',
                  borderRadius: 7,
                  border:
                    '1px solid #DEE2E6',
                  backgroundColor:
                    '#FFFFFF',
                  color: '#6C757D',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: signing
                    ? 'not-allowed'
                    : 'pointer',
                }}
              >
                Annuler
              </button>

              <button
                type="button"
                onClick={handleSign}
                disabled={signing || !signName.trim()}
                style={{
                  minHeight: 48,
                  padding: '12px',
                  borderRadius: 7,
                  backgroundColor: signing || !signName.trim() ? '#ADB5BD' : '#8E44AD',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: signing || !signName.trim() ? 'not-allowed' : 'pointer',
                }}
              >
                {signing ? '⏳ Traitement…' : '✓ Signer'}
              </button>
            </div>
          </div>
        </div>
      )}
<style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>
      </div>
    </PortalLayout>
  );
}
