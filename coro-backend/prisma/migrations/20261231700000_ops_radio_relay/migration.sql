-- CORO Ops : membres en relais radio et refus d'étape (ajouts seulement).
ALTER TABLE "BuildingEmployee" ADD COLUMN "radioRelay" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "IncidentTask" ADD COLUMN "viaRadio" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "IncidentTask" ADD COLUMN "declinedByEmployeeIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
