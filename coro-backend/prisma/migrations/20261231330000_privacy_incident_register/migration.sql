-- Registre des incidents de confidentialité (Loi 25).
CREATE TABLE "PrivacyIncident" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "discoveredAt" TIMESTAMP(3) NOT NULL,
    "occurredFrom" TIMESTAMP(3),
    "occurredTo" TIMESTAMP(3),
    "occurredDateUnknown" BOOLEAN NOT NULL DEFAULT false,
    "circumstances" TEXT NOT NULL,
    "informationConcerned" TEXT NOT NULL,
    "informationUnknownReason" TEXT,
    "personsAffected" INTEGER,
    "personsAffectedEstimated" BOOLEAN NOT NULL DEFAULT false,
    "organizationId" TEXT,
    "seriousRisk" TEXT NOT NULL DEFAULT 'UNDETERMINED',
    "riskAssessment" TEXT,
    "caiNotifiedAt" TIMESTAMP(3),
    "personsNotifiedAt" TIMESTAMP(3),
    "publicNoticeAt" TIMESTAMP(3),
    "publicNoticeReason" TEXT,
    "measures" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PrivacyIncident_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PrivacyIncident_reference_key" ON "PrivacyIncident"("reference");
CREATE INDEX "PrivacyIncident_discoveredAt_idx" ON "PrivacyIncident"("discoveredAt");
CREATE INDEX "PrivacyIncident_status_idx" ON "PrivacyIncident"("status");
