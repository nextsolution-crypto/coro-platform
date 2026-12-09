-- Mode dégradé Sentinelle : QR signés par la borne hors ligne et pointages
-- transmis au retour du réseau. Ajouts seulement, compatibles avec la version
-- en service.
ALTER TABLE "PresenceSession" ADD COLUMN "issuedOffline" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OccupancyRecord" ADD COLUMN "clientEventId" TEXT;
ALTER TABLE "OccupancyRecord" ADD COLUMN "recordedOffline" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OccupancyRecord" ADD COLUMN "identityUnverified" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "OccupancyRecord_clientEventId_key" ON "OccupancyRecord"("clientEventId");
ALTER TABLE "BuildingKioskToken" ADD COLUMN "offlineAlertedAt" TIMESTAMP(3);
