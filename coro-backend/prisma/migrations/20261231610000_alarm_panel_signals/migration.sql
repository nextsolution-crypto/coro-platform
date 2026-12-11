-- Dernier signal reçu du panneau d'alarme incendie (preuve du branchement).
ALTER TABLE "BuildingAlarmToken" ADD COLUMN "lastSignal" TEXT;
ALTER TABLE "BuildingAlarmToken" ADD COLUMN "lastSignalAt" TIMESTAMP(3);
