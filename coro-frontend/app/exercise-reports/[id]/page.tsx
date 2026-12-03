'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Download, Eye, FileArchive, RefreshCw } from 'lucide-react';
import AppLayout from '@/components/layout/AppLayout';
import api from '@/lib/api';
import styles from './report.module.css';
import VoiceNotesPanel from './VoiceNotesPanel';
import BilanIndicatorsPanel from './BilanIndicatorsPanel';
import { findingCategoryLabel } from '@/lib/finding-categories';

const ai = (item: any) => item?.source === 'AI_INFERRED' ? <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: '#3F51B5', background: '#EEF2FF', borderRadius: 4, padding: '1px 6px' }} title="Proposé par CORO AI à partir des notes, validé par le conseiller">IA</span> : null;
const labels: Record<string, string> = { DRAFT: 'Brouillon', IN_REVIEW: 'En revue', APPROVED: 'Approuvé', PUBLISHED: 'Publié' };

export default function ExerciseReportPage() {
  const { id } = useParams<{ id: string }>(); const router = useRouter();
  const [report, setReport] = useState<any>(null); const [busy, setBusy] = useState(false); const [approval, setApproval] = useState<any>(null);
  const [reason, setReason] = useState('Rapport révisé.'); const [error, setError] = useState('');
  const load = useCallback(async () => { try { setReport((await api.get(`/exercise-reports/${id}`)).data); setError(''); } catch { setError('Le rapport ne peut pas être chargé.'); } }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!report) return; api.get(`/exercise-reports/${id}/client-approval`).then(r => setApproval(r.data)).catch(() => setApproval(null)); }, [id, report?.status, report?.versions?.length]);
  async function signedPdf() { try { const response = await api.get(`/exercise-reports/${id}/signed-pdf`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.download = `rapport-exercice-${id}${approval?.status === 'SIGNED' ? '-signe' : ''}.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); } catch { setError('Le PDF n’a pas pu être téléchargé.'); } }
  async function transition(action: string) { setBusy(true); setError(''); try { const response = await api.post(`/exercise-reports/${id}/${action}`, { lockVersion: report.lockVersion, requestId: crypto.randomUUID(), reason }); setReport(response.data); } catch (caught: any) { setError(caught?.response?.data?.message ?? 'Transition refusée. Actualisez le rapport.'); } finally { setBusy(false); } }
  async function download(version: number) { const response = await api.get(`/exercise-reports/${id}/versions/${version}/download`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.download = `rapport-exercice-${id}-v${version}.pdf`; a.click(); URL.revokeObjectURL(url); }
  async function preview() { setBusy(true); setError(''); try { const response = await api.get(`/exercise-reports/${id}/preview`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.download = `apercu-rapport-exercice-${id}.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); } catch { setError('L’aperçu PDF n’a pas pu être produit. Réessayez dans un moment.'); } finally { setBusy(false); } }
  async function closure() { const response = await api.get(`/exercise-reports/${id}/closure-export`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.download = `cloture-exercice-${id}.tar.gz`; a.click(); URL.revokeObjectURL(url); }
  if (!report) return <AppLayout><main className={styles.page}><button className={styles.back} onClick={() => router.back()}><ArrowLeft size={18}/>Retour</button><p role="status">{error || 'Chargement…'}</p></main></AppLayout>;
  const actions = report.status === 'DRAFT' ? [['submit-review','Soumettre à un collègue pour révision']] : report.status === 'IN_REVIEW' ? [['reject','Renvoyer en correction'],['approve','Approuver et envoyer au client']] : report.status === 'APPROVED' ? [['publish','Publier et envoyer au client']] : report.status === 'PUBLISHED' ? [['revisions','Ouvrir une nouvelle révision']] : [];
  const stepHelp = report.status === 'DRAFT' ? 'Vous produisez le rapport. Une fois complet, soumettez-le : un collègue le révisera.' : report.status === 'IN_REVIEW' ? 'Un collègue (jamais le producteur) révise le rapport : il l’approuve, ce qui le publie et l’envoie au client pour approbation et signature, ou il le renvoie en correction.' : report.status === 'PUBLISHED' ? 'Le rapport officiel a été envoyé au client. Si le client demande une correction, ouvrez une nouvelle révision.' : '';
  return <AppLayout><main className={styles.page}>
    <button className={styles.back} onClick={() => router.back()}><ArrowLeft size={18}/>Activités</button>
    <header className={styles.header}><div><span className={styles.eyebrow}>PREUVE DE CONTINUITÉ</span><h1>{report.activityLabel}</h1><p>{report.buildingName} · {report.buildingAddress}</p></div><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button className={styles.secondary} disabled={busy} onClick={() => void preview()}><Eye size={16}/>{busy ? 'Préparation…' : 'Aperçu PDF'}</button><button className={styles.secondary} onClick={() => void load()}><RefreshCw size={16}/>Actualiser</button></div></header>
    <div className={styles.status}><strong>{labels[report.status] ?? report.status}</strong><span>LockVersion {report.lockVersion}</span><span>{report.type}</span></div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <section className={styles.card}><h2>Circuit d’approbation</h2>{stepHelp && <p className={styles.empty}>{stepHelp}</p>}{report.status === 'DRAFT' && report.rejectionReason && <p className={styles.error}>Renvoyé en correction : {report.rejectionReason}</p>}<label htmlFor="reason">Commentaire (obligatoire)</label><textarea id="reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={1000}/><div className={styles.actions}>{actions.map(([action,label]) => <button key={action} disabled={busy || reason.trim().length < 3} onClick={() => void transition(action)}>{label}</button>)}</div></section>
    <VoiceNotesPanel reportId={id} report={report} onReportChange={setReport}/>
    <BilanIndicatorsPanel report={report} onReportChange={setReport}/>
    {(report.summaryTitle || report.scenario || report.positiveIntro || report.globalRating || report.conclusion) && <section className={styles.card}><h2>Synthèse</h2>
      {report.summaryTitle && <p><strong>{report.summaryTitle}</strong></p>}
      {report.globalRating && <p><strong>Appréciation globale :</strong> {report.globalRating}</p>}
      {report.scenario && <><h3>Contexte et scénario</h3><p style={{ whiteSpace: 'pre-wrap' }}>{report.scenario}</p></>}
      {report.positiveIntro && <><h3>Points positifs</h3><p style={{ whiteSpace: 'pre-wrap' }}>{report.positiveIntro}</p></>}
      {report.conclusion && <><h3>Conclusion</h3><p style={{ whiteSpace: 'pre-wrap' }}>{report.conclusion}</p></>}
    </section>}
    <div className={styles.grid}>
      <section className={styles.card}><h2>Chronologie</h2>{report.timelineEntries?.length ? <ol>{report.timelineEntries.map((item:any)=><li key={item.id}><strong>{item.event}</strong>{ai(item)}<p>{item.description || 'Sans précision'}</p><small>{item.source} · {item.occurredAt ? new Date(item.occurredAt).toLocaleString('fr-CA') : 'heure non enregistrée'}</small></li>)}</ol> : <p className={styles.empty}>Aucun événement.</p>}</section>
      <section className={styles.card}><h2>Participants</h2>{report.participants?.length ? report.participants.map((item:any)=><article key={item.id} className={styles.item}><strong>{item.name}{ai(item)}</strong><span>{item.teamFunction || item.simulatedRole || 'Rôle non précisé'}</span></article>) : <p className={styles.empty}>Aucun participant.</p>}</section>
      <section className={styles.card}><h2>Constats</h2>{report.findings?.length ? report.findings.map((item:any)=><article key={item.id} className={styles.item}><strong>{item.type === 'GAP' ? 'Lacune' : item.type === 'POSITIVE' ? 'Point positif' : item.type} · {item.title}{ai(item)}</strong><p>{item.description}</p><span>{findingCategoryLabel(item.category)}{item.urgent ? ' · correctif urgent' : ''}{item.verifyBy ? ` · à faire vérifier par : ${item.verifyBy}` : ''}</span></article>) : <p className={styles.empty}>Aucun constat.</p>}</section>
      <section className={styles.card}><h2>Recommandations et actions</h2>{report.recommendations?.map((item:any)=><article key={item.id} className={styles.item}><strong>{item.priority || 'Priorité non définie'}{ai(item)}</strong><p>{item.text}</p></article>)}{report.actionItems?.map((item:any)=><article key={item.id} className={styles.item}><strong>{item.title}{ai(item)}</strong><p>{item.assignedTo || 'Non attribuée'} · {item.dueDate ? new Date(item.dueDate).toLocaleDateString('fr-CA') : 'Sans échéance'}</p></article>)}</section>
    </div>
    {approval && <section className={styles.card}><div className={styles.cardHead}><h2>Approbation du client</h2>{approval.published && <button className={styles.secondary} onClick={() => void signedPdf()}><Download size={16}/>{approval.status === 'SIGNED' ? 'PDF signé' : 'PDF officiel'}</button>}</div>
      {!approval.published ? <p className={styles.empty}>Le rapport sera envoyé au portail du client pour approbation et signature dès sa publication.</p> : <>
        <p><strong style={{ color: approval.status === 'SIGNED' ? '#1E8449' : approval.status === 'CHANGES_REQUESTED' ? '#C0392B' : '#9A6700' }}>{approval.status === 'SIGNED' ? '✓ Approuvé et signé par le client' : approval.status === 'CHANGES_REQUESTED' ? '✎ Correction demandée par le client' : 'En attente de l’approbation du client'}</strong> — version {approval.versionNumber}{approval.sentAt ? `, envoyée le ${new Date(approval.sentAt).toLocaleDateString('fr-CA')}` : ', envoi en cours'}{approval.reminders ? ` · ${approval.reminders} relance${approval.reminders > 1 ? 's' : ''}` : ''}</p>
        {approval.decisions.map((d: any, i: number) => <article key={i} className={styles.item}><strong>{d.decision === 'SIGNED' ? 'Signé' : 'Correction demandée'} — {d.fullName}</strong><p>{d.email} · {new Date(d.decidedAt).toLocaleString('fr-CA')}</p>{d.comment && <p>« {d.comment} »</p>}</article>)}
        {approval.status === 'CHANGES_REQUESTED' && report.status === 'PUBLISHED' && <p className={styles.empty}>Pour corriger, utilisez « Ouvrir une nouvelle révision » ci-dessus : la nouvelle version sera renvoyée au client après publication.</p>}
      </>}
    </section>}
    <section className={styles.card}><div className={styles.cardHead}><h2>Versions officielles</h2>{report.status === 'PUBLISHED' && <button className={styles.secondary} onClick={() => void closure()}><FileArchive size={16}/>Exporter la clôture</button>}</div>{report.versions?.length ? report.versions.map((version:any)=><article className={styles.version} key={version.id}><div><strong>Version {version.versionNumber}</strong><p>Empreinte {version.documentSha256}</p></div><button className={styles.secondary} onClick={() => void download(version.versionNumber)}><Download size={16}/>PDF officiel</button></article>) : <p className={styles.empty}>Aucune version publiée.</p>}</section>
  </main></AppLayout>;
}
