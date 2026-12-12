-- CORO — événement normalisé et protocoles Ops (additif, sans effet sur l'existant)
CREATE TYPE "CoroEventSource" AS ENUM ('INCIDENT', 'ALARM_PANEL', 'KIOSK', 'SENTINELLE', 'DEVICE', 'SCHEDULE', 'MANUAL', 'SYSTEM');
CREATE TYPE "CoroEventSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');
CREATE TYPE "OpsTriggerKind" AS ENUM ('INCIDENT_TYPE', 'SCHEDULE', 'EVENT', 'MANUAL');
CREATE TYPE "OpsVersionStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'SUPERSEDED', 'REJECTED');

CREATE TABLE "CoroEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "buildingId" TEXT,
    "source" "CoroEventSource" NOT NULL,
    "type" TEXT NOT NULL,
    "severity" "CoroEventSeverity" NOT NULL DEFAULT 'INFO',
    "floor" TEXT,
    "zone" TEXT,
    "incidentEventId" TEXT,
    "payload" JSONB,
    "dedupeKey" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatchedAt" TIMESTAMP(3),
    "dispatchAttempts" INTEGER NOT NULL DEFAULT 0,
    "dispatchError" TEXT,
    CONSTRAINT "CoroEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CoroEvent_organizationId_dedupeKey_key" ON "CoroEvent"("organizationId", "dedupeKey");
CREATE INDEX "CoroEvent_organizationId_buildingId_occurredAt_idx" ON "CoroEvent"("organizationId", "buildingId", "occurredAt");
CREATE INDEX "CoroEvent_dispatchedAt_receivedAt_idx" ON "CoroEvent"("dispatchedAt", "receivedAt");

CREATE TABLE "OpsProtocol" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "triggerKind" "OpsTriggerKind" NOT NULL,
    "incidentType" "IncidentType",
    "triggerConfig" JSONB,
    "activeVersionId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpsProtocol_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OpsProtocol_buildingId_key_key" ON "OpsProtocol"("buildingId", "key");
CREATE INDEX "OpsProtocol_organizationId_buildingId_idx" ON "OpsProtocol"("organizationId", "buildingId");

CREATE TABLE "OpsProtocolVersion" (
    "id" TEXT NOT NULL,
    "protocolId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" "OpsVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "definition" JSONB NOT NULL,
    "origin" JSONB,
    "createdByType" "CoroActorType" NOT NULL,
    "createdById" TEXT NOT NULL,
    "editors" JSONB NOT NULL DEFAULT '[]',
    "submittedAt" TIMESTAMP(3),
    "submittedByType" "CoroActorType",
    "submittedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedByType" "CoroActorType",
    "decidedById" TEXT,
    "decisionNote" TEXT,
    "lockVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpsProtocolVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OpsProtocolVersion_protocolId_versionNumber_key" ON "OpsProtocolVersion"("protocolId", "versionNumber");
CREATE INDEX "OpsProtocolVersion_organizationId_status_idx" ON "OpsProtocolVersion"("organizationId", "status");
ALTER TABLE "OpsProtocolVersion" ADD CONSTRAINT "OpsProtocolVersion_protocolId_fkey" FOREIGN KEY ("protocolId") REFERENCES "OpsProtocol"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "OpsProtocolAudit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "protocolId" TEXT NOT NULL,
    "versionId" TEXT,
    "action" TEXT NOT NULL,
    "actorType" "CoroActorType" NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorLabel" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpsProtocolAudit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OpsProtocolAudit_protocolId_createdAt_idx" ON "OpsProtocolAudit"("protocolId", "createdAt");
ALTER TABLE "OpsProtocolAudit" ADD CONSTRAINT "OpsProtocolAudit_protocolId_fkey" FOREIGN KEY ("protocolId") REFERENCES "OpsProtocol"("id") ON DELETE CASCADE ON UPDATE CASCADE;
