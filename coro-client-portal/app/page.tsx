'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getUser, isAuthenticated } from './store/auth';
import { portalHomePath } from './components/portal-navigation';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    if (isAuthenticated()) {
      router.replace(portalHomePath(getUser()));
    } else {
      router.replace('/login');
    }
  }, [router]);

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#F8F9FA',
        padding: 24,
      }}
    >
      <p
        style={{
          color: '#ADB5BD',
          fontSize: 14,
          margin: 0,
        }}
      >
        Chargement...
      </p>
    </div>
  );
}