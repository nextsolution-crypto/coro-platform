-- CORO Ops — exécution des protocoles (additif ; bascule fermée par défaut)
ALTER TABLE "Client" ADD COLUMN "opsEngineEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Client" ADD COLUMN "opsEngineChangedAt" TIMESTAMP(3);
ALTER TABLE "Client" ADD COLUMN "opsEngineChangedById" TEXT;
ALTER TABLE "IncidentTask" ADD COLUMN "opsRunStepId" TEXT;
CREATE INDEX "IncidentTask_opsRunStepId_idx" ON "IncidentTask"("opsRunStepId");

CREATE TYPE "OpsRunStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'CANCELLED');
CREATE TYPE "OpsRunStepStatus" AS ENUM ('WAITING', 'ACTIVE', 'DONE', 'SKIPPED', 'CANCELLED');

CREATE TABLE "OpsRun" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "protocolId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "incidentEventId" TEXT,
    "trigger" TEXT NOT NULL DEFAULT 'INCIDENT',
    "occurrenceKey" TEXT,
    "launchedByType" "CoroActorType",
    "launchedById" TEXT,
    "launchedByLabel" TEXT,
    "status" "OpsRunStatus" NOT NULL DEFAULT 'PENDING',
    "isExercise" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpsRun_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OpsRun_incidentEventId_key" ON "OpsRun"("incidentEventId");
CREATE UNIQUE INDEX "OpsRun_protocolId_occurrenceKey_key" ON "OpsRun"("protocolId", "occurrenceKey");
CREATE INDEX "OpsRun_organizationId_buildingId_status_idx" ON "OpsRun"("organizationId", "buildingId", "status");

CREATE TABLE "OpsRunStep" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "lane" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "OpsRunStepStatus" NOT NULL DEFAULT 'WAITING',
    "outcome" TEXT,
    "incidentTaskId" TEXT,
    "dueAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "doneByType" "CoroActorType",
    "doneById" TEXT,
    "doneByLabel" TEXT,
    "note" TEXT,
    "lockVersion" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "OpsRunStep_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OpsRunStep_runId_stepId_key" ON "OpsRunStep"("runId", "stepId");
CREATE INDEX "OpsRunStep_status_dueAt_idx" ON "OpsRunStep"("status", "dueAt");
ALTER TABLE "OpsRunStep" ADD CONSTRAINT "OpsRunStep_runId_fkey" FOREIGN KEY ("runId") REFERENCES "OpsRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
