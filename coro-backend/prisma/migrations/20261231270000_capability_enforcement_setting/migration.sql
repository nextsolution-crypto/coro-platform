-- Mode de contrôle des options (observation ou strict) piloté depuis l'application.
-- Colonne optionnelle : sans valeur, le comportement reste celui d'aujourd'hui (observation).
ALTER TABLE "PlatformControlCenterSetting" ADD COLUMN IF NOT EXISTS "capabilityEnforcement" VARCHAR(10);
