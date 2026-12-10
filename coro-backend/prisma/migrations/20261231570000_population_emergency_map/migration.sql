-- Carte d'urgence Sentinelle Population : halos de dispersion par scénario
-- et position approximative des établissements. Migration additive.
ALTER TABLE "RueEmergencyScenario"
  ADD COLUMN "severeDistanceKm" DOUBLE PRECISION,
  ADD COLUMN "severeEndpointName" TEXT,
  ADD COLUMN "awarenessDistanceKm" DOUBLE PRECISION,
  ADD COLUMN "awarenessEndpointName" TEXT;

ALTER TABLE "RueSurroundingAsset"
  ADD COLUMN "positionApproximate" BOOLEAN NOT NULL DEFAULT false;
