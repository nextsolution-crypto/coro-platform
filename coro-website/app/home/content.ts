/**
 * Homepage content (refonte du 11 déc. 2026, maquette « Accueil getcoro.io » validée par Mathieu).
 * Règles : chaque section parle aux deux publics (firme-conseil ET gestionnaire / propriétaire / entreprise) ;
 * on ne montre QUE ce qui est livré (aucune mention de PGC, PRA, PUE ni de fonction future) ; aucun nom de
 * client, d'employeur ni de prospect ; sécurité décrite avec les mêmes mots que la page /security (pas de
 * conformité Loi 25 déclarée, pas de « toutes les données au Canada », pas de MFA comme argument).
 * Le gain de 25 à 30 % est une estimation du fondateur sur des mandats réels de PMU, présentée comme telle.
 */
import type { Locale } from '@/lib/site/locale';

const fr = {
  hero: {
    label: 'Plateforme de mesures d’urgence · Québec et Canada',
    title: ['Produire, suivre et prouver la conformité', '— au même endroit.'],
    lead: 'CORO est une plateforme intégrée de gestion des mesures d’urgence et de résilience organisationnelle — de la production des plans jusqu’à l’intervention et à l’amélioration continue.',
    primary: { label: 'Demander une démonstration', href: '/#demo' },
    watchVideo: 'Voir la vidéo (1 min 21)',
    markers: ['Hébergé au Canada', 'Français et anglais', 'En production'],
    shot: {
      src: '/images/solutions/portail-client/coro-portail-network-carte.webp',
      alt: 'Portail client CORO : carte de supervision du parc de bâtiments (CORO Network).',
      bar: 'client.getcoro.io · CORO Network',
      caption: 'Capture réelle du portail client · données de démonstration',
    },
  },
  audiences: {
    label: 'Pour qui',
    heading: 'Deux façons d’utiliser CORO.',
    lead: 'La firme-conseil prépare les plans ; le gestionnaire du bâtiment les utilise au quotidien et pendant l’urgence. CORO relie les deux.',
    explore: 'Explorer',
    doors: [
      { id: 'buildings', kicker: 'Gestionnaires, propriétaires et entreprises', title: 'Vous protégez des bâtiments et leurs occupants.', text: 'Depuis votre portail : savoir qui est présent, déclencher un incident, faire basculer les écrans en mode urgence, tenir la main courante et mesurer votre préparation : avant, pendant et après l’urgence.', links: [
        { label: 'Votre portail client', href: '/portail-client' },
        { label: 'Registre et évacuation', href: '/sentinelle' },
        { label: 'Incident et écrans d’urgence', href: '/coro-incident' },
        { label: 'Poste de sécurité et main courante', href: '/sentinelle#coro-report' },
        { label: 'Indice CORO', href: '/resilience-operationnelle' },
      ] },
      { id: 'advisors', kicker: 'Firmes-conseils en mesures d’urgence', title: 'Vous accompagnez des clients.', text: 'Produisez les PMU, PSI et PCA de vos clients, pilotez vos mandats et vos heures, et donnez à chaque client un portail où il retrouve ses plans approuvés et ses outils d’urgence.', links: [
        { label: 'Gestion documentaire', href: '/gestion-documentaire' },
        { label: 'Projets et mandats', href: '/gestion-de-projets' },
        { label: 'Performance', href: '/performance-objectifs' },
        { label: 'Guides des plans d’urgence', href: '/guides' },
      ] },
    ],
  },
  problem: {
    label: 'Le problème',
    heading: 'Le plan existe. Le jour de l’urgence, il ne sert pas.',
    lead: 'Le problème se vit des deux côtés : chez celui qui produit le plan et chez celui qui doit l’appliquer.',
    sides: [
      { id: 'building', kicker: 'Côté bâtiment — gestionnaires et propriétaires', image: '/images/homepage/problem-people.webp', caption: 'Le jour J : qui est encore à l’intérieur ?', items: [
        { title: 'Le plan dort au classeur', text: 'Approuvé une fois par année, rarement ouvert. Le jour de l’urgence, personne ne le retrouve.' },
        { title: 'Personne ne sait qui est dans le bâtiment', text: 'Employés, visiteurs, entrepreneurs : à l’évacuation, impossible de dire qui manque.' },
        { title: 'L’information est éparpillée', text: 'Contacts, plans, procédures et rapports dans des courriels et des dossiers différents.' },
        { title: 'Difficile de prouver', text: 'Rassembler exercices, corrections et signatures pour l’assureur ou le service incendie prend des jours.' },
      ] },
      { id: 'advisor', kicker: 'Côté firme-conseil', image: '/images/homepage/problem-documents.webp', caption: 'Des heures de mise en page', items: [
        { title: 'La ressaisie', text: 'Les mêmes informations retapées, mises en page et corrigées d’un plan à l’autre.' },
        { title: 'Les versions par courriel', text: 'Corrections, approbations et signatures dispersées : aucune vue de l’avancement.' },
        { title: 'Un client qui veut plus qu’un PDF', text: 'Il veut consulter, approuver et utiliser son plan, pas seulement le recevoir.' },
        { title: 'Tout repose sur une personne', text: 'Quand un conseiller part, ses dossiers et ses rendez-vous sont à reconstruire.' },
      ] },
    ],
    closing: 'CORO relie les deux : la firme produit, le gestionnaire exploite, et chacun voit la même version.',
    closingLink: { label: 'Voir comment', href: '#parcours' },
  },
  journey: {
    label: 'Comment ça marche',
    heading: 'Un seul parcours, du premier brouillon à la preuve.',
    lead: 'La firme-conseil et le gestionnaire travaillent sur le même plan, chacun dans son espace. Chaque étape indique qui la fait.',
    who: { advisor: 'Firme-conseil', building: 'Gestionnaire', both: 'Les deux' },
    steps: [
      { who: 'advisor', title: 'Produire', text: 'Le plan se génère à partir du bâtiment.' },
      { who: 'advisor', title: 'Réviser', text: 'Un collègue relit et approuve.' },
      { who: 'building', title: 'Approuver', text: 'Le client consulte et signe dans son portail.' },
      { who: 'building', title: 'Exploiter', text: 'Registre, incident, écrans, fiche pompiers.' },
      { who: 'both', title: 'Prouver', text: 'Exercices, rapports et journal, au même endroit.' },
      { who: 'both', title: 'Améliorer', text: 'Actions correctives et plan de l’an prochain.' },
    ],
    rows: [
      { who: 'advisor', audience: 'Pour la firme-conseil', range: '01–03 · Produire, réviser, approuver', title: 'Le plan se produit, se révise et se signe au même endroit.', text: 'Configuration du bâtiment, génération du PMU, PSI ou PCA, score de qualité et révision par un collègue. Le client signe dans son portail ; le plan approuvé se verrouille et se reprend l’année suivante.', photo: '/images/homepage/procedures.webp', shot: '/images/solutions/firmes/coro-projet-hd.webp', shotAlt: 'Dossier d’un plan dans CORO : avancement, révision et approbation.', link: { label: 'Gestion documentaire', href: '/gestion-documentaire' } },
      { who: 'building', audience: 'Pour le gestionnaire', range: '04 · Exploiter', title: 'Le jour de l’urgence, le plan sert vraiment.', text: 'Qui est présent, qui manque, quel rôle fait quoi. L’équipe de sécurité déclenche l’incident, suit l’évacuation, bascule les écrans en mode urgence et tient la main courante depuis sa console.', photo: '/images/homepage/incident-response.webp', shot: '/images/solutions/portail-client/coro-portail-console-poste-hd.webp', shotAlt: 'Console du poste de sécurité dans le portail client CORO.', link: { label: 'CORO Incident', href: '/coro-incident' } },
      { who: 'both', audience: 'Pour les deux', range: '05–06 · Prouver et améliorer', title: 'Les pompiers scannent, la preuve se construit seule.', text: 'Un QR temporaire donne aux premiers répondants, sans compte, les personnes à retrouver et les accès. Chaque geste est noté au journal : le gestionnaire a sa preuve, la firme a la matière pour la révision du plan.', photo: '/images/homepage/first-responders.webp', shot: '/images/solutions/qr-intervention/coro-qr-fiche-situation.webp', shotAlt: 'Fiche de situation QR Intervention affichée sur un téléphone.', link: { label: 'QR Intervention', href: '/qr-intervention' } },
    ],
    demoNote: 'Captures réelles · données de démonstration',
  },
  production: {
    label: 'Déjà en production',
    heading: 'Ce n’est pas un projet. La plateforme fonctionne déjà.',
    lead: 'En production sur app.getcoro.io et client.getcoro.io. Tout ce qui est présenté ici est livré et utilisé.',
    advisorStat: { kicker: 'Pour la firme-conseil · Gain de temps', value: '25 à 30 %', text: 'de temps de rédaction en moins par mandat.', note: 'Estimé sur des mandats réels de PMU, du relevé au plan approuvé.' },
    buildingStat: { kicker: 'Pour le gestionnaire', title: 'Un Indice CORO calculé chaque jour, bâtiment par bâtiment.', note: 'Avec la tendance sur 90 jours et les actions à faire en premier.' },
    tableCaption: 'Ce que vous pouvez utiliser dès aujourd’hui',
    columns: ['Fonction', 'Pour qui'],
    who: { advisor: 'Firme-conseil', building: 'Gestionnaire', both: 'Les deux' },
    features: [
      { who: 'advisor', label: 'PMU, PSI, PCA : génération, approbation, PDF bilingue', href: '/gestion-documentaire' },
      { who: 'building', label: 'Signature du client et plans hors ligne', href: '/portail-client' },
      { who: 'building', label: 'Registre d’occupation, borne et évacuation', href: '/sentinelle' },
      { who: 'building', label: 'Incident, alarme incendie, fiche pompiers', href: '/coro-incident' },
      { who: 'building', label: 'Supervision de tout le parc (CORO Network)', href: '/coro-network' },
      { who: 'advisor', label: 'Mandats, temps, capacité et rendement d’équipe', href: '/gestion-de-projets' },
      { who: 'both', label: 'Exercices, rapports, actions correctives', href: '/resilience-operationnelle' },
    ],
  },
  security: {
    label: 'Sécurité et gouvernance',
    heading: 'Vos plans, vos occupants et vos clients, protégés.',
    lead: 'Le gestionnaire confie la liste de ses occupants ; la firme confie les dossiers de ses clients. Voici les réponses que leur service TI va demander.',
    items: [
      { title: 'Hébergé au Canada', text: 'L’infrastructure applicative principale est hébergée dans la région de Toronto.' },
      { title: 'Accès selon le rôle', text: 'Chaque utilisateur a son propre compte ; ses droits suivent ses responsabilités.' },
      { title: 'Organisations cloisonnées', text: 'Les données de chaque firme et de chaque client sont séparées de celles des autres.' },
      { title: 'Tout est tracé', text: 'Actions journalisées, historique des versions, des approbations et des incidents.' },
      { title: 'Communications chiffrées', text: 'Échanges protégés par HTTPS/TLS ; mots de passe stockés sous forme hachée.' },
      { title: 'Sauvegarde et surveillance', text: 'Mécanismes de sauvegarde et disponibilité des principaux services surveillée.' },
    ],
    note: 'CORO tient compte de la Loi 25 et de la LPRPDE dans la conception de ses pratiques.',
    link: { label: 'Voir la page Sécurité', href: '/security' },
  },
  founder: {
    label: 'Conçue par le terrain',
    heading: 'Conçue par quelqu’un qui a été des deux côtés.',
    paragraphs: [
      'CORO a été fondée par un expert-conseil en résilience organisationnelle et mesures d’urgence, actif depuis 25 ans auprès d’organisations publiques et privées, au Canada et à l’international.',
    ],
    advisorLead: 'Côté firme-conseil,',
    advisorText: 'il conçoit des plans de mesures d’urgence, de gestion de crise et de continuité, dirige des mandats complexes et forme des équipes de conseillers.',
    buildingLead: 'Côté bâtiment,',
    buildingText: 'il évalue les risques et anime les formations, exercices et simulations avec ceux qui doivent appliquer les plans.',
    closing: 'CORO réunit ces deux réalités : la méthode de la firme, et ce dont le gestionnaire a besoin le jour où l’alarme sonne.',
    facts: [
      { value: '25 ans', text: 'en résilience et mesures d’urgence' },
      { value: 'Public et privé', text: 'organisations de tous secteurs' },
      { value: 'Canada', text: 'et mandats à l’international' },
    ],
    image: '/images/homepage/drill-exercise.webp',
  },
  demoProof: {
    label: 'Parlons de votre réalité',
    headline: 'Voyez CORO sur un vrai dossier, en 30 minutes.',
    audiences: [
      { lead: 'Gestionnaire :', text: 'on part d’un de vos bâtiments, avec le registre, un incident et la fiche pompiers.' },
      { lead: 'Firme-conseil :', text: 'on produit un PMU de A à Z, jusqu’à la signature du client.' },
    ],
    values: [
      { title: 'Sur vos cas', text: 'Un de vos bâtiments ou un de vos mandats, pas une démo générique.' },
      { title: 'Vos plans repris', text: 'Vos PMU et PSI existants importés dans CORO (Word ou PDF).' },
      { title: 'Un pilote encadré', text: 'On mesure le gain réel avant d’étendre.' },
      { title: 'Hébergé au Canada', text: 'Infrastructure applicative principale dans la région de Toronto.' },
    ],
    stepsLabel: 'Après votre demande',
    steps: [
      'Un appel de 15 minutes pour comprendre vos bâtiments ou vos mandats.',
      'Une démonstration de 30 minutes sur un vrai dossier.',
      'Si ça vous convient, une proposition de pilote.',
    ],
    formLabel: 'Demander une démonstration',
    formHeading: 'Parlons de vos bâtiments, de vos équipes et de vos défis.',
    formSupport: 'Remplissez ce court formulaire et notre équipe vous contactera rapidement pour planifier une démonstration personnalisée.',
  },
  resources: {
    diagnostic: {
      title: 'Votre organisation est-elle réellement prête à faire face à une urgence ?',
      text: "Évaluez votre préparation opérationnelle en huit questions et découvrez vos priorités d'amélioration.",
      cta: { label: 'Évaluer ma préparation', href: '/diagnostic' },
      details: 'Gratuit · Sans inscription · Résultat immédiat',
    },
  },
};

export type HomeContent = typeof fr;

const en: HomeContent = {
  hero: {
    label: 'Emergency management platform · Quebec and Canada',
    title: ['Produce, track and prove compliance', '— in one place.'],
    lead: 'CORO is an integrated emergency management and organizational resilience platform — from plan production to response and continuous improvement. It is built to connect preparedness and operations.',
    primary: { label: 'Request a demonstration', href: '/?lang=en#demo' },
    watchVideo: 'Watch the video (1 min 21)',
    markers: ['Hosted in Canada', 'French and English', 'In production'],
    shot: {
      src: '/images/solutions/portail-client/coro-portail-network-carte.webp',
      alt: 'CORO client portal: portfolio supervision map (CORO Network).',
      bar: 'client.getcoro.io · CORO Network',
      caption: 'Real client portal screenshot · demonstration data',
    },
  },
  audiences: {
    label: 'Who it is for',
    heading: 'Two ways to use CORO.',
    lead: 'The consulting firm prepares the plans; the building manager uses them every day and during an emergency. CORO connects both.',
    explore: 'Explore',
    doors: [
      { id: 'buildings', kicker: 'Managers, owners and organizations', title: 'You protect buildings and their occupants.', text: 'From your portal: know who is present, start an incident, switch screens to emergency mode, keep the security logbook and measure your preparedness: before, during and after an emergency.', links: [
        { label: 'Your client portal', href: '/portail-client' },
        { label: 'Occupancy and evacuation', href: '/sentinelle' },
        { label: 'Incidents and emergency screens', href: '/coro-incident' },
        { label: 'Security desk and logbook', href: '/sentinelle#coro-report' },
        { label: 'CORO Index', href: '/resilience-operationnelle' },
      ] },
      { id: 'advisors', kicker: 'Emergency management consulting firms', title: 'You support clients.', text: 'Produce your clients’ emergency, fire safety and continuity plans, manage mandates and hours, and give each client a portal with their approved plans and emergency tools.', links: [
        { label: 'Document management', href: '/gestion-documentaire' },
        { label: 'Projects and mandates', href: '/gestion-de-projets' },
        { label: 'Performance', href: '/performance-objectifs' },
        { label: 'Emergency plan guides', href: '/guides' },
      ] },
    ],
  },
  problem: {
    label: 'The problem',
    heading: 'The plan exists. On the day of the emergency, it doesn’t help.',
    lead: 'The problem is felt on both sides: by those who produce the plan and by those who have to apply it.',
    sides: [
      { id: 'building', kicker: 'Building side — managers and owners', image: '/images/homepage/problem-people.webp', caption: 'On the day: who is still inside?', items: [
        { title: 'The plan sits in a binder', text: 'Approved once a year, rarely opened. On the day of the emergency, nobody can find it.' },
        { title: 'Nobody knows who is in the building', text: 'Employees, visitors, contractors: during an evacuation, it’s impossible to say who is missing.' },
        { title: 'Information is scattered', text: 'Contacts, plans, procedures and reports spread across emails and folders.' },
        { title: 'Hard to prove', text: 'Gathering exercises, corrections and signatures for the insurer or the fire department takes days.' },
      ] },
      { id: 'advisor', kicker: 'Consulting firm side', image: '/images/homepage/problem-documents.webp', caption: 'Hours of formatting', items: [
        { title: 'Retyping', text: 'The same information retyped, formatted and corrected from one plan to the next.' },
        { title: 'Versions by email', text: 'Corrections, approvals and signatures scattered: no view of progress.' },
        { title: 'A client who wants more than a PDF', text: 'They want to consult, approve and use their plan, not just receive it.' },
        { title: 'Everything rests on one person', text: 'When an advisor leaves, their files and appointments have to be rebuilt.' },
      ] },
    ],
    closing: 'CORO connects both: the firm produces, the manager operates, and everyone sees the same version.',
    closingLink: { label: 'See how', href: '#parcours' },
  },
  journey: {
    label: 'How it works',
    heading: 'One journey, from the first draft to the evidence.',
    lead: 'The consulting firm and the manager work on the same plan, each in their own space. Every step shows who does it.',
    who: { advisor: 'Consulting firm', building: 'Manager', both: 'Both' },
    steps: [
      { who: 'advisor', title: 'Produce', text: 'The plan is generated from the building.' },
      { who: 'advisor', title: 'Review', text: 'A colleague reviews and approves.' },
      { who: 'building', title: 'Approve', text: 'The client consults and signs in their portal.' },
      { who: 'building', title: 'Operate', text: 'Registry, incident, screens, fire department sheet.' },
      { who: 'both', title: 'Prove', text: 'Exercises, reports and log, in one place.' },
      { who: 'both', title: 'Improve', text: 'Corrective actions and next year’s plan.' },
    ],
    rows: [
      { who: 'advisor', audience: 'For the consulting firm', range: '01–03 · Produce, review, approve', title: 'The plan is produced, reviewed and signed in one place.', text: 'Building configuration, generation of the emergency, fire safety or continuity plan, quality score and peer review. The client signs in their portal; the approved plan is locked and carried over to the next year.', photo: '/images/homepage/procedures.webp', shot: '/images/solutions/firmes/coro-projet-hd.webp', shotAlt: 'A plan file in CORO: progress, review and approval.', link: { label: 'Document management', href: '/gestion-documentaire' } },
      { who: 'building', audience: 'For the manager', range: '04 · Operate', title: 'On the day of the emergency, the plan actually works.', text: 'Who is present, who is missing, which role does what. The security team starts the incident, follows the evacuation, switches screens to emergency mode and keeps the logbook from its console.', photo: '/images/homepage/incident-response.webp', shot: '/images/solutions/portail-client/coro-portail-console-poste-hd.webp', shotAlt: 'Security desk console in the CORO client portal.', link: { label: 'CORO Incident', href: '/coro-incident' } },
      { who: 'both', audience: 'For both', range: '05–06 · Prove and improve', title: 'Firefighters scan, the evidence builds itself.', text: 'A temporary QR code gives first responders, without an account, the people to find and the access points. Every action is logged: the manager has their evidence, the firm has what it needs to revise the plan.', photo: '/images/homepage/first-responders.webp', shot: '/images/solutions/qr-intervention/coro-qr-fiche-situation.webp', shotAlt: 'QR Intervention situation sheet on a phone.', link: { label: 'QR Intervention', href: '/qr-intervention' } },
    ],
    demoNote: 'Real screenshots · demonstration data',
  },
  production: {
    label: 'Already in production',
    heading: 'This is not a project. The platform already works.',
    lead: 'In production on app.getcoro.io and client.getcoro.io. Everything shown here is delivered and in use.',
    advisorStat: { kicker: 'For the consulting firm · Time saved', value: '25 to 30%', text: 'less writing time per mandate.', note: 'Estimated on real emergency plan mandates, from site survey to approved plan.' },
    buildingStat: { kicker: 'For the manager', title: 'A CORO Index calculated daily, building by building.', note: 'With the 90-day trend and the actions to tackle first.' },
    tableCaption: 'What you can use today',
    columns: ['Feature', 'For'],
    who: { advisor: 'Consulting firm', building: 'Manager', both: 'Both' },
    features: [
      { who: 'advisor', label: 'Emergency, fire safety and continuity plans: generation, approval, bilingual PDF', href: '/gestion-documentaire' },
      { who: 'building', label: 'Client signature and offline plans', href: '/portail-client' },
      { who: 'building', label: 'Occupancy registry, kiosk and evacuation', href: '/sentinelle' },
      { who: 'building', label: 'Incident, fire alarm, fire department sheet', href: '/coro-incident' },
      { who: 'building', label: 'Whole-portfolio supervision (CORO Network)', href: '/coro-network' },
      { who: 'advisor', label: 'Mandates, time, capacity and team performance', href: '/gestion-de-projets' },
      { who: 'both', label: 'Exercises, reports, corrective actions', href: '/resilience-operationnelle' },
    ],
  },
  security: {
    label: 'Security and governance',
    heading: 'Your plans, your occupants and your clients, protected.',
    lead: 'The manager entrusts the list of occupants; the firm entrusts its clients’ files. Here are the answers their IT team will ask for.',
    items: [
      { title: 'Hosted in Canada', text: 'The primary application infrastructure is hosted in the Toronto region.' },
      { title: 'Role-based access', text: 'Each user has their own account; their rights follow their responsibilities.' },
      { title: 'Separated organizations', text: 'Each firm’s and each client’s data is kept separate from the others.' },
      { title: 'Everything is traced', text: 'Logged actions, history of versions, approvals and incidents.' },
      { title: 'Encrypted communications', text: 'Exchanges protected by HTTPS/TLS; passwords stored in hashed form.' },
      { title: 'Backup and monitoring', text: 'Backup mechanisms, and availability of the main services is monitored.' },
    ],
    note: 'CORO takes Quebec’s Law 25 and PIPEDA into account in the design of its practices.',
    link: { label: 'See the Security page', href: '/security?lang=en' },
  },
  founder: {
    label: 'Built from the field',
    heading: 'Built by someone who has been on both sides.',
    paragraphs: [
      'CORO was founded by an organizational resilience and emergency management consultant with 25 years of experience with public and private organizations, in Canada and internationally.',
    ],
    advisorLead: 'On the consulting side,',
    advisorText: 'he designs emergency, crisis management and continuity plans, leads complex mandates and trains teams of advisors.',
    buildingLead: 'On the building side,',
    buildingText: 'he assesses risks and runs training, exercises and simulations with the people who have to apply the plans.',
    closing: 'CORO brings both realities together: the firm’s method, and what the manager needs the day the alarm goes off.',
    facts: [
      { value: '25 years', text: 'in resilience and emergency management' },
      { value: 'Public and private', text: 'organizations in every sector' },
      { value: 'Canada', text: 'and international mandates' },
    ],
    image: '/images/homepage/drill-exercise.webp',
  },
  demoProof: {
    label: 'Let’s talk about your reality',
    headline: 'See CORO on a real file, in 30 minutes.',
    audiences: [
      { lead: 'Manager:', text: 'we start from one of your buildings, with the registry, an incident and the fire department sheet.' },
      { lead: 'Consulting firm:', text: 'we produce an emergency plan from A to Z, up to the client’s signature.' },
    ],
    values: [
      { title: 'On your cases', text: 'One of your buildings or one of your mandates, not a generic demo.' },
      { title: 'Your plans carried over', text: 'Your existing plans imported into CORO (Word or PDF).' },
      { title: 'A supervised pilot', text: 'We measure the real gain before expanding.' },
      { title: 'Hosted in Canada', text: 'Primary application infrastructure in the Toronto region.' },
    ],
    stepsLabel: 'After your request',
    steps: [
      'A 15-minute call to understand your buildings or your mandates.',
      'A 30-minute demonstration on a real file.',
      'If it suits you, a pilot proposal.',
    ],
    formLabel: 'Request a demonstration',
    formHeading: 'Let’s talk about your buildings, your teams and your challenges.',
    formSupport: 'Fill out this short form and our team will reach out quickly to plan a personalized demonstration.',
  },
  resources: {
    diagnostic: {
      title: 'Is your organization truly ready to face an emergency?',
      text: 'Assess your operational preparedness in eight questions and discover your improvement priorities.',
      cta: { label: 'Assess my preparedness', href: '/diagnostic?lang=en' },
      details: 'Free · No registration · Immediate result',
    },
  },
};

export function getHomeContent(locale: Locale): HomeContent {
  return locale === 'en' ? en : fr;
}
