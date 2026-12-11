import { V2Shell } from '@/components/site/V2Shell';
import type { Locale } from '@/lib/site/locale';
import { ReferralCapture } from './client/ReferralCapture';
import { getHomeContent } from './content';
import { Audiences, DemoSection, Founder, Hero, Journey, Problem, Production, Security } from './components/Sections';

/**
 * Page d'accueil (refonte du 11 déc. 2026, maquette validée par Mathieu). Rendu serveur ; seuls îlots client :
 * `ReferralCapture` (témoin de parrainage) et `DemoForm` / `HeroVideo`. Ordre : héros, deux façons d'utiliser CORO,
 * le problème, le parcours, déjà en production, sécurité, conçue par le terrain, démonstration ; puis le pied de page.
 */
export function Home({ locale }: { locale: Locale }) {
  const c = getHomeContent(locale);
  return (
    <V2Shell locale={locale} pathname="/" headerTone="dark">
      <ReferralCapture />
      <Hero c={c} locale={locale} />
      <Audiences c={c} locale={locale} />
      <Problem c={c} locale={locale} />
      <Journey c={c} locale={locale} />
      <Production c={c} locale={locale} />
      <Security c={c} locale={locale} />
      <Founder c={c} />
      <DemoSection c={c} locale={locale} />
    </V2Shell>
  );
}
