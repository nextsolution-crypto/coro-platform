import type { Metadata } from 'next';
import { Home } from './home/Home';

const SITE_URL = 'https://getcoro.io';


/* ═══════════════════════════════════════════
   SEO / METADATA
═══════════════════════════════════════════ */

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}): Promise<Metadata> {
  const { lang: langParam } = await searchParams;

  const isEnglish = langParam === 'en';

  const frUrl = SITE_URL;
  const enUrl = `${SITE_URL}?lang=en`;

  const currentUrl = isEnglish
    ? enUrl
    : frUrl;


  if (isEnglish) {
    const title =
      'CORO | Integrated Emergency Management & Organizational Resilience Platform';

    const description =
      'CORO is an integrated emergency management and organizational resilience platform — from plan production to response and continuous improvement.';

    return {
      metadataBase: new URL(SITE_URL),

      title,

      description,

      alternates: {
        canonical: currentUrl,

        languages: {
          'fr-CA': frUrl,
          'en-CA': enUrl,
          'x-default': frUrl,
        },
      },

      openGraph: {
        type: 'website',

        locale: 'en_CA',

        alternateLocale: [
          'fr_CA',
        ],

        url: currentUrl,

        siteName: 'CORO',

        title,

        description:
          'CORO is an integrated emergency management and organizational resilience platform — from plan production to response and continuous improvement.',

        images: [
          {
            url: '/og-coro.jpg',
            width: 1728,
            height: 910,
            alt: 'CORO — Operational resilience platform connecting planning, response and public communication',
          },
        ],
      },

      twitter: {
        card: 'summary_large_image',

        title,

        description:
          'CORO is an integrated emergency management and organizational resilience platform — from plan production to response and continuous improvement.',

        images: [
          '/og-coro.jpg',
        ],
      },

      robots: {
        index: true,
        follow: true,

        googleBot: {
          index: true,
          follow: true,
          'max-image-preview': 'large',
          'max-snippet': -1,
          'max-video-preview': -1,
        },
      },
    };
  }


  const title =
    'CORO | Plateforme intégrée de mesures d’urgence et de résilience organisationnelle';

  const description =
    'CORO est une plateforme intégrée de gestion des mesures d’urgence et de résilience organisationnelle — de la production des plans jusqu’à l’intervention et à l’amélioration continue.';


  return {
    metadataBase: new URL(SITE_URL),

    title,

    description,

    alternates: {
      canonical: currentUrl,

      languages: {
        'fr-CA': frUrl,
        'en-CA': enUrl,
        'x-default': frUrl,
      },
    },

    openGraph: {
      type: 'website',

      locale: 'fr_CA',

      alternateLocale: [
        'en_CA',
      ],

      url: currentUrl,

      siteName: 'CORO',

      title,

      description:
        'CORO est une plateforme intégrée de gestion des mesures d’urgence et de résilience organisationnelle — de la production des plans jusqu’à l’intervention et à l’amélioration continue.',

      images: [
        {
          url: '/og-coro.jpg',
          width: 1728,
          height: 910,
          alt: 'CORO — Plateforme de résilience opérationnelle reliant planification, intervention et communication à la population',
        },
      ],
    },

    twitter: {
      card: 'summary_large_image',

      title,

      description:
        'CORO est une plateforme intégrée de gestion des mesures d’urgence et de résilience organisationnelle — de la production des plans jusqu’à l’intervention et à l’amélioration continue.',

      images: [
        '/og-coro.jpg',
      ],
    },

    robots: {
      index: true,
      follow: true,

      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    },
  };
}


/* ═══════════════════════════════════════════
   PAGE
═══════════════════════════════════════════ */

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const { lang: langParam } = await searchParams;

  const isEnglish =
    langParam === 'en';

  const currentUrl =
    isEnglish
      ? `${SITE_URL}?lang=en`
      : SITE_URL;


  /* ═══════════════════════════════════════
     JSON-LD WEBSITE
  ═══════════════════════════════════════ */

  const websiteJsonLd = {
    '@context':
      'https://schema.org',

    '@type':
      'WebSite',

    name:
      'CORO',

    alternateName:
      'CORO — Conformité Opérationnelle et Résilience Organisationnelle',

    url:
      currentUrl,

    inLanguage:
      isEnglish
        ? 'en-CA'
        : 'fr-CA',
  };


  /* ═══════════════════════════════════════
     JSON-LD ORGANIZATION
  ═══════════════════════════════════════ */

  const organizationJsonLd = {
    '@context':
      'https://schema.org',

    '@type':
      'Organization',

    name:
      'CORO',

    alternateName:
      'CORO — Conformité Opérationnelle et Résilience Organisationnelle',

    url:
      SITE_URL,

    logo: {
      '@type':
        'ImageObject',

      url:
        `${SITE_URL}/coro-logo.png`,

      contentUrl:
        `${SITE_URL}/coro-logo.png`,
    },

    description:
      isEnglish
        ? 'CORO is an integrated emergency management and organizational resilience platform — from plan production to response and continuous improvement.'
        : 'CORO est une plateforme intégrée de gestion des mesures d’urgence et de résilience organisationnelle — de la production des plans jusqu’à l’intervention et à l’amélioration continue.',
  };


  return (
    <>
      <script
        type="application/ld+json"

        dangerouslySetInnerHTML={{
          __html:
            JSON.stringify(
              websiteJsonLd
            ).replace(
              /</g,
              '\\u003c'
            ),
        }}
      />

      <script
        type="application/ld+json"

        dangerouslySetInnerHTML={{
          __html:
            JSON.stringify(
              organizationJsonLd
            ).replace(
              /</g,
              '\\u003c'
            ),
        }}
      />

      <Home locale={isEnglish ? 'en' : 'fr'} />
    </>
  );
}
