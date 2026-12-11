-- Surveillance du boîtier relié au panneau d'alarme incendie.
ALTER TABLE "BuildingAlarmToken" ADD COLUMN "supervisedSince" TIMESTAMP(3);
ALTER TABLE "BuildingAlarmToken" ADD COLUMN "lastHeartbeatAt" TIMESTAMP(3);
ALTER TABLE "BuildingAlarmToken" ADD COLUMN "silenceAlertedAt" TIMESTAMP(3);
