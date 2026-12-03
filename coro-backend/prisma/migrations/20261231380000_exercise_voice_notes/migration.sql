-- Rapports d'exercice : notes vocales, transcriptions importées et pré-remplissage IA. Idempotent.
CREATE TABLE IF NOT EXISTS "ExerciseVoiceNote" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "reportId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PROCESSING',
  "tag" TEXT NOT NULL DEFAULT 'NOTE',
  "storageKey" TEXT,
  "sha256" CHAR(64),
  "mimeType" TEXT,
  "sizeBytes" INTEGER,
  "fileName" TEXT,
  "durationSeconds" INTEGER,
  "recordedAt" TIMESTAMP(3),
  "transcript" TEXT,
  "transcriptModel" TEXT,
  "error" TEXT,
  "usedForPrefillAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExerciseVoiceNote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExerciseVoiceNote_storageKey_key" ON "ExerciseVoiceNote"("storageKey");
CREATE INDEX IF NOT EXISTS "ExerciseVoiceNote_reportId_createdAt_idx" ON "ExerciseVoiceNote"("reportId", "createdAt");
CREATE INDEX IF NOT EXISTS "ExerciseVoiceNote_organizationId_status_idx" ON "ExerciseVoiceNote"("organizationId", "status");

CREATE TABLE IF NOT EXISTS "ExercisePrefillRun" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "reportId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PROCESSING',
  "noteIds" TEXT[],
  "proposal" JSONB,
  "model" TEXT,
  "error" TEXT,
  "createdById" TEXT NOT NULL,
  "appliedById" TEXT,
  "appliedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExercisePrefillRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ExercisePrefillRun_reportId_createdAt_idx" ON "ExercisePrefillRun"("reportId", "createdAt");
