-- Visite terrain : photos de relevé classées avec l'aide de l'IA. Idempotent.
DO $$ BEGIN
  CREATE TYPE "FieldVisitPhotoStatus" AS ENUM ('PENDING', 'ANALYZED', 'VALIDATED', 'DISCARDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "FieldVisitPhoto" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "sha256" CHAR(64) NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "width" INTEGER,
  "height" INTEGER,
  "fileName" TEXT,
  "capturedAt" TIMESTAMP(3),
  "uploadedById" TEXT NOT NULL,
  "status" "FieldVisitPhotoStatus" NOT NULL DEFAULT 'PENDING',
  "aiTitle" TEXT,
  "aiCategory" TEXT,
  "aiSlotKey" TEXT,
  "aiConfidence" DOUBLE PRECISION,
  "aiContainsPeople" BOOLEAN NOT NULL DEFAULT false,
  "aiContainsDocument" BOOLEAN NOT NULL DEFAULT false,
  "aiNote" TEXT,
  "aiModel" TEXT,
  "aiAnalyzedAt" TIMESTAMP(3),
  "aiError" TEXT,
  "title" TEXT,
  "category" TEXT,
  "slotKey" TEXT,
  "note" TEXT,
  "validatedById" TEXT,
  "validatedAt" TIMESTAMP(3),
  "sentToPmuAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FieldVisitPhoto_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "FieldVisitPhoto_storageKey_key" ON "FieldVisitPhoto"("storageKey");
CREATE INDEX IF NOT EXISTS "FieldVisitPhoto_projectId_createdAt_idx" ON "FieldVisitPhoto"("projectId", "createdAt");
CREATE INDEX IF NOT EXISTS "FieldVisitPhoto_organizationId_status_idx" ON "FieldVisitPhoto"("organizationId", "status");
