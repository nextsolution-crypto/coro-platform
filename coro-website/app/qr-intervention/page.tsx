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
 * QR Intervention (page publiée le 5 déc. 2026). Les captures montrent les vrais
 * écrans de la borne et de la fiche d'intervention, alimentés par des données de
 * démonstration (aucun incident réel n'a été déclenché pour les produire).
 */
const SHOTS = '/images/solutions/qr-intervention';

type Step = { step: string; title: string; text: string; src: string; ratio: number; alt: string; cartouche: readonly [string, string, string] };

const copy = {
  fr: {
    metaTitle: 'QR Intervention : la fiche du bâtiment et la situation en direct pour les pompiers',
    description: 'Pendant un incident, CORO génère un QR temporaire et révocable qui donne aux premiers répondants, sans compte, la situation en direct et les informations critiques du bâtiment.',
    eyebrow: 'QR Intervention',
    lines: ['Les pompiers arrivent.', 'Tout ce qu’ils doivent savoir, en un scan.'],
    lead: 'Dès qu’un incident est déclenché, CORO produit une fiche d’intervention : personnes à retrouver, accès, protection incendie, matières dangereuses et contacts. Un QR temporaire la rend accessible sans compte ni application.',
    demo: 'Demander une démonstration', incident: 'Découvrir CORO Incident',
    flowLabel: 'Comment ça marche', flowTitle: 'De la borne au téléphone du pompier',
    flowLead: 'Captures des vrais écrans de CORO, alimentés par des données de démonstration.',
    steps: [
      { step: '01', title: 'La borne affiche le QR', text: 'Pendant l’incident, la borne Sentinelle de l’entrée passe en mode urgence et affiche le QR de la fiche. Le superviseur peut aussi copier le lien ou l’envoyer par courriel.', src: 'coro-qr-borne-incident.webp', ratio: 600 / 640, alt: 'Borne CORO Sentinelle en mode incident (interface en français, données de démonstration) : fond rouge, « Incident en cours », « Fiche d’intervention disponible » et le QR à scanner.', cartouche: ['CORO Sentinelle', 'Mode incident', 'Capture'] },
      { step: '02', title: 'La situation en direct', text: 'Statut, heure du déclenchement, personnes présentes, évacuation comptabilisée et personnes à retrouver avec leur étage et leur dernier lieu connu. La fiche s’actualise toute seule.', src: 'coro-qr-fiche-situation.webp', ratio: 860 / 1580, alt: 'Fiche d’intervention sur téléphone (interface en français, données de démonstration) : alarme incendie en mode exercice, point de rassemblement, situation en direct, évacuation 39 sur 42 et personnes à retrouver par étage.', cartouche: ['QR Intervention', 'En direct', 'Capture'] },
      { step: '03', title: 'Les informations du bâtiment', text: 'Accès, boîte à clés, raccord pompier, panneau d’alarme, gicleurs, matières dangereuses, coupures d’utilités et personnes nécessitant une assistance, tirés du plan de mesures d’urgence en vigueur.', src: 'coro-qr-fiche-batiment.webp', ratio: 860 / 2100, alt: 'Suite de la fiche d’intervention (interface en français, données de démonstration) : accès, protection incendie, matières dangereuses, coupures d’utilités et personnes nécessitant une assistance.', cartouche: ['QR Intervention', 'Bâtiment', 'Capture'] },
    ] satisfies readonly Step[],
    controlLabel: 'Sous contrôle', controlTitle: 'Un accès temporaire, gardé par le superviseur',
    control: [
      'Le lien est valide tant que l’incident est actif, et 72 heures au plus.',
      'Le superviseur peut révoquer le lien ou en émettre un nouveau à tout moment.',
      'Chaque consultation est comptée et notée au journal de l’incident.',
      'La borne n’affiche jamais un QR révoqué ou expiré ; la fiche s’efface dès que l’accès est retiré.',
    ],
    noAccountTitle: 'Sans compte, sans application',
    noAccount: 'Le pompier scanne le QR avec l’appareil photo de son téléphone. Il ne voit que la fiche de cet incident, rien d’autre de la plateforme.',
    platform: 'Les données viennent de', platformTitle: 'Une fiche qui se remplit seule',
    platformLead: 'Rien à préparer le jour de l’incident : la fiche réunit ce que CORO connaît déjà du bâtiment.', explore: 'Explorer',
    sources: [
      { name: 'Plans d’urgence', text: 'Accès, protection incendie, matières dangereuses et utilités du plan en vigueur.', href: '/documents/plan-mesures-urgence-pmu' },
      { name: 'CORO Sentinelle', text: 'Personnes présentes, évacuation et personnes à retrouver.', href: '/sentinelle' },
      { name: 'CORO Incident', text: 'Déclenchement, statut, équipe d’urgence et journal.', href: '/coro-incident' },
    ],
    faqLabel: 'FAQ', faqTitle: 'Questions fréquentes',
    faq: [
      { q: 'Les pompiers doivent-ils installer une application ?', a: 'Non. Le QR ouvre une page web sécurisée dans le navigateur du téléphone, sans compte.' },
      { q: 'Combien de temps la fiche reste-t-elle accessible ?', a: 'Tant que l’incident est actif, avec un plafond de 72 heures. Le superviseur peut révoquer le lien plus tôt ou en émettre un nouveau.' },
      { q: 'Qui voit les noms des personnes à retrouver ?', a: 'Seules les personnes qui ont le lien de l’incident en cours. Chaque consultation est notée au journal, et l’accès cesse à la fin de l’incident.' },
      { q: 'Faut-il Sentinelle pour utiliser QR Intervention ?', a: 'La fiche du bâtiment vient du plan de mesures d’urgence. La situation en direct (présences, évacuation, personnes à retrouver) et la borne viennent de Sentinelle.' },
    ],
    statement: 'Les bonnes informations, entre les bonnes mains, au bon moment.',
  },
  en: {
    metaTitle: 'QR Response: the building record and live situation for firefighters',
    description: 'During an incident, CORO generates a temporary, revocable QR code that gives first responders, without an account, the live situation and the building’s critical information.',
    eyebrow: 'QR Response',
    lines: ['Firefighters arrive.', 'Everything they need to know, in one scan.'],
    lead: 'As soon as an incident is triggered, CORO produces a response sheet: people to locate, access, fire protection, hazardous materials and contacts. A temporary QR code makes it available without an account or app.',
    demo: 'Request a demonstration', incident: 'Explore CORO Incident',
    flowLabel: 'How it works', flowTitle: 'From the kiosk to the firefighter’s phone',
    flowLead: 'Screenshots of CORO’s real screens, filled with demonstration data.',
    steps: [
      { step: '01', title: 'The kiosk shows the QR code', text: 'During the incident, the Sentinelle kiosk at the entrance switches to emergency mode and shows the sheet’s QR code. The supervisor can also copy the link or send it by email.', src: 'coro-qr-borne-incident.webp', ratio: 600 / 640, alt: 'CORO Sentinelle kiosk in incident mode (French interface shown, demonstration data): red background, “Incident in progress”, “Response sheet available” and the QR code to scan.', cartouche: ['CORO Sentinelle', 'Incident mode', 'Screenshot'] },
      { step: '02', title: 'The live situation', text: 'Status, trigger time, people present, evacuation count and people to locate with their floor and last known location. The sheet refreshes on its own.', src: 'coro-qr-fiche-situation.webp', ratio: 860 / 1580, alt: 'Response sheet on a phone (French interface shown, demonstration data): fire alarm in exercise mode, assembly point, live situation, evacuation 39 of 42 and people to locate by floor.', cartouche: ['QR Response', 'Live', 'Screenshot'] },
      { step: '03', title: 'The building information', text: 'Access, key box, fire department connection, alarm panel, sprinklers, hazardous materials, utility shut-offs and people needing assistance, taken from the emergency plan in force.', src: 'coro-qr-fiche-batiment.webp', ratio: 860 / 2100, alt: 'Rest of the response sheet (French interface shown, demonstration data): access, fire protection, hazardous materials, utility shut-offs and people needing assistance.', cartouche: ['QR Response', 'Building', 'Screenshot'] },
    ] satisfies readonly Step[],
    controlLabel: 'Under control', controlTitle: 'Temporary access, guarded by the supervisor',
    control: [
      'The link is valid while the incident is active, for 72 hours at most.',
      'The supervisor can revoke the link or issue a new one at any time.',
      'Every view is counted and recorded in the incident log.',
      'The kiosk never shows a revoked or expired QR code; the sheet clears as soon as access is withdrawn.',
    ],
    noAccountTitle: 'No account, no app',
    noAccount: 'The firefighter scans the QR code with their phone’s camera. They see only this incident’s sheet, nothing else from the platform.',
    platform: 'The data comes from', platformTitle: 'A sheet that fills itself',
    platformLead: 'Nothing to prepare on the day of the incident: the sheet brings together what CORO already knows about the building.', explore: 'Explore',
    sources: [
      { name: 'Emergency plans', text: 'Access, fire protection, hazardous materials and utilities from the plan in force.', href: '/documents/plan-mesures-urgence-pmu' },
      { name: 'CORO Sentinelle', text: 'People present, evacuation and people to locate.', href: '/sentinelle' },
      { name: 'CORO Incident', text: 'Trigger, status, emergency team and log.', href: '/coro-incident' },
    ],
    faqLabel: 'FAQ', faqTitle: 'Frequently asked questions',
    faq: [
      { q: 'Do firefighters need to install an app?', a: 'No. The QR code opens a secure web page in the phone’s browser, without an account.' },
      { q: 'How long does the sheet remain available?', a: 'While the incident is active, up to 72 hours. The supervisor can revoke the link earlier or issue a new one.' },
      { q: 'Who sees the names of people to locate?', a: 'Only people who have the link for the current incident. Every view is logged, and access ends with the incident.' },
      { q: 'Is Sentinelle required to use QR Response?', a: 'The building information comes from the emergency plan. The live situation (attendance, evacuation, people to locate) and the kiosk come from Sentinelle.' },
    ],
    statement: 'The right information, in the right hands, at the right time.',
  },
} as const satisfies Record<Locale, unknown>;

export async function generateMetadata({ searchParams }: P): Promise<Metadata> {
  const l = localeFromSearchParams((await searchParams) ?? {});
  return buildPageMetadata({ path: '/qr-intervention', locale: l, title: copy[l].metaTitle, description: copy[l].description });
}

function JsonLd({ value }: { value: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(value).replace(/</g, '\\u003c') }} />;
}

export default async function Page({ searchParams }: P) {
  const l = localeFromSearchParams((await searchParams) ?? {});
  const t = copy[l];
  const demo = localizedHref('/#demo', l);
  const incident = localizedHref('/coro-incident', l);
  return (
    <V2Shell locale={l} pathname="/qr-intervention">
      <JsonLd value={faqJsonLd(t.faq.map((item) => ({ question: item.q, answer: item.a })))} />

      <EditorialHero id="qr-title" label={t.eyebrow} title={t.lines} lead={t.lead} photo={{ src: '/website-v2/incident/incident-building.webp', side: 'end', position: '60% 50%', mobilePosition: '60% 50%', coverage: 42, mobileRatio: '4 / 5' }}
        actions={<><Button href={demo} surface="dark">{t.demo}</Button><Button href={incident} variant="ghost" surface="dark">{t.incident}</Button></>} />

      <PageSection tone="soft" labelledBy="qr-flow-title">
        <div className={styles.stack}>
          <EditorialBlock id="qr-flow-title" label={t.flowLabel} heading={t.flowTitle}><p>{t.flowLead}</p></EditorialBlock>
          <ol className={styles.gallery} aria-label={t.flowTitle}>
            {t.steps.map((s) => (
              <li key={s.step}>
                <h3><span>{s.step}</span>{s.title}</h3>
                <p>{s.text}</p>
                <div className={styles.shot}><MediaFrame kind="technical" src={`${SHOTS}/${s.src}`} alt={s.alt} ratio={s.ratio} sizes="(min-width: 68rem) 384px, 90vw" cartouche={s.cartouche} /></div>
              </li>
            ))}
          </ol>
        </div>
      </PageSection>

      <PageSection tone="white" labelledBy="qr-control-title">
        <SplitContent ratio="5-7" align="start"
          text={<EditorialBlock id="qr-control-title" label={t.controlLabel} heading={t.controlTitle} />}
          media={<ol className={styles.steps} aria-label={t.controlTitle}>{t.control.map((item) => <li key={item}>{item}</li>)}</ol>} />
      </PageSection>

      <PageSection tone="navy" labelledBy="qr-account-title">
        <SplitContent ratio="5-7" align="center" text={<EditorialBlock id="qr-account-title" heading={t.noAccountTitle} />} media={<p className={styles.rights}>{t.noAccount}</p>} />
      </PageSection>

      <PageSection tone="white" labelledBy="qr-platform-title">
        <div className={styles.stack}>
          <EditorialBlock id="qr-platform-title" label={t.platform} heading={t.platformTitle}><p>{t.platformLead}</p></EditorialBlock>
          <ul className={styles.connect}>
            {t.sources.map((c) => (
              <li key={c.name}><h3>{c.name}</h3><p>{c.text}</p><a href={localizedHref(c.href, l)} aria-label={`${t.explore} ${c.name}`}>{t.explore}<span aria-hidden="true"> →</span></a></li>
            ))}
          </ul>
        </div>
      </PageSection>

      <PageSection tone="soft" labelledBy="qr-faq-title">
        <div className={styles.stack}>
          <EditorialBlock id="qr-faq-title" label={t.faqLabel} heading={t.faqTitle} />
          <Accordion label={t.faqTitle} items={t.faq.map((item, i) => ({ id: `faq-${i}`, question: item.q, answer: item.a }))} />
        </div>
      </PageSection>

      <CTASection id="qr-cta-title" tone="dark" label={t.eyebrow} statement={t.statement} primary={{ label: t.demo, href: demo }} secondary={{ label: t.incident, href: incident }} />
    </V2Shell>
  );
}
