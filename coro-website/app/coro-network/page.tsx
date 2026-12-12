import type { Metadata } from 'next';
import { CTASection } from '@/components/conversion/CTASection';
import { Accordion } from '@/components/page/Accordion';
import { EditorialBlock } from '@/components/page/EditorialBlock';
import { EditorialHero } from '@/components/page/EditorialHero';
import { MediaFrame } from '@/components/page/MediaFrame';
import { PageSection } from '@/components/page/PageSection';
import { SplitContent } from '@/components/page/SplitContent';
import { V2Shell } from '@/components/site/V2Shell';
import { Button } from '@/components/ui/Button';
import { faqJsonLd } from '@/lib/site/json-ld';
import { localeFromSearchParams, localizedHref, type Locale } from '@/lib/site/locale';
import { buildPageMetadata } from '@/lib/site/seo';
import styles from './page.module.css';

type P = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

/**
 * CORO Network (page publiée le 5 déc. 2026). Les captures sont de vraies captures
 * du portail client en production, prises sur le compte de démonstration
 * (données fictives, interface en français).
 */
const LOGIN = 'https://client.getcoro.io/login';
const SHOTS = '/images/solutions/portail-client';

type Shot = { label: string; title: string; text: string; alt: string; cartouche: readonly [string, string, string]; legend: readonly string[] };

const copy = {
  fr: {
    metaTitle: 'CORO Network : la supervision de tout votre parc immobilier sur une carte',
    description: 'CORO Network réunit les bâtiments d’une organisation dans le portail client : carte du parc, points à surveiller, état des plans, tendances sur 12 mois et délégations par portefeuille ou région.',
    eyebrow: 'CORO Network',
    lines: ['Tout votre parc,', 'sur une seule carte.'],
    lead: 'CORO Network réunit les bâtiments de votre organisation : ce qui demande une action, l’état des plans et l’évolution des risques, pour un bâtiment ou pour tout le parc.',
    demo: 'Demander une démonstration', access: 'Accéder à CORO Client',
    questionsLabel: 'À quoi il sert', questionsTitle: 'Quatre questions, une réponse à l’écran',
    questions: [
      { title: 'Où faut-il agir maintenant ?', text: 'La liste « À surveiller » met en tête les bâtiments qui ont un incident en cours, des actions en retard ou des documents sans preuve.' },
      { title: 'Mes plans sont-ils à jour ?', text: 'Colorez la carte par documents : à jour, en cours, à vérifier, partiel ou aucun document. Un clic ouvre la fiche du bâtiment et ses plans.' },
      { title: 'Comment le parc évolue‑t‑il ?', text: 'L’analyse sur 12 mois suit les incidents, les exercices et les actions correctives, filtrée par portefeuille, région, bâtiment ou période, avec export CSV.' },
      { title: 'Qui suit quels bâtiments ?', text: 'Le responsable corporatif crée ses portefeuilles et ses régions, y rattache les bâtiments et délègue un périmètre à un directeur régional.' },
    ],
    panLabel: 'Capture d’écran, défilable horizontalement', onScreen: 'Sur cet écran',
    map: {
      label: 'Supervision', title: 'La carte du parc',
      text: 'Une carte sombre où chaque bâtiment est un point lumineux, avec les indicateurs du parc à gauche. Un clic sur un point ouvre la fiche du bâtiment.',
      alt: 'CORO Network dans le portail (interface en français, données de démonstration) : carte sombre du parc avec un point par bâtiment, indicateurs à gauche et fiche d’un bâtiment ouverte avec ses plans validés.',
      cartouche: ['CORO Client · Network', 'Carte du parc et fiche du bâtiment', 'Capture d’écran'],
      legend: ['Bâtiments, incidents, occupants présents (avec Sentinelle) et actions ouvertes', 'Un point par bâtiment, qui pulse plus vite quand il faut agir', 'Fiche du bâtiment : plans, statuts et accès directs au bâtiment et au registre', 'Recherche par nom, ville ou adresse, et vue en liste'],
    } satisfies Shot,
    documents: {
      label: 'Conformité', title: 'L’état des plans, d’un coup d’œil',
      text: 'La même carte, colorée selon les plans de chaque bâtiment. Ce qu’il faut vérifier ressort immédiatement.',
      alt: 'Carte CORO Network colorée par documents (interface en français, données de démonstration) : points verts pour les plans à jour, gris pour les bâtiments sans document, avec la légende sous la carte.',
      cartouche: ['CORO Client · Network', 'Colorer par documents', 'Capture d’écran'],
      legend: ['À jour, en cours, mise à jour à vérifier, partiel, aucun document', 'Bascule en un clic entre attention et documents', 'Les plans viennent directement de la plateforme de la firme-conseil'],
    } satisfies Shot,
    analysis: {
      label: 'Analyse', title: 'Les tendances sur 12 mois',
      text: 'Une vue d’ensemble pour les revues de direction : ce qui s’est passé dans le parc, mois par mois, et ce qui reste ouvert.',
      alt: 'Analyse des risques du portefeuille dans CORO Network (interface en français, données de démonstration) : filtres par portefeuille, région, bâtiment et période, indicateurs et tendances mensuelles des incidents, exercices et actions créées.',
      cartouche: ['CORO Client · Network', 'Risques du portefeuille', 'Capture d’écran'],
      legend: ['Filtres : portefeuille, région, bâtiment et période', 'Bâtiments, incidents, exercices publiés, actions ouvertes et en retard', 'Tendances mensuelles des incidents, des exercices et des actions', 'Export CSV pour les rapports'],
    } satisfies Shot,
    organizeLabel: 'Organiser et déléguer', organizeTitle: 'Le parc organisé par le client lui-même',
    organize: [
      'Créer des portefeuilles (bureaux, industriel, résidentiel) et des régions.',
      'Rattacher chaque bâtiment à son portefeuille et à sa région.',
      'Déléguer un périmètre à un directeur régional, avec une expiration facultative et une justification.',
      'Chaque délégation est tracée ; rien ne sort de la fiche client de l’organisation.',
    ],
    accessTitle: 'Ouvert d’office aux comptes de gestion',
    access2: 'Le responsable corporatif voit tout le parc de son organisation. Le gestionnaire voit son portefeuille, plus ce que le corporatif lui délègue. Les comptes de l’équipe de sécurité restent sur les opérations de leurs bâtiments.',
    platform: 'Les données viennent de', platformTitle: 'Rien à ressaisir',
    platformLead: 'Network lit ce qui existe déjà dans CORO. Chaque module alimente la carte.', explore: 'Explorer',
    sources: [
      { name: 'CORO Incident', text: 'Incidents en cours et historique.', href: '/coro-incident' },
      { name: 'CORO Sentinelle', text: 'Occupants présents et évacuations.', href: '/sentinelle' },
      { name: 'Résilience opérationnelle', text: 'REX, actions correctives et Indice CORO.', href: '/resilience-operationnelle' },
      { name: 'Portail client', text: 'Plans approuvés, signatures et activités.', href: '/portail-client' },
    ],
    faqLabel: 'FAQ', faqTitle: 'Questions fréquentes',
    faq: [
      { q: 'Qui a accès à CORO Network ?', a: 'Les comptes de gestion du portail client : le responsable corporatif sur tout le parc de son organisation, le gestionnaire sur son portefeuille et sur ce qui lui est délégué.' },
      { q: 'Faut-il saisir les données une deuxième fois ?', a: 'Non. Network consolide ce qui existe déjà dans CORO : incidents, registre d’occupation, plans et actions correctives.' },
      { q: 'Un gestionnaire voit-il les bâtiments d’un autre gestionnaire ?', a: 'Non, sauf si le responsable corporatif lui délègue ce périmètre. Aucune donnée ne sort de la fiche client de l’organisation.' },
      { q: 'Peut-on sortir les chiffres pour un rapport ?', a: 'Oui. L’analyse sur 12 mois s’exporte en CSV, avec les filtres appliqués.' },
    ],
    statement: 'Un parc. Une carte. Les bonnes priorités.',
  },
  en: {
    metaTitle: 'CORO Network: supervise your entire real estate portfolio on one map',
    description: 'CORO Network brings an organization’s buildings together in the client portal: portfolio map, items to watch, plan status, 12-month trends and delegations by portfolio or region.',
    eyebrow: 'CORO Network',
    lines: ['Your whole portfolio,', 'on a single map.'],
    lead: 'CORO Network brings your organization’s buildings together: what needs action, the state of your plans and how risks evolve, for one building or the whole portfolio.',
    demo: 'Request a demonstration', access: 'Access CORO Client',
    questionsLabel: 'What it is for', questionsTitle: 'Four questions, answered on screen',
    questions: [
      { title: 'Where do we need to act now?', text: 'The “To watch” list puts first the buildings with an active incident, overdue actions or documents without evidence.' },
      { title: 'Are our plans up to date?', text: 'Colour the map by documents: up to date, in progress, to check, partial or no document. One click opens the building record and its plans.' },
      { title: 'How is the portfolio evolving?', text: 'The 12-month analysis tracks incidents, exercises and corrective actions, filtered by portfolio, region, building or period, with CSV export.' },
      { title: 'Who follows which buildings?', text: 'The corporate lead creates their portfolios and regions, attaches buildings to them and delegates a scope to a regional director.' },
    ],
    panLabel: 'Screenshot, horizontally scrollable', onScreen: 'On this screen',
    map: {
      label: 'Supervision', title: 'The portfolio map',
      text: 'A dark map where each building is a glowing point, with portfolio indicators on the left. Clicking a point opens the building record.',
      alt: 'CORO Network in the portal (French interface shown, demonstration data): dark portfolio map with one point per building, indicators on the left and a building record open with its approved plans.',
      cartouche: ['CORO Client · Network', 'Portfolio map and building record', 'Screenshot'],
      legend: ['Buildings, incidents, people present (with Sentinelle) and open actions', 'One point per building, pulsing faster when action is needed', 'Building record: plans, statuses and direct links to the building and registry', 'Search by name, city or address, and list view'],
    } satisfies Shot,
    documents: {
      label: 'Compliance', title: 'Plan status at a glance',
      text: 'The same map, coloured by each building’s plans. What needs checking stands out immediately.',
      alt: 'CORO Network map coloured by documents (French interface shown, demonstration data): green points for up-to-date plans, grey for buildings without documents, with the legend below the map.',
      cartouche: ['CORO Client · Network', 'Colour by documents', 'Screenshot'],
      legend: ['Up to date, in progress, update to check, partial, no document', 'Switch between attention and documents in one click', 'Plans come straight from the consulting firm’s platform'],
    } satisfies Shot,
    analysis: {
      label: 'Analysis', title: '12-month trends',
      text: 'An overview for management reviews: what happened across the portfolio, month by month, and what remains open.',
      alt: 'Portfolio risk analysis in CORO Network (French interface shown, demonstration data): filters by portfolio, region, building and period, indicators and monthly trends for incidents, exercises and created actions.',
      cartouche: ['CORO Client · Network', 'Portfolio risks', 'Screenshot'],
      legend: ['Filters: portfolio, region, building and period', 'Buildings, incidents, published exercises, open and overdue actions', 'Monthly trends for incidents, exercises and actions', 'CSV export for reports'],
    } satisfies Shot,
    organizeLabel: 'Organize and delegate', organizeTitle: 'A portfolio the client organizes itself',
    organize: [
      'Create portfolios (office, industrial, residential) and regions.',
      'Attach each building to its portfolio and region.',
      'Delegate a scope to a regional director, with an optional expiry and a justification.',
      'Every delegation is logged; nothing leaves the organization’s client record.',
    ],
    accessTitle: 'Open by default to management accounts',
    access2: 'The corporate lead sees the organization’s whole portfolio. The property manager sees their portfolio, plus what the corporate lead delegates. Security team accounts stay on their buildings’ operations.',
    platform: 'The data comes from', platformTitle: 'Nothing to re-enter',
    platformLead: 'Network reads what already exists in CORO. Each module feeds the map.', explore: 'Explore',
    sources: [
      { name: 'CORO Incident', text: 'Active incidents and history.', href: '/coro-incident' },
      { name: 'CORO Sentinelle', text: 'People present and evacuations.', href: '/sentinelle' },
      { name: 'Operational resilience', text: 'After-action reviews, corrective actions and CORO Index.', href: '/resilience-operationnelle' },
      { name: 'Client portal', text: 'Approved plans, signatures and activities.', href: '/portail-client' },
    ],
    faqLabel: 'FAQ', faqTitle: 'Frequently asked questions',
    faq: [
      { q: 'Who has access to CORO Network?', a: 'Management accounts in the client portal: the corporate lead across the organization’s whole portfolio, the property manager across their portfolio and what is delegated to them.' },
      { q: 'Do we have to enter data twice?', a: 'No. Network consolidates what already exists in CORO: incidents, occupancy registry, plans and corrective actions.' },
      { q: 'Can a property manager see another manager’s buildings?', a: 'No, unless the corporate lead delegates that scope. No data leaves the organization’s client record.' },
      { q: 'Can we extract the figures for a report?', a: 'Yes. The 12-month analysis exports to CSV, with the applied filters.' },
    ],
    statement: 'One portfolio. One map. The right priorities.',
  },
} as const satisfies Record<Locale, unknown>;

export async function generateMetadata({ searchParams }: P): Promise<Metadata> {
  const l = localeFromSearchParams((await searchParams) ?? {});
  return buildPageMetadata({ path: '/coro-network', locale: l, title: copy[l].metaTitle, description: copy[l].description });
}

function JsonLd({ value }: { value: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(value).replace(/</g, '\\u003c') }} />;
}

function ScreenSection({ id, shot, src, ratio, tone, onScreen, panLabel, reverse = false }: { id: string; shot: Shot; src: string; ratio: number; tone: 'white' | 'soft'; onScreen: string; panLabel: string; reverse?: boolean }) {
  const text = (
    <div className={styles.stack}>
      <EditorialBlock id={id} label={shot.label} heading={shot.title}><p>{shot.text}</p></EditorialBlock>
      <div className={styles.legendBlock}>
        <p className={styles.legendLabel}>{onScreen}</p>
        <ul className={styles.legend}>{shot.legend.map((item) => <li key={item}>{item}</li>)}</ul>
      </div>
    </div>
  );
  const media = (
    <div className={styles.pan} role="region" tabIndex={0} aria-label={panLabel}>
      <MediaFrame kind="technical" src={src} alt={shot.alt} ratio={ratio} sizes="(min-width: 68rem) 760px, 560px" cartouche={shot.cartouche} />
    </div>
  );
  return (
    <PageSection tone={tone} labelledBy={id}>
      {reverse
        ? <SplitContent order="media-text" ratio="4-8" align="start" media={media} text={text} />
        : <SplitContent ratio="4-8" align="start" text={text} media={media} />}
    </PageSection>
  );
}

export default async function Page({ searchParams }: P) {
  const l = localeFromSearchParams((await searchParams) ?? {});
  const t = copy[l];
  const demo = localizedHref('/#demo', l);
  return (
    <V2Shell locale={l} pathname="/coro-network">
      <JsonLd value={faqJsonLd(t.faq.map((item) => ({ question: item.q, answer: item.a })))} />

      <EditorialHero id="network-title" label={t.eyebrow} title={t.lines} lead={t.lead} photo={{ src: '/website-v2/portfolio/portfolio-aerial.webp', side: 'end', position: '70% 50%', mobilePosition: '70% 50%', coverage: 42, mobileRatio: '4 / 5' }}
        actions={<><Button href={demo} surface="dark">{t.demo}</Button><Button href={LOGIN} variant="ghost" surface="dark" external>{t.access}</Button></>} />

      <PageSection tone="white" labelledBy="network-questions-title">
        <div className={styles.stack}>
          <EditorialBlock id="network-questions-title" label={t.questionsLabel} heading={t.questionsTitle} />
          <ol className={`${styles.objects} ${styles.questions}`} aria-label={t.questionsTitle}>{t.questions.map((c) => <li key={c.title}><h3>{c.title}</h3><p>{c.text}</p></li>)}</ol>
        </div>
      </PageSection>

      <ScreenSection id="network-map-title" shot={t.map} src={`${SHOTS}/coro-portail-network-carte.webp`} ratio={1456 / 783} tone="soft" onScreen={t.onScreen} panLabel={t.panLabel} />
      <ScreenSection id="network-documents-title" shot={t.documents} src={`${SHOTS}/coro-network-carte-documents.webp`} ratio={1144 / 672} tone="white" onScreen={t.onScreen} panLabel={t.panLabel} reverse />
      <ScreenSection id="network-analysis-title" shot={t.analysis} src={`${SHOTS}/coro-network-analyse-risques-hd.webp`} ratio={2164 / 1566} tone="soft" onScreen={t.onScreen} panLabel={t.panLabel} />

      <PageSection tone="white" labelledBy="network-organize-title">
        <SplitContent ratio="5-7" align="start"
          text={<EditorialBlock id="network-organize-title" label={t.organizeLabel} heading={t.organizeTitle} />}
          media={<ol className={styles.steps} aria-label={t.organizeTitle}>{t.organize.map((step) => <li key={step}>{step}</li>)}</ol>} />
      </PageSection>

      <PageSection tone="navy" labelledBy="network-access-title">
        <SplitContent ratio="5-7" align="center" text={<EditorialBlock id="network-access-title" heading={t.accessTitle} />} media={<p className={styles.rights}>{t.access2}</p>} />
      </PageSection>

      <PageSection tone="white" labelledBy="network-platform-title">
        <div className={styles.stack}>
          <EditorialBlock id="network-platform-title" label={t.platform} heading={t.platformTitle}><p>{t.platformLead}</p></EditorialBlock>
          <ul className={styles.connect}>
            {t.sources.map((c) => (
              <li key={c.name}><h3>{c.name}</h3><p>{c.text}</p><a href={localizedHref(c.href, l)} aria-label={`${t.explore} ${c.name}`}>{t.explore}<span aria-hidden="true"> →</span></a></li>
            ))}
          </ul>
        </div>
      </PageSection>

      <PageSection tone="soft" labelledBy="network-faq-title">
        <div className={styles.stack}>
          <EditorialBlock id="network-faq-title" label={t.faqLabel} heading={t.faqTitle} />
          <Accordion label={t.faqTitle} items={t.faq.map((item, i) => ({ id: `faq-${i}`, question: item.q, answer: item.a }))} />
        </div>
      </PageSection>

      <CTASection id="network-cta-title" tone="dark" label={t.eyebrow} statement={t.statement} primary={{ label: t.demo, href: demo }} secondary={{ label: t.access, href: LOGIN }} />
    </V2Shell>
  );
}
