-- CORO Network est livré (supervision consolidée d'un parc de bâtiments) :
-- la fonction n'est plus « future » au catalogue des fonctions.
UPDATE "CommercialCapability"
SET "lifecycle" = 'CURRENT',
    "isAvailable" = true,
    "descriptionFr" = 'Supervision consolidée d''un parc de bâtiments et délégations.',
    "descriptionEn" = 'Consolidated building-portfolio supervision and delegations.',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'NETWORK';
