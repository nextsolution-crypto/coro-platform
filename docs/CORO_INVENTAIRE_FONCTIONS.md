# Inventaire des fonctions de CORO

**Document de référence.** Audit complet du code au 12 décembre 2026 (branche `main`, version `b972515`), mis à jour le même jour avec CORO Ops V1 (lots 1a à 1e) et V1.1 (relais radio, « Je ne peux pas », protocoles PCA, bouton panique, glisser-déposer). À mettre à jour dans la même PR que toute fonction ajoutée, retirée ou déplacée.

Sources vérifiées : 128 modules du serveur, 158 contrôleurs (1 410 routes), 367 modèles de données, 123 écrans de l'application CORO, 65 écrans du portail client, 33 pages du site public, 30 tâches automatiques et les 117 articles du manuel d'utilisation.

## Comment lire ce document

CORO compte deux applications et des pages publiques sans compte :

| Application | Adresse | Pour qui | Profils |
| --- | --- | --- | --- |
| **App CORO** (organisation, firme) | app.getcoro.io | La firme-conseil ou le service interne qui produit les plans et gère les mandats | **Conseiller** (OPERATOR), **Administrateur** de l'organisation (ADMIN), **Fondateur** (SUPER_ADMIN, gestion de CORO Inc.) |
| **Portail client** (client, gestionnaire) | client.getcoro.io | Le client propriétaire ou exploitant des bâtiments | **Responsable corporatif** (CLIENT_CORPORATE, tout le parc de sa fiche client), **Gestionnaire** (CLIENT_MANAGER, son portefeuille de bâtiments), **Équipe de sécurité** (agent, superviseur, responsable, limités à leurs bâtiments) |
| **Pages publiques** | client.getcoro.io (liens et QR) | Occupants, visiteurs, pompiers, citoyens, écrans | Sans compte, protégées par jeton |

Légende des colonnes « Qui » : **C** conseiller, **A** administrateur, **F** fondateur ; **RC** responsable corporatif, **G** gestionnaire, **S** équipe de sécurité (**Sa** agent, **Ss** superviseur, **Sr** responsable).

Socle ou option : voir `docs/CORO_PERIMETRE_MODULES.md`. Seules Sentinelle, Population et Display sont contrôlées par contrat ; Network est ouvert d'office aux comptes de gestion.

---

# PARTIE A — APP CORO (organisation, firme)

Menu : Tableau de bord · Mon travail (Projets, Activités, Timelog, Planification) · Portefeuille (Clients, Bâtiments, Carte, Conformité, Mandats partenaires, CORO Network, CORO Display) · Ressources (Bibliothèque, Manuel, Centre d'aide, Nouveautés, Paramètres) · Administration (administrateurs) · Super Admin, Commercial, Administration commerciale, Plateforme (fondateur).

## A1. Production des plans (PMU, PSI, PCA)

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Projets | Un projet par plan et par bâtiment ; liste, filtres, statuts (brouillon, en cours, en révision, validé, exporté, archivé) | `/projects`, `/projects/[id]` | C |
| Création depuis le bâtiment | Choisir le type de plan (PMU, PSI, PCA ; PGC, PRA, PUE affichés mais non livrés) | `/buildings/[id]` | C |
| Configurateur PMU / PSI | Questionnaire guidé d'environ 280 champs (description, alarme, gicleurs, extincteurs, mécanique, matières dangereuses, quarts d'occupation…), validation des champs, import d'un PMU Word existant | `/configurator/[projectId]` | C |
| Configurateur PCA | Configurateur dédié à la continuité des activités (analyse d'impact, activités critiques, stratégies) | `/configurator/pca/[projectId]` | C |
| Génération et éditeur | Génération du plan, édition module par module, modules spécialisés (2 contacts, 3, 4 procédures, 7 description et photos, 8) | `/editor/[projectId]` | C |
| Sections personnalisées | Insérer ses propres sections n'importe où (intertitres, listes, tableaux, encadrés, liens), anglais proposé, renumérotation, sommaire et renvois mis à jour, bibliothèque de sections, copie depuis un autre plan du client | `/editor/[projectId]/sections` | C |
| Procédures du projet | Procédures propres au projet, rédigées avec CORO AI, puis activées | `/projects/[id]/procedures` | C |
| Export PDF bilingue | Plan complet FR et EN, sommaire en deux passes, traduction anglaise avec mémoire | Éditeur | C |
| Flipchart du coordonnateur (11 × 17) | Guide de procédures à onglets tiré du PMU ou du PSI | Projet | C |
| Plans du bâtiment | Joindre et ordonner les plans d'étage du projet | Projet | C |
| Versions | Historique des versions du document, consultation, restauration | Projet | C |
| Correcteur orthographique | LanguageTool FR et EN dans l'éditeur | Éditeur | C |
| Révision et approbation | Révision par un collègue, approbation, envoi au client pour signature, rappels automatiques, remplacement et révocation | Tableau de bord, projet | C, A |
| Duplication et modèles | Repartir d'un projet pour l'année suivante ou pour un bâtiment semblable (sections personnalisées reprises) | `/projects` | C |
| Modèle d'introduction | Texte d'introduction par défaut de l'organisation (module 1) | `/settings/module1-template` | A |

## A2. Visite terrain et relevé

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Photos de relevé | Prise en rafale sur tablette ou téléphone ; CORO AI propose titre, catégorie et emplacement dans la section photos du PMU ou du PSI ; signale personnes et documents lisibles ; validation d'un geste | `/projects/[id]/visite` | C |
| Placement d'office des photos sûres | Option : photo placée seule si l'emplacement est reconnu à 85 % et plus, libre, sans personne ni document | `/projects/[id]/visite` | C |
| Photos du bâtiment d'une année à l'autre | Photos validées des visites précédentes du même bâtiment, reprises dans le plan de l'année | `/projects/[id]/visite` | C |
| Notes vocales du relevé | Dictée ou note écrite, audio conservé et transcrit, texte corrigeable | `/projects/[id]/visite` | C |
| Préremplissage du configurateur | CORO AI propose des valeurs champ par champ (PMU, PSI) avec citation et certitude ; le conseiller coche et corrige ; le reste est listé « à reporter » | `/projects/[id]/visite` | C |

## A3. Mandats, activités et équipe

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Mandat vendu | Ce qui a été vendu, heures budgétées, délai, création des activités | `/projects/[id]/mandate` | C, A |
| Activités et tâches | Relevé, formation, exercice, etc. avec tâches cochables issues de modèles ; types d'activités paramétrables | `/projects/[id]/activities`, `/activities/portfolio` | C |
| Tableau de bord | Activités à venir, tâches en retard, plans à approuver, mises à jour dues, retards de mandat | `/dashboard` | C |
| Timelog | Temps par tâche et catégorie, journal des corrections | `/timelog` | C |
| Planification d'équipe | Horaires, disponibilités, activités de l'équipe | `/planning` | C, A |
| Réservations | Demandes du client (exercice, formation, visite) : confirmer, reporter, réassigner | `/bookings` | A |
| Portefeuille de mandats | Heures, délais, alertes et santé de chaque mandat | `/admin/mandates` | A |
| Capacité sur 12 semaines | Capacité de chaque conseiller comparée à sa charge | `/admin/capacity` | A |
| Rendement et rentabilité | Valeur produite ou vendue comparée au coût de main-d'œuvre, par conseiller et par mandat ; taux de coût | `/dashboard/rendement`, `/profile/rendement` | A ; C pour le sien |
| Mesure du gain de temps | Comparaison étape par étape avec un mandat fait à l'ancienne (import Zoho), rapport scellé | `/admin/mesure-temps` | A |
| Équipe | Membres, rôles, invitations, droits (coordination de planification), visibilité des projets ouverte ou restreinte | `/settings/users` | A |
| Départ d'un conseiller | Tout ce qui lui est rattaché, réassignation, transfert de projets en lot, rappels | `/settings/users/[id]/departure` | A |
| Modèles de tâches, catégories Timelog | Paramètres de l'organisation | `/settings/task-templates`, `/settings/timelog-categories` | A |
| Questionnaires après formation | Par code QR, sans compte ; résultats vers l'indice CORO | `/settings/training-questionnaires` | A, C |
| Rapports d'exercice | Remplis à partir de notes vocales, de transcriptions et de CORO AI ; constats, recommandations, actions ; révision par un collègue ; décision et signature du client ; PDF officiel | `/exercise-reports`, `/exercise-reports/[id]` | C |
| Avancement et bilan annuel | Avancement bâtiment par bâtiment ; bilan global et par bâtiment approuvé et signé par le client | `/clients/[id]/avancement`, `/clients/[id]/bilan` | C, A |
| Fichiers de projet | Espace d'échange de fichiers avec le client, rappels d'échéance | Projet | C |
| Notifications | Approbations, retards, signatures, activités | `/notifications` | C, A |

## A4. Clients et bâtiments

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Clients | Fiches, logo, contacts, accès au portail (invitations), portefeuille du client | `/clients`, `/clients/[id]`, `/clients/[id]/portfolio` | C, A |
| Bâtiments | Fiches, projets du bâtiment, base documentaire hors projet (versions approuvées en vigueur) | `/buildings`, `/buildings/[id]` | C |
| Carte des bâtiments | Portefeuille géographique | `/buildings/map` | C |
| Suivi documentaire | Conformité des plans par bâtiment (à jour, échu, manquant) | `/buildings/compliance` | C, A |
| Mandats partenaires | Recevoir ou confier la production des plans d'un client par code d'invitation ; publication automatique | `/partner-mandates` | A |
| CORO Network (préparation) | Organiser le parc d'un client (régions, portefeuilles) avant de l'ouvrir | `/network-setup` | A |
| Protocoles d'intervention (CORO Ops) | Un protocole par type d'incident généré depuis le plan approuvé (couloir par rôle, accusés, escalades, intertitres en attentes) ; éditeur (conditions Sentinelle, attentes, prérequis, « insérer après », glisser-déposer : placer après, changer de rôle, relier) ; versions soumises et approuvées par une autre personne ; régénération si le plan change (bandeau d'avertissement) ; routines tirées des fiches du PCA validé (PC001 lancée à l'activation du PCA) ; routines (ronde, vérification) à la demande, horaires ou sur événement ; bascule d'exécution par client | `/buildings/[id]/protocoles` | C (propriétaire d'un plan du bâtiment), A |
| CORO Display (gestion) | Plans d'évacuation sur écrans : étages, zones, emplacements, publications de plans, contenus, gestionnaire d'écrans | `/display` | C, A |

## A5. Ressources partagées

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Bibliothèque centrale | Codes d'incident, rôles, procédures officielles CORO | `/library` | C |
| REPTOX (88 substances) | Fiches de matières dangereuses insérées dans les plans | Éditeur | C |
| Questions à CORO AI | Recherche sourcée dans les plans approuvés et la bibliothèque | Projet | C |
| Manuel et assistant du manuel | 117 articles, réponses à partir du manuel | `/manual` | Tous |
| Centre d'aide | Demandes de support, suivi | `/support` | Tous |
| Nouveautés | Journal des nouveautés publiées | `/nouveautes` | Tous |
| Programme de recommandation | Recommander CORO, crédits sur factures | `/referrals` | A |
| Facturation de l'organisation | Factures de CORO, solde, PDF bilingue | `/settings/billing` | A |
| Paramètres de l'organisation | Coordonnées, logo, connexion unique (SSO), profil, double authentification | `/settings`, `/settings/organization`, `/profile` | A ; tous pour le profil |

## A6. Rapports opérationnels côté firme

Ces écrans existent aussi côté organisation pour une firme qui exploite elle-même un poste de sécurité.

| Fonction | Écran | Qui |
| --- | --- | --- |
| Rapports d'événement (CORO Report) et import d'historiques | `/incident-reports` | C, A |
| Quarts et relève, main courante | `/operational-shifts` | C, A |
| Consignes et suivis | `/operational-directives` | C, A |
| Poste de sécurité | `/security-workstation` | C, A |

## A7. Gestion de CORO Inc. (fondateur seulement)

| Domaine | Fonctions | Écrans |
| --- | --- | --- |
| Pilotage | Centre de contrôle (à faire par urgence, argent, clients, fiabilité des alertes, plateforme, certificats, sécurité), veille quotidienne par courriel et SMS critique, carte globale, tous les projets | `/admin/control-center`, `/admin/map`, `/admin/projects` |
| Ventes | Tableau commercial, préparer une offre, dossiers commerciaux, propositions (composition du document), contrats et révisions, abonnements | `/admin/commercial/*` |
| Catalogue et prix | Catalogue, fonctions, grilles tarifaires versionnées, configuration tarifaire, simulateur avancé, hypothèses de coût et de valeur, exclusivité | `/admin/product-catalog/*`, `/admin/commercial/configuration`, `/admin/commercial/simulator` |
| Contenus légaux | Contenus et clauses gouvernés, bibliothèque de clauses, émetteur légal | `/admin/commercial/content`, `/admin/commercial/clauses`, `/admin/commercial/legal-issuer` |
| Droits | Fonctions actives par client (mode observation ou strict), droits par organisation, client et site, permissions plateforme | `/admin/capability-coverage`, `/admin/platform-permission-grants` |
| Facturation | Brouillons automatiques par période, « Approuver et émettre », numérotation, PDF, dépôt et avis, paiements, taxes du Québec, refacturation des SMS, synchronisation QuickBooks, rapprochement | `/admin/commercial/billing`, `/admin/commercial/sms-billing`, `/admin/commercial/quickbooks` |
| Organisations | Organisations clientes, vue 360°, SSO, purge de fin de pilote avec attestation | `/admin/organizations`, `/admin/sso`, `/admin/purge` |
| Usage | Mesure de l'usage (mensuelle figée), scénarios de recette des pilotes, mesure du gain de temps | `/admin/metering`, `/admin/test-scenario-pilots` |
| Contenu | Procédures officielles et procédures IA, listes de tâches globales, liste officielle RUE, contenus Display, technicien Display, codes QR, nouveautés à publier, blogue, Sophie, recommandations | `/admin/procedures`, `/admin/task-templates`, `/admin/rue-reference`, `/admin/display*`, `/admin/qr-codes`, `/admin/changelog`, `/blog`, `/admin/web-ai`, `/admin/referrals` |
| Conformité | Registre des incidents de confidentialité (Loi 25), rapports REX de toutes les organisations, console de support | `/admin/privacy-incidents`, `/admin/rex-reports`, `/support/console` |

---

# PARTIE B — PORTAIL CLIENT (client, gestionnaire)

Menu en trois sections. **Opérations** : Console du poste, Registre d'occupation, Incidents, Poste de sécurité, CORO AI. **Gestion** (RC et G seulement) : Tableau de bord, Bâtiments, Conformité, Activités, Intelligence, CORO Network, CORO Display, Équipe de sécurité. **Plus** : Notifications, Hors ligne, Mandats partenaires, Manuel, Aide, Nouveautés, Profil. Un compte sécurité arrive sur la console et ne voit ni la section Gestion ni les pages de gestion (règle appliquée aussi par le serveur).

## B1. Documents et conformité

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Tableau de bord | Activités à venir, documents à signer, état du parc | `/dashboard` | RC, G |
| Bâtiments | Liste et documents de conformité par bâtiment | `/buildings`, `/buildings/[id]` | RC, G |
| Documents | Plans en vigueur, consultation, commentaires, signature électronique (FR et EN préparées), refus avec motif, PDF | `/documents`, `/documents/[id]` | RC, G |
| Documents déposés par le client | Dépôt de ses propres documents, approbation optionnelle par client | Bâtiment | RC, G |
| Fichiers | Espace d'échange avec la firme | `/files/[id]` | RC, G |
| Activités et réservations | Calendrier des activités, proposer une date d'exercice, de formation ou de visite | `/activities`, `/bookings` | RC, G |
| Bilan annuel | Approuver et signer le bilan préparé par la firme | `/bilan` | RC, G |
| Rapports d'exercice | Décision et signature du client | Notifications, documents | RC, G |
| Mandats partenaires | Confier ses plans à une autre firme sans changer de portail | `/partner-mandates` | RC, G |
| Documents hors ligne | Plans d'urgence lisibles sans réseau sur l'appareil (PWA) | `/offline-documents` | Tous |
| CORO AI | Questions sur ses plans approuvés, réponse avec sources ; lecture des PDF numérisés | `/knowledge` | Tous |

## B2. Urgence : CORO Incident (socle)

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Console du poste | Incidents en cours, accès directs, état des bâtiments | `/console` | S (accueil), RC, G |
| Déclencher un incident | 15 types, mode exercice, plusieurs incidents à la fois | `/sentinelle/[id]/incident`, `/incidents` | Sa et plus |
| Tâches par rôle | Créées à partir des procédures du plan ; accusé de réception, délai, escalade par niveaux, remplaçants, file de l'opérateur, réassignation | Incident | Sa et plus |
| Pré-alerte | Annulable 45 s, puis escalade automatique | Incident | Ss et plus |
| Alarme incendie à une ou deux étapes | Avis à la zone, dénombrement par étage ou par locataire, responsables d'étage | Incident | Sa et plus |
| Bouton URGENCE | Menace active en un geste, message bilingue, script 911, trois niveaux de contacts | Bâtiment | Sa et plus |
| Activation du PCA | Depuis l'incident | Incident | Sr, RC, G |
| Autorités | Consulter, participer, commander, superviser, activer le PCA ; affectations par bâtiment | Incident | Ss et plus pour attribuer |
| QR Intervention | Fiche pompiers publique (72 h au plus), révocable et régénérable : présents, évacuation, personnes à retrouver | Incident | Ss et plus |
| Journal et clôture | Chronologie horodatée, maîtrise, résolution, passage au REX | `/sentinelle/[id]/incidents/[incidentId]` | Sa et plus |
| Historique des incidents | Par bâtiment | `/sentinelle/[id]/incidents` | Tous |
| Protocoles d'intervention (CORO Ops) | Consulter et ajuster le déroulement (ajouter étapes, conditions, attentes ; régler accusés et escalades ; étapes du plan verrouillées), soumettre, approuver (double contrôle) | `/buildings/[id]/protocoles` | RC, G (approuver : autorité « activer le PCA ») |
| Qui fait quoi (CORO Ops) | Avec la bascule ouverte et un protocole approuvé : étapes du coordonnateur à la console, étapes des autres rôles au membre présent (avis courriel/SMS, page « Mon étape »), conditions, attentes, escalade jusqu'au responsable du bâtiment ; tableau en direct sur la fiche d'incident avec confirmation en un geste (radio, vive voix) ; membres en relais radio (étapes à la console, rappel après 10 min de silence) ; « Je ne peux pas » et sans réponse : passage au membre suivant du rôle, sinon à la console ; bouton panique suivi du protocole (menace active : aucun avis d'étape aux téléphones) ; « qui a fait quoi » au rapport d'incident ; étapes, avis et page « Mon étape » en français et en anglais ; une étape faite ne se rouvre que par un superviseur, avec un motif | Incident | Sa et plus |
| Routines (CORO Ops) | Lancer une ronde ou une vérification et cocher ses étapes depuis la console | `/console` | Sa et plus (annuler : Ss et plus) |
| Pont du panneau d'alarme | Adresses sécurisées par signal (alerte, alarme, réarmement, essai, signe de vie), dernier signal reçu, surveillance du boîtier | Registre d'occupation | Ss et plus |

## B3. Poste de sécurité et CORO Report (socle)

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Quarts et relève | Ouverture, relève préparée et acceptée | `/security-workstation` | S |
| Main courante | Entrées horodatées, données normalisées et valeurs originales conservées | `/security-workstation` | S |
| Consignes et suivis | Consignes avec confirmation de lecture, suivis | `/security-workstation` | S |
| Rapports d'événement | Rédaction, révision par une autre personne, approbation, pièces jointes analysées à l'antivirus, PDF probant, import d'historiques | `/security-workstation` | S, RC, G |
| Équipe de sécurité | Créer les comptes agent, superviseur, responsable et leur titre, limités à des bâtiments | `/equipe` | RC, G |

## B4. CORO Sentinelle (option)

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Registre d'occupation | Présents en temps réel, état de la borne, adresses du panneau d'alarme, points de rassemblement | `/sentinelle`, `/sentinelle/[id]` | Tous |
| Employés | Import Azure AD, Google, ADP, BambooHR (CSV), doublons, NIP automatiques, envoi en lot, consentement SMS, rôles d'urgence alignés sur le plan (dont responsable de secteur, brigadier, responsable mécanique), relais radio (membre sans téléphone) | `/sentinelle/[id]/employes` | RC, G |
| Invitations de visiteurs | Invitation préalable par courriel | `/sentinelle/[id]/invitations` | Tous |
| Historique des présences | Entrées et sorties, purge automatique | `/sentinelle/[id]/historique` | RC, G, Ss+ |
| Évacuation | Instantané des présents, confirmation de chaque personne, liste aux pompiers, mode hors ligne | `/sentinelle/[id]/evacuation` | S, RC, G |
| Points de rassemblement | QR par point, affiche FR/EN à imprimer, décompte par point, lien personnel envoyé à l'évacuation | Registre | Ss et plus pour régler |
| Rapports d'évacuation | Avec ventilation par point | `/sentinelle/[id]/rapports` | Tous |
| Surveillance de la borne | Signe de vie, journal de la borne, alertes (silence, débranchée, batterie) | Registre | Tous |
| Résilience du bâtiment | Plans, exercices d'évacuation, qualifications présentes par rôle | `/sentinelle/[id]/resilience` | RC, G |

## B5. Amélioration continue

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| REX | Retour d'expérience ISO 22301, rapport PDF en 7 sections | Incident, revues opérationnelles | Ss+, RC, G |
| Actions correctives | Responsable, preuves, vérification par une autre personne, fermeture, rapport PDF ; suite des actions d'exercice | `/sentinelle/[id]/corrective-actions/[actionId]`, `/sentinelle/[id]/exercise-actions/[id]` | RC, G, S selon droits |
| Indice CORO | Score pondéré par bâtiment, instantané quotidien, tendance 90 jours | Bâtiment, Intelligence | RC, G |
| Évaluation de préparation | Constats par catégorie | Bâtiment | RC, G |
| Intelligence | Recommandations CRITIQUE, ATTENTION, INFO sur tous les bâtiments | `/intelligence` | RC, G |

## B6. CORO Network (ouvert aux comptes de gestion)

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Carte du parc | Point par bâtiment coloré selon l'attention | `/network` | RC ; G sur son portefeuille |
| À surveiller | Incident en cours, actions en retard, documents sans preuve | `/network` | RC, G |
| Fiche bâtiment | Incidents actifs, état | `/network/buildings/[id]` | RC, G |
| Analyse | Risques systémiques sur 12 mois, export CSV | `/network/analytics` | RC, G |
| Organisation du parc | Régions, portefeuilles, rattachements, délégations | `/network/administration` | RC |

## B7. CORO Display (option)

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Plans et affichages | Plans publiés sur les écrans du bâtiment, contenus | `/display` | RC, G |
| Proposer une correction | Demande de correction à la firme, suivi des propositions | `/display` | RC, G |

## B8. Sentinelle Population (option, double contrôle)

| Fonction | Ce qu'elle fait | Écran | Qui |
| --- | --- | --- | --- |
| Configurateur RUE | Substances de l'annexe 1, réservoirs, scénarios et dispersion, zones, mesures, milieu sensible, autorités | `/sentinelle/[id]/population/rue` | Permission « Préparer » |
| Import par CORO AI | PUE ou étude de dispersion lus, éléments cités avec la page, doublons écartés | Population | « Préparer » |
| Mise en service guidée | Liste d'étapes jusqu'à « Prêt à alerter » | Population (Préparer) | « Préparer » |
| Messages prêts à envoyer | Alerte et fin d'alerte prévalidées par scénario | Population | « Approuver » |
| Alerter la population | Envoi rapide en une confirmation (30 à 45 s), mode test, carte avec halos orientés selon le vent réel, SMS aux plus proches d'abord, suivi en direct | Population (Accueil) | 3 permissions ; approbation par une autre personne en double contrôle |
| Historique et preuves | Dossiers de preuve, synthèse du retour d'expérience | `/sentinelle/[id]/population/evidence/[id]`, `.../reviews/[id]` | Population |

## B9. Compte et aide

Connexion par mot de passe, lien magique ou SSO, double authentification, appareils de confiance, profil, notifications, manuel, aide et support, nouveautés.

---

# PARTIE C — PAGES PUBLIQUES (sans compte)

| Page | Pour qui | Ce qu'elle fait |
| --- | --- | --- |
| `/kiosk/[token]`, `/kiosk/qr/[token]` | Borne d'entrée | QR dynamique, pointage, mode dégradé sans réseau |
| `/presence/[kioskToken]` | Employé ou visiteur | Pointage par téléphone ou NIP |
| `/rassemblement/[token]` | Occupant évacué | « En sécurité » ou « besoin d'aide » au point de rassemblement |
| `/securite/[token]` | Occupant | Lien personnel reçu par SMS ou courriel à l'évacuation |
| `/etape/[token]` | Membre de l'équipe d'urgence | « Mon étape » du protocole CORO Ops : « Je m'en occupe », puis « C'est fait », ou « Je ne peux pas » (l'étape passe au suivant) ; l'ouverture du lien ne confirme rien |
| `/intervention/[token]` | Pompiers | Fiche d'intervention en direct pendant l'incident |
| `/questionnaire/[token]` | Participant à une formation | Questionnaire après formation |
| `/population/[publicSlug]` | Citoyen | Inscription aux alertes (code par courriel ou SMS, consentement) |
| `/alerte/[token]` | Citoyen | Lire l'alerte reçue |
| `/d/[publicDisplayId]` | Écran CORO Display | Affichage du plan et du mode urgence |
| `/offline` | Tous | Page hors connexion bilingue |
| Adresse du panneau d'alarme | Boîtier relais | Réception des signaux du panneau (serveur) |

---

# PARTIE D — FONCTIONS PRÉSENTES DES DEUX CÔTÉS

| Fonction | App CORO | Portail client |
| --- | --- | --- |
| Plans PMU, PSI, PCA | Produire, réviser, approuver, envoyer | Consulter, commenter, signer, hors ligne |
| Activités et réservations | Planifier, confirmer, réassigner | Voir le calendrier, proposer une date |
| Fichiers | Déposer, demander | Déposer, télécharger |
| Rapports d'exercice et bilan annuel | Rédiger, réviser | Décider, signer |
| CORO AI | Questions sur les plans et la bibliothèque | Questions sur ses plans approuvés |
| CORO Network | Préparer le parc | Superviser et organiser |
| CORO Display | Publier les plans, gérer les écrans | Voir, proposer des corrections |
| Mandats partenaires | Recevoir ou confier | Confier |
| Poste de sécurité, CORO Report | Pour une firme qui exploite un poste | Équipe de sécurité du client |
| Manuel, aide, nouveautés, notifications | Oui | Oui |

---

# PARTIE E — TÂCHES AUTOMATIQUES (33)

Urgence : envoi des alertes d'incident ; relances et escalades des tâches d'incident ; attentes et rappels des protocoles CORO Ops ; routines CORO Ops programmées ; remise des événements CORO normalisés ; envoi des alertes à la population ; bascule des écrans en mode urgence ; surveillance des écrans Display ; surveillance des bornes ; surveillance des boîtiers du panneau d'alarme ; contrôle de préparation Sentinelle ; fermeture des présences oubliées ; purge des registres de présence.

Documents et mandats : rappels de signature ; rappels d'approbation client ; avis d'approbation (reprises) ; publication des mandats partenaires ; rappels d'échéance des fichiers ; rappels de départ des conseillers ; invitations des conseillers et des clients ; analyse antivirus des pièces jointes.

CORO AI : indexation des plans approuvés ; calcul des vecteurs ; réconciliation de l'index.

Résilience : Indice CORO quotidien.

Argent : facturation des abonnements et factures en retard (chaque jour) ; synchronisation QuickBooks (5 min) ; refacturation des SMS (1er du mois) ; mesures mensuelles figées.

Plateforme : veille du centre de contrôle (résumé et SMS critique) ; publication programmée du blogue ; fermeture des billets de support résolus ; surveillance externe de disponibilité (GitHub).

---

# PARTIE F — SÉCURITÉ ET CONFORMITÉ DE LA PLATEFORME

- Double authentification (conseillers et clients), appareils de confiance, liens magiques, jetons de renouvellement.
- Connexion unique OIDC par organisation (Okta, Entra ID, Google), option « imposer ».
- Cloisonnement entre organisations, clients et bâtiments, testé automatiquement à chaque version.
- Comptes sécurité refusés par défaut hors des routes opérationnelles.
- Contrôle des options par contrat (observation ou strict).
- Journal d'administration, journal par projet, journal d'incident, journaux d'audit de CORO Report et des rapports d'exercice.
- Limitation du débit ; routes de foule Sentinelle dimensionnées pour plus de 2 000 personnes derrière une même adresse.
- Antivirus des pièces jointes (ClamAV à la demande).
- Registre des incidents de confidentialité (Loi 25, 5 ans), purge avec attestation scellée.
- Secrets de connexion (QuickBooks) chiffrés en base.
- Hébergement au Canada (Toronto), sauvegardes, surveillance du certificat CORO AI.

---

# PARTIE G — SITE PUBLIC (getcoro.io)

Accueil, à propos, contact, diagnostic, tarifs, guides, blogue, programme de recommandation, partenaires, sécurité, confidentialité, conditions, conditions SMS. Pages par module : Sentinelle, Sentinelle Population, CORO Incident, CORO Ops (protocoles d'intervention, captures réelles), QR Intervention, CORO Network, CORO AI, CORO Knowledge, portail client, gestion documentaire, gestion de projets, performance et objectifs, résilience opérationnelle. Pages par document : PMU, PSI, PCA, PGC, PRA, PUE. Clavardage Sophie.

---

# PARTIE H — PAS ENCORE LIVRÉ ET ÉCARTS CONNUS

| Élément | État | Côté |
| --- | --- | --- |
| AI + Ops (CORO AI propose le protocole) | Vision | Portail |
| Building Bridge au-delà du panneau d'alarme (contrôle d'accès, ventilation, ascenseurs, capteurs, connecteurs par marque) | Non commencé ; panneau d'alarme prêt côté logiciel, boîtier physique à installer | Portail |
| PGC, PRA | Pages de présentation seulement | App |
| PUE en document | Données saisies dans Population, document non généré | App |
| Plan particulier OPI (ROPI) | Non commencé, échéance mars 2027 | App |
| Interface en anglais | Interfaces en français ; documents, messages et avis bilingues | Les deux |
| Notifications poussées | Absentes | Portail |
| Application mobile native | Application Web installable (PWA) | Portail |
| Carte GIS pendant l'incident | Prochaine priorité | Portail |
| Interdépendances entre sites (Network) | Non vues dans le code | Portail |
| Alerte de masse municipale | Futur module distinct | Nouveau |
| Synchronisation QuickBooks | Code livré ; à brancher au compte Intuit | App (fondateur) |
