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
 * CORO Ops (page publiée le 12 déc. 2026). Les captures montrent les vrais écrans
 * de l'éditeur de protocoles, du tableau « Qui fait quoi » et de la page « Mon
 * étape », alimentés par des données de démonstration (exercice de démonstration,
 * aucun incident réel).
 */
const SHOTS = '/images/solutions/coro-ops';

const copy = {
  fr: {
    metaTitle: 'CORO Ops : les procédures du plan d’urgence deviennent des actions assignées et tracées',
    description: 'CORO Ops transforme les procédures du plan approuvé en protocoles exécutables : chaque rôle reçoit son étape, le poste voit qui fait quoi en direct et chaque geste est tracé.',
    eyebrow: 'CORO Ops',
    lines: ['Le plan dit qui fait quoi.', 'CORO Ops le fait arriver.'],
    lead: 'Les procédures du plan de mesures d’urgence approuvé deviennent des protocoles : un couloir par rôle, les étapes dans l’ordre écrit, des accusés de réception et des escalades. Au déclenchement, chaque membre de l’équipe d’urgence reçoit son étape et le poste suit tout en direct.',
    demo: 'Demander une démonstration', incident: 'Découvrir CORO Incident',
    flowLabel: 'Du plan à l’action', flowTitle: 'Trois temps, une seule chaîne',
    flow: [
      { title: 'Généré à partir du plan', text: 'Chaque procédure du PMU, du PSI ou du PCA approuvé devient un protocole, rôle par rôle. La firme ajuste, une autre personne approuve : rien n’entre en service sans double contrôle.' },
      { title: 'Chacun reçoit son étape', text: 'Au déclenchement, l’étape va au membre présent du bon rôle, par courriel ou SMS, en français et en anglais. Il répond « Je m’en occupe », puis « C’est fait ».' },
      { title: 'Le poste voit qui fait quoi', text: 'Le tableau montre chaque étape, la personne assignée, l’accusé et l’escalade. Le journal et le rapport d’incident se construisent seuls.' },
    ],
    editorLabel: 'L’éditeur de protocoles', editorTitle: 'Le plan, rôle par rôle, dans l’ordre',
    editorLead: 'Capture du vrai écran de CORO, alimenté par des données de démonstration. Glissez une étape pour la déplacer ou changer de rôle, ajoutez une condition (exercice, étage d’origine connu, rôle présent) ou une attente.',
    editorShot: { src: 'coro-ops-editeur.webp', ratio: 1463 / 812, alt: 'Éditeur de protocoles CORO Ops (interface en français, données de démonstration) : protocole d’alarme incendie d’une tour de bureaux, un couloir par rôle de l’équipe d’urgence, condition « S’agit-il d’un exercice ? », accusés de 2 minutes et réglages d’une étape avec sa version anglaise.', cartouche: ['CORO Ops', 'Éditeur', 'Capture'] as const },
    liveLabel: 'Pendant l’incident', liveTitle: 'Une étape à la fois, et tout le monde le voit',
    board: { title: 'Au poste : qui fait quoi', text: 'Chaque rôle, chaque étape, son état et la personne qui la fait. Un membre sans téléphone rapporte par radio : la console confirme en un geste.', src: 'coro-ops-qui-fait-quoi.webp', ratio: 511 / 713, alt: 'Tableau « Qui fait quoi » d’un exercice de démonstration (interface en français, données de démonstration) : étapes du surveillant de sortie et du responsable de secteur, en cours, faites ou à venir ; étape confirmée par radio, bouton « Confirmé par radio ».', cartouche: ['CORO Ops', 'En direct', 'Capture'] as const },
    phone: { title: 'Sur le téléphone : mon étape', text: 'Un lien, sans compte : la consigne en français et en anglais, « Je m’en occupe », « C’est fait » ou « Je ne peux pas ».', src: 'coro-ops-mon-etape.webp', ratio: 578 / 653, alt: 'Page « Mon étape » sur un téléphone (interface en français et en anglais, données de démonstration) : exercice, consigne bilingue et boutons « Je m’en occupe », « C’est fait » et « Je ne peux pas ».', cartouche: ['CORO Ops', 'Mon étape', 'Capture'] as const },
    fieldLabel: 'Pensé pour le terrain', fieldTitle: 'Ce qui arrive vraiment pendant une urgence',
    field: [
      { title: 'Personne n’est là ?', text: 'L’étape va au suppléant présent, sinon à la console du poste, marquée « À déléguer ». Rien ne reste bloqué en silence.' },
      { title: '« Je ne peux pas »', text: 'Le membre cède l’étape d’un geste : elle passe tout de suite au suivant du même rôle, avec son propre lien.' },
      { title: 'Pas de téléphone, une radio', text: 'Les membres en relais radio voient leurs étapes arriver à la console. Le poste confirme ce qu’il entend, et un rappel s’affiche après 10 minutes sans nouvelles.' },
      { title: 'Menace active : en silence', text: 'Le bouton panique se déclenche en un geste, puis le protocole prend le relais, sans aucun avis aux téléphones : un téléphone qui sonne peut trahir une cachette.' },
      { title: 'Français et anglais', text: 'Étapes, avis et page « Mon étape » arrivent dans les deux langues, à partir du texte anglais du plan.' },
      { title: 'Une preuve honnête', text: 'Qui a fait quoi, à quelle heure, confirmé par qui. Une étape faite ne se décoche pas : un superviseur la rouvre, avec un motif au journal.' },
    ],
    pcaTitle: 'Aussi pour la continuité des activités',
    pca: 'Les fiches du PCA validé deviennent les routines de la cellule de crise : l’activation du PCA lance d’office la fiche d’activation, les autres se lancent à la demande et se cochent à la console.',
    platform: 'Branché sur', platformTitle: 'Rien à ressaisir le jour de l’incident',
    platformLead: 'CORO Ops relie ce que CORO connaît déjà du bâtiment, de ses plans et des personnes présentes.', explore: 'Explorer',
    sources: [
      { name: 'Plans d’urgence', text: 'Les procédures par rôle du plan approuvé, et leur texte anglais.', href: '/documents/plan-mesures-urgence-pmu' },
      { name: 'CORO Sentinelle', text: 'Qui est présent, avec quel rôle d’urgence, titulaire ou suppléant.', href: '/sentinelle' },
      { name: 'CORO Incident', text: 'Le déclenchement, le journal, la pré-alerte du panneau et le bouton panique.', href: '/coro-incident' },
      { name: 'QR Intervention', text: 'La fiche des pompiers, alimentée par la même situation en direct.', href: '/qr-intervention' },
    ],
    faqLabel: 'FAQ', faqTitle: 'Questions fréquentes',
    faq: [
      { q: 'Faut-il réécrire nos procédures ?', a: 'Non. Les protocoles sont tirés des procédures du plan approuvé, rôle par rôle et dans l’ordre écrit. Vous les ajustez ensuite si besoin.' },
      { q: 'Qui peut modifier un protocole ?', a: 'La firme-conseil le prépare et l’approuve. Le client peut ajouter des étapes, des conditions et des délais sans retirer ni réécrire les étapes du plan. Toute version modifiée est approuvée par une autre personne.' },
      { q: 'Les membres doivent-ils installer une application ?', a: 'Non. Ils reçoivent un lien par courriel ou SMS qui ouvre leur étape dans le navigateur, sans compte. Un membre sans téléphone peut être suivi en relais radio par la console.' },
      { q: 'Que se passe-t-il si personne ne répond ?', a: 'Sans prise en charge dans le délai prévu, l’étape passe au membre présent suivant du même rôle, puis à la console du poste et, si le protocole le prévoit, au responsable du bâtiment.' },
      { q: 'Peut-on l’essayer sans risque ?', a: 'Oui. Un exercice suit exactement le même protocole, chaque avis porte la mention « EXERCICE / DRILL », et l’exécution des protocoles s’active client par client.' },
    ],
    statement: 'Le bon geste, par la bonne personne, au bon moment — et la preuve qu’il a été fait.',
  },
  en: {
    metaTitle: 'CORO Ops: emergency plan procedures become assigned, tracked actions',
    description: 'CORO Ops turns the approved plan’s procedures into executable protocols: each role receives its step, the desk sees who is doing what in real time and every action is recorded.',
    eyebrow: 'CORO Ops',
    lines: ['The plan says who does what.', 'CORO Ops makes it happen.'],
    lead: 'The procedures of the approved emergency plan become protocols: one lane per role, the steps in the written order, acknowledgements and escalations. When an incident is triggered, each emergency team member receives their step and the desk follows everything live.',
    demo: 'Request a demonstration', incident: 'Explore CORO Incident',
    flowLabel: 'From plan to action', flowTitle: 'Three moments, one chain',
    flow: [
      { title: 'Generated from the plan', text: 'Each procedure of the approved ERP, fire safety plan or BCP becomes a protocol, role by role. The firm adjusts, another person approves: nothing goes live without a second check.' },
      { title: 'Everyone receives their step', text: 'When triggered, the step goes to the present member with the right role, by email or SMS, in French and English. They answer “I’m on it”, then “Done”.' },
      { title: 'The desk sees who does what', text: 'The board shows each step, the assigned person, the acknowledgement and the escalation. The log and the incident report build themselves.' },
    ],
    editorLabel: 'The protocol editor', editorTitle: 'The plan, role by role, in order',
    editorLead: 'Screenshot of CORO’s real screen, filled with demonstration data. Drag a step to move it or change its role, add a condition (drill, known floor of origin, role present) or a wait.',
    editorShot: { src: 'coro-ops-editeur.webp', ratio: 1463 / 812, alt: 'CORO Ops protocol editor (French interface shown, demonstration data): fire alarm protocol for an office tower, one lane per emergency team role, “Is this a drill?” condition, 2-minute acknowledgements and a step’s settings with its English version.', cartouche: ['CORO Ops', 'Editor', 'Screenshot'] as const },
    liveLabel: 'During the incident', liveTitle: 'One step at a time, and everyone can see it',
    board: { title: 'At the desk: who does what', text: 'Every role, every step, its status and who is doing it. A member without a phone reports by radio: the console confirms in one gesture.', src: 'coro-ops-qui-fait-quoi.webp', ratio: 511 / 713, alt: '“Who does what” board during a demonstration drill (French interface shown, demonstration data): exit warden and sector warden steps, in progress, done or upcoming; a step confirmed by radio, “Confirmed by radio” button.', cartouche: ['CORO Ops', 'Live', 'Screenshot'] as const },
    phone: { title: 'On the phone: my step', text: 'A link, no account: the instruction in French and English, “I’m on it”, “Done” or “I can’t do it”.', src: 'coro-ops-mon-etape.webp', ratio: 578 / 653, alt: '“My step” page on a phone (French and English interface, demonstration data): drill, bilingual instruction and the “I’m on it”, “Done” and “I can’t do it” buttons.', cartouche: ['CORO Ops', 'My step', 'Screenshot'] as const },
    fieldLabel: 'Built for the field', fieldTitle: 'What really happens during an emergency',
    field: [
      { title: 'Nobody there?', text: 'The step goes to the present alternate, otherwise to the security desk console, marked “To delegate”. Nothing stays silently stuck.' },
      { title: '“I can’t do it”', text: 'The member hands the step over in one gesture: it goes straight to the next person in the same role, with their own link.' },
      { title: 'No phone, a radio', text: 'Members on radio relay see their steps arrive at the console. The desk confirms what it hears, and a reminder appears after 10 minutes without news.' },
      { title: 'Active threat: silently', text: 'The panic button triggers in one gesture, then the protocol takes over, with no alert to phones: a ringing phone can give away a hiding place.' },
      { title: 'French and English', text: 'Steps, alerts and the “My step” page arrive in both languages, from the plan’s English text.' },
      { title: 'Honest evidence', text: 'Who did what, at what time, confirmed by whom. A completed step cannot be unchecked: a supervisor reopens it, with a reason in the log.' },
    ],
    pcaTitle: 'For business continuity too',
    pca: 'The validated BCP’s procedures become the crisis team’s routines: activating the BCP automatically launches the activation procedure, the others are launched on demand and checked off at the console.',
    platform: 'Connected to', platformTitle: 'Nothing to re-enter on the day of the incident',
    platformLead: 'CORO Ops connects what CORO already knows about the building, its plans and the people present.', explore: 'Explore',
    sources: [
      { name: 'Emergency plans', text: 'The approved plan’s procedures by role, and their English text.', href: '/documents/plan-mesures-urgence-pmu' },
      { name: 'CORO Sentinelle', text: 'Who is present, with which emergency role, primary or alternate.', href: '/sentinelle' },
      { name: 'CORO Incident', text: 'The trigger, the log, the alarm panel pre-alert and the panic button.', href: '/coro-incident' },
      { name: 'QR Response', text: 'The firefighters’ sheet, fed by the same live situation.', href: '/qr-intervention' },
    ],
    faqLabel: 'FAQ', faqTitle: 'Frequently asked questions',
    faq: [
      { q: 'Do we have to rewrite our procedures?', a: 'No. The protocols are taken from the approved plan’s procedures, role by role and in the written order. You then adjust them if needed.' },
      { q: 'Who can change a protocol?', a: 'The consulting firm prepares and approves it. The client can add steps, conditions and delays without removing or rewriting the plan’s steps. Every changed version is approved by another person.' },
      { q: 'Do members need to install an app?', a: 'No. They receive a link by email or SMS that opens their step in the browser, without an account. A member without a phone can be followed on radio relay by the console.' },
      { q: 'What happens if nobody answers?', a: 'Without acknowledgement within the set delay, the step goes to the next present member in the same role, then to the security desk console and, if the protocol says so, to the building manager.' },
      { q: 'Can we try it safely?', a: 'Yes. A drill follows exactly the same protocol, every alert is marked “EXERCICE / DRILL”, and protocol execution is switched on client by client.' },
    ],
    statement: 'The right action, by the right person, at the right time — and the proof that it was done.',
  },
} as const satisfies Record<Locale, unknown>;

export async function generateMetadata({ searchParams }: P): Promise<Metadata> {
  const l = localeFromSearchParams((await searchParams) ?? {});
  return buildPageMetadata({ path: '/coro-ops', locale: l, title: copy[l].metaTitle, description: copy[l].description });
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
    <V2Shell locale={l} pathname="/coro-ops">
      <JsonLd value={faqJsonLd(t.faq.map((item) => ({ question: item.q, answer: item.a })))} />

      <EditorialHero id="ops-title" label={t.eyebrow} title={t.lines} lead={t.lead} photo={{ src: '/website-v2/incident/incident-command.webp', side: 'end', position: '55% 50%', mobilePosition: '55% 50%', coverage: 42, mobileRatio: '4 / 5' }}
        actions={<><Button href={demo} surface="dark">{t.demo}</Button><Button href={incident} variant="ghost" surface="dark">{t.incident}</Button></>} />

      <PageSection tone="white" labelledBy="ops-flow-title">
        <div className={styles.stack}>
          <EditorialBlock id="ops-flow-title" label={t.flowLabel} heading={t.flowTitle} />
          <ol className={styles.steps} aria-label={t.flowTitle}>
            {t.flow.map((s) => <li key={s.title}><h3>{s.title}</h3><p>{s.text}</p></li>)}
          </ol>
        </div>
      </PageSection>

      <PageSection tone="soft" labelledBy="ops-editor-title">
        <div className={styles.stack}>
          <EditorialBlock id="ops-editor-title" label={t.editorLabel} heading={t.editorTitle}><p>{t.editorLead}</p></EditorialBlock>
          <div className={styles.wide} tabIndex={0} role="region" aria-label={t.editorTitle}>
            <MediaFrame kind="technical" src={`${SHOTS}/${t.editorShot.src}`} alt={t.editorShot.alt} ratio={t.editorShot.ratio} sizes="(min-width: 80rem) 1200px, 100vw" cartouche={t.editorShot.cartouche} />
          </div>
        </div>
      </PageSection>

      <PageSection tone="white" labelledBy="ops-live-title">
        <div className={styles.stack}>
          <EditorialBlock id="ops-live-title" label={t.liveLabel} heading={t.liveTitle} />
          <div className={styles.pair}>
            <figure>
              <MediaFrame kind="technical" src={`${SHOTS}/${t.board.src}`} alt={t.board.alt} ratio={t.board.ratio} sizes="(min-width: 60rem) 448px, 90vw" cartouche={t.board.cartouche} />
              <figcaption><strong>{t.board.title}</strong>{t.board.text}</figcaption>
            </figure>
            <figure>
              <MediaFrame kind="technical" src={`${SHOTS}/${t.phone.src}`} alt={t.phone.alt} ratio={t.phone.ratio} sizes="(min-width: 60rem) 448px, 90vw" cartouche={t.phone.cartouche} />
              <figcaption><strong>{t.phone.title}</strong>{t.phone.text}</figcaption>
            </figure>
          </div>
        </div>
      </PageSection>

      <PageSection tone="soft" labelledBy="ops-field-title">
        <div className={styles.stack}>
          <EditorialBlock id="ops-field-title" label={t.fieldLabel} heading={t.fieldTitle} />
          <ul className={styles.objects}>
            {t.field.map((f) => <li key={f.title}><h3>{f.title}</h3><p>{f.text}</p></li>)}
          </ul>
        </div>
      </PageSection>

      <PageSection tone="navy" labelledBy="ops-pca-title">
        <SplitContent ratio="5-7" align="center" text={<EditorialBlock id="ops-pca-title" heading={t.pcaTitle} />} media={<p className={styles.rights}>{t.pca}</p>} />
      </PageSection>

      <PageSection tone="white" labelledBy="ops-platform-title">
        <div className={styles.stack}>
          <EditorialBlock id="ops-platform-title" label={t.platform} heading={t.platformTitle}><p>{t.platformLead}</p></EditorialBlock>
          <ul className={styles.connect}>
            {t.sources.map((c) => (
              <li key={c.name}><h3>{c.name}</h3><p>{c.text}</p><a href={localizedHref(c.href, l)} aria-label={`${t.explore} ${c.name}`}>{t.explore}<span aria-hidden="true"> →</span></a></li>
            ))}
          </ul>
        </div>
      </PageSection>

      <PageSection tone="soft" labelledBy="ops-faq-title">
        <div className={styles.stack}>
          <EditorialBlock id="ops-faq-title" label={t.faqLabel} heading={t.faqTitle} />
          <Accordion label={t.faqTitle} items={t.faq.map((item, i) => ({ id: `faq-${i}`, question: item.q, answer: item.a }))} />
        </div>
      </PageSection>

      <CTASection id="ops-cta-title" tone="dark" label={t.eyebrow} statement={t.statement} primary={{ label: t.demo, href: demo }} secondary={{ label: t.incident, href: incident }} />
    </V2Shell>
  );
}
