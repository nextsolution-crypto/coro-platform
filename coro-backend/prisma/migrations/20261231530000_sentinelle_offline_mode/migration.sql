-- Mode dégradé Sentinelle : QR signés par la borne hors ligne et pointages
-- transmis au retour du réseau. Ajouts seulement, compatibles avec la version
-- en service.
ALTER TABLE "PresenceSession" ADD COLUMN "issuedOffline" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OccupancyRecord" ADD COLUMN "clientEventId" TEXT;
ALTER TABLE "OccupancyRecord" ADD COLUMN "recordedOffline" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OccupancyRecord" ADD COLUMN "identityUnverified" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "OccupancyRecord_clientEventId_key" ON "OccupancyRecord"("clientEventId");
ALTER TABLE "BuildingKioskToken" ADD COLUMN "offlineAlertedAt" TIMESTAMP(3);
ALTER TABLE "BuildingKioskToken" ADD COLUMN "offlineSince" TIMESTAMP(3);
ALTER TABLE "BuildingKioskToken" ADD COLUMN "backOnlineAt" TIMESTAMP(3);
ALTER TABLE "BuildingKioskToken" ADD COLUMN "bootId" TEXT;
ALTER TABLE "BuildingKioskToken" ADD COLUMN "bootStartedAt" TIMESTAMP(3);
ALTER TABLE "BuildingKioskToken" ADD COLUMN "lastHeartbeatAt" TIMESTAMP(3);
ALTER TABLE "BuildingKioskToken" ADD COLUMN "batteryLevel" INTEGER;
ALTER TABLE "BuildingKioskToken" ADD COLUMN "charging" BOOLEAN;
ALTER TABLE "BuildingKioskToken" ADD COLUMN "unpluggedSince" TIMESTAMP(3);
ALTER TABLE "BuildingKioskToken" ADD COLUMN "unpluggedAlertedAt" TIMESTAMP(3);
ALTER TABLE "BuildingKioskToken" ADD COLUMN "lowBatteryAlertedAt" TIMESTAMP(3);
ALTER TABLE "BuildingKioskToken" ADD COLUMN "pendingCount" INTEGER;
ALTER TABLE "BuildingKioskToken" ADD COLUMN "appVersion" TEXT;

-- Journal des bornes Sentinelle (90 jours).
CREATE TABLE "SentinelleKioskEvent" (
    "id" TEXT NOT NULL,
    "kioskTokenId" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'BORNE',
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "bootId" TEXT,
    "clientEventId" TEXT,
    "details" JSONB,
    CONSTRAINT "SentinelleKioskEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SentinelleKioskEvent_kioskTokenId_clientEventId_key" ON "SentinelleKioskEvent"("kioskTokenId", "clientEventId");
CREATE INDEX "SentinelleKioskEvent_kioskTokenId_occurredAt_idx" ON "SentinelleKioskEvent"("kioskTokenId", "occurredAt");
CREATE INDEX "SentinelleKioskEvent_buildingId_occurredAt_idx" ON "SentinelleKioskEvent"("buildingId", "occurredAt");

