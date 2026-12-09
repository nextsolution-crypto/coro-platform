'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { markSession } from '@/lib/session';
import { useAuthStore } from '@/stores/auth.store';

/** Retour de la connexion unique : l'API a posé les cookies, on charge le profil. */
export default function SsoCompletePage() {
  const router = useRouter();
  const { setAuth } = useAuthStore();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    markSession();
    api
      .get('/users/me')
      .then((response) => {
        setAuth(response.data);
        router.replace('/dashboard');
      })
      .catch(() => setFailed(true));
  }, [router, setAuth]);

  return (
    <main className="min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: '#F8F9FA' }}>
      <p className="text-sm" style={{ color: failed ? '#C0392B' : '#6C757D' }}>
        {failed ? (
          <>
            La session n’a pas pu être ouverte.{' '}
            <a href="/login" style={{ color: '#2980B9' }}>
              Revenir à la connexion
            </a>
          </>
        ) : (
          'Connexion en cours…'
        )}
      </p>
    </main>
  );
}
