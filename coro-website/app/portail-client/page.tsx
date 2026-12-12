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
import { productContent } from '@/lib/site/product-content';
import { buildPageMetadata } from '@/lib/site/seo';
import styles from './page.module.css';

type P = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

/**
 * Portail client par profil (mise à jour du 5 déc. 2026). Les captures sont de
 * vraies captures du portail en production, prises sur le compte de
 * démonstration (données fictives, interface en français).
 */
const LOGIN = 'https://client.getcoro.io/login';
const SHOTS = '/images/solutions/portail-client';

type Shot = { label: string; title: string; text: string; alt: string; cartouche: readonly [string, string, string]; legend: readonly string[] };

const copy = {
  fr: {
    metaTitle: 'Portail client : un accès pour chaque rôle, du parc au poste de sécurité',
    description: 'CORO Client donne au responsable corporatif, au gestionnaire et à l’équipe de sécurité les fonctions et les droits dont chacun a besoin : supervision du parc, opérations d’urgence et conformité documentaire.',
    eyebrow: 'Portail client',
    lines: ['Un portail pour chaque rôle,', 'du parc au poste de sécurité.'],
    lead: 'Le responsable corporatif supervise tout son parc, le gestionnaire pilote ses bâtiments, l’équipe de sécurité opère au poste. Chacun voit ce qui le concerne, sans attendre qu’on lui ouvre l’accès.',
    demo: 'Demander une démonstration', access: 'Accéder à CORO Client',
    profilesLabel: 'Qui l’utilise', profilesTitle: 'Trois profils, un même portail',
    profiles: [
      { title: 'Responsable corporatif', text: 'Tout le parc de l’organisation : carte CORO Network, points à surveiller, portefeuilles et régions qu’il organise lui-même, délégations à ses gestionnaires, bilan annuel à approuver et signer.' },
      { title: 'Gestionnaire immobilier', text: 'Son portefeuille, soit les bâtiments où il est désigné : incidents, poste de sécurité, REX et actions correctives, documents de conformité et activités planifiées avec la firme-conseil.' },
      { title: 'Équipe de sécurité', text: 'Agents, superviseurs et responsables, dont le client crée lui-même les comptes : console du poste, incidents, main courante, registre d’occupation (avec Sentinelle) et CORO AI, limités aux bâtiments attribués.' },
    ],
    panLabel: 'Capture d’écran, défilable horizontalement', onScreen: 'Sur cet écran',
    network: {
      label: 'CORO Network', title: 'Tout le parc en un écran',
      text: 'Une carte sombre où chaque bâtiment est un point lumineux. Un clic ouvre sa fiche ; un autre réglage change la lecture de la carte.',
      alt: 'CORO Network dans le portail (interface en français, données de démonstration) : carte sombre du parc avec un point par bâtiment, indicateurs à gauche et fiche d’un bâtiment ouverte avec ses plans validés.',
      cartouche: ['CORO Client · Network', 'Carte du parc et fiche du bâtiment', 'Capture d’écran'],
      legend: ['Un point lumineux par bâtiment, qui pulse plus vite quand il faut agir', 'Colorer par attention (incident, retard, preuve manquante) ou par documents (à jour, en cours, à vérifier)', 'Fiche du bâtiment : ses plans, leur statut et les accès directs', 'À surveiller : ce qui demande une action, en tête de liste'],
    } satisfies Shot,
    console: {
      label: 'Opérations', title: 'Au poste de sécurité',
      text: 'L’accueil de l’équipe de sécurité : la situation du bâtiment d’un coup d’œil et la bonne fonction en un clic.',
      alt: 'Console du poste dans le portail (interface en français, données de démonstration) : personnes présentes, évacuation et incidents en cours, puis accès directs au registre, aux visiteurs, à l’historique, au poste de sécurité, à CORO AI et aux plans hors ligne.',
      cartouche: ['CORO Client · Opérations', 'Console du poste', 'Capture d’écran'],
      legend: ['Personnes présentes, évacuation et incidents en cours, actualisés toutes les 30 secondes', 'Accès directs : registre, visiteurs, historique, poste de sécurité, CORO AI', 'Plans et procédures disponibles même sans réseau'],
    } satisfies Shot,
    intelligence: {
      label: 'Intelligence', title: 'Savoir quoi corriger en premier',
      text: 'CORO lit l’état de chaque bâtiment et propose les corrections prioritaires. Chaque recommandation peut devenir une action corrective suivie jusqu’à sa fermeture.',
      alt: 'Recommandations d’Intelligence dans le portail (interface en français, données de démonstration) : recommandations critiques en tête, filtres par niveau et par bâtiment, avec l’action proposée.',
      cartouche: ['CORO Client · Intelligence', 'Recommandations prioritaires', 'Capture d’écran'],
      legend: ['Recommandations classées Critique, Attention et Info, bâtiment par bâtiment', 'Plans, exercices, formations et incidents récurrents', 'Une action corrective en un clic, avec preuve et vérification'],
    } satisfies Shot,
    docs: {
      label: 'Conformité documentaire', title: 'Les documents du bâtiment, au même endroit',
      compliance: 'Les plans préparés par la firme-conseil, leurs versions, l’historique et les PDF officiels en français et en anglais.',
      technical: 'Plans, notices et fichiers utiles conservés dans la fiche du bâtiment ; les personnes autorisées peuvent alimenter cette base.',
      ai: 'CORO AI répond à partir des documents approuvés du bâtiment et cite ses sources.',
      knowledgeLink: 'Découvrir Knowledge', aiLink: 'Découvrir CORO AI',
      alt: 'Page d’un plan dans CORO Client (interface en français, données de démonstration) : PCA validé, PDF en français et en anglais, progression reçu, consulté, signé, approbation de la firme-conseil, signatures du client horodatées, historique des versions et commentaires.',
      cartouche: ['CORO Client · Conformité', 'Plan signé', 'Capture d’écran'] as const,
      legend: ['PDF officiels en français et en anglais', 'Progression : reçu, consulté, signé', 'Approbation de la firme-conseil, avec la date', 'Signatures du client, horodatées', 'Historique des versions et commentaires'],
      see: 'Ce que le client voit', seeItems: ['Ses documents de conformité, leurs versions et leur historique', 'Les PDF officiels en français et en anglais', 'Les activités et rendez-vous planifiés', 'Ses plans approuvés conservés hors ligne, pour les consulter sans réseau'],
      act: 'Ce qu’il peut faire', actItems: ['Signer un document ou demander une correction', 'Déposer des documents techniques', 'Interroger ses documents approuvés avec CORO AI'],
    },
    autonomyTitle: 'Autonome, sans attendre',
    autonomy: 'Les comptes de gestion reçoivent d’office les droits dont ils ont besoin : incidents, poste de sécurité, REX, actions correctives et supervision du parc. Le client crée lui-même les comptes de son équipe de sécurité.',
    platform: 'Cette partie de la plateforme', platformTitle: 'Un socle produit relié', platformLead: 'Les équipes travaillent dans CORO ; le client voit ce qui lui est destiné dans CORO Client.', explore: 'Explorer',
    faqLabel: 'FAQ', faqTitle: 'Questions fréquentes',
    faq: [
      { q: 'Qui voit quoi ?', a: 'Le responsable corporatif voit tout le parc de sa fiche client ; le gestionnaire, les bâtiments de son portefeuille et ce qui lui est délégué ; l’équipe de sécurité, les bâtiments qui lui sont attribués.' },
      { q: 'Faut-il attendre la firme-conseil pour obtenir les accès ?', a: 'Non. Les comptes de gestion ont leurs droits de base d’office, et le client crée lui-même les comptes de son équipe de sécurité.' },
      { q: 'Que voit un agent de sécurité ?', a: 'Uniquement les opérations : console du poste, incidents, poste de sécurité, plans en lecture et CORO AI, plus le registre d’occupation si Sentinelle est activée. La gestion, les signatures et la supervision du parc restent aux comptes de gestion.' },
      { q: 'Les versions des documents restent-elles accessibles ?', a: 'Oui. Chaque document garde ses versions, son historique et ses PDF officiels en français et en anglais, selon les droits du compte.' },
    ],
    statement: 'Votre organisation. Vos bâtiments. Chacun son rôle.',
  },
  en: {
    metaTitle: 'Client portal: access for every role, from the portfolio to the security desk',
    description: 'CORO Client gives the corporate lead, the property manager and the security team the functions and rights each one needs: portfolio supervision, emergency operations and document compliance.',
    eyebrow: 'Client portal',
    lines: ['A portal for every role,', 'from the portfolio to the security desk.'],
    lead: 'The corporate lead oversees the whole portfolio, the property manager runs their buildings, the security team operates at the desk. Everyone sees what concerns them, without waiting for access to be granted.',
    demo: 'Request a demonstration', access: 'Access CORO Client',
    profilesLabel: 'Who uses it', profilesTitle: 'Three profiles, one portal',
    profiles: [
      { title: 'Corporate lead', text: 'The organization’s whole portfolio: the CORO Network map, items to watch, portfolios and regions they organize themselves, delegations to their managers, and the annual review to approve and sign.' },
      { title: 'Property manager', text: 'Their portfolio, meaning the buildings they are assigned to: incidents, security desk, after-action reviews and corrective actions, compliance documents and activities scheduled with the consulting firm.' },
      { title: 'Security team', text: 'Officers, supervisors and managers whose accounts the client creates itself: the desk console, incidents, logbook, occupancy registry (with Sentinelle) and CORO AI, limited to assigned buildings.' },
    ],
    panLabel: 'Screenshot, horizontally scrollable', onScreen: 'On this screen',
    network: {
      label: 'CORO Network', title: 'The whole portfolio on one screen',
      text: 'A dark map where each building is a glowing point. One click opens its record; a toggle changes how the map is read.',
      alt: 'CORO Network in the portal (French interface shown, demonstration data): dark portfolio map with one point per building, indicators on the left and a building record open with its approved plans.',
      cartouche: ['CORO Client · Network', 'Portfolio map and building record', 'Screenshot'],
      legend: ['One glowing point per building, pulsing faster when action is needed', 'Colour by attention (incident, overdue item, missing evidence) or by documents (up to date, in progress, to check)', 'Building record: its plans, their status and direct links', 'To watch: what needs action, listed first'],
    } satisfies Shot,
    console: {
      label: 'Operations', title: 'At the security desk',
      text: 'The security team’s home page: the building’s situation at a glance and the right function in one click.',
      alt: 'Desk console in the portal (French interface shown, demonstration data): people present, evacuation and active incidents, then direct links to the registry, visitors, history, security desk, CORO AI and offline plans.',
      cartouche: ['CORO Client · Operations', 'Desk console', 'Screenshot'],
      legend: ['People present, evacuation and active incidents, refreshed every 30 seconds', 'Direct links: registry, visitors, history, security desk, CORO AI', 'Plans and procedures available even offline'],
    } satisfies Shot,
    intelligence: {
      label: 'Intelligence', title: 'Know what to fix first',
      text: 'CORO reads the state of each building and suggests the priority fixes. Each recommendation can become a corrective action tracked until it is closed.',
      alt: 'Intelligence recommendations in the portal (French interface shown, demonstration data): critical recommendations first, filters by level and building, with the suggested action.',
      cartouche: ['CORO Client · Intelligence', 'Priority recommendations', 'Screenshot'],
      legend: ['Recommendations ranked Critical, Attention and Info, building by building', 'Plans, exercises, training and recurring incidents', 'A corrective action in one click, with evidence and verification'],
    } satisfies Shot,
    docs: {
      label: 'Document compliance', title: 'The building’s documents, in one place',
      compliance: 'Plans prepared by the consulting firm, their versions, history and official PDFs in French and English.',
      technical: 'Plans, manuals and useful files kept in the building record; authorized people can add to this library.',
      ai: 'CORO AI answers from the building’s approved documents and cites its sources.',
      knowledgeLink: 'Explore Knowledge', aiLink: 'Explore CORO AI',
      alt: 'A plan page in CORO Client (French interface shown, demonstration data): approved business continuity plan, French and English PDFs, received, viewed and signed progress, the consulting firm’s approval, time-stamped client signatures, version history and comments.',
      cartouche: ['CORO Client · Compliance', 'Signed plan', 'Screenshot'] as const,
      legend: ['Official PDFs in French and English', 'Progress: received, viewed, signed', 'The consulting firm’s approval, with the date', 'Time-stamped client signatures', 'Version history and comments'],
      see: 'What the client sees', seeItems: ['Their compliance documents, versions and history', 'Official PDFs in French and English', 'Scheduled activities and appointments', 'Their approved plans kept offline, to consult without a network'],
      act: 'What they can do', actItems: ['Sign a document or request a correction', 'Upload technical documents', 'Ask about their approved documents with CORO AI'],
    },
    autonomyTitle: 'Autonomous, without waiting',
    autonomy: 'Management accounts receive by default the rights they need: incidents, security desk, after-action reviews, corrective actions and portfolio supervision. The client creates its own security team accounts.',
    platform: 'This part of the platform', platformTitle: 'A connected product foundation', platformLead: 'Teams work in CORO; the client sees what is intended for them in CORO Client.', explore: 'Explore',
    faqLabel: 'FAQ', faqTitle: 'Frequently asked questions',
    faq: [
      { q: 'Who sees what?', a: 'The corporate lead sees the whole portfolio of their client record; the property manager, the buildings in their portfolio and what is delegated to them; the security team, the buildings assigned to them.' },
      { q: 'Do clients have to wait for the consulting firm to get access?', a: 'No. Management accounts have their basic rights by default, and the client creates its own security team accounts.' },
      { q: 'What does a security officer see?', a: 'Operations only: the desk console, incidents, security desk, read-only plans and CORO AI, plus the occupancy registry when Sentinelle is enabled. Management, signatures and portfolio supervision stay with management accounts.' },
      { q: 'Do document versions remain accessible?', a: 'Yes. Each document keeps its versions, history and official PDFs in French and English, according to the account’s rights.' },
    ],
    statement: 'Your organization. Your buildings. A role for everyone.',
  },
} as const satisfies Record<Locale, unknown>;

export async function generateMetadata({ searchParams }: P): Promise<Metadata> {
  const l = localeFromSearchParams((await searchParams) ?? {});
  return buildPageMetadata({ path: '/portail-client', locale: l, title: copy[l].metaTitle, description: copy[l].description });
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
  const p = productContent.client[l];
  const demo = localizedHref('/#demo', l);
  return (
    <V2Shell locale={l} pathname="/portail-client">
      <JsonLd value={faqJsonLd(t.faq.map((item) => ({ question: item.q, answer: item.a })))} />

      <EditorialHero id="client-title" label={t.eyebrow} title={t.lines} lead={t.lead} photo={{ src: '/website-v2/client/client-portal-building-portfolio.webp', side: 'end', position: '100% 40%', mobilePosition: '100% 40%', coverage: 42, mobileRatio: '4 / 5' }}
        actions={<><Button href={demo} surface="dark">{t.demo}</Button><Button href={LOGIN} variant="ghost" surface="dark" external>{t.access}</Button></>} />

      <PageSection tone="white" labelledBy="client-profiles-title">
        <div className={styles.stack}>
          <EditorialBlock id="client-profiles-title" label={t.profilesLabel} heading={t.profilesTitle} />
          <ol className={styles.objects} aria-label={t.profilesTitle}>{t.profiles.map((c) => <li key={c.title}><h3>{c.title}</h3><p>{c.text}</p></li>)}</ol>
        </div>
      </PageSection>

      <ScreenSection id="client-network-title" shot={t.network} src={`${SHOTS}/coro-portail-network-carte.webp`} ratio={1456 / 783} tone="soft" onScreen={t.onScreen} panLabel={t.panLabel} />
      <ScreenSection id="client-console-title" shot={t.console} src={`${SHOTS}/coro-portail-console-poste-hd.webp`} ratio={2480 / 1150} tone="white" onScreen={t.onScreen} panLabel={t.panLabel} reverse />
      <ScreenSection id="client-intelligence-title" shot={t.intelligence} src={`${SHOTS}/coro-portail-intelligence-hd.webp`} ratio={2720 / 830} tone="soft" onScreen={t.onScreen} panLabel={t.panLabel} />

      <PageSection tone="white" labelledBy="client-docs-title">
        <div className={styles.stack}>
          <EditorialBlock id="client-docs-title" label={t.docs.label} heading={t.docs.title}><p>{t.docs.compliance}</p><p>{t.docs.technical}</p><p>{t.docs.ai}</p></EditorialBlock>
          <p><a href={localizedHref('/coro-knowledge', l)}>{t.docs.knowledgeLink} →</a> · <a href={localizedHref('/coro-ai', l)}>{t.docs.aiLink} →</a></p>
          <SplitContent order="media-text" ratio="4-8" align="start"
            media={<div className={styles.stack}><div className={styles.pan} role="region" tabIndex={0} aria-label={t.panLabel}><MediaFrame kind="technical" src={`${SHOTS}/coro-portail-document-signature-hd.webp`} alt={t.docs.alt} ratio={1955 / 1560} sizes="(min-width: 68rem) 880px, 560px" cartouche={t.docs.cartouche} /></div><div className={styles.legendBlock}><p className={styles.legendLabel}>{t.onScreen}</p><ul className={styles.legend}>{t.docs.legend.map((item) => <li key={item}>{item}</li>)}</ul></div></div>}
            text={<div className={styles.seeAct}>
              <section aria-labelledby="client-see-label"><h3 id="client-see-label">{t.docs.see}</h3><ul>{t.docs.seeItems.map((item) => <li key={item}>{item}</li>)}</ul></section>
              <section aria-labelledby="client-act-label"><h3 id="client-act-label">{t.docs.act}</h3><ul>{t.docs.actItems.map((item) => <li key={item}>{item}</li>)}</ul></section>
            </div>} />
        </div>
      </PageSection>

      <PageSection tone="navy" labelledBy="client-rights-title">
        <SplitContent ratio="5-7" align="center" text={<EditorialBlock id="client-rights-title" heading={t.autonomyTitle} />} media={<p className={styles.rights}>{t.autonomy}</p>} />
      </PageSection>

      <PageSection tone="white" labelledBy="client-platform-title">
        <div className={styles.stack}>
          <EditorialBlock id="client-platform-title" label={t.platform} heading={t.platformTitle}><p>{t.platformLead}</p></EditorialBlock>
          <ul className={styles.connect}>
            {p.connections.filter((c) => c.href !== '/portail-client').map((c) => (
              <li key={c.name}><h3>{c.name}</h3><p>{c.text}</p>{c.href && <a href={localizedHref(c.href, l)} aria-label={`${t.explore} ${c.name}`}>{t.explore}<span aria-hidden="true"> →</span></a>}</li>
            ))}
          </ul>
        </div>
      </PageSection>

      <PageSection tone="soft" labelledBy="client-faq-title">
        <div className={styles.stack}>
          <EditorialBlock id="client-faq-title" label={t.faqLabel} heading={t.faqTitle} />
          <Accordion label={t.faqTitle} items={t.faq.map((item, i) => ({ id: `faq-${i}`, question: item.q, answer: item.a }))} />
        </div>
      </PageSection>

      <CTASection id="client-cta-title" tone="dark" label={t.eyebrow} statement={t.statement} primary={{ label: t.demo, href: demo }} secondary={{ label: t.access, href: LOGIN }} />
    </V2Shell>
  );
}
