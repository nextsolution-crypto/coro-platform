# Inventaire des fonctions de CORO

Audit du code au 11 décembre 2026 (branche `main`, version 19a4b44). Sources : 128 modules du serveur, 123 écrans de l'application conseiller, 65 écrans du portail client, 33 pages du site, 367 modèles de données, les 117 articles du manuel d'utilisation et `docs/CORO_PERIMETRE_MODULES.md`.

CORO couvre aujourd'hui toute la chaîne d'un mandat de mesures d'urgence, de la vente jusqu'au rapport après un incident. Seuls trois documents (PGC, PRA, PUE), l'éditeur visuel de protocoles et l'alerte de masse municipale ne sont pas encore livrés ; le pont vers les panneaux d'alarme est prêt côté logiciel et attend le boîtier physique.

## 1. Production des plans

| Fonction | Ce qu'elle fait | Pour qui |
| --- | --- | --- |
| Configurateurs PMU, PSI et PCA | Remplir le plan par modules guidés, générer le document | Conseiller |
| Export PDF bilingue | Plan complet en français et en anglais, avec sommaire | Conseiller, client |
| Éditeur de sections et de procédures | Modifier le texte généré, ajouter des procédures au projet | Conseiller |
| Sections personnalisées | Insérer ses propres sections n'importe où dans le PMU, le PSI ou le PCA (tableaux, encadrés), anglais proposé automatiquement, sommaire et renvois renumérotés | Conseiller |
| Générateur de procédures par IA | Rédiger une procédure propre au projet, puis l'activer | Conseiller |
| Bibliothèque centrale | Codes d'incident, rôles et procédures officielles CORO | Conseiller |
| REPTOX (88 substances) et liste RUE | Fiches de matières dangereuses ; liste officielle de l'annexe 1 du Règlement sur les urgences environnementales | Conseiller, client |
| Visite terrain avec CORO AI | Photos du relevé titrées et placées par l'IA (validation d'office des photos sûres, reprise entre projets du même bâtiment) ; notes dictées transcrites ; CORO AI préremplit le configurateur champ par champ avec citation, le conseiller valide | Conseiller |
| Plans du bâtiment | Joindre et ordonner les plans d'étage au projet | Conseiller |
| Correcteur orthographique | Vérification du français et de l'anglais (LanguageTool) | Conseiller |
| Flipchart du coordonnateur (11 × 17) | Guide de procédures à onglets en escalier, tiré du PMU ou du PSI | Conseiller, client |
| Duplication et modèles | Repartir d'un projet pour l'année suivante ou pour un bâtiment semblable | Conseiller |
| Cycle de vie documentaire | Révision par un collègue, approbation, signature du client, versions, remplacement, révocation | Conseiller, client |
| Rappels de signature | Relances automatiques des documents en attente de signature | Client |
| Documents déposés par le client | Approbation optionnelle, réglée par client | Client |
| Mandats partenaires | Un client confie la production de ses plans à une autre firme sans changer de portail | Client, firme |

## 2. Mandats, équipe et rentabilité

| Fonction | Ce qu'elle fait |
| --- | --- |
| Projets, activités et tâches | Un projet par plan ; activités (relevé, formation, exercice) avec tâches cochables et modèles de tâches |
| Mandat vendu | Inscrire ce qui a été vendu, obtenir les heures budgétées et le délai, créer les activités |
| Portefeuille de mandats | Heures, délais, alertes et indice de santé de chaque mandat |
| Timelog | Saisie du temps par tâche et catégorie, avec journal des corrections |
| Planification d'équipe | Activités, horaires et disponibilités de l'équipe |
| Capacité sur 12 semaines | Capacité théorique de chaque conseiller comparée à sa charge |
| Rendement et rentabilité | Valeur produite ou vendue comparée au coût de main-d'œuvre, par conseiller et par mandat |
| Réservations | Le client propose une date d'exercice, de formation ou de visite ; le conseiller confirme, reporte ou réassigne |
| Départ d'un conseiller | Voir tout ce qui lui est rattaché et le confier à des collègues ; transfert de projets en lot |
| Questionnaires après formation | Par code QR, sans compte ; les résultats alimentent l'indice CORO |
| Rapports d'exercice | Remplis à partir de notes vocales et de CORO AI ; révision par un collègue ; signature du client ; PDF officiel |
| Avancement et bilan annuel | Avancement bâtiment par bâtiment (PMU, formations, exercices, retards) ; bilan global et par bâtiment, approuvé et signé par le client |
| Mesure du gain de temps | Comparaison étape par étape avec un mandat fait selon la méthode habituelle (import Zoho), rapport scellé |
| Fichiers de projet | Espace d'échange de fichiers entre la firme et le client |

## 3. Clients, bâtiments et portail

| Fonction | Ce qu'elle fait |
| --- | --- |
| Clients et bâtiments | Fiches, carte interactive, suivi documentaire par bâtiment |
| Base documentaire du bâtiment | Références du bâtiment conservées hors projet, versions approuvées en vigueur |
| Portail client | Tableau de bord, documents à signer, fichiers, activités, notifications, manuel, centre d'aide |
| Comptes de gestion | Responsable corporatif (tout le parc) et gestionnaire (son portefeuille) |
| Équipe de sécurité | Comptes agent, superviseur et responsable, limités aux bâtiments choisis |
| Documents hors ligne | Documents d'urgence lisibles sur l'appareil sans réseau (PWA) |
| CORO Network | Supervision d'un parc : carte, liste « À surveiller », régions, portefeuilles, délégations, analyse sur 12 mois et export CSV |

## 4. CORO AI et Knowledge

| Fonction | Ce qu'elle fait |
| --- | --- |
| Questions sur ses documents | Le client interroge ses versions approuvées ; la réponse cite ses preuves |
| Lecture des PDF numérisés | Extraction du texte, y compris des pages scannées |
| Assistant du manuel | Réponses sur l'utilisation de CORO à partir du manuel |
| Sophie (site public) | Clavardage d'information sur le site getcoro.io |

## 5. Urgence et opérations (portail client)

| Fonction | Ce qu'elle fait | Socle ou option |
| --- | --- | --- |
| CORO Incident | 15 types d'incident, tâches par rôle, SMS, accusés de réception, mode exercice, plusieurs incidents à la fois | Socle |
| Alarme incendie à une ou deux étapes | Avis à la bonne zone, dénombrement par étage ou par locataire, responsables d'étage | Socle |
| Bouton URGENCE | Menace active en un geste, message bilingue, script d'appel au 911, trois niveaux de contacts | Socle |
| Console du poste de sécurité | Accueil de l'équipe de sécurité : présences, évacuation, incidents en cours | Socle |
| Poste de sécurité | Quarts et relève, main courante horodatée, consignes avec confirmation de lecture, suivis | Socle |
| CORO Report | Rapport d'événement gouverné, révisé par une autre personne, PDF probant | Socle |
| QR Intervention | Fiche pompiers publique pendant l'incident (72 h au plus), révocable : présents, évacuation, personnes à retrouver avec étage et dernier lieu | Socle |
| CORO Sentinelle | Borne d'entrée à QR dynamique, pointage par NIP ou téléphone, invitations de visiteurs, import des employés (Azure AD, Google, ADP, BambooHR), consentement SMS, fermeture automatique des présences oubliées ; dimensionnée pour plus de 2 000 personnes derrière une même connexion | Option |
| Mode dégradé de la borne | Réseau du bâtiment coupé : la borne signe ses propres QR, garde visiteurs et pointages par NIP (chiffrés) et les renvoie au retour du réseau ; liste d'évacuation gardée hors ligne, liste des présents imprimable | Option (Sentinelle) |
| Surveillance des bornes | Signe de vie chaque minute ; alerte aux responsables si la borne se tait, est débranchée ou a une batterie faible | Option (Sentinelle) |
| Points de rassemblement | QR par point ; chacun se déclare « en sécurité » ou « besoin d'aide » ; lien personnel envoyé à l'évacuation ; décompte par point dans le rapport | Option (Sentinelle) |
| Pont avec le panneau d'alarme incendie | Adresse sécurisée par bâtiment qui reçoit les signaux du panneau (alerte, alarme générale, réarmement, essai) et déclenche l'incident ; surveillance du boîtier relais | Socle ; boîtier physique à installer par l'entrepreneur en alarme |
| Mode évacuation | Instantané des présents, confirmation de chaque personne, point de rassemblement, liste aux pompiers, rapport d'évacuation | Option (Sentinelle) |
| CORO Display | Plans d'évacuation sur écrans, rotation avec messages de sensibilisation et publicité, mode urgence, preuve de diffusion et redevances | Option |
| Sentinelle Population | Pour les sites industriels assujettis au RUE : configurateur autonome (substances de l'annexe 1, réservoirs, scénarios, zones, milieu sensible, autorités) ; import du PUE ou de l'étude de dispersion par CORO AI avec citation des pages ; mise en service guidée ; messages d'alerte prévalidés et envoi rapide en une confirmation (cible 30 à 45 s) ; carte d'urgence avec halos de l'étude orientés selon le vent réel (météo d'Environnement Canada) ; SMS aux plus proches d'abord ; page publique d'inscription ; preuves de livraison | Option |

## 6. Résilience et amélioration continue

| Fonction | Ce qu'elle fait |
| --- | --- |
| REX | Retour d'expérience d'un incident ou d'un exercice selon ISO 22301, rapport PDF en 7 sections |
| Actions correctives | Responsable, preuves, vérification par une autre personne, fermeture ; rapport de suivi PDF |
| Indice CORO | Score de préparation pondéré par bâtiment, instantané quotidien, tendance sur 90 jours |
| Évaluation de préparation | Constats par catégorie qui alimentent l'indice |
| Intelligence organisationnelle | Recommandations CRITIQUE, ATTENTION et INFO sur tous les bâtiments |

## 7. Sécurité et conformité de la plateforme

- Double authentification (conseillers et clients), appareils de confiance, liens magiques, jetons de renouvellement.
- Connexion unique OIDC par organisation (Okta, Entra ID, Google), option « imposer ».
- Cloisonnement entre organisations testé automatiquement à chaque version (plus de 750 points d'accès).
- Contrôle des droits par contrat pour les options (mode observation ou strict).
- Journal d'administration, journal par projet, limitation du débit des requêtes.
- Registre des incidents de confidentialité (Loi 25, conservation 5 ans).
- Purge d'un projet ou d'un client avec attestation scellée.
- Hébergement au Canada (Toronto).

## 8. Gestion de l'entreprise CORO (réservé au fondateur)

Centre de contrôle (à faire, revenus, clients, fiabilité des alertes, plateforme, sécurité), simulateur et parcours commercial, propositions, contrats, abonnements et droits, catalogue et grilles de prix, clauses et contenus, émetteur légal, facturation et rapprochement, synchronisation QuickBooks, refacturation des SMS, mesure d'usage, codes QR, contenus Display, nouveautés, blogue, recommandations, console de support, scénarios de test des pilotes, veille de disponibilité.

## 9. Site public (getcoro.io)

Pages par module (Sentinelle, Population, Incident, QR Intervention, Network, CORO AI, Knowledge, portail, gestion documentaire, gestion de projets, performance), pages par document, tarifs, diagnostic, guides, blogue, programme de recommandation, partenaires, sécurité, confidentialité et conditions.

## 10. Pas encore livré

| Élément | État |
| --- | --- |
| PGC, PRA, PUE | Pages de présentation seulement, aucun configurateur |
| Boîtier relais physique vers le panneau d'alarme | Logiciel prêt ; installation par un entrepreneur en alarme |
| Éditeur visuel de protocoles (CORO Ops) | Vision ; les tâches par rôle sont prédéfinies |
| Alerte de masse municipale (voix, SMS, courriel à une ville) | Futur module distinct |
| Application mobile native | Le portail est une application Web installable (PWA) |
| Carte GIS pendant l'incident | Prochaine priorité |
