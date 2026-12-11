-- Relevé technique : notes vocales et pré-remplissage du configurateur par CORO AI.
CREATE TABLE "FieldVisitNote" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PROCESSING',
    "storageKey" TEXT,
    "sha256" CHAR(64),
    "mimeType" TEXT,
    "durationSeconds" INTEGER,
    "recordedAt" TIMESTAMP(3),
    "transcript" TEXT,
    "transcriptModel" TEXT,
    "error" TEXT,
    "usedForPrefillAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FieldVisitNote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FieldVisitNote_storageKey_key" ON "FieldVisitNote"("storageKey");
CREATE INDEX "FieldVisitNote_projectId_createdAt_idx" ON "FieldVisitNote"("projectId", "createdAt");

CREATE TABLE "FieldVisitPrefillRun" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PROCESSING',
    "noteIds" TEXT[],
    "photoIds" TEXT[],
    "model" TEXT NOT NULL,
    "proposal" JSONB,
    "error" TEXT,
    "createdById" TEXT NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "appliedById" TEXT,
    "appliedItems" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FieldVisitPrefillRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FieldVisitPrefillRun_projectId_createdAt_idx" ON "FieldVisitPrefillRun"("projectId", "createdAt");
