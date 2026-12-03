import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Inter } from 'next/font/google';
import './globals.css';
import 'leaflet/dist/leaflet.css';
import '../design-system/tokens.css';
import '../design-system/primitives.css';
import '../design-system/portal-theme.css';
import { ThemeProvider } from '../design-system/theme/ThemeProvider';
import { ThemeInitScript } from '../design-system/theme/ThemeInitScript';

// Même police que l'application conseiller (coro-frontend/app/layout.tsx).
const inter = Inter({
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'CORO Client — Portail client',

  description:
    'Portail client CORO pour consulter vos documents de conformité opérationnelle et suivre vos activités.',

  manifest: '/manifest.webmanifest',

  icons: {
    icon: [
      {
        url: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        url: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],

    apple: [
      {
        url: '/icons/apple-touch-icon.png',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  },

  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'CORO Client',
  },

  robots: {
    index: false,
    follow: false,
    nocache: true,

    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#2C3E50',
};

import ServiceWorkerRegister from './components/ServiceWorkerRegister';
import ApiSessionBridge from './components/ApiSessionBridge';

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    // data-ui / data-theme : Classique par défaut ; le script anti-flash n'applique Glass que sur les routes re-teintées ET si la bêta
    // de préproduction est activée par le jeton de build (voir design-system/routes/route-registry.ts).
    <html lang="fr" data-ui="legacy" data-theme="light" suppressHydrationWarning>
      <head>
        <ThemeInitScript nonce={nonce} />
      </head>
      <body className={inter.className}>
        <ThemeProvider>
          <ApiSessionBridge />
          <ServiceWorkerRegister />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
