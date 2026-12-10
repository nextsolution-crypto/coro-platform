-- Envoi en urgence : les inscrits les plus proches du site d'abord.
-- Migration additive.
ALTER TABLE "PopulationAlertDelivery" ADD COLUMN "priorityDistanceM" INTEGER;
CREATE INDEX "PopulationAlertDelivery_alertId_status_priorityDistanceM_idx"
  ON "PopulationAlertDelivery"("alertId", "status", "priorityDistanceM");
