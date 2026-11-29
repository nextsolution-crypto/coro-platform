-- Mandats documentaires entre organisations.
CREATE TYPE "PartnerMandateStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED', 'ENDED');

CREATE TABLE "PartnerMandate" (
    "id" TEXT NOT NULL,
    "ownerOrganizationId" TEXT NOT NULL,
    "ownerClientId" TEXT NOT NULL,
    "producerOrganizationId" TEXT,
    "status" "PartnerMandateStatus" NOT NULL DEFAULT 'PENDING',
    "documentTypes" TEXT[],
    "note" TEXT,
    "invitationCodeHash" TEXT,
    "invitationExpiresAt" TIMESTAMP(3),
    "createdByType" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "acceptedById" TEXT,
    "acceptedByName" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedByType" TEXT,
    "closedByName" TEXT,
    "closingReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PartnerMandate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PartnerMandate_invitationCodeHash_key" ON "PartnerMandate"("invitationCodeHash");
CREATE INDEX "PartnerMandate_ownerOrganizationId_ownerClientId_status_idx" ON "PartnerMandate"("ownerOrganizationId", "ownerClientId", "status");
CREATE INDEX "PartnerMandate_producerOrganizationId_status_idx" ON "PartnerMandate"("producerOrganizationId", "status");

CREATE TABLE "PartnerMandateBuilding" (
    "id" TEXT NOT NULL,
    "mandateId" TEXT NOT NULL,
    "ownerBuildingId" TEXT NOT NULL,
    "producerBuildingId" TEXT,
    "mappedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartnerMandateBuilding_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PartnerMandateBuilding_mandateId_ownerBuildingId_key" ON "PartnerMandateBuilding"("mandateId", "ownerBuildingId");
CREATE INDEX "PartnerMandateBuilding_producerBuildingId_idx" ON "PartnerMandateBuilding"("producerBuildingId");
ALTER TABLE "PartnerMandateBuilding" ADD CONSTRAINT "PartnerMandateBuilding_mandateId_fkey" FOREIGN KEY ("mandateId") REFERENCES "PartnerMandate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PartnerMandateEvent" (
    "id" TEXT NOT NULL,
    "mandateId" TEXT NOT NULL,
    "organizationId" TEXT,
    "action" TEXT NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartnerMandateEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PartnerMandateEvent_mandateId_createdAt_idx" ON "PartnerMandateEvent"("mandateId", "createdAt");
ALTER TABLE "PartnerMandateEvent" ADD CONSTRAINT "PartnerMandateEvent_mandateId_fkey" FOREIGN KEY ("mandateId") REFERENCES "PartnerMandate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectFile" ADD COLUMN "partnerMandateId" TEXT;
ALTER TABLE "ProjectFile" ADD COLUMN "partnerSourceProjectId" TEXT;
ALTER TABLE "ProjectFile" ADD COLUMN "producedByOrganizationName" TEXT;
CREATE INDEX "ProjectFile_partnerMandateId_partnerSourceProjectId_idx" ON "ProjectFile"("partnerMandateId", "partnerSourceProjectId");
