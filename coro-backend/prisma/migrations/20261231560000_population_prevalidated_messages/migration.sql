-- Messages prévalidés par scénario (envoi rapide Sentinelle Population).
-- Migration additive : colonnes facultatives uniquement.
ALTER TABLE "RueEmergencyScenario"
  ADD COLUMN "alertTitleFR" TEXT,
  ADD COLUMN "alertMessageFR" TEXT,
  ADD COLUMN "alertTitleEN" TEXT,
  ADD COLUMN "alertMessageEN" TEXT,
  ADD COLUMN "allClearTitleFR" TEXT,
  ADD COLUMN "allClearMessageFR" TEXT,
  ADD COLUMN "allClearTitleEN" TEXT,
  ADD COLUMN "allClearMessageEN" TEXT,
  ADD COLUMN "messagesApprovedAt" TIMESTAMP(3),
  ADD COLUMN "messagesApprovedByType" "CoroActorType",
  ADD COLUMN "messagesApprovedById" TEXT;
