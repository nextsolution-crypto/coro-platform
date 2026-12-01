-- SMS par bâtiment (ajouts seulement, rétrocompatible).
ALTER TABLE "SmsUsageEvent"
  ADD COLUMN "buildingId" TEXT,
  ADD COLUMN "clientId" TEXT,
  ADD COLUMN "incidentEventId" TEXT;

CREATE INDEX "SmsUsageEvent_organizationId_buildingId_sentAt_idx" ON "SmsUsageEvent"("organizationId", "buildingId", "sentAt");
