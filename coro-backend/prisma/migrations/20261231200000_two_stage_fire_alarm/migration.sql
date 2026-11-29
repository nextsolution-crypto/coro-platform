-- Alarme incendie à double étape (ajouts rétrocompatibles).
ALTER TABLE "BuildingEmployee" ADD COLUMN "floor" TEXT;
ALTER TABLE "BuildingEmployee" ADD COLUMN "company" TEXT;

ALTER TABLE "IncidentEvent" ADD COLUMN "originFloor" TEXT;
ALTER TABLE "IncidentEvent" ADD COLUMN "alertFloors" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "IncidentEvent" ADD COLUMN "alarmStage" TEXT;
ALTER TABLE "IncidentEvent" ADD COLUMN "generalAlarmAt" TIMESTAMP(3);

CREATE TABLE "BuildingFireAlarmConfig" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "buildingId" TEXT NOT NULL,
  "stages" TEXT NOT NULL DEFAULT 'SINGLE',
  "alertZoneRule" TEXT NOT NULL DEFAULT 'ORIGIN_ADJACENT',
  "floors" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "customZones" JSONB,
  "floorReporting" JSONB,
  "generalAlarmDelayMinutes" INTEGER,
  "source" TEXT,
  "validatedByName" TEXT,
  "validatedAt" TIMESTAMP(3),
  "notes" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BuildingFireAlarmConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BuildingFireAlarmConfig_buildingId_key" ON "BuildingFireAlarmConfig"("buildingId");
CREATE INDEX "BuildingFireAlarmConfig_organizationId_idx" ON "BuildingFireAlarmConfig"("organizationId");
ALTER TABLE "BuildingFireAlarmConfig" ADD CONSTRAINT "BuildingFireAlarmConfig_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
