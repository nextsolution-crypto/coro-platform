'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * L'indice de santé du portefeuille est fondu dans le Centre de contrôle
 * (section « Mes clients utilisent-ils CORO ? » et tableau des organisations).
 * Les anciens liens y mènent directement.
 */
export default function HealthRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/admin/control-center#clients');
  }, [router]);
  return (
    <p style={{ padding: 24, color: '#6C757D', fontSize: 14 }}>
      L’indice de santé fait maintenant partie du Centre de contrôle. Redirection…
    </p>
  );
}
