# Matrice de couverture Liquid Glass V2 — acceptation page par page

Générée par `design-system/tools/build-matrix.cjs` à partir de l’inventaire des pages, du registre de routes, du balayage visuel réel (Chrome, Light/Dark, 320/390/768/1600 px, sessions d’un backend de test jetable) et de l’exécution de tous les scripts de test. Le site vitrine `coro-website` est **exclu**.

| | Routes | Actives en Glass (préproduction) | Validées sans réserve | Couverture visuelle |
|---|---:|---:|---:|---:|
| Application CORO | 105 | 2 | 2 | **1.9 %** |
| Portail client | 56 | 0 | 0 | **0 %** |

## Application CORO

| Route | Rendu | Style | Formulaires | Tables | Modales | Sensibilité | Visuel (L/D × 4 largeurs) | Tests de validation | Statut |
|---|---|---|---:|---:|---:|---|---|---|---|
| `/` | skin (plein écran) | none | 0 | 0 | 0 | — | — | — | **NON VALIDÉE** |
| `/activities/portfolio` | Glass natif | inline-hex | 3 | 2 | 0 | — | — | tests locaux | **NON VALIDÉE** |
| `/admin/capability-coverage` | skin + shell Glass | inline-hex | 0 | 1 | 0 | permissions | — | test:capability-entitlements: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/capacity` | skin + shell Glass | inline-hex+tailwind | 0 | 0 | 0 | permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/changelog` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 1 | destructive, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial` | skin + shell Glass | tailwind | 0 | 1 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/assumptions/cost` | skin + shell Glass | tailwind | 2 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:commercial-assumptions: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/assumptions/value` | skin + shell Glass | tailwind | 2 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:commercial-assumptions: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/billing/[organizationId]` | skin + shell Glass | tailwind | 0 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/clauses` | skin + shell Glass | tailwind | 1 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:commercial-clauses: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/configuration` | skin + shell Glass | tailwind | 0 | 1 | 0 | destructive, financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/configurator` | skin + shell Glass | inline-hex+tailwind | 5 | 2 | 2 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:commercial-configurator: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/content` | skin + shell Glass | tailwind | 1 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:commercial-content: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/contracts` | skin + shell Glass | tailwind | 0 | 1 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:organization-contracts: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/dossier/[targetType]/[targetId]` | skin + shell Glass | tailwind | 2 | 0 | 0 | destructive, financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/entitlements` | skin + shell Glass | tailwind | 0 | 1 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:capability-entitlements: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/entitlements/[organizationId]` | skin (plein écran) | tailwind | 1 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:capability-entitlements: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/journey` | skin + shell Glass | tailwind | 1 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/legal-issuer` | skin + shell Glass | tailwind | 1 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:commercial-legal-issuer: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/proposals` | skin + shell Glass | tailwind | 1 | 1 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:commercial-proposals: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/proposals/[proposalId]` | skin + shell Glass | tailwind | 1 | 2 | 1 | destructive, financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:commercial-proposals: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/proposals/new` | skin + shell Glass | tailwind | 1 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:commercial-proposals: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/prospects` | skin + shell Glass | tailwind | 1 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/reconciliation` | skin + shell Glass | tailwind | 0 | 1 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/simulator` | skin + shell Glass | tailwind | 5 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:commercial-simulator: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/commercial/subscriptions/[organizationId]` | skin + shell Glass | tailwind | 0 | 0 | 0 | financial-legal, permissions | — | test:commercial-contracts: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/control-center` | skin + shell Glass | inline-hex | 1 | 1 | 1 | permissions, supervision | — | test:control-center: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/feedback` | skin (plein écran) | none | 0 | 0 | 0 | — | — | — | **NON VALIDÉE** |
| `/admin/health` | skin (plein écran) | inline-hex | 0 | 0 | 0 | permissions, supervision | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/mandates` | skin + shell Glass | inline-hex+tailwind | 1 | 1 | 0 | emergency-content, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/map` | skin + shell Glass | inline-hex | 1 | 0 | 1 | permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/metering` | skin + shell Glass | tailwind | 1 | 1 | 0 | financial-legal, permissions, supervision | — | test:metering: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/organizations` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 1 | destructive, financial-legal, permissions | — | test:organization360: ABSENT<br>test:organization-contracts: ABSENT<br>test:capability-entitlements: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/organizations/[organizationId]` | skin + shell Glass | inline-hex+tailwind | 3 | 3 | 1 | destructive, financial-legal, permissions | — | test:organization360: ABSENT<br>test:organization-contracts: ABSENT<br>test:capability-entitlements: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/organizations/[organizationId]/clients/[clientId]` | skin + shell Glass | inline-hex+tailwind | 2 | 0 | 1 | destructive, financial-legal, permissions | — | test:organization360: ABSENT<br>test:organization-contracts: ABSENT<br>test:capability-entitlements: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/platform-permission-grants` | skin + shell Glass | inline-hex+tailwind+css-module | 1 | 0 | 1 | destructive, financial-legal, permissions | — | test:platform-permission-grants: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/procedures` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 1 | emergency-content, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/procedures/[id]` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 0 | destructive, emergency-content, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/procedures/custom` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 1 | destructive, emergency-content, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/product-catalog` | skin + shell Glass | tailwind | 0 | 0 | 0 | financial-legal, permissions | — | test:commercial-catalog: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/product-catalog/capabilities` | skin + shell Glass | tailwind | 1 | 0 | 0 | financial-legal, permissions | — | test:commercial-catalog: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/product-catalog/price-books` | skin + shell Glass | tailwind | 3 | 1 | 1 | destructive, financial-legal, permissions | — | test:commercial-catalog: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/projects` | skin + shell Glass | inline-hex | 1 | 1 | 0 | permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/qr-codes` | Legacy | inline-hex | 3 | 0 | 1 | permissions | — | — | **EXCLUE** |
| `/admin/referrals` | skin + shell Glass | inline-hex | 1 | 0 | 0 | destructive, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/rex-reports` | skin + shell Glass | inline-hex | 1 | 0 | 0 | permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/task-templates` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 0 | destructive, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/test-scenario-pilots` | skin + shell Glass | inline-hex+css-module | 2 | 0 | 1 | permissions, supervision | — | test:pilot-scenarios: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/admin/web-ai` | skin + shell Glass | tailwind | 0 | 0 | 0 | permissions, supervision | — | test:design-system: ABSENT | **NON VALIDÉE** |
| `/blog` | skin + shell Glass | inline-hex+tailwind | 0 | 0 | 0 | destructive | — | — | **NON VALIDÉE** |
| `/blog/[id]/edit` | skin + shell Glass | inline-hex+tailwind | 2 | 0 | 0 | destructive | — | — | **NON VALIDÉE** |
| `/blog/new` | skin + shell Glass | inline-hex+tailwind | 2 | 0 | 0 | destructive | — | — | **NON VALIDÉE** |
| `/bookings` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 1 | destructive, emergency-content | — | test:bookings: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/buildings` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 1 | destructive | — | — | **NON VALIDÉE** |
| `/buildings/[id]` | skin + shell Glass | inline-hex+tailwind+css-module | 6 | 1 | 1 | destructive, documents | — | test:design-system: ABSENT | **NON VALIDÉE** |
| `/buildings/compliance` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 0 | — | — | — | **NON VALIDÉE** |
| `/buildings/map` | skin + shell Glass | inline-hex | 1 | 0 | 1 | — | — | tests locaux | **NON VALIDÉE** |
| `/clients` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 1 | destructive | — | — | **NON VALIDÉE** |
| `/clients/[id]` | skin + shell Glass | inline-hex+tailwind | 4 | 0 | 1 | destructive, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/clients/[id]/portfolio` | skin + shell Glass | inline-hex+tailwind | 2 | 1 | 0 | — | — | — | **NON VALIDÉE** |
| `/configurator/[projectId]` | skin (plein écran) | inline-hex+tailwind | 3 | 1 | 1 | destructive, documents, emergency-content | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/configurator/pca/[projectId]` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 0 | destructive, documents, emergency-content | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/dashboard` | Glass natif | inline-hex+tailwind | 0 | 1 | 0 | — | — | tests locaux | **GA (pilote)** |
| `/dashboard/rendement` | skin + shell Glass | tailwind | 2 | 6 | 0 | financial-legal, permissions | — | test:rendement: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/display` | skin + shell Glass | inline-hex+css-module | 3 | 1 | 2 | destructive, documents, emergency-content | — | test:display-manager: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/editor/[projectId]` | skin (plein écran) | inline-hex+tailwind | 17 | 16 | 6 | destructive, documents, emergency-content | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/editor/[projectId]/procedures/[procedureId]` | skin (plein écran) | inline-hex+tailwind | 2 | 0 | 1 | destructive, documents, emergency-content | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/exercise-reports` | skin + shell Glass | inline-hex+css-module | 1 | 0 | 0 | documents, emergency-content, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/exercise-reports/[id]` | skin + shell Glass | inline-hex+css-module | 1 | 0 | 0 | documents, emergency-content, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/glass-kit` | Glass natif | none | 0 | 0 | 0 | — | — | — | **OUTIL DE DÉVELOPPEMENT** |
| `/incident-reports` | skin + shell Glass | inline-hex+css-module | 1 | 0 | 0 | documents, emergency-content, permissions | — | test:design-system: ABSENT | **NON VALIDÉE** |
| `/library` | skin + shell Glass | inline-hex+tailwind | 2 | 0 | 1 | destructive, emergency-content | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/library/procedures/[procedureId]` | skin (plein écran) | inline-hex+tailwind | 2 | 0 | 1 | destructive, documents, emergency-content | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/login` | skin (plein écran) | inline-hex+tailwind | 3 | 0 | 0 | auth | — | test:auth-hydration: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/manual` | skin + shell Glass | inline-hex+css-module | 1 | 0 | 0 | — | — | tests locaux | **NON VALIDÉE** |
| `/network-setup` | skin + shell Glass | inline-hex | 2 | 1 | 1 | — | — | — | **NON VALIDÉE** |
| `/notifications` | skin + shell Glass | inline-hex | 0 | 0 | 0 | destructive | — | — | **NON VALIDÉE** |
| `/operational-directives` | skin + shell Glass | inline-hex+css-module | 2 | 0 | 0 | destructive, permissions | — | test:design-system: ABSENT | **NON VALIDÉE** |
| `/operational-shifts` | skin + shell Glass | inline-hex+css-module | 1 | 0 | 0 | permissions | — | test:design-system: ABSENT | **NON VALIDÉE** |
| `/partner-mandates` | skin + shell Glass | inline-hex | 1 | 0 | 0 | destructive, emergency-content | — | — | **NON VALIDÉE** |
| `/planning` | skin + shell Glass | inline-hex+css-module | 7 | 0 | 2 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/profile` | Glass natif | inline-hex+tailwind | 2 | 0 | 0 | destructive | — | — | **GA (pilote)** |
| `/profile/rendement` | skin + shell Glass | tailwind | 2 | 6 | 0 | financial-legal | — | test:rendement: ABSENT<br>test:skin: ABSENT | **NON VALIDÉE** |
| `/projects` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 1 | — | — | tests locaux | **NON VALIDÉE** |
| `/projects/[id]` | skin + shell Glass | inline-hex+tailwind | 4 | 0 | 4 | destructive, documents | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/projects/[id]/activities` | skin (plein écran) | inline-hex+tailwind+css-module | 4 | 1 | 3 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/projects/[id]/mandate` | skin + shell Glass | inline-hex+tailwind | 7 | 1 | 3 | destructive, emergency-content | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/projects/[id]/procedures` | skin + shell Glass | inline-hex+tailwind | 2 | 0 | 2 | destructive, emergency-content | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/referrals` | skin + shell Glass | inline-hex+tailwind | 0 | 1 | 0 | — | — | — | **NON VALIDÉE** |
| `/reset-password` | skin (plein écran) | inline-hex+tailwind | 1 | 0 | 0 | auth | — | test:auth-hydration: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/security-workstation` | skin + shell Glass | inline-hex+css-module | 1 | 0 | 0 | documents, emergency-content, permissions | — | test:security-workstation: ABSENT<br>test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/settings` | Glass natif | inline-hex | 0 | 0 | 0 | permissions | — | tests locaux | **NON VALIDÉE** |
| `/settings/activity-types` | skin + shell Glass | inline-hex+tailwind | 2 | 0 | 0 | destructive, permissions | — | tests locaux | **NON VALIDÉE** |
| `/settings/feedback` | skin (plein écran) | none | 0 | 0 | 0 | — | — | tests locaux | **NON VALIDÉE** |
| `/settings/module1-template` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 0 | — | — | tests locaux | **NON VALIDÉE** |
| `/settings/organization` | skin + shell Glass | inline-hex+tailwind | 4 | 0 | 0 | destructive, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/settings/profile` | skin (plein écran) | none | 0 | 0 | 0 | — | — | tests locaux | **NON VALIDÉE** |
| `/settings/task-templates` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 0 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/settings/timelog-categories` | skin + shell Glass | inline-hex+tailwind | 1 | 0 | 0 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/settings/training-questionnaires` | Legacy | inline-hex+tailwind | 2 | 0 | 1 | destructive, permissions | — | tests locaux | **EXCLUE** |
| `/settings/users` | skin + shell Glass | inline-hex+tailwind | 3 | 1 | 2 | destructive, permissions | — | test:skin: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/support` | skin + shell Glass | inline-hex | 1 | 0 | 0 | — | — | — | **NON VALIDÉE** |
| `/support/[id]` | skin + shell Glass | inline-hex | 1 | 0 | 0 | — | — | — | **NON VALIDÉE** |
| `/support/console` | skin + shell Glass | inline-hex | 1 | 1 | 0 | permissions | — | test:ui-units: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/support/console/[id]` | skin + shell Glass | inline-hex | 1 | 0 | 0 | permissions | — | test:ui-units: ABSENT<br>test:design-system: ABSENT | **NON VALIDÉE** |
| `/timelog` | skin + shell Glass | inline-hex+tailwind | 3 | 1 | 2 | destructive | — | tests locaux | **NON VALIDÉE** |

## Portail client

| Route | Rendu | Style | Formulaires | Tables | Modales | Sensibilité | Visuel (L/D × 4 largeurs) | Tests de validation | Statut |
|---|---|---|---:|---:|---:|---|---|---|---|
| `/` | skin (plein écran) | inline-hex | 0 | 0 | 0 | destructive | — | — | **NON VALIDÉE** |
| `/activities` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive | — | — | **NON VALIDÉE** |
| `/alerte/[token]` | skin (plein écran) | inline-hex | 0 | 0 | 0 | — | — | test:panic-outcome: ABSENT | **NON VALIDÉE** |
| `/bookings` | skin (plein écran) | inline-hex+tailwind | 1 | 0 | 1 | destructive | — | test:skin: ABSENT<br>test:bookings: ABSENT | **NON VALIDÉE** |
| `/buildings` | skin (plein écran) | inline-hex+css-module | 0 | 0 | 0 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/buildings/[id]` | skin (plein écran) | inline-hex+css-module | 3 | 0 | 0 | destructive | — | test:skin: ABSENT<br>test:offline-documents: ABSENT | **NON VALIDÉE** |
| `/d/[publicDisplayId]` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 0 | — | — | test:skin: ABSENT<br>test:display-client: ABSENT | **NON VALIDÉE** |
| `/dashboard` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive | — | — | **NON VALIDÉE** |
| `/display` | skin (plein écran) | inline-hex+css-module | 1 | 1 | 0 | destructive | — | test:skin: ABSENT<br>test:display-client: ABSENT | **NON VALIDÉE** |
| `/documents` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 0 | destructive | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/documents/[id]` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 2 | destructive | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/files/[id]` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 1 | destructive | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/forgot-password` | skin (plein écran) | none | 1 | 0 | 0 | auth | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/intelligence` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/intervention/[token]` | skin (plein écran) | inline-hex | 0 | 0 | 0 | emergency-content | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/kiosk/[token]` | skin (plein écran) | inline-hex | 1 | 0 | 1 | emergency-content | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/kiosk/qr/[token]` | skin (plein écran) | inline-hex | 0 | 0 | 0 | emergency-content | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/knowledge` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 0 | destructive | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/knowledge/library-sources/[id]` | skin (plein écran) | none | 0 | 0 | 0 | destructive | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/knowledge/sources/[id]` | skin (plein écran) | inline-hex | 0 | 0 | 0 | destructive | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/login` | skin (plein écran) | inline-hex | 1 | 0 | 0 | auth, destructive | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/magic` | skin (plein écran) | inline-hex+tailwind | 0 | 0 | 0 | auth | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/magic-link` | skin (plein écran) | none | 1 | 0 | 0 | auth | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/manual` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 0 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/map` | skin (plein écran) | inline-hex | 0 | 0 | 1 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/network` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 0 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/network/administration` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 0 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/network/analytics` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 0 | destructive | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/network/buildings/[id]` | skin (plein écran) | inline-hex+css-module | 0 | 0 | 0 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/notifications` | skin (plein écran) | inline-hex | 0 | 0 | 0 | destructive | — | — | **NON VALIDÉE** |
| `/offline` | skin (plein écran) | inline-hex | 0 | 0 | 0 | — | — | — | **NON VALIDÉE** |
| `/offline-documents` | skin (plein écran) | inline-hex+css-module | 0 | 0 | 0 | destructive | — | test:skin: ABSENT<br>test:offline-documents: ABSENT | **NON VALIDÉE** |
| `/partner-mandates` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive, emergency-content | — | — | **NON VALIDÉE** |
| `/population/[publicSlug]` | skin (plein écran) | inline-hex+css-module | 8 | 0 | 0 | emergency-content | — | test:skin: ABSENT<br>test:population-identity: ABSENT<br>test:population-profile: ABSENT<br>test:population-sharing: ABSENT<br>test:sms-compliance: ABSENT | **NON VALIDÉE** |
| `/presence/[kioskToken]` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive, emergency-content | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/profile` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive | — | — | **NON VALIDÉE** |
| `/questionnaire/[token]` | skin (plein écran) | inline-hex | 1 | 0 | 0 | — | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/reset-password` | skin (plein écran) | none | 1 | 0 | 0 | auth | — | test:skin: ABSENT | **NON VALIDÉE** |
| `/security-workstation` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 1 | destructive | — | test:skin: ABSENT<br>test:client-operations: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]` | skin (plein écran) | inline-hex | 0 | 0 | 3 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/corrective-actions/[actionId]` | skin (plein écran) | inline-hex+css-module | 2 | 0 | 1 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/employes` | skin (plein écran) | inline-hex | 1 | 1 | 2 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/evacuation` | skin (plein écran) | inline-hex | 1 | 0 | 1 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/exercise-actions/[actionItemId]` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 0 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/historique` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/incident` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/incidents` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/incidents/[incidentId]` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 0 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/invitations` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/population` | skin (plein écran) | inline-hex+css-module | 3 | 1 | 3 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT<br>test:population-sharing: ABSENT<br>test:population-identity: ABSENT<br>test:population-profile: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/population/evidence/[evidenceId]` | skin (plein écran) | inline-hex+css-module | 0 | 2 | 1 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT<br>test:population-sharing: ABSENT<br>test:population-identity: ABSENT<br>test:population-profile: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/population/reviews/[reviewId]` | skin (plein écran) | inline-hex+css-module | 1 | 0 | 1 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT<br>test:population-sharing: ABSENT<br>test:population-identity: ABSENT<br>test:population-profile: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/rapports` | skin (plein écran) | inline-hex | 0 | 2 | 0 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/sentinelle/[buildingId]/resilience` | skin (plein écran) | inline-hex | 0 | 1 | 0 | destructive, emergency-content | — | test:skin: ABSENT<br>test:sentinelle-auth: ABSENT | **NON VALIDÉE** |
| `/support` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive | — | tests locaux | **NON VALIDÉE** |
| `/support/[id]` | skin (plein écran) | inline-hex | 1 | 0 | 0 | destructive | — | tests locaux | **NON VALIDÉE** |

