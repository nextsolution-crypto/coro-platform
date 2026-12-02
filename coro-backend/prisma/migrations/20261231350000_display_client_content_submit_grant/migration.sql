-- Les utilisateurs clients qui ont déjà l'accès CORO Display reçoivent le droit de proposer des contenus
-- (toujours soumis à l'approbation de CORO). Idempotent.
UPDATE "ClientUser"
SET "displayPermissions" = array_append("displayPermissions", 'DISPLAY_CLIENT_CONTENT_SUBMIT'::"DisplayPermission")
WHERE 'DISPLAY_CLIENT_PLAN_READ'::"DisplayPermission" = ANY("displayPermissions")
  AND NOT ('DISPLAY_CLIENT_CONTENT_SUBMIT'::"DisplayPermission" = ANY("displayPermissions"));
