# CORO — Périmètre des modules (référence)

> **Source de vérité** pour savoir où vit chaque fonction (application conseiller ou portail client) et si elle fait partie du **socle** (CORO Professional) ou d’une **option** vendue à part.
> Validé par Mathieu (fondateur) le **1er décembre 2026**.
>
> **Règle** : avant de changer un prix, le catalogue, les offres (« comprend / ne comprend pas »), le site ou le contrôle des droits d’accès, relire ce fichier. Toute décision qui le contredit doit d’abord le mettre à jour (même PR).

**Où** : App = application conseiller (`app.getcoro.io`, `coro-frontend`) · Portail = portail client (`client.getcoro.io`, `coro-client-portal`) · Public = page sans connexion.

**Socle** = inclus dans CORO Professional, ouvert à tous les clients sans droit d’accès particulier.
**Option** = vendue à part ; ouverte par un contrat, un essai ou une dérogation (droit d’accès).

## 1. Gestion documentaire et conformité

| Fonction / module | Où | Socle / Option |
|---|---|---|
| PMU, PSI, PCA (configurateur, export PDF bilingue) | App (consultation : Portail → Conformité) | Socle |
| PGC, PRA, PUE | Pages marketing seulement | Non livré (phase 2) |
| Approbation documentaire, versions, duplication pour l’année suivante, modèles | App | Socle |
| Approbation des documents déposés par le client (réglage par client) | App + Portail | Socle |
| Bibliothèque centrale | App | Socle |
| Documents hors ligne (PWA) | Portail | Socle |
| Générateur de procédures IA | App | Socle |

## 2. Mandats, équipe et performance

| Fonction / module | Où | Socle / Option |
|---|---|---|
| Projets, activités, tâches, modèles de tâches | App | Socle |
| Portefeuille mandats, délais et alertes, health score | App | Socle |
| Timelog, planification d’équipe, capacité de l’équipe | App | Socle |
| Rendement équipe / mon rendement (« Performance » sur le site) | App | Socle |
| Réservations | App + Portail | Socle |
| Questionnaires post-formation (QR) | App + Public | Socle |
| Exercices, rapports d’exercice, REX, actions correctives | App + Portail | Socle |
| Relevés et inspections | App | Socle |
| Espace fichiers projet collaboratif | App + Portail | Socle |
| Recommandations (programme de référence) | App | Socle |
| Mandats partenaires | App + Portail | Socle |

## 3. Clients et bâtiments

| Fonction / module | Où | Socle / Option |
|---|---|---|
| Clients, bâtiments, carte interactive | App + Portail | Socle |
| Portail client (comptes, MFA, liens magiques, notifications, tableau de bord) | Portail | Socle |
| Manuel d’utilisation, aide et support | App + Portail | Socle |
| CORO AI / CORO Knowledge (recherche dans les plans et procédures) | Portail (menu « CORO AI ») + App | **Socle** |

## 4. Urgence et opérations

| Fonction / module | Où | Socle / Option |
|---|---|---|
| CORO Incident (15 types, tâches par rôle, SMS, accusés de réception, mode exercice, REX) | Portail (menu « Incidents ») + App | **Socle** (depuis le 1er déc. 2026). Autorisations d’office (5 déc. 2026) : responsable corporatif = toutes, sur tout son parc ; gestionnaire = toutes, sur son portefeuille ; équipe de sécurité = selon le profil. |
| Alarme incendie simple ou double étape | Portail | **Socle** (fait partie d’Incident) |
| CORO Ops (protocoles d’intervention générés depuis le plan approuvé, éditeur, exécution pendant l’incident avec bascule par client, tableau « qui fait quoi », routines horaires, sur événement ou à la demande) | App + Portail | **Socle** (décision du 12 déc. 2026 : remplace la création des tâches d’incident déjà au socle). Building Bridge au-delà du panneau d’alarme et AI + Ops : options, à tarifer. |
| Bouton panique (menace active, 911) | Portail | Socle — sécurité des personnes, jamais bloqué |
| Poste de sécurité + CORO Report (main courante, quarts, consignes, suivis, rapports) | Portail | **Socle** (activé sur le serveur : `INCIDENT_REPORTS_ENABLED`, `OPERATIONAL_LOG_ENABLED`) |
| CORO Sentinelle (borne QR, pointage PIN, présence, évacuation, dénombrement) | Portail + Public (borne) | **Option** — prix public par site 119/95/71 $/mois (prix partenaire revendeur 99/79/59 $) + mise en service 400 $ (première borne), 250 $ par borne additionnelle, déplacement 0,73 $/km |
| Résilience (indice CORO), Intelligence organisationnelle | Portail | Option — comprise dans Sentinelle |
| Import employés, PIN, consentement SMS | Portail | Option — compris dans Sentinelle |
| Sentinelle Population (portail population, alertes, preuves) | Portail + Public | **Option — prix sur devis** (simulateur à développer) |
| CORO Display (plans d’évacuation sur écrans, mode urgence) | Portail + écrans | **Option — prix sur devis** (simulateur à développer) |

## 5. Multi-sites, intégrations et services

| Fonction / module | Où | Socle / Option |
|---|---|---|
| CORO Network (supervision d’un parc, carte, à surveiller, régions, délégations) | Portail (responsable corporatif = tout son parc ; gestionnaire = son portefeuille + ce que le corporatif lui délègue ; ancien amorçage App `/network-setup` conservé) | **Socle pour les comptes de gestion** (depuis le 5 déc. 2026, sans contrat ; l’ancien droit `NETWORK` n’a plus d’effet). |
| Building Bridge / intégrations d’alarmes | — | Non livré (priorité future) |
| Communication de masse municipale (voix, SMS, courriel à toute une ville) | — | Non livré (futur module distinct, sur devis) |
| Services professionnels (implantation, revue senior) | — | Option facturée à part |
| Exclusivité (domaines × territoire × durée) | — | Option (`exclusivity-pricing.registry.ts`) |

## 5 bis. Grilles de prix du socle (CORO Professional, `professional-direct/v5`, 4 déc. 2026)

Deux offres, chacune comprend tout le socle (sections 1 à 4, options exclues) :

- **Propriétaire ou gestionnaire** : prix annuel selon le nombre de bâtiments (sites actifs). 1-3 : 2 400 $ · 4-10 : 4 500 $ · 11-20 : 6 500 $ · 21-30 : 8 000 $ · 31-45 : 11 000 $ · 46-60 : 14 000 $ · 61-75 : 16 500 $ · 76-100 : 20 500 $ · 101-125 : 24 000 $ · 126-150 : 27 000 $ · 151-175 : 30 000 $ · 176-200 : 33 000 $ · au-delà de 200 : + 150 $ par bâtiment.
- **Firme-conseil** : prix annuel selon le nombre de mandats (projets) créés dans l’année. Jusqu’à 50 : 9 500 $ · 51-100 : 16 000 $ · 101-200 : 29 500 $ · au-delà de 200 : + 125 $ par mandat. Les clients de la firme ont le portail et le socle par l’abonnement de la firme.
- **Règle** : un bâtiment est couvert soit par la firme, soit par l’abonnement direct du propriétaire. Le propriétaire paie lui-même s’il veut sa propre organisation ou des options (Sentinelle, Population, Display) ; la firme produit alors pour lui par les mandats partenaires.
- **Implantation** : standard 3 000 $ (paramétrage et formation, jusqu’à 16 h) ; avec import des PMU/PSI existants 5 000 $ ; heures au-delà à 175 $/h, plafond de 5 jours ouvrables (7 000 $) écrit dans l’offre.
- **Sentinelle** : prix public 119 / 95 / 71 $ par site et par mois (1-10, 11-50, 51 et +). Un partenaire revendeur (ex. une firme-conseil qui revend à ses clients) paie 99 / 79 / 59 $ et fixe son propre prix de revente ; CORO fait la mise en service, l’intégration et la formation. Le tarif partenaire n’est pas encore une grille publiée dans le simulateur (à saisir comme prix proposé justifié).
- **Mise en service Sentinelle** : 400 $ par site (première borne), 250 $ par borne additionnelle, frais de déplacement 0,73 $/km (barème ARC 2026, révisé chaque année).
- **Client fondateur** : remise en % (1 à 50), saisie dans « Préparer une offre », appliquée aux abonnements récurrents (forfait, unités additionnelles, Sentinelle) ; **l’exclusivité n’est jamais remisée** ; implantation et heures de service au tarif. Elle est tracée dans l’offre (ligne par ligne) puis dans le contrat.

## 6. Réservé au fondateur (Super Admin), jamais vendu

Centre de contrôle, Mesure de l’usage, CORO AI · Assistant Web (Sophie), Scénarios de recette, Codes QR, volet Commercial et Administration commerciale, Permissions plateforme, Rapports REX globaux, Journal des versions, Blogue.

## 7. Où ce périmètre est appliqué dans le code

| Endroit | Ce qu’il doit refléter |
|---|---|
| `coro-backend/src/capability-entitlements/family-entitlement.ts` (`ENFORCED_FAMILIES`, `FAMILY_ROUTES`) | Seules les **options** contrôlées par contrat dans le portail : Sentinelle, Population et Display. |
| `coro-backend/src/capability-entitlements/capability-coverage.service.ts` (`COVERAGE_OFFERS`, `includedIn`) | Écran « Fonctions actives par client » : `includedIn` pour chaque fonction du socle. |
| `coro-backend/src/commercial-simulator/commercial-family.registry.ts` | Libellés et descriptions des familles du catalogue (socle vs options). |
| Fiche **Contenus et clauses → CORO Professional** (base de données, version approuvée) | Texte « comprend / ne comprend pas » des offres. |
| `coro-client-portal/app/components/PortalLayout.tsx` | Menus du portail. |
| `SWITCHABLE_OPTIONS` (`capability-coverage.service.ts`) et `coro-frontend/components/admin/OptionsSwitchboard.tsx` | Interrupteurs des options dans « Fonctions actives par client » (essai, offert, contrat verrouillé). |
| `coro-website` | Pages publiques : ne jamais présenter une option comme incluse, ni l’inverse. |

## 8. Points ouverts

- **CORO Display** : droit d’accès `DISPLAY` (portée organisation ou client) pilotable par interrupteur ; la gestion dans le portail est contrôlée en mode strict, les écrans (mode urgence) ne sont jamais coupés.
- **Population et Display** : simulateur de prix à développer (en attendant : sur devis).
- **SMS** (décision du 1er déc. 2026) : l’envoi n’est **jamais limité** (sécurité des personnes) ; les frais de SMS sont **facturés en sus** selon l’usage (coût majoré de 15 %). CORO avance le coût Brevo : crédit à surveiller au Centre de contrôle. Refacturation : chaque SMS accepté est compté par bâtiment, client et organisation (`SmsUsageEvent`) ; le 1er du mois, un brouillon de facture par organisation est préparé, avec une ligne par bâtiment (budgets clients par immeuble) (Super Admin → Commercial → « Refacturation des SMS », à activer avec le coût d’un crédit Brevo). Les organisations internes ne sont jamais facturées.

## Historique

| Date | Décision |
|---|---|
| 2026-12-12 | CORO Ops au socle. La firme génère et approuve les protocoles à partir du PMU/PSI approuvé ; le client les ajuste dans son portail sans retirer ni réécrire une étape du plan ; toute version modifiée est approuvée par une autre personne (double contrôle). Exécution pendant les incidents activée client par client par la firme (fermée par défaut). Éditeur sans glisser-déposer en V1 (schéma disposé automatiquement). |
| 2026-12-05 | Les comptes de gestion travaillent de façon autonome, sans dépendre d’une firme ni de CORO : CORO Network et toutes les autorisations CORO Incident (consulter, participer, superviser, commander, activer le PCA) d’office — le responsable corporatif sur tout le parc de sa fiche client, le gestionnaire sur son portefeuille (bâtiments où son courriel figure). Sur ce même périmètre : REX, actions correctives, Poste de sécurité + CORO Report et Display côté client (bâtiments équipés d’écrans) d’office ; Sentinelle Population reste attribuée rôle par rôle (double contrôle). |
| 2026-12-05 | CORO Network s’ouvre par contrat (droit NETWORK) : le responsable corporatif voit et organise tout le parc de sa fiche client, le gestionnaire ses bâtiments ; plus besoin d’un responsable désigné dans l’application. |
| 2026-12-04 | Grille v5 : Sentinelle au prix public 119/95/71 $ (99/79/59 $ = prix partenaire revendeur), implantation standard 3 000 $ (16 h ; heures au-delà 175 $/h, plafond 7 000 $), borne additionnelle 250 $, déplacement 0,73 $/km. |
| 2026-12-04 | Grille v4 : tranche firmes-conseils 101-200 mandats à 29 500 $ (prix de base, la remise fondateur s’applique ensuite) ; l’exclusivité est exclue de la remise « client fondateur ». |
| 2026-12-04 | Grille v3 : tranches 11-20 et 21-30, hausse progressive des grands portefeuilles, site additionnel à 150 $ ; grille firmes-conseils par mandat (9 500 / 16 000 / 25 000 $, + 125 $ au-delà de 200) ; remise « client fondateur » en % sur les abonnements. |
| 2026-12-01 | Crédits de recommandation (250 $) déduits automatiquement, avant taxes, de la prochaine facture du client qui a recommandé ; remis en attente si la facture est annulée. |
| 2026-12-01 | Futur module « Communication de masse municipale » inscrit aux priorités (distinct de Population). |
| 2026-12-01 | SMS ventilés par bâtiment : une ligne de facture par immeuble. |
| 2026-12-01 | Refacturation automatique des SMS : journal d’usage par organisation et brouillon de facture mensuel. |
| 2026-12-01 | SMS sans limite d’envoi ; frais de SMS facturés en sus selon l’usage (fiche CORO Professional v4). |
| 2026-12-01 | Fiche « Contenus et clauses → CORO Professional » alignée (version 3) : Incident, alarme incendie, bouton panique et rapport post-incident dans toutes les offres (plus seulement avec Sentinelle) ; Poste de sécurité + CORO Report inclus ; Network et Display présentés comme options sur devis. |
| 2026-12-01 | Bascule observation / strict du contrôle des options dans « Fonctions actives par client ». |
| 2026-12-01 | CORO Display devient un droit d’accès (`DISPLAY`) pilotable par interrupteur. |
| 2026-12-01 | Interrupteurs des options (Sentinelle, Population, Network) dans « Fonctions actives par client ». |
| 2026-12-01 | Création. Incident (avec alarme incendie), CORO AI / Knowledge, Poste de sécurité + CORO Report et Performance au socle. Sentinelle, Population, Display, Network en option. Population et Display sur devis. |
