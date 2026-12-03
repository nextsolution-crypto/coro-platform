'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiDownload, apiGet } from '../../store/auth';
import styles from './preparedness.module.css';

type Review = { id: string; year: number; version: number; publishedAt: string; status: 'PENDING' | 'SIGNED' | 'CHANGES_REQUESTED'; canSeeGlobal: boolean };

/** Bilans annuels publiés : le bilan du bâtiment (tous) et le bilan global (corporatif). */
export default function AnnualReviewsList({ buildingId }: { buildingId?: string }) {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiGet('/client-portal/annual-reviews').then((r) => setReviews(Array.isArray(r) ? r : [])).catch(() => setError('Les bilans n’ont pas pu être chargés.'));
  }, []);
  async function download(path: string) {
    try {
      const { blob, filename } = await apiDownload(path);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { setError('Le PDF n’a pas pu être téléchargé.'); }
  }
  if (error) return <p role="alert" className={styles.empty}>{error}</p>;
  if (!reviews) return <p role="status" className={styles.empty}>Chargement…</p>;
  if (!reviews.length) return <div className={styles.empty}>Aucun bilan annuel publié pour l’instant. Votre conseiller le publie en fin d’année.</div>;
  return <div style={{ display: 'grid', gap: 10 }}>{reviews.map((r) => <article key={r.id} className={styles.row} style={{ gridTemplateColumns: 'minmax(0,1fr) auto', alignItems: 'center' }}>
    <div><h3 className={styles.name}>Bilan {r.year}</h3><p className={styles.address}>Version {r.version} · publiée le {new Date(r.publishedAt).toLocaleDateString('fr-CA')}{r.status === 'SIGNED' ? ' · approuvé et signé' : r.status === 'CHANGES_REQUESTED' ? ' · correction demandée' : ''}</p></div>
    <div className={styles.buttons}>
      {buildingId && <a href="#" onClick={(e) => { e.preventDefault(); void download(`/client-portal/annual-reviews/${r.id}/buildings/${buildingId}/pdf`); }}>Bilan du bâtiment (PDF)</a>}
      {r.canSeeGlobal && <Link href={`/bilan?annee=${r.year}`}>Bilan global</Link>}
    </div>
  </article>)}</div>;
}
