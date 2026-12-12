import type { Metadata } from 'next';
import { CTASection } from '@/components/conversion/CTASection';
import { EditorialHero } from '@/components/page/EditorialHero';
import { Button } from '@/components/ui/Button';
import { Accordion } from '@/components/page/Accordion';
import { EditorialBlock } from '@/components/page/EditorialBlock';
import { FeatureIndex } from '@/components/page/FeatureIndex';
import { MediaFrame } from '@/components/page/MediaFrame';
import { PageSection } from '@/components/page/PageSection';
import { SplitContent } from '@/components/page/SplitContent';
import { V2Shell } from '@/components/site/V2Shell';
import { faqJsonLd } from '@/lib/site/json-ld';
import { localeFromSearchParams, localizedHref, type Locale } from '@/lib/site/locale';
import { productContent } from '@/lib/site/product-content';
import { buildPageMetadata } from '@/lib/site/seo';
import styles from './page.module.css';

type P = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

/**
 * /gestion-documentaire (MIG-02A) — commercial authority of the document silo. Family: Technical.
 * PRODUCT TRUTH: PMU, PSI and PCA have export builders and are the only available documents. PGC, PRA and PUE are Phase 2
 * (no generator, no configurator) and are never presented as available. Product copy comes from lib/site/product-content.ts.
 * The title carries no brand (the root template appends " | CORO"). Search wording is REVIEW until public-search validation.
 */
const copy = {
  fr: {
    metaTitle: 'Gestion documentaire des plans d’urgence et de continuité',
    description: 'Générez, structurez, révisez et exportez vos plans de mesures d’urgence, de sécurité incendie et de continuité des activités (PMU, PSI, PCA) avec CORO. Guides complets pour le PGC, le PRA et le PUE.',
    label: 'CORO · Documents',
    lines: ['De l’information structurée', 'aux plans approuvés.'],
    secondary: 'Voir les documents',
    mediaAlt: 'Planche de dessin bleue d’un bâtiment illustré : élévation, coupe transversale, plans de rez-de-chaussée et d’étage, axonométrie.',
    referencesLabel: 'Documents disponibles. Les repères numérotés de la planche sont illustratifs et ne désignent aucun emplacement réel.',
    refs: [['PMU', 'Plan de mesures d’urgence'], ['PSI', 'Plan de sécurité incendie'], ['PCA', 'Plan de continuité des activités']],
    available: 'Produit dans CORO', phase2: 'Guide',
    titleBlock: ['Planche 01', 'Plans et documents', 'Illustration'] as const,
    inset: { alt: 'Coupe illustrée d’un bâtiment : étages de bureaux, stationnement et locaux techniques.', caption: 'Illustration · coupe' },
    foundation: 'La fondation', foundationTitle: 'Tout commence par la connaissance du bâtiment.',
    proof: 'Du cycle à la preuve',
    shotAlt: 'Éditeur CORO (données de démonstration) : navigation par modules, liste téléphonique du PMU, version française active, accès aux sections personnalisées et à l’historique.',
    shotCartouche: ['CORO Documents · Éditeur', 'Module 1 · Liste téléphonique', 'Capture d’écran'] as const,
    docs: 'Les documents', docsTitle: 'Une donnée saisie une fois. Plusieurs usages.', docsLabel: 'Documents pris en charge et leur disponibilité',
    docsIntro: 'Chaque type de plan a son guide : il explique le plan, tandis que cette page présente ce que CORO permet d’en faire.', guide: 'Lire le guide', guideFor: 'Guide :',
    docList: [['PMU', 'Plan de mesures d’urgence', '/documents/plan-mesures-urgence-pmu', true], ['PSI', 'Plan de sécurité incendie', '/documents/plan-securite-incendie-psi', true], ['PCA', 'Plan de continuité des activités', '/documents/plan-continuite-activites-pca', true], ['PGC', 'Plan de gestion de crise', '/documents/plan-gestion-crise-pgc', false], ['PRA', 'Plan de reprise des activités', '/documents/plan-reprise-activites-pra', false], ['PUE', 'Plan d’urgence environnementale', '/documents/plan-urgence-environnementale-pue', false]] as const,
    onScreen: 'Sur cet écran', panLabel: 'Capture d’écran, défilable horizontalement',
    project: { label: 'Le dossier du plan', title: 'Un plan suivi de bout en bout',
      text: 'Chaque plan a son dossier : configuration, génération, éditeur, score de qualité, journal et export. Un plan approuvé se verrouille ; il se duplique pour l’année suivante ou devient un modèle.',
      alt: 'Dossier d’un plan dans CORO (données de démonstration) : PCA validé et signé par le client, étapes configuration, génération et éditeur, score de qualité documentaire de 93 sur 100 et boutons Journal, Dupliquer pour 2027 et Modèle.',
      cartouche: ['CORO Documents · Dossier', 'Plan validé et score de qualité', 'Capture d’écran'] as const,
      legend: ['Signature du client et approbation, avec la date', 'Configuration et génération verrouillées après approbation', 'Score de qualité : contacts, organigramme, procédures, plans, photos', 'Dupliquer pour l’année suivante ou enregistrer comme modèle'] },
    work: { label: 'Gagner du temps à chaque mandat', title: 'Du terrain au PDF, moins de ressaisie.',
      items: [
        { shot: { src: '/images/solutions/decembre/coro-visite-terrain-releve-vocal-hd.webp', ratio: 790 / 880, alt: 'Page Visite terrain de CORO (données de démonstration) : deux notes du relevé, puis les champs du configurateur proposés par CORO AI, chacun avec la citation de la note d’où vient la valeur et une case à cocher.', cartouche: ['CORO Documents · Visite terrain', 'Notes dictées et préremplissage', 'Données de démonstration'] as const }, title: 'Le relevé vocal sur le terrain', text: 'Pendant la visite, le conseiller dicte ou écrit ses notes et prend ses photos. CORO AI transcrit, propose le titre, la catégorie et l’emplacement de chaque photo dans le plan, puis préremplit le configurateur du PMU ou du PSI champ par champ, en citant la note d’où vient chaque valeur. Le conseiller coche ce qu’il garde ; les photos validées restent rattachées au bâtiment pour l’année suivante.' },
        { shot: { src: '/images/solutions/decembre/coro-sections-personnalisees-hd.webp', ratio: 1345 / 640, alt: 'Écran Sections personnalisées de CORO (données de démonstration) : plan réel du PDF, boutons « + Insérer une section ici » entre les sections, une section personnalisée et la renumérotation qui en découle.', cartouche: ['CORO Documents · Sections personnalisées', 'Plan du PDF et insertion', 'Données de démonstration'] as const }, title: 'Les sections personnalisées', text: 'Ajoutez vos propres sections à l’endroit exact du PDF, avec un éditeur visuel : intertitres, listes, tableaux et encadrés. La numérotation, le sommaire et les renvois suivent ; la version anglaise est proposée, à relire. Vos sections se conservent à la régénération et à la duplication, et se réutilisent dans les autres documents du client.' },
      ] },
    platform: 'Cette partie de la plateforme', platformTitle: 'Un socle produit relié', explore: 'Explorer',
    faq: 'FAQ', faqTitle: 'Questions fréquentes',
    ctaStatement: 'Structurer vos plans avec CORO Documents.', ctaPrimary: 'Demander une démonstration',
  },
  en: {
    metaTitle: 'Emergency and continuity plan document management',
    description: 'Generate, structure, review and export your emergency response, fire safety and business continuity plans (ERP, FSP, BCP) with CORO. Complete guides for the CMP, DRP and EEP.',
    label: 'CORO · Documents',
    lines: ['From structured information', 'to approved plans.'],
    secondary: 'See the documents',
    mediaAlt: 'Blue drawing sheet of an illustrated building: elevation, cross-section, ground-floor and upper-floor plans, axonometric view.',
    referencesLabel: 'Available documents. The numbered markers on the drawing are illustrative and do not point to any real location.',
    refs: [['ERP', 'Emergency Response Plan'], ['FSP', 'Fire Safety Plan'], ['BCP', 'Business Continuity Plan']],
    available: 'Produced in CORO', phase2: 'Guide',
    titleBlock: ['Sheet 01', 'Plans and documents', 'Illustration'] as const,
    inset: { alt: 'Illustrated cross-section of a building: office floors, parking and technical rooms.', caption: 'Illustration · section' },
    foundation: 'The foundation', foundationTitle: 'It starts with knowledge of the building.',
    proof: 'From lifecycle to evidence',
    shotAlt: 'CORO editor (French interface, demonstration data): module navigation, the emergency plan’s phone list, French version active, access to custom sections and history.',
    shotCartouche: ['CORO Documents · Editor', 'Module 1 · Phone list', 'Screenshot'] as const,
    docs: 'The documents', docsTitle: 'Enter data once. Use it many ways.', docsLabel: 'Supported documents and their availability',
    docsIntro: 'Each plan type has its own guide: it explains the plan, while this page shows what CORO lets you do with it.', guide: 'Read the guide (in French)', guideFor: 'Guide:',
    docList: [['ERP', 'Emergency Response Plan', '/documents/plan-mesures-urgence-pmu', true], ['FSP', 'Fire Safety Plan', '/documents/plan-securite-incendie-psi', true], ['BCP', 'Business Continuity Plan', '/documents/plan-continuite-activites-pca', true], ['CMP', 'Crisis Management Plan', '/documents/plan-gestion-crise-pgc', false], ['DRP', 'Disaster Recovery Plan', '/documents/plan-reprise-activites-pra', false], ['EEP', 'Environmental Emergency Plan', '/documents/plan-urgence-environnementale-pue', false]] as const,
    onScreen: 'On this screen', panLabel: 'Screenshot, horizontally scrollable',
    project: { label: 'The plan’s file', title: 'A plan tracked from start to finish',
      text: 'Each plan has its own file: configuration, generation, editor, quality score, log and export. An approved plan is locked; it can be duplicated for the following year or become a template.',
      alt: 'A plan’s file in CORO (French interface shown, demonstration data): approved business continuity plan signed by the client, configuration, generation and editor steps, document quality score of 93 out of 100 and Log, Duplicate for 2027 and Template buttons.',
      cartouche: ['CORO Documents · File', 'Approved plan and quality score', 'Screenshot'] as const,
      legend: ['Client signature and approval, with the date', 'Configuration and generation locked after approval', 'Quality score: contacts, organization chart, procedures, plans, photos', 'Duplicate for the following year or save as a template'] },
    work: { label: 'Saving time on every mandate', title: 'From the site visit to the PDF, less retyping.',
      items: [
        { shot: { src: '/images/solutions/decembre/coro-visite-terrain-releve-vocal-hd.webp', ratio: 790 / 880, alt: 'CORO Site visit page (French interface, demonstration data): two survey notes, then configurator fields proposed by CORO AI, each with the quote from the note it comes from and a checkbox.', cartouche: ['CORO Documents · Site visit', 'Dictated notes and pre-fill', 'Demonstration data'] as const }, title: 'Voice notes on site', text: 'During the visit, the advisor dictates or types notes and takes photos. CORO AI transcribes, proposes each photo’s title, category and place in the plan, then pre-fills the emergency or fire safety plan configurator field by field, citing the note each value comes from. The advisor ticks what to keep; approved photos stay attached to the building for the following year.' },
        { shot: { src: '/images/solutions/decembre/coro-sections-personnalisees-hd.webp', ratio: 1345 / 640, alt: 'CORO Custom sections screen (French interface, demonstration data): the actual PDF outline, “+ Insert a section here” buttons between sections, a custom section and the resulting renumbering.', cartouche: ['CORO Documents · Custom sections', 'PDF outline and insertion', 'Demonstration data'] as const }, title: 'Custom sections', text: 'Add your own sections at the exact place in the PDF, with a visual editor: headings, lists, tables and callouts. Numbering, the table of contents and cross-references follow; an English version is proposed for review. Your sections are kept on regeneration and duplication, and can be reused in the client’s other documents.' },
      ] },
    platform: 'This part of the platform', platformTitle: 'A connected product foundation', explore: 'Explore',
    faq: 'FAQ', faqTitle: 'Frequently asked questions',
    ctaStatement: 'Structure your plans with CORO Documents.', ctaPrimary: 'Request a demonstration',
  },
} as const satisfies Record<Locale, unknown>;

const pins = [{ x: 74, y: 30 }, { x: 52, y: 68 }, { x: 77, y: 49 }] as const;

export async function generateMetadata({ searchParams }: P): Promise<Metadata> {
  const l = localeFromSearchParams((await searchParams) ?? {});
  return buildPageMetadata({ path: '/gestion-documentaire', locale: l, title: copy[l].metaTitle, description: copy[l].description });
}

function JsonLd({ value }: { value: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(value).replace(/</g, '\\u003c') }} />;
}

export default async function Page({ searchParams }: P) {
  const l = localeFromSearchParams((await searchParams) ?? {});
  const t = copy[l];
  const p = productContent.documents[l];
  const demo = localizedHref('/#demo', l);
  return (
    <V2Shell locale={l} pathname="/gestion-documentaire">
      <JsonLd value={faqJsonLd(p.faq.map((item) => ({ question: item.q, answer: item.a })))} />

      <EditorialHero id="docs-title" label={t.label} title={t.lines} lead={p.intro} photo={{ src: '/images/homepage/ecosystem-documents.webp', side: 'end', position: '55% 50%', mobilePosition: '55% 50%', coverage: 42, mobileRatio: '16 / 11' }}
        actions={<><Button href={demo} surface="dark">{p.cta}</Button><Button href="#documents" variant="ghost" surface="dark">{t.secondary}</Button></>} />

      <PageSection tone="soft" labelledBy="docs-foundation-title">
        <SplitContent ratio="7-5" align="start"
          text={<EditorialBlock id="docs-foundation-title" label={t.foundation} heading={t.foundationTitle}><p>{p.flowTitle}</p></EditorialBlock>}
          media={<ol className={styles.sequence} aria-label={p.flowTitle}>{p.flow.map((step) => <li key={step}>{step}</li>)}</ol>} />
      </PageSection>

      <PageSection tone="white" labelledBy="docs-cycle-title">
        <SplitContent ratio="4-8" order="media-text" align="start" bleed="left"
          text={<div className={styles.stack}><EditorialBlock id="docs-cycle-title" label={t.proof} heading={p.capTitle} /><FeatureIndex layout="steps" label={p.capTitle} items={p.capabilities} /></div>}
          media={<MediaFrame kind="technical" src="/images/solutions/firmes/coro-editeur-hd.webp" alt={t.shotAlt} ratio={2880 / 1437} sizes="(min-width: 68rem) 66vw, 100vw" cartouche={t.shotCartouche} />} />
      </PageSection>

      <PageSection tone="soft" labelledBy="docs-project-title">
        <SplitContent ratio="4-8" align="start"
          text={<div className={styles.stack}><EditorialBlock id="docs-project-title" label={t.project.label} heading={t.project.title}><p>{t.project.text}</p></EditorialBlock><div className={styles.legendBlock}><p className={styles.legendLabel}>{t.onScreen}</p><ul className={styles.legend}>{t.project.legend.map((item) => <li key={item}>{item}</li>)}</ul></div></div>}
          media={<div className={styles.pan} role="region" tabIndex={0} aria-label={t.panLabel}><MediaFrame kind="technical" src="/images/solutions/firmes/coro-projet-hd.webp" alt={t.project.alt} ratio={1440 / 729} sizes="(min-width: 68rem) 760px, 560px" cartouche={t.project.cartouche} /></div>} />
      </PageSection>

      <PageSection tone="navy" id="gain-de-temps" labelledBy="docs-work-title">
        <div className={styles.stack}>
          <EditorialBlock id="docs-work-title" label={t.work.label} heading={t.work.title} />
          <div className={styles.duo}>{t.work.items.map((w) => <section key={w.title}><h3>{w.title}</h3><p>{w.text}</p><MediaFrame kind="technical" src={w.shot.src} alt={w.shot.alt} ratio={w.shot.ratio} sizes="(min-width: 68rem) 600px, 100vw" cartouche={w.shot.cartouche} /></section>)}</div>
        </div>
      </PageSection>

      <PageSection id="documents" tone="white" labelledBy="docs-list-title">
        <div className={styles.stack}>
          <EditorialBlock id="docs-list-title" label={t.docs} heading={t.docsTitle}><p>{t.docsIntro}</p></EditorialBlock>
          <ul className={styles.docs} aria-label={t.docsLabel}>
            {t.docList.map(([code, name, href, available]) => (
              <li key={code} data-available={available ? 'true' : 'false'}>
                <b className={styles.code}>{code}</b>
                <span className={styles.name}>{name}</span>
                <span className={styles.status}>{available ? t.available : t.phase2}</span>
                <a className={styles.guide} href={href} aria-label={`${t.guideFor} ${name}`}>{t.guide}<span aria-hidden="true"> →</span></a>
              </li>
            ))}
          </ul>
        </div>
      </PageSection>

      <PageSection tone="navy" labelledBy="docs-boundary-title">
        <EditorialBlock id="docs-boundary-title" heading={p.boundaryTitle}><p>{p.boundary}</p></EditorialBlock>
      </PageSection>

      <PageSection tone="white" labelledBy="docs-platform-title">
        <div className={styles.stack}>
          <EditorialBlock id="docs-platform-title" label={t.platform} heading={t.platformTitle} />
          <ul className={styles.connect}>
            {p.connections.filter((c) => c.href !== '/gestion-documentaire').map((c) => (
              <li key={c.name}><h3>{c.name}</h3><p>{c.text}</p>{c.href && <a href={localizedHref(c.href, l)} aria-label={`${t.explore} ${c.name}`}>{t.explore}<span aria-hidden="true"> →</span></a>}</li>
            ))}
          </ul>
        </div>
      </PageSection>

      <PageSection tone="soft" labelledBy="docs-faq-title">
        <div className={styles.stack}>
          <EditorialBlock id="docs-faq-title" label={t.faq} heading={t.faqTitle} />
          <Accordion label={t.faqTitle} items={p.faq.map((item, i) => ({ id: `faq-${i}`, question: item.q, answer: item.a }))} />
        </div>
      </PageSection>

      <CTASection id="docs-cta-title" tone="dark" label={t.label} statement={t.ctaStatement} primary={{ label: t.ctaPrimary, href: demo }} />
    </V2Shell>
  );
}
