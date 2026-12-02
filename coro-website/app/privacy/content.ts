import type { Locale } from '@/lib/site/locale';

/**
 * /privacy content — MIG-06, mise à jour Loi 25 du 2 décembre 2026 (responsable désigné, fournisseurs et lieux de
 * traitement, intelligence artificielle, modules Sentinelle / Population / Display, conservation pour le compte des
 * clients). Les titres de section restent ceux de tests/fixtures/privacy-baseline.json.
 */
export type LegalSection = { readonly title: string; readonly paragraphs?: readonly string[]; readonly bullets?: readonly string[]; readonly contact?: boolean };
export type LegalContent = {
  readonly metaTitle: string; readonly metaDescription: string; readonly title: string; readonly eyebrow: string;
  readonly updated: string; readonly intro: string; readonly sections: readonly LegalSection[];
  readonly contactLabel: string;
  /** Titre du responsable de la protection des renseignements personnels, affiché avec son adresse dédiée. */
  readonly officerTitle?: string;
};

const LAST_UPDATED_FR = '2 décembre 2026';
const LAST_UPDATED_EN = 'December 2, 2026';

const fr: LegalContent = {
  metaTitle: 'Politique de confidentialité CORO | Protection des données',
  metaDescription: 'Consultez la politique de confidentialité de CORO et découvrez comment la plateforme protège, utilise, conserve et gère les renseignements personnels.',
  title: 'Politique de confidentialité',
  eyebrow: 'Protection des renseignements personnels',
  updated: `Dernière mise à jour : ${LAST_UPDATED_FR}`,
  intro: 'CORO accorde une grande importance à la protection des renseignements personnels. La présente politique explique, de manière transparente, quels renseignements peuvent être recueillis lorsque vous visitez notre site Web, demandez une démonstration ou utilisez la plateforme CORO, pourquoi ils sont utilisés, avec qui ils peuvent être communiqués et quels sont vos droits.',
  contactLabel: 'Responsable de la protection des renseignements personnels',
  officerTitle: 'Mathieu Montaroux, propriétaire de CORO',
  sections: [
    { title: '1. Portée de la politique', paragraphs: [
      'La présente politique s’applique aux renseignements personnels recueillis dans le cadre de l’exploitation de CORO, plateforme SaaS exploitée sous le nom CORO par Mathieu Montaroux, entreprise individuelle immatriculée au Registraire des entreprises du Québec, NEQ 2282543935. Elle couvre notamment le site getcoro.io, la plateforme app.getcoro.io, nos formulaires, nos communications et nos services de soutien.',
      'Un renseignement personnel est un renseignement qui concerne une personne physique et qui permet, directement ou indirectement, de l’identifier.',
    ] },
    { title: '2. Renseignements que nous pouvons recueillir', paragraphs: ['Selon votre interaction avec CORO, nous pouvons recueillir les catégories de renseignements suivantes :'], bullets: [
      'Renseignements d’identification et de contact, comme le nom, l’adresse courriel, le numéro de téléphone, le titre ou la fonction professionnelle et l’organisation représentée.',
      'Renseignements liés à un compte, comme l’adresse courriel de connexion, le rôle utilisateur, les préférences de langue et les paramètres du compte.',
      'Contenu professionnel saisi dans la plateforme, notamment les renseignements liés aux projets, bâtiments, plans, procédures, documents, commentaires, révisions et approbations.',
      'Renseignements transmis lorsque vous communiquez avec nous, demandez une démonstration, du soutien ou des renseignements.',
      'Données techniques et de sécurité nécessaires au fonctionnement du service, comme l’adresse IP, les journaux de connexion et d’activité, les informations sur le navigateur ou l’appareil et les événements de sécurité.',
      'Renseignements administratifs ou de facturation lorsque ceux-ci sont nécessaires à la gestion d’un abonnement ou d’une relation commerciale.',
      'Selon les modules activés par l’organisation cliente : registre de présence d’un bâtiment (nom, entreprise, personne visitée, raison et heures de la visite, saisis à la borne CORO Sentinelle), coordonnées des membres de l’équipe d’urgence, inscriptions aux alertes Sentinelle Population (numéro de mobile et preuve de consentement) et journaux d’affichage des écrans CORO Display.',
      'Données d’utilisation des messages, comme le nombre de SMS envoyés par bâtiment et par incident, utilisées pour la facturation; le contenu des SMS n’y est pas conservé.',
    ] },
    { title: '3. Pourquoi nous utilisons ces renseignements', paragraphs: ['Nous utilisons les renseignements personnels uniquement pour des fins déterminées et légitimes liées à nos activités et à la fourniture de CORO.'], bullets: [
      'Créer, administrer et sécuriser les comptes utilisateurs.',
      'Fournir les fonctionnalités de la plateforme et permettre la gestion des projets et documents.',
      'Répondre aux demandes de démonstration, d’information, de soutien et de service.',
      'Gérer les abonnements, les relations clients et, lorsqu’applicable, la facturation.',
      'Maintenir la sécurité, prévenir les accès non autorisés, diagnostiquer les incidents et assurer la fiabilité de la plateforme.',
      'Améliorer l’expérience utilisateur, la performance et les fonctionnalités de CORO.',
      'Respecter nos obligations légales, réglementaires, contractuelles et de tenue de dossiers.',
    ] },
    { title: '4. Consentement', paragraphs: [
      'Lorsque la loi l’exige, CORO obtient un consentement valide avant de recueillir, d’utiliser ou de communiquer des renseignements personnels. Le consentement demandé est adapté à la nature et à la sensibilité des renseignements ainsi qu’aux fins poursuivies.',
      'Vous pouvez retirer votre consentement lorsque la loi le permet, sous réserve des obligations légales ou contractuelles applicables et d’un préavis raisonnable.',
    ] },
    { title: '5. Renseignements professionnels contenus dans les projets', paragraphs: [
      'Les organisations clientes peuvent saisir dans CORO des renseignements nécessaires à leurs projets et documents. Dans ce contexte, le client demeure responsable de s’assurer qu’il dispose des autorisations nécessaires pour transmettre à CORO les renseignements personnels qu’il choisit d’intégrer à la plateforme.',
      'CORO traite ces renseignements pour fournir le service demandé, selon les paramètres du compte, les instructions du client et les obligations applicables.',
    ] },
    { title: '6. Communication à des tiers et fournisseurs', paragraphs: [
      'CORO ne vend pas les renseignements personnels. Nous pouvons toutefois faire appel à des fournisseurs de services qui nous aident à exploiter, sécuriser, maintenir ou soutenir la plateforme. Ces fournisseurs ne reçoivent que les renseignements nécessaires à l’exécution de leurs fonctions et sont assujettis aux mesures contractuelles ou autres protections appropriées.',
      'Nos principaux fournisseurs sont : DigitalOcean (hébergement de la plateforme, des fichiers et des sauvegardes, centre de données de Toronto, Canada); Brevo (envoi des courriels et des SMS, Union européenne); Anthropic (traitement par intelligence artificielle, États-Unis); Formspree (formulaires de demande du site, États-Unis).',
      'Des renseignements peuvent également être communiqués lorsque la loi l’exige, pour répondre à une ordonnance valide, protéger nos droits, prévenir une fraude ou un incident de sécurité, ou dans le cadre d’une opération commerciale autorisée par la loi.',
    ] },
    { title: '6A. Messages texte et consentement SMS', paragraphs: [
      'Lorsque vous choisissez de recevoir des messages texte de CORO ou de Sentinelle Population, nous recueillons votre numéro de téléphone mobile, vos choix d’abonnement, la version du consentement présenté, la date et la source de votre consentement ainsi que les événements nécessaires à la livraison et au désabonnement.',
      'Les données d’adhésion SMS et le consentement SMS ne sont ni vendus ni communiqués à des tiers ou à des sociétés affiliées à des fins de marketing ou de promotion.',
      'Ils peuvent être traités uniquement par les fournisseurs de services nécessaires à la transmission, à la sécurité et à l’exploitation du service, sous réserve de protections appropriées.',
    ] },
    { title: '7. Hébergement et localisation des données', paragraphs: [
      'La plateforme, ses bases de données, ses fichiers et ses sauvegardes sont hébergés au Canada, dans un centre de données situé à Toronto (Ontario), donc à l’extérieur du Québec. Certains services nécessaires au fonctionnement de la plateforme traitent toutefois des renseignements à l’extérieur du Canada : l’envoi des courriels et des SMS (Union européenne) et les fonctions d’intelligence artificielle (États-Unis).',
      'Intelligence artificielle : les fonctions CORO AI (questions sur les documents et sources admissibles), le générateur de procédures, la traduction automatique des documents et l’assistante Sophie du site Web transmettent le texte nécessaire à la demande à notre fournisseur d’intelligence artificielle, aux États-Unis. Ce texte peut contenir des renseignements personnels lorsque les documents ou la question en contiennent. Il sert uniquement à produire la réponse demandée; selon les conditions de notre fournisseur, il n’est pas utilisé pour entraîner ses modèles. Aucune décision n’est prise à votre sujet uniquement par un traitement automatisé : les réponses sont des aides que les utilisateurs vérifient.',
      'Lorsque des renseignements personnels doivent être communiqués ou traités à l’extérieur du Québec, CORO effectue les évaluations requises et met en place les mesures de protection appropriées conformément à la législation applicable.',
    ] },
    { title: '8. Mesures de sécurité', paragraphs: [
      'CORO applique des mesures administratives, techniques et organisationnelles raisonnables afin de protéger les renseignements personnels contre la perte, le vol, l’accès, l’utilisation, la communication ou la modification non autorisés.',
      'Ces mesures comprennent notamment des contrôles d’accès, le chiffrement des communications, la protection des comptes, la journalisation, des sauvegardes et des mécanismes de surveillance. Aucun système ne pouvant offrir une sécurité absolue, nos mesures sont revues et adaptées en fonction des risques et de l’évolution de la plateforme.',
    ] },
    { title: '9. Conservation et destruction', paragraphs: [
      'Les renseignements personnels sont conservés uniquement pendant la période nécessaire aux fins pour lesquelles ils ont été recueillis, pour fournir les services, respecter nos obligations contractuelles et légales, résoudre les différends ou protéger nos droits.',
      'À la fin de la période de conservation applicable, les renseignements sont détruits de façon sécuritaire ou anonymisés lorsque la loi le permet et lorsque l’anonymisation répond aux exigences applicables.',
      'Les renseignements saisis dans un module d’une organisation cliente, comme le registre de présence d’un bâtiment, sont conservés pour le compte de cette organisation, selon ses règles de conservation et pendant la durée de son abonnement, puis détruits ou remis à sa demande.',
    ] },
    { title: '10. Témoins de connexion et technologies similaires', paragraphs: [
      'Le site Web et la plateforme peuvent utiliser des témoins de connexion ou des technologies similaires nécessaires au fonctionnement, à la sécurité, à la gestion des sessions et aux préférences de l’utilisateur.',
      'Lorsque des témoins non essentiels nécessitant un consentement sont utilisés, les choix appropriés sont présentés à l’utilisateur conformément aux exigences applicables. Les paramètres du navigateur peuvent également permettre de contrôler certains témoins.',
    ] },
    { title: '11. Vos droits', paragraphs: [
      'Sous réserve des exceptions prévues par la loi, vous pouvez demander l’accès aux renseignements personnels que CORO détient à votre sujet et demander leur rectification s’ils sont inexacts, incomplets ou équivoques.',
      'Selon la législation applicable, vous pouvez également disposer d’autres droits, notamment relativement au retrait du consentement, à la cessation de diffusion, à la désindexation ou à la portabilité de certains renseignements informatisés.',
    ] },
    { title: '12. Incidents de confidentialité', paragraphs: [
      'CORO maintient un processus de gestion des incidents de confidentialité. Lorsqu’un incident présente un risque de préjudice sérieux ou lorsqu’une notification est autrement requise par la loi, CORO prend les mesures nécessaires, avise les personnes et autorités concernées lorsque requis et conserve les registres prévus par la législation applicable.',
    ] },
    { title: '13. Responsable de la protection des renseignements personnels', paragraphs: [
      'Toute question, demande d’accès, demande de rectification, demande relative à vos droits ou plainte concernant la protection des renseignements personnels peut être adressée au Responsable de la protection des renseignements personnels de CORO :',
    ], contact: true },
    { title: '14. Modifications de la politique', paragraphs: [
      'CORO peut modifier la présente politique afin de refléter l’évolution de ses pratiques, de ses services ou des exigences légales. La version en vigueur est celle publiée sur cette page et la date de la dernière mise à jour est indiquée au début du document.',
    ] },
    { title: '15. Lois applicables', paragraphs: [
      'CORO traite les renseignements personnels conformément aux lois applicables en matière de protection de la vie privée, notamment la Loi sur la protection des renseignements personnels dans le secteur privé du Québec et, lorsqu’elle s’applique, la Loi sur la protection des renseignements personnels et les documents électroniques du Canada.',
    ] },
  ],
};

const en: LegalContent = {
  metaTitle: 'CORO Privacy Policy | Data Protection',
  metaDescription: 'Read CORO’s privacy policy and learn how the platform protects, uses, retains and manages personal information.',
  title: 'Privacy Policy',
  eyebrow: 'Personal information protection',
  updated: `Last updated: ${LAST_UPDATED_EN}`,
  intro: 'CORO places great importance on protecting personal information. This policy explains, transparently, what information may be collected when you visit our website, request a demonstration or use the CORO platform, why it is used, with whom it may be shared and what rights you have.',
  contactLabel: 'Privacy Officer',
  officerTitle: 'Mathieu Montaroux, owner of CORO',
  sections: [
    { title: '1. Scope of this policy', paragraphs: [
      'This policy applies to personal information collected in connection with the operation of CORO, a SaaS platform operated under the CORO trade name by Mathieu Montaroux, a sole proprietorship registered with the Québec Enterprise Register, NEQ 2282543935. It applies in particular to getcoro.io, app.getcoro.io, our forms, communications and support services.',
      'Personal information is information about an identifiable individual, whether the individual can be identified directly or indirectly.',
    ] },
    { title: '2. Information we may collect', paragraphs: ['Depending on how you interact with CORO, we may collect the following categories of information:'], bullets: [
      'Identification and contact information such as name, email address, telephone number, professional title or role and represented organization.',
      'Account information such as login email, user role, language preferences and account settings.',
      'Professional content entered into the platform, including information relating to projects, buildings, plans, procedures, documents, comments, reviews and approvals.',
      'Information provided when you contact us, request a demonstration, support or information.',
      'Technical and security data necessary to operate the service, such as IP address, login and activity logs, browser or device information and security events.',
      'Administrative or billing information where required to manage a subscription or commercial relationship.',
      'Depending on the modules enabled by the client organization: building presence register (name, company, person visited, reason and times of the visit, entered at the CORO Sentinelle kiosk), emergency team contact information, Sentinelle Population alert registrations (mobile number and proof of consent) and CORO Display screen logs.',
      'Message usage data, such as the number of SMS sent per building and per incident, used for billing; SMS content is not kept there.',
    ] },
    { title: '3. Why we use this information', paragraphs: ['We use personal information only for identified and legitimate purposes related to our activities and the delivery of CORO.'], bullets: [
      'Create, administer and secure user accounts.',
      'Provide platform features and allow projects and documents to be managed.',
      'Respond to demonstration, information, support and service requests.',
      'Manage subscriptions, customer relationships and, where applicable, billing.',
      'Maintain security, prevent unauthorized access, diagnose incidents and ensure platform reliability.',
      'Improve the user experience, performance and functionality of CORO.',
      'Meet legal, regulatory, contractual and record-keeping obligations.',
    ] },
    { title: '4. Consent', paragraphs: [
      'Where required by law, CORO obtains valid consent before collecting, using or disclosing personal information. Consent is adapted to the nature and sensitivity of the information and the purposes involved.',
      'You may withdraw consent where permitted by law, subject to applicable legal or contractual obligations and reasonable notice.',
    ] },
    { title: '5. Professional information contained in projects', paragraphs: [
      'Customer organizations may enter information required for their projects and documents into CORO. In this context, the customer remains responsible for ensuring it has the necessary authority to provide CORO with any personal information it chooses to include in the platform.',
      'CORO processes that information to provide the requested service, according to account settings, customer instructions and applicable obligations.',
    ] },
    { title: '6. Disclosure to third parties and service providers', paragraphs: [
      'CORO does not sell personal information. We may, however, use service providers that help us operate, secure, maintain or support the platform. Those providers receive only the information necessary to perform their functions and are subject to appropriate contractual or other safeguards.',
      'Our main providers are: DigitalOcean (hosting of the platform, files and backups, Toronto data centre, Canada); Brevo (email and SMS delivery, European Union); Anthropic (artificial intelligence processing, United States); Formspree (website request forms, United States).',
      'Information may also be disclosed when required by law, to respond to a valid order, protect our rights, prevent fraud or a security incident, or as part of a business transaction permitted by law.',
    ] },
    { title: '6A. Text messages and SMS consent', paragraphs: [
      'When you choose to receive text messages from CORO or Sentinelle Population, we collect your mobile telephone number, subscription choices, the version of the consent presented, the date and source of your consent, and events required for delivery and opt-out processing.',
      'SMS opt-in data and SMS consent are not sold or shared with third parties or affiliates for marketing or promotional purposes.',
      'They may be processed only by service providers required to transmit, secure, and operate the service, subject to appropriate safeguards.',
    ] },
    { title: '7. Hosting and data location', paragraphs: [
      'The platform, its databases, files and backups are hosted in Canada, in a data centre located in Toronto (Ontario), and therefore outside Quebec. Some services required to operate the platform nonetheless process information outside Canada: email and SMS delivery (European Union) and artificial intelligence features (United States).',
      'Artificial intelligence: CORO AI (questions about eligible documents and sources), the procedure generator, automatic document translation and the website assistant Sophie send the text needed for the request to our artificial intelligence provider in the United States. This text may contain personal information when the documents or the question contain it. It is used only to produce the requested answer; under our provider’s terms, it is not used to train its models. No decision about you is made solely through automated processing: answers are aids that users verify.',
      'Where personal information must be disclosed or processed outside Quebec, CORO conducts the required assessments and implements appropriate safeguards in accordance with applicable legislation.',
    ] },
    { title: '8. Security safeguards', paragraphs: [
      'CORO applies reasonable administrative, technical and organizational safeguards designed to protect personal information against loss, theft and unauthorized access, use, disclosure or modification.',
      'These measures include access controls, encrypted communications, account protection, logging, backups and monitoring mechanisms. Because no system can provide absolute security, safeguards are reviewed and adapted based on risk and the evolution of the platform.',
    ] },
    { title: '9. Retention and destruction', paragraphs: [
      'Personal information is retained only for as long as necessary for the purposes for which it was collected, to provide services, meet contractual and legal obligations, resolve disputes or protect our rights.',
      'At the end of the applicable retention period, information is securely destroyed or anonymized where permitted by law and where the anonymization meets applicable requirements.',
      'Information entered in a client organization’s module, such as a building presence register, is kept on behalf of that organization, according to its retention rules and for the duration of its subscription, then destroyed or returned at its request.',
    ] },
    { title: '10. Cookies and similar technologies', paragraphs: [
      'The website and platform may use cookies or similar technologies required for operation, security, session management and user preferences.',
      'Where non-essential cookies require consent, appropriate choices are presented to the user in accordance with applicable requirements. Browser settings may also allow users to control certain cookies.',
    ] },
    { title: '11. Your rights', paragraphs: [
      'Subject to exceptions provided by law, you may request access to personal information CORO holds about you and request correction if it is inaccurate, incomplete or ambiguous.',
      'Depending on applicable legislation, you may also have other rights relating to withdrawal of consent, cessation of dissemination, de-indexation or portability of certain computerized information.',
    ] },
    { title: '12. Privacy incidents', paragraphs: [
      'CORO maintains a privacy incident management process. When an incident creates a risk of serious harm or notification is otherwise required by law, CORO takes the necessary steps, notifies affected individuals and authorities when required, and maintains the records required by applicable legislation.',
    ] },
    { title: '13. Privacy Officer', paragraphs: [
      'Questions, access requests, correction requests, requests relating to your privacy rights or complaints concerning personal information may be directed to CORO’s Privacy Officer:',
    ], contact: true },
    { title: '14. Changes to this policy', paragraphs: [
      'CORO may modify this policy to reflect changes to its practices, services or legal requirements. The version in force is the version published on this page and the date of the most recent update appears at the beginning of the document.',
    ] },
    { title: '15. Applicable privacy laws', paragraphs: [
      'CORO processes personal information in accordance with applicable privacy legislation, including Quebec’s Act respecting the protection of personal information in the private sector and, where applicable, Canada’s Personal Information Protection and Electronic Documents Act.',
    ] },
  ],
};

export const privacyContent: Record<Locale, LegalContent> = { fr, en };

/** Responsable de la protection des renseignements personnels (Loi 25 : titre et coordonnées publiés). */
export const privacyOfficer = {
  email: 'security@getcoro.io',
} as const;

export const legalIdentity = {
  name: 'CORO', neq: 'NEQ 2282543935', addressLines: ['2879 Boul. Pierre-Bernard', 'Montréal (QC), H1L 4R2', 'Canada'],
  email: 'info@getcoro.io', phone: '+1 (514) 791-7871',
} as const;
