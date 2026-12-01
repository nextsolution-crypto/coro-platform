-- Fiche catalogue de CORO Display, après la validation de la valeur d'énumération.
-- Portée : organisation ou client (un client achète Display pour ses bâtiments).
INSERT INTO "CommercialCapability" (
  "id", "code", "nameFr", "nameEn", "descriptionFr", "descriptionEn",
  "lifecycle", "isAvailable", "displayOrder", "createdAt", "updatedAt"
)
VALUES (
  gen_random_uuid()::text, 'DISPLAY', 'CORO Display', 'CORO Display',
  'Plans d''évacuation sur écrans dans les bâtiments, avec mode urgence.',
  'Evacuation plans on building screens, with emergency mode.',
  'CURRENT', true, 85, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "CapabilityScopePolicy" ("id", "capabilityId", "scope", "status", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, capability."id", scope.value::"CommercialScope",
       CASE WHEN scope.value = 'SITE' THEN 'NOT_ALLOWED'::"CapabilityScopeStatus"
            ELSE 'ALLOWED'::"CapabilityScopeStatus" END,
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "CommercialCapability" capability
CROSS JOIN (VALUES ('ORGANIZATION'), ('CLIENT'), ('SITE')) AS scope(value)
WHERE capability."code" = 'DISPLAY'
ON CONFLICT ("capabilityId", "scope") DO NOTHING;
