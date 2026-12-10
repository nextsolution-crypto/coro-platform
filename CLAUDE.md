# CORO — Instructions pour Claude

Contexte complet et détaillé : `CORO_CONTEXTE_REPRISE_v4.md` (racine). Ce fichier est le résumé opérationnel à lire en premier.

## 1. Qui est Mathieu et comment travailler avec lui

- Fondateur et product owner de CORO. **Ne code pas** — toi (Claude) fais tout le travail technique.
- Il copie-colle le code, exécute les commandes terminal, utilise VS Code et GitHub.
- Travaille toujours **en français**, une étape à la fois, en expliquant brièvement chaque modification.
- Préfère les **fichiers complets** aux diffs partiels quand la modification est complexe (plusieurs bugs passés causés par des remplacements partiels mal alignés).
- Ses confirmations sont très concises : "c bon", "c fait", "c deployé et ok", "RAS", "Ça fonctionne" — ne pas attendre plus de détails.
- Documents produits par la plateforme : bilingues FR/EN.

## 2. Stack et environnement

| Composant | Techno | Dossier | Port dev |
|---|---|---|---|
| App conseiller | Next.js 15 + TS + Tailwind + Zustand | `coro-frontend` | 3000 |
| Backend | NestJS + TS + Prisma 6.19.3 | `coro-backend` | 3002 |
| Portail client (PWA) | Next.js 15 | `coro-client-portal` | 3001 |
| Site vitrine | Next.js 15 | `coro-website` | 3003 |
| DB | PostgreSQL (`coro_db`, service Windows) | — | 5432 |

- Monorepo : 4 apps, commits depuis la racine `F:\coro-platform` avec `git add -A`.
- Vérif obligatoire après modif : `npx tsc --noEmit` dans le sous-dossier concerné.
- Admin local : `admin@coro.app`, mot de passe dans le gestionnaire de Mathieu (jamais dans le dépôt, qui est public). Base locale vide : `SEED_ADMIN_PASSWORD=… npx ts-node seed.ts`.
- LanguageTool 6.6 (correcteur orthographique) : à lancer manuellement chaque session sur le port 8081 (Java 17 requis) — voir v4 pour la commande.
- Design system : fond `#F8F9FA`, cards `#FFFFFF`, rouge primaire `#C0392B`/hover `#A93226`, textes `#2C3E50`/`#6C757D`/`#ADB5BD`. Inline CSS préféré à Tailwind pour la précision des couleurs. `rounded-md` (6px) cards/modals, `rounded` (4px) boutons/inputs.
- PowerShell + dossiers `[id]`/`[projectId]` : toujours utiliser `-LiteralPath`.
- Rate limiting global actif (`@nestjs/throttler` : 120 req/min, 2000 req/h par IP).
- **Dépôt GitHub public** : aucun mot de passe, jeton, clé ni adresse IP de serveur dans un fichier versionné.
- **Déploiement** (workflow `deploy.yml`) : toujours `incident_report_file_security_mode=CLAMAV_ON_DEMAND` (ClamAV démarré seulement quand une pièce jointe attend son analyse ; `DISABLED` retire le minuteur et coupe les pièces jointes).
- Prod : `app.getcoro.io` / `api.getcoro.io` / `client.getcoro.io` / `getcoro.io` — VPS DigitalOcean Toronto, déploiement auto CI/CD sur push `main`, Prisma épinglé à `6.19.3` (v7 casse le schema).

## 3. État d'avancement réel des modules (scan du code — 13 sept. 2026, revue complète le 30 nov. 2026)

**Documentaires** : PMU/PSI/PCA = 100% fonctionnels (configurateur + export PDF). **PGC/PRA/PUE = pages marketing "Phase 2" seulement**, aucun configurateur applicatif — ne pas supposer qu'ils sont fonctionnels comme PMU/PSI/PCA.

**Modules applicatifs livrés** : approbation documentaire, notifications in-app, délais mandats + alertes, générateur procédures IA, REPTOX (88 substances), portefeuille mandats, capacity planning, toasts globaux, health score portefeuille, bookings/réservations, espace fichiers projet collaboratif, chat IA "Sophie" (site vitrine), tracking engagement client, MFA (conseiller + client) + refresh tokens + trusted devices + magic links.

**CORO Sentinelle (registre d'occupation)** — cœur : borne kiosque QR dynamique, pointage PIN, mode évacuation. Étendu avec plusieurs volets majeurs, **tous complets et déployés en production** :
- **Module Incident ✅** : 15 types d'incident, déclenchement avec tâches par rôle, SMS Brevo, accusés de réception, mode exercice, incidents multiples simultanés.
- **Bouton panique ✅** : déclenchement menace active en 1 geste (`POST /client-portal/buildings/:buildingId/panic`), message bilingue FR/EN + script d'appel 911 intégré, notifie 3 niveaux de contacts (responsable bâtiment → contact corpo de la fiche client → membres d'urgence présents).
- **Boucle REX ✅** : formulaire post-incident (ISO 22301), rapport PDF 7 sections conforme CNPI/CNESST.
- **Résilience opérationnelle / indice CORO ✅** : score pondéré 4 composantes, snapshot quotidien, tendance 90 jours.
- **Intelligence organisationnelle ✅** : page `/intelligence` portail client, recommandations CRITIQUE/ATTENTION/INFO, vue multi-bâtiments, graphique tendance 90j, actions correctives intégrées.
- **Import employés multi-source ✅** : CSV avec mapping étendu Azure AD / Google Workspace / ADP / BambooHR (fallback displayName), déduplication, PINs auto, envoi en lot.
- **Consentement SMS LPCAP ✅** : SMS filtré si pas de consentement (`smsConsent`), envoi via Brevo.
- **CRON fermeture check-ins oubliés ✅** : job horaire, ferme après 16h les check-ins restés ouverts.
- **Mode dégradé ✅** (PR #739, déc. 2026) : réseau du bâtiment coupé → la borne signe elle-même ses QR (`presence-offline.ts`, clé annulée par régénération, usage unique, fenêtre 5 min) ; visiteurs gardés sur la borne et renvoyés sans doublon (`clientEventId`) ; panne totale → pointage employé sur la borne (liste prénom + initiale, NIP scellé ECDH/AES-GCM `kiosk-pin-seal.ts`, vérifié au retour du réseau, sinon « non vérifié ») ; liste d'évacuation gardée hors ligne avec confirmations en attente ; liste des présents imprimable ; suivi des bornes : signe de vie chaque minute + journal noté par la borne (démarrage, réseau perdu/retrouvé, débranchée/rebranchée, batterie faible ; `kiosk-health.ts` côté borne, `POST occupancy/kiosk/heartbeat`, modèle `SentinelleKioskEvent` 90 jours) ; alertes courriel FR/EN au responsable du bâtiment, au gestionnaire (`buildingIds`), au responsable corporatif de la fiche client et à l'équipe de sécurité du bâtiment + notification CORO (organisation de démonstration : courriels simulés, jamais envoyés) : silence > 10 min, rétablie (avec la cause), débranchée > 5 min, batterie < 20 % ; redémarrage ou coupure réseau brefs = notification seulement ; borne déjà muette depuis plus de 24 h = pas d'alerte (`kiosk-offline-watch.service.ts`) ; carte « État de la borne » sur la page du registre.
- **Points de rassemblement ✅** (lot 2, déc. 2026) : points par bâtiment (`AssemblyPoint` : nom, emplacement, étages, QR régénérable ; réglés sur la page du registre, supervision seulement pour l'équipe de sécurité) avec affiche FR/EN à imprimer ; pendant une évacuation, chacun scanne le QR du point (`/rassemblement/:token` → `occupancy/presence/assembly/:token`, téléphone reconnu ou NIP, blocage anti-essais) : « en sécurité » ou « besoin d'aide » ; lien personnel (`/securite/:token`, empreinte seule en base, 12 h) envoyé par SMS (consentement) ou courriel quand un incident ouvre l'évacuation (aussi en exercice, avec la mention « [EXERCICE / DRILL] » ; seul message d'occupant envoyé en exercice, décision du 9 déc. 2026) ; le responsable choisit son point, scanne les QR personnels à la suite (badge, téléphone, invitation) et voit le décompte par point ; ventilation par point dans le rapport d'évacuation. Sources du journal : WARDEN, FLOOR_WARDEN, MUSTER_QR, SELF_LINK, WARDEN_SCAN (`assembly-point.service.ts`).
- **Liste officielle RUE (annexe 1)** : chargée par le fondateur depuis les fichiers XML de Justice Canada (FR + EN, DORS/2019-51) dans `/admin/rue-reference` (aperçu, échantillon à vérifier, empreinte exigée pour appliquer ; substances retirées désactivées, jamais supprimées) — `population/rue-reference/`.
- **Configurateur RUE autonome** (déc. 2026) : le client saisit lui-même ses données RUE dans le portail (`/sentinelle/:id/population/rue`, API `client-portal/buildings/:id/population/rue`, `population/rue-configuration/`) — assujettissement, substances de l'annexe 1 (recherche dans la liste officielle, seuil atteint ou non), réservoirs, scénarios + analyse de dispersion, zones en cercle autour du bâtiment, mesures d'urgence, milieu environnant (sensibles d'office : hôpital, école, garderie, résidence aînés), autorités et contacts ; données rattachées au bâtiment (partagées avec l'app conseiller) ; écriture = permission Population « Préparer » ; toute modification retire la validation (et l'approbation d'alerte d'une zone, la revue de l'étude si la dispersion change) ; rien n'est supprimé (désactivé). **Import par CORO AI** : le client dépose son PUE ou son analyse de dispersion (PDF/Word, conservé au dossier du bâtiment) ; une tâche attend l'antivirus, extrait le texte (OCR au besoin) et demande une proposition à Claude (pages + citation par élément, rien d'inventé) ; le client coche ce qu'il garde, appliqué en `IMPORT` avec « fichier, p. N », toujours « à valider » (`population/rue-import/`, modèle `RueDocumentImport`, opération IA `RUE_DOCUMENT_EXTRACTION` réelle aussi en démo). **Doublons** entre imports (PUE + rapport de dispersion) ou avec la saisie : repérés et décochés d'office (substance par CAS, scénario par nom ou distance d'impact à 1 %, zone/mesure dans le scénario correspondant, réservoir/établissement par nom, autorité par nom ou téléphone — `rue-import-duplicates.ts`) ; zones et mesures d'un scénario déjà présent s'y rattachent. **Mise en service guidée** (déc. 2026) : liste « Mise en service » en tête de la page Population (`GET …/population/rue/setup`, `population-setup.ts`, mêmes règles que l'approbation de zone, l'activation et l'envoi réel) : données du site → étude de dispersion → zone d'alerte et consignes → validation → approbation de la zone → messages prêts à envoyer → programme et inscription → inscrits (recommandé) → alerte de test (recommandé) ; le bandeau du haut n'affiche « prêt » que si tout est fait (« Prêt — en mode test » / « Prêt à alerter »). Zone « impact modélisé » = référence, jamais d'alerte (raccourci « Créer la zone d'alerte »). Un seul bouton « ALERTER LA POPULATION » (jamais muet sans scénario), message prérempli, vocabulaire simple (mode test / envoi réel). **Envoi rapide** (déc. 2026, cible 30–45 s) : messages d'alerte et de fin d'alerte prévalidés par scénario (champs `alertTitleFR`… `messagesApprovedAt` sur `RueEmergencyScenario`, carte « Messages prêts à envoyer », approbation = permission « Approuver » ; toute modification des messages, de la consigne ou de la mesure retire l'approbation — `scenario-messages.ts`) ; carte « Alerter la population » (scénario → zone, personnes et message exact → une confirmation) ; `POST client-portal/buildings/:id/population/rapid-send` (`population-rapid-send.service.ts`) enchaîne brouillon → prêt → approbation → liste figée → envoi par les mêmes méthodes que le parcours détaillé (même preuve, marque `rapidSend` dans le contexte de l'alerte) ; exige les 3 permissions ; en double contrôle, l'approbation à froid doit venir d'une autre personne ; mode test = type Test + mention TEST. Un exercice en mode test se clôt après la fin d'alerte simulée.
- Plus : substitution automatique des rôles, carte interactive bâtiments.
- **Alarme incendie simple ou double étape** ✅ (dénombrement par étage ou par locataire, responsables d'étage).

**Ajouts livrés (revue du 30 nov. 2026)** :
- **Mandats partenaires** ✅ : un client confie la production de ses documents à une autre organisation (code d'invitation, publication automatique, le plan approuvé le plus récent fait foi).
- **Approbation des documents déposés par le client** ✅ (réglage par client, désactivé par défaut).
- **CORO Network** ✅ (refonte du 5 déc. 2026) : supervision consolidée d'un parc dans le portail client — carte (point par bâtiment coloré selon l'attention), liste « À surveiller » (incident en cours, actions en retard, documents sans preuve), filtres portefeuille/région, analyse 12 mois + CSV. **Ouvert d'office aux comptes de gestion** (décision du 5 déc. 2026, sans contrat) : le responsable corporatif voit tout le parc de sa fiche client et l'organise lui-même (portefeuilles et régions avec `clientId`, rattachements, délégations) ; le gestionnaire l'a aussi d'office sur son portefeuille (ses bâtiments), plus ce que le corporatif lui délègue ; comptes sécurité exclus. Délégations et listes d'utilisateurs limitées à la fiche client (aucune fuite inter-clients).
- **QR Intervention** ✅ (5 déc. 2026) : fiche pompiers publique par incident, valide tant que l'incident est actif (plafond 72 h, `INTERVENTION_ACCESS_TTL_MS`), révocable et régénérable (superviseur), situation en direct (présents, évacuation, personnes à retrouver avec étage et dernier lieu), consultations comptées et notées au journal (au plus une entrée / 10 min), la borne n'affiche jamais un QR révoqué ou expiré.
- **CORO Display** ✅ (plans d'évacuation sur écrans, mode urgence), **Bibliothèque centrale**, **duplication de projet pour l'année suivante et modèles** ✅ (existe, documentée au manuel), documents hors ligne (PWA), relevés et inspections, questionnaires post-formation, rendement de l'équipe.
- **Centre de contrôle du fondateur** ✅ (`/admin/control-center`, refonte du 30 nov. 2026) : à faire trié par urgence, argent (revenu récurrent, factures, renouvellements, offres), clients (activité par organisation — l'ancien « Indice de santé » `/admin/health` y redirige), fiabilité des alertes (SMS/courriels d'urgence, bornes, écrans, tâches automatiques), plateforme (version, stockage, sauvegardes, Brevo, IA) et sécurité. Données : `GET admin/v1/control-center/cockpit` ; suivi `PlatformMonitor` (compteurs horaires `PlatformMetricBucket`, battements `PlatformJobHeartbeat`). Veille : résumé courriel quotidien + SMS critique (anti-doublon `PlatformAlertNotice`) ; panne totale détectée par le workflow `production-uptime-watch.yml` (secrets `CORO_UPTIME_NTFY_TOPIC`, notification sur le téléphone via l’application ntfy).
- **Portail client par profil** ✅ (déc. 2026) : menu en trois sections (Opérations / Gestion / Plus), page « Registre d’occupation » (`/sentinelle`), **Console du poste** (`/console`, accueil de l’équipe de sécurité), liens de retour selon l’origine (`?from=building|console|incidents|dashboard|intelligence`, composant `BackLink`). **Comptes sécurité** (`ClientUser.securityRole` : agent, superviseur, responsable + `jobTitle`) créés par le client dans « Équipe de sécurité » (`/equipe`, API `client-portal/team`) : toujours `CLIENT_MANAGER` limité à des bâtiments (contrainte en base), refus par défaut hors des routes opérationnelles (`client-security-access.ts`, appliqué dans `ClientJwtGuard`). Les **comptes de gestion** reçoivent d'office toutes les autorités CORO Incident (consulter, participer, superviser, commander, activer le PCA) : le responsable corporatif sur chaque bâtiment actif de sa fiche client, le gestionnaire sur son portefeuille (`buildingIds`, bâtiments où son courriel figure) (décision du 5 déc. 2026, `ensureManagementIncidentAuthority`, affectation « tout le bâtiment » accordée par SYSTEM). Ils ont aussi d'office, sur le même périmètre, REX, actions correctives, Poste de sécurité (permissions + `ClientOperationalBuildingAssignment` accordée sans concédant) et Display côté client sur les bâtiments équipés d'écrans (`client-portal/management-defaults.ts`, aligné par `ClientJwtGuard` au plus toutes les 5 min) ; jamais Sentinelle Population (double contrôle). Autorités CORO Incident accordées d'office selon le profil (`SECURITY_INCIDENT_PERMISSIONS`, décision du 4 déc. 2026, portail autonome) : agent = consulter + participer + commander/déclencher ; superviseur (sergent = lieutenant) = + superviser ; responsable = + activer le PCA ; une affectation « tout le bâtiment » par bâtiment, révoquée au retrait du bâtiment ou à la désactivation.
- **CORO Report et Poste de sécurité** : existent (v1), **inclus au socle** (décision du 1er déc. 2026) ; CORO Report 2.0 en cours par Codex.

**Périmètre socle / options** : la référence est **`docs/CORO_PERIMETRE_MODULES.md`** (validé le 1er déc. 2026). La relire avant tout changement de prix, de catalogue, d'offre, de site ou de contrôle des droits ; la mettre à jour dans la même PR si une décision la change. Résumé : socle = documentaire, mandats/équipe/performance, portail, CORO AI/Knowledge, Incident (avec alarme incendie), Poste de sécurité + CORO Report ; options = Sentinelle (prix par site), Population et Display (sur devis), Network, services, exclusivité.

**Commercial (simulateur et offres)** :
- Grille `professional-direct/v5` (4 déc. 2026, détail dans `docs/CORO_PERIMETRE_MODULES.md` §5 bis) : propriétaires par bâtiment (1-3 à 176-200, site additionnel 150 $/an au-delà de 200), firmes-conseils par mandat créé dans l'année (9 500 / 16 000 / 29 500 $, + 125 $/mandat au-delà de 200), remise « client fondateur » en % sur les abonnements récurrents, jamais sur l'exclusivité ; Sentinelle par site au prix public 119/95/71 $ par mois (prix partenaire revendeur 99/79/59 $), mise en service 400 $/site (première borne), 250 $ par borne additionnelle, déplacement 0,73 $/km ; implantation standard 3 000 $ (16 h), avec import des PMU 5 000 $, heures au-delà 175 $/h plafonnées à 7 000 $.
- Exclusivité : grille domaines × territoire × durée (`exclusivity-pricing.registry.ts`), prix vérifié côté serveur ; référence sécurité commerciale, Québec, 3 ans = 50 000 $/an.
- Ce que l'offre « comprend / ne comprend pas » vient de la fiche **Contenus et clauses → CORO Professional** (version approuvée la plus récente) ; les fonctions Sentinelle n'y apparaissent que si Sentinelle est vendue.
- Activation automatique : à l'activation d'un contrat, chaque abonnement ouvre son droit d'accès (organisation). CORO Incident est inclus d'office dans le portail de tous les clients (menu « Incidents », décision du 1er déc. 2026) : seules Sentinelle, Population et Display sont contrôlées par contrat (interrupteurs dans « Fonctions actives par client »). Knowledge, CORO AI, Performance et Poste de sécurité sont aussi inclus d'office. Mode de contrôle : `AUDIT` (observation, rien n'est bloqué) ou `ENFORCE` (strict, options sans droit masquées), choisi par le fondateur dans « Fonctions actives par client » (bascule avec liste des clients touchés, raison et audit ; stocké dans `PlatformControlCenterSetting.capabilityEnforcement`). Une variable `CAPABILITY_ENFORCEMENT` sur le serveur l'emporte (secours).

**Backend actif** (`app.module.ts`) : ~35 modules NestJS. Point d'entrée central du portail client = `client-portal.controller.ts` (~39 endpoints, y compris Sentinelle/Résilience/Intelligence/Actions correctives).

**⚠️ Piège connu** : les dossiers `pca-export/`, `pca-generator/`, `pca-procedures/` sous `src/pca/` sont **vides** (jamais peuplés) — seul `pca-configurator` est actif. L'export/génération PCA passe en réalité par `generator/pca.templates.ts` + `export/builders/pca.builder.ts`. Ne pas chercher de logique dans ces dossiers vides.

**Modèles Prisma** : 58 modèles (`coro-backend/prisma/schema.prisma`, ~1320 lignes). Toujours relire le schéma avant toute migration.

## 4. Règles de travail permanentes

1. **Avant toute modification** : lire le fichier concerné, valider que le problème existe encore et que la correction n'est pas déjà en place. Ne jamais modifier un fichier sans l'avoir lu en premier.
2. **Après toute modification** : `npx tsc --noEmit` dans le bon sous-dossier avant de commit.
3. Git workflow : code → `tsc --noEmit` → `git add -A` (racine) → `git commit` → `git push` → attendre GitHub Actions → SSH si besoin.
4. Commits à des checkpoints logiques, pas après chaque fichier.
5. Ne jamais confirmer un statut ("c'est fait", "ça marche") sans l'avoir vérifié dans le code — Mathieu ne peut pas valider techniquement.
6. En cas de doute sur l'état réel d'un module (ex. PGC/PRA/PUE, sous-dossiers PCA vides), le dire explicitement plutôt que de supposer d'après un ancien contexte.

## 5. Bugs résolus à NE JAMAIS refaire

- **Puppeteer EBUSY/TargetCloseError** : photos non compressées → max 1000px / 80% JPEG.
- **Collision classes CSS** dans les templates PDF : toujours des noms distincts.
- **`@page { margin }`** en conflit avec Puppeteer : utiliser les options de `page.pdf()`, pas le CSS.
- **Sommaire PDF** : dépendance circulaire → génération en 2 passes obligatoire.
- **Refactor export PDF** : vérifier qu'il ne reste pas d'ancien `else if (moduleNum === X)` orphelin.
- **PostgreSQL arrêté après reboot Windows** : vérifier `Get-Service -Name "*postgresql*"`.
- **403 déverrouillage VALIDATED** : `requestRevision` doit accepter les statuts VALIDATED et REVIEW.
- **404 toggle procédure IA** : route correcte = `/custom-procedures/${id}`, pas `/procedures/${id}/toggle`.
- **Body parser NestJS** : limite 25MB à configurer manuellement (uploads base64).
- **CORS prod** : `main.ts` a le localhost en dur — toujours ajouter le domaine prod dans `enableCors()`.
- **URL API frontend** : `lib/api.ts` → `process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002/api'`.
- **Prisma prod** : toujours épingler `prisma@6.19.3` dans les Dockerfiles (v7 casse le schema).
- **Build NestJS** : le point d'entrée compilé est `dist/src/main.js`, pas `dist/main.js`.
- **Sentinelle localStorage cross-device** : borne et téléphone ne partagent pas le localStorage → le QR de la borne encode le `kioskToken` dans l'URL.
- **Routes NestJS Sentinelle** : déclarer les routes spécifiques (`/history`) avant les routes génériques (`:id`) dans le contrôleur.
- **Migration Prisma en CI/CD** : forcer `prisma@6.19.3` et exécuter via `node` dans le container, pas `npx` côté hôte.
- **JwtModule manquant** : tout module utilisant `ClientJwtGuard` doit importer explicitement `JwtModule`.
- **PowerShell + crochets** : `-LiteralPath` obligatoire pour les dossiers `[id]`, `[projectId]`.

## 6. Prochaines priorités

1. **Application mobile native** — consultation terrain.
2. **Intégration systèmes d'alarme physiques** — déclenchement d'incident depuis un système d'alarme tiers.
3. **Carte GIS pendant incident** — visualisation géographique temps réel de l'événement.
4. **Plan particulier OPI (ROPI)** — deadline municipale mars 2027, aucune trace au code encore.
5. **Versioning documentaire** — la duplication de projet pour l'année suivante existe ; reste à évaluer un historique de versions plus complet si besoin.
6. **CRUD bibliothèque complet** — actuellement partiel (procédures GET/POST/PUT seulement, rien pour rôles/codes incident, pas de DELETE).
7. **Traduction automatique FR/EN** (API DeepL).
8. **Haute disponibilité** — Read Replica DigitalOcean.
9. **Module de communication de masse municipale** (futur module, distinct de Population) — alertes à toute une ville par voix (lignes fixes), SMS et courriel ; ciblage par secteur, import des inscrits avec preuve de consentement, débit cible : tout le monde en moins de 5 min (code court SMS ou plusieurs numéros, à valider avec Brevo). Piste : une ville d'environ 50 000 inscrits (déc. 2026). Référence du marché : Somum (Solution Conviviale Communication).
10. **Synchronisation comptable CORO → QuickBooks en ligne** (décision du 4 déc. 2026, après le 7 déc., avant la première facture de CORO Inc.) : à chaque `CommercialInvoice` émise et `CommercialPayment` reçu, créer client, facture (TPS/TVQ) et paiement dans QuickBooks en ligne via son API (OAuth, compte de CORO Inc. créé par Mathieu, d'abord testé sur un compte d'essai) ; journal des envois et reprise sur erreur. Pas de comptabilité générale, paie ni remises de taxes dans CORO. Acomba GO écarté (intégration sur demande seulement).

> Rappel technique toujours valide (non prioritaire) : PGC/PRA/PUE restent en pages marketing "Phase 2" sans configurateur applicatif ; dossiers `pca-export/`, `pca-generator/`, `pca-procedures/` toujours vides.
