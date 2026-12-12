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
import { localeFromSearchParams, localizedHref } from '@/lib/site/locale';
import { buildPageMetadata } from '@/lib/site/seo';
import styles from './page.module.css';

type P = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

/** Incident capabilities depend on permissions, configuration and the agreed scope of service. */
const LOGIN = 'https://client.getcoro.io/login';

const copy = {
  metaTitle: 'Gestion d’incident : activation, chronologie et rapport',
  description: 'CORO Incident relie le déclenchement, la mobilisation de l’équipe d’urgence, le journal horodaté, l’information pour les intervenants et le rapport d’incident.',
  label: 'CORO Incident',
  lines: ['Quand l’incident commence,', 'chaque action compte.'],
  lead: 'Quand un événement devient un incident actif, CORO fige le contexte, mobilise l’équipe, tient la chronologie, donne aux intervenants l’information utile et conserve le rapport.',
  demo: 'Demander une démonstration', access: 'Accéder à CORO Client',
  types: ['Fumée', 'Alerte incendie', 'Alarme incendie', 'Fuite de gaz', 'Menace active', 'Urgence médicale', 'Gaz toxique', 'Colis suspect', 'Coupure de courant', 'Matières dangereuses', 'Alerte à la bombe', 'Batterie au lithium', 'Inondation', 'Vents violents', 'Autre situation'],
  s1: { n: '01', label: 'Un événement devient un incident', title: 'Un type d’incident, une procédure.', text: 'Un utilisateur autorisé déclenche l’incident en choisissant son type. Chacun des 15 types est relié à une procédure : les étapes du coordonnateur sont capturées au déclenchement.' },
  trigger: { label: 'Trois façons de déclencher', title: 'Un geste, une alarme ou le portail.', text: 'L’incident ne part pas toujours d’un ordinateur. CORO le déclenche depuis le portail, depuis le bouton panique ou directement depuis le panneau d’alarme incendie du bâtiment.',
    items: [
      { title: 'Bouton panique', text: 'Une menace active se déclenche en un geste : message bilingue « fuyez, sinon cachez-vous », consigne de composer le 911 une fois en sécurité, puis avis au responsable du bâtiment, au contact corporatif et aux membres de l’équipe d’urgence présents.' },
      { title: 'Panneau d’alarme incendie relié', text: 'Chaque bâtiment reçoit une adresse sécurisée appelée par le boîtier relais du panneau, installé par votre entrepreneur en alarme incendie. Alerte de première étape : pré-alerte. Alarme générale : incident et évacuation. Une pré-alerte non annulée devient une alarme générale après 45 secondes.' },
      { title: 'Alarme à une ou deux étapes', text: 'Chaque bâtiment est réglé selon son système : alarme directe, ou alerte puis alarme générale, avec dénombrement par étage ou par locataire et responsables d’étage.' },
      { title: 'Boîtier sous surveillance', text: 'Le boîtier relais envoie un signe de vie toutes les 15 minutes. S’il se tait plus de 40 minutes, les responsables du bâtiment sont avisés, puis informés de son retour.' },
    ] },
  s2: { n: '02', label: 'Le contexte est figé au déclenchement', title: 'Qui est là et qui peut agir, à cet instant.', text: 'Au déclenchement, CORO enregistre l’équipe d’urgence mobilisable du bâtiment, avec ses rôles, et, lorsque le bâtiment utilise CORO Sentinelle, la liste des personnes inscrites comme présentes. Cette photo reste dans le dossier de l’incident.', sent: 'En savoir plus sur CORO Sentinelle' },
  s3: { n: '03', label: 'Mobiliser et agir', title: 'Chacun reçoit sa tâche.', text: 'Le coordonnateur dispose des étapes de la procédure, à cocher au fil de l’intervention. Les membres de l’équipe mobilisable reçoivent leur tâche et confirment leur prise en charge.',
    items: ['Courriel aux personnes désignées', 'SMS, seulement pour les personnes qui ont donné leur consentement', 'Une liste de tâches par rôle, avec un suivi de l’avancement'] },
  s4: { n: '04', label: 'Chaque action alimente la chronologie', title: 'Une chronologie, du premier signal au retour d’expérience.', lead: 'Chaque étape laisse une trace dans le dossier de l’incident.' },
  steps: [
    ['Activation', 'Un utilisateur autorisé déclenche l’incident; son type et sa procédure liée sont enregistrés.'],
    ['Mobilisation', 'L’équipe d’urgence mobilisable est avisée et reçoit ses tâches.'],
    ['Action', 'Le coordonnateur coche les étapes de la procédure; les membres confirment leur prise en charge.'],
    ['Mise à jour', 'Des notes s’ajoutent au journal, avec l’heure et l’auteur; l’incident peut être marqué comme contenu.'],
    ['Clôture', 'L’incident est résolu, avec ses notes de clôture.'],
    ['Rapport', 'Un rapport PDF reprend l’identification, la chronologie, les occupants au déclenchement, la procédure et le retour d’expérience.'],
    ['Retour d’expérience', 'L’organisation consigne ce qui a fonctionné, ce qu’il faut améliorer et ses recommandations.'],
  ] as const,
  s5: { n: '05', label: 'L’information utile à l’intervention', title: 'Un lien d’intervention sécurisé.', text: 'À chaque incident correspond un lien d’intervention sécurisé, qui ne demande aucun compte. Il donne accès à l’information essentielle sur le bâtiment et sur l’incident. Il n’est valide que tant que l’incident est actif, et les consultations sont comptées.',
    items: ['Peut être envoyé par courriel aux destinataires choisis', 'Cesse de fonctionner quand l’incident n’est plus actif'],
    alt: 'Fiche d’intervention CORO (interface en français) : point de rassemblement, accès, protection incendie, matières dangereuses, coupures d’utilités et personnes nécessitant une assistance.',
    cartouche: ['CORO Incident · Fiche d’intervention', 'Information pour les intervenants', 'Capture d’écran'] as const,
    panLabel: 'Capture d’écran, défilable horizontalement', onScreen: 'Sur cet écran',
    legend: ['Point de rassemblement', 'Accès', 'Protection incendie', 'Matières dangereuses', 'Coupures d’utilités', 'Personnes nécessitant une assistance'] },
  s6: { n: '06', label: 'Clôturer et rapporter', title: 'Le rapport garde la trace de ce qui s’est passé.', text: 'Une fois l’incident résolu, un rapport PDF se génère depuis son dossier. Il reprend l’identification, la chronologie horodatée, les occupants au déclenchement, l’équipe mobilisée, le déroulement de la procédure et le retour d’expérience.' },
  display: { label: 'CORO Display — les écrans du bâtiment', title: 'Les écrans passent en mode urgence avec l’incident.', text: 'En temps normal, les écrans CORO Display affichent le plan d’évacuation approuvé du bâtiment. Dès qu’un incident réel ou un exercice est déclenché, ils basculent seuls en mode urgence, sans manipulation sur place.', items: ['Bascule automatique au déclenchement d’un incident ou d’un exercice', 'Chaque écran confirme la réception, et la confirmation est inscrite au journal de l’incident', 'Fin d’un exercice : retour automatique à l’affichage normal', 'Fin d’une urgence réelle : levée confirmée par deux personnes', 'Écran sans signal depuis 10 minutes : le responsable du bâtiment est averti'] },
  s7: { n: '07', label: 'Apprendre et corriger', title: 'Le rapport dit ce qui s’est passé. Le retour d’expérience dit ce qui change.',
    text: 'Le retour d’expérience est un formulaire du dossier de l’incident. Les actions correctives peuvent ensuite être suivies : responsable, échéance et statut.',
    rex: ['Ce qui a bien fonctionné', 'Points à améliorer', 'Recommandations', 'Actions correctives proposées'], rexLabel: 'Les quatre rubriques du retour d’expérience' },
  extra: [
    { title: 'Mode exercice', text: 'Un exercice se déclenche comme un incident, mais ses messages sont préfixés [EXERCICE] et les occupants ne sont pas avisés. L’équipe d’urgence, elle, l’est.' },
    { title: 'Incidents simultanés', text: 'Plusieurs incidents peuvent être actifs en même temps, chacun avec son propre journal, ses tâches et son rapport.' },
  ],
  eco: 'Cette partie de la plateforme', explore: 'Explorer',
  links: [
    { name: 'Résilience opérationnelle', text: 'Le cadre organisationnel : l’indice de résilience, l’organisation d’urgence et la boucle de retour d’expérience.', href: '/resilience-operationnelle' },
    { name: 'Sentinelle', text: 'Le registre de présence (option) dont la liste est figée au déclenchement.', href: '/sentinelle' },
    { name: 'CORO Ops', text: 'Les procédures du plan deviennent des étapes assignées à chaque rôle, suivies en direct et tracées.', href: '/coro-ops' },
    { name: 'QR Intervention', text: 'La fiche des pompiers : situation en direct et informations du bâtiment, sans compte, le temps de l’incident.', href: '/qr-intervention' },
  ],
  resources: {
    label: 'Ressources', title: 'Approfondir la préparation à l’incident.',
    items: [
      { title: 'Équipe d’urgence : comment savoir qui est réellement disponible dans le bâtiment ?', text: 'Une équipe complète sur papier ne l’est pas toujours au moment d’intervenir.', href: '/blog/equipe-urgence-disponible-batiment' },
      { title: 'Exercice sur table : comment tester un plan d’urgence sans interrompre les opérations ?', text: 'Répéter les décisions et les communications avant qu’un incident réel ne les demande.', href: '/blog/exercice-sur-table-tester-plan-urgence' },
      { title: 'Comment identifier les lacunes dans son organisation des mesures d’urgence ?', text: 'Repérer les écarts, puis suivre les correctifs qui en découlent.', href: '/blog/identifier-lacunes-organisation-mesures-urgence' },
    ],
  },
  faqTitle: 'Questions fréquentes',
  faq: [
    ['Combien de types d’incidents CORO prend-il en charge?', 'Quinze types, de la fumée à l’inondation, plus une catégorie « autre situation ». Chacun est relié à une procédure.'],
    ['Qui est avisé quand un incident est déclenché?', 'L’équipe d’urgence mobilisable reçoit ses tâches par courriel, et par SMS lorsqu’elle a donné son consentement. Les employés inscrits comme présents peuvent être avisés par courriel, sauf en mode exercice.'],
    ['Un exercice avertit-il les occupants?', 'Non. En mode exercice, les messages sont préfixés [EXERCICE] et seuls l’équipe d’urgence et les responsables sont avisés.'],
    ['Le panneau d’alarme incendie peut-il déclencher l’incident?', 'Oui, lorsque le bâtiment a un boîtier relais branché au panneau. L’alerte de première étape crée une pré-alerte et l’alarme générale crée l’incident et l’évacuation. Le boîtier est installé par votre entrepreneur en alarme incendie.'],
    ['Peut-on gérer plusieurs incidents en même temps?', 'Oui. Chaque incident a son propre journal, ses tâches et son rapport.'],
    ['Jusqu’à quand le lien d’intervention fonctionne-t-il?', 'Tant que l’incident est actif. Quand il est résolu ou annulé, le lien n’est plus valide.'],
    ['Le rapport garantit-il la conformité réglementaire?', 'Non. Le rapport documente l’incident; les exigences applicables dépendent de votre organisation et demeurent sous sa responsabilité.'],
  ] as const,
  statement: 'Quand l’incident commence, chaque action compte.',
  support: 'Découvrez comment CORO Incident garde le contexte, la chronologie et l’information utile au même endroit.',
};

const english = {
  metaTitle: 'Incident management: activation, timeline and reporting',
  description: 'CORO Incident connects activation, emergency team tasks, timestamped records, responder information and incident reporting.',
  label: 'CORO Incident', lines: ['When an incident starts,', 'every action matters.'],
  lead: 'When an event becomes an active incident, CORO captures the context, supports team coordination, records the timeline and keeps information and reporting together.',
  demo: 'Request a demonstration', access: 'Access CORO Client',
  types: ['Smoke', 'Fire alert', 'Fire alarm', 'Gas leak', 'Active threat', 'Medical emergency', 'Toxic gas', 'Suspicious package', 'Power outage', 'Hazardous materials', 'Bomb threat', 'Lithium battery', 'Flooding', 'High winds', 'Other situation'],
  s1: { n: '01', label: 'An event becomes an incident', title: 'An incident type and its procedure.', text: 'An authorized user selects an incident type. Each of the 15 types is linked to a procedure, with coordinator steps captured at activation.' },
  trigger: { label: 'Three ways to start', title: 'A gesture, an alarm or the portal.', text: 'An incident does not always start at a computer. CORO starts it from the portal, from the panic button or directly from the building’s fire alarm panel.',
    items: [
      { title: 'Panic button', text: 'An active threat starts in one gesture: a bilingual “get out, otherwise hide” message, the instruction to call 911 once safe, then notices to the building manager, the corporate contact and the emergency team members present.' },
      { title: 'Connected fire alarm panel', text: 'Each building receives a secure address called by the panel’s relay box, installed by your fire alarm contractor. First-stage alert: pre-alert. General alarm: incident and evacuation. A pre-alert that is not cancelled becomes a general alarm after 45 seconds.' },
      { title: 'One-stage or two-stage alarm', text: 'Each building is set up for its system: direct alarm, or alert then general alarm, with accountability by floor or by tenant and floor wardens.' },
      { title: 'Relay box under supervision', text: 'The relay box sends a heartbeat every 15 minutes. If it is silent for more than 40 minutes, the building’s managers are notified, then told when it is back.' },
    ] },
  s2: { n: '02', label: 'Context captured at activation', title: 'Who is registered and who can act at that moment.', text: 'CORO captures the building’s available emergency team, including roles, and, when the building uses CORO Sentinelle, the people registered as present. This snapshot stays in the incident record.', sent: 'Learn about CORO Sentinelle' },
  s3: { n: '03', label: 'Mobilize and act', title: 'Tasks for each role.', text: 'The coordinator follows the procedure steps. Available team members receive their tasks through configured channels and acknowledge them.', items: ['Email to designated recipients', 'SMS only for recipients who have consented', 'Role-based tasks and progress tracking'] },
  s4: { n: '04', label: 'Actions build the timeline', title: 'A timeline from activation to lessons learned.', lead: 'Each step contributes to the incident record.' },
  steps: [
    ['Activation', 'An authorized user activates the incident; its type and linked procedure are recorded.'],
    ['Mobilization', 'The available emergency team is notified and receives its tasks through configured channels.'],
    ['Action', 'The coordinator checks procedure steps and team members acknowledge their assignments.'],
    ['Update', 'Notes include time and author; the incident can be marked as contained.'],
    ['Closure', 'The incident is resolved with closing notes.'],
    ['Report', 'A PDF brings together identification, timeline, occupants at activation, procedure and lessons learned.'],
    ['Lessons learned', 'The organization records what worked, what needs improvement and its recommendations.'],
  ] as const,
  s5: { n: '05', label: 'Information for responders', title: 'A protected intervention link.', text: 'An incident has a bearer link that gives its holder access to essential building and incident information without an account. It remains valid only while the incident is active, and views are counted. Share it only with intended recipients.', items: ['Can be emailed to selected recipients when the channel is enabled', 'Stops working when the incident is no longer active'],
    alt: 'CORO responder information sheet (French interface shown): assembly point, access, fire protection, hazardous materials, utility shut-offs and people requiring assistance.',
    cartouche: ['CORO Incident · Responder information', 'Information for responders', 'French interface shown'] as const,
    panLabel: 'Screenshot, horizontally scrollable', onScreen: 'On this screen', legend: ['Assembly point', 'Access', 'Fire protection', 'Hazardous materials', 'Utility shut-offs', 'People requiring assistance'] },
  s6: { n: '06', label: 'Close and report', title: 'Keep a record of what happened.', text: 'After resolution, a PDF report can be generated from the incident. It includes identification, the timestamped timeline, occupants at activation, the team, procedure progress and lessons learned.' },
  display: { label: 'CORO Display — building screens', title: 'Screens switch to emergency mode with the incident.', text: 'In normal operation, CORO Display screens show the building’s approved evacuation plan. As soon as a real incident or an exercise starts, they switch to emergency mode on their own, with no action needed on site.', items: ['Automatic switch when an incident or exercise starts', 'Each screen confirms receipt, and the confirmation is written to the incident log', 'End of an exercise: automatic return to normal display', 'End of a real emergency: release confirmed by two people', 'Screen silent for 10 minutes: the building manager is alerted'] },
  s7: { n: '07', label: 'Learn and improve', title: 'The report records events. Lessons learned inform change.', text: 'The incident record includes a lessons-learned form. Corrective actions can then be tracked with an owner, due date and status.', rex: ['What worked well', 'Areas for improvement', 'Recommendations', 'Proposed corrective actions'], rexLabel: 'Four lessons-learned sections' },
  extra: [
    { title: 'Exercise mode', text: 'Exercise messages are marked [EXERCISE]. Occupants are not notified, but the emergency team and responsible staff may receive communications through enabled channels. Plan exercises accordingly.' },
    { title: 'Simultaneous incidents', text: 'Several incidents can be active, each with its own record, tasks and report.' },
  ],
  eco: 'This part of the platform', explore: 'Explore',
  links: [
    { name: 'Operational resilience', text: 'Preparedness, the resilience index, emergency roles and lessons learned.', href: '/resilience-operationnelle' },
    { name: 'Sentinelle', text: 'The occupancy register (option) captured at incident activation.', href: '/sentinelle' },
    { name: 'CORO Ops', text: 'The plan’s procedures become steps assigned to each role, followed live and recorded.', href: '/coro-ops' },
    { name: 'QR Response', text: 'The firefighters’ sheet: live situation and building information, no account, for the duration of the incident.', href: '/qr-intervention' },
  ],
  resources: { label: 'Resources', title: 'Explore incident preparedness.', items: [
    { title: 'How to know which emergency team members are available', text: 'A team complete on paper may not be complete when needed.', href: '/blog/equipe-urgence-disponible-batiment' },
    { title: 'Testing an emergency plan with a tabletop exercise', text: 'Practise decisions and communications before an incident.', href: '/blog/exercice-sur-table-tester-plan-urgence' },
    { title: 'Finding gaps in emergency preparedness', text: 'Identify gaps and track corrective actions.', href: '/blog/identifier-lacunes-organisation-mesures-urgence' },
  ] },
  faqTitle: 'Frequently asked questions',
  faq: [
    ['How many incident types are supported?', 'Fifteen categories, including an “other situation” category. Each is linked to a procedure.'],
    ['Who receives notifications?', 'Recipients depend on roles, configuration and enabled channels. SMS requires consent. External communications are subject to separate activation and acceptance.'],
    ['Does an exercise notify occupants?', 'Not through the exercise occupant-notification flow. The emergency team and responsible staff can still be notified through enabled channels.'],
    ['Can the fire alarm panel start the incident?', 'Yes, when the building has a relay box connected to the panel. A first-stage alert creates a pre-alert and a general alarm creates the incident and the evacuation. The relay box is installed by your fire alarm contractor.'],
    ['Can several incidents be managed at once?', 'Yes. Each has its own record, tasks and report.'],
    ['When does the intervention link expire?', 'It works only while the incident is active. It is no longer valid once resolved or cancelled.'],
    ['Does a report guarantee regulatory compliance?', 'No. It documents the incident; the organization remains responsible for applicable requirements.'],
  ] as const,
  statement: 'When an incident starts, every action matters.', support: 'See how CORO Incident keeps context, actions and reporting together.',
};
const translations = { fr: copy, en: english };
const interfaceCopy = {
  fr: { types: 'Types d’incidents', people: 'Personnes inscrites comme présentes', snapshot: 'Liste figée', team: 'Équipe d’urgence mobilisable', roles: 'Rôles inclus', report: 'Le rapport est le dossier de l’incident, mis en forme.', extra: 'Deux capacités complémentaires.', eco: 'Incident, dans la plateforme.' },
  en: { types: 'Incident types', people: 'People registered as present', snapshot: 'Captured list', team: 'Available emergency team', roles: 'Roles included', report: 'The report presents the incident record.', extra: 'Two complementary capabilities.', eco: 'Incident within the platform.' },
};

export async function generateMetadata({ searchParams }: P): Promise<Metadata> {
  const requested = localeFromSearchParams((await searchParams) ?? {});
  const copy = translations[requested];
  return buildPageMetadata({ path: '/coro-incident', locale: requested, title: copy.metaTitle, description: copy.description });
}

function JsonLd({ value }: { value: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(value).replace(/</g, '\\u003c') }} />;
}

export default async function Page({ searchParams }: P) {
  const l = localeFromSearchParams((await searchParams) ?? {});
  const t = translations[l];
  const ui = interfaceCopy[l];
  const demo = localizedHref('/#demo', l);
  return (
    <V2Shell locale={l} pathname="/coro-incident">
      <JsonLd value={faqJsonLd(t.faq.map(([q, a]) => ({ question: q, answer: a })))} />
      <EditorialHero id="incident-title" label={t.label} title={t.lines} lead={t.lead}
        photo={{ src: '/website-v2/sentinel/first-responders-arrival.webp', side: 'end', position: '30% 50%', mobilePosition: '30% 50%', coverage: 55, mobileRatio: '16 / 11' }}
        actions={<><Button href={demo} surface="dark">{t.demo}</Button><Button href={LOGIN} variant="ghost" surface="dark" external>{t.access}</Button></>} />

      <PageSection tone="white" labelledBy="incident-s1-title">
        <div className={styles.stack}>
          <MediaFrame src="/website-v2/incident/incident-building.webp" alt="" ratio={1672 / 941} aspect="21 / 9" position="50% 40%" sizes="(min-width: 80rem) 1240px, 100vw" />
          <SplitContent ratio="5-7" align="start"
            text={<EditorialBlock id="incident-s1-title" label={`${t.s1.n} — ${t.s1.label}`} heading={t.s1.title}><p>{t.s1.text}</p></EditorialBlock>}
            media={<ul className={styles.types} aria-label={ui.types}>{t.types.map((x) => <li key={x}>{x}</li>)}</ul>} />
        </div>
      </PageSection>

      <PageSection tone="navy" id="declenchement" labelledBy="incident-trigger-title">
        <div className={styles.stack}>
          <EditorialBlock id="incident-trigger-title" label={t.trigger.label} heading={t.trigger.title}><p>{t.trigger.text}</p></EditorialBlock>
          <div className={styles.columns}>{t.trigger.items.map((e) => <section key={e.title}><h3>{e.title}</h3><p>{e.text}</p></section>)}</div>
        </div>
      </PageSection>

      <PageSection tone="soft" labelledBy="incident-s2-title">
        <SplitContent ratio="7-5" align="start"
          text={<EditorialBlock id="incident-s2-title" label={`${t.s2.n} — ${t.s2.label}`} heading={t.s2.title}><p>{t.s2.text}</p><p><a className={styles.link} href={localizedHref('/sentinelle', l)}>{t.s2.sent}<span aria-hidden="true"> →</span></a></p></EditorialBlock>}
          media={<dl className={styles.snap}><div><dt>{ui.people}</dt><dd>{ui.snapshot}</dd></div><div><dt>{ui.team}</dt><dd>{ui.roles}</dd></div></dl>} />
      </PageSection>

      <PageSection tone="white" labelledBy="incident-s3-title">
        <SplitContent ratio="4-8" align="start"
          text={<div className={styles.stack}><EditorialBlock id="incident-s3-title" label={`${t.s3.n} — ${t.s3.label}`} heading={t.s3.title}><p>{t.s3.text}</p></EditorialBlock><ul className={styles.plain}>{t.s3.items.map((x) => <li key={x}>{x}</li>)}</ul></div>}
          media={<MediaFrame src="/website-v2/incident/incident-command.webp" alt="" ratio={1.5} sizes="(min-width: 68rem) 760px, 100vw" />} />
      </PageSection>

      <PageSection tone="navy" labelledBy="incident-s4-title">
        <div className={styles.stack}>
          <EditorialBlock id="incident-s4-title" label={`${t.s4.n} — ${t.s4.label}`} heading={t.s4.title}><p>{t.s4.lead}</p></EditorialBlock>
          <ol className={styles.timeline}>{t.steps.map(([name, text], i) => <li key={name}><span className={styles.dot} aria-hidden="true">{String(i + 1).padStart(2, '0')}</span><h3>{name}</h3><p>{text}</p></li>)}</ol>
        </div>
      </PageSection>

      <PageSection tone="soft" labelledBy="incident-s5-title">
        <SplitContent order="media-text" ratio="5-7" align="start"
          media={<div className={styles.stack}><div className={styles.pan} role="region" tabIndex={0} aria-label={t.s5.panLabel}><MediaFrame kind="technical" src="/alert/fiche_intervention.webp" alt={t.s5.alt} ratio={1} sizes="(min-width: 68rem) 640px, 560px" cartouche={t.s5.cartouche} /></div><div className={styles.legendBlock}><p className={styles.kicker}>{t.s5.onScreen}</p><ul className={styles.legend}>{t.s5.legend.map((x) => <li key={x}>{x}</li>)}</ul></div></div>}
          text={<div className={styles.stack}><EditorialBlock id="incident-s5-title" label={`${t.s5.n} — ${t.s5.label}`} heading={t.s5.title}><p>{t.s5.text}</p></EditorialBlock><ul className={styles.plain}>{t.s5.items.map((x) => <li key={x}>{x}</li>)}</ul></div>} />
      </PageSection>

      <PageSection tone="white" labelledBy="incident-s6-title">
        <SplitContent ratio="5-7" align="start"
          text={<EditorialBlock id="incident-s6-title" label={`${t.s6.n} — ${t.s6.label}`} heading={t.s6.title}><p>{t.s6.text}</p></EditorialBlock>}
          media={<p className={styles.statement}>{ui.report}</p>} />
      </PageSection>

      <PageSection tone="navy" id="coro-display" labelledBy="incident-display-title">
        <SplitContent ratio="5-7" align="start"
          text={<EditorialBlock id="incident-display-title" label={t.display.label} heading={t.display.title}><p>{t.display.text}</p></EditorialBlock>}
          media={<ul className={styles.plain}>{t.display.items.map((x) => <li key={x}>{x}</li>)}</ul>} />
      </PageSection>

      <PageSection tone="soft" labelledBy="incident-s7-title">
        <div className={styles.stack}>
          <SplitContent ratio="5-7" align="start"
            text={<EditorialBlock id="incident-s7-title" label={`${t.s7.n} — ${t.s7.label}`} heading={t.s7.title}><p>{t.s7.text}</p></EditorialBlock>}
            media={<div className={styles.stack}><p className={styles.kicker}>{t.s7.rexLabel}</p><ol className={styles.rex}>{t.s7.rex.map((x) => <li key={x}>{x}</li>)}</ol></div>} />
          <MediaFrame src="/website-v2/incident/normal-operations.webp" alt="" ratio={1.5} aspect="16 / 9" position="50% 0%" sizes="(min-width: 80rem) 1240px, 100vw" />
        </div>
      </PageSection>

      <PageSection tone="white" labelledBy="incident-extra-title">
        <div className={styles.stack}>
          <EditorialBlock id="incident-extra-title" heading={ui.extra} />
          <div className={styles.columns}>{t.extra.map((e) => <section key={e.title}><h3>{e.title}</h3><p>{e.text}</p></section>)}</div>
        </div>
      </PageSection>

      <PageSection tone="soft" labelledBy="incident-eco-title">
        <div className={styles.stack}>
          <EditorialBlock id="incident-eco-title" label={t.eco} heading={ui.eco} />
          <ul className={styles.connect}>{t.links.map((c) => <li key={c.name}><h3>{c.name}</h3><p>{c.text}</p><a href={localizedHref(c.href, l)} aria-label={`${t.explore} ${c.name}`}>{t.explore}<span aria-hidden="true"> →</span></a></li>)}</ul>
        </div>
      </PageSection>

      <PageSection tone="white" density="compact" labelledBy="incident-res-title">
        <div className={styles.stack}>
          <EditorialBlock id="incident-res-title" label={t.resources.label} heading={t.resources.title} />
          <ul className={styles.resources}>{t.resources.items.map((r) => <li key={r.href}><h3><a href={localizedHref(r.href, l)}>{r.title}</a></h3><p>{r.text}</p></li>)}</ul>
        </div>
      </PageSection>

      <PageSection tone="white" labelledBy="incident-faq-title">
        <div className={styles.stack}>
          <EditorialBlock id="incident-faq-title" label="FAQ" heading={t.faqTitle} />
          <Accordion label={t.faqTitle} items={t.faq.map(([q, a], i) => ({ id: `faq-${i}`, question: q, answer: a }))} />
        </div>
      </PageSection>

      <CTASection id="incident-cta-title" tone="dark" label={t.label} statement={t.statement} support={t.support} primary={{ label: t.demo, href: demo }} secondary={{ label: t.access, href: LOGIN }} />
    </V2Shell>
  );
}
