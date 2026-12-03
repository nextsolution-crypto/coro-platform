-- Rapports d'exercice : circuit d'approbation client (signature, demande de correction, relances). Idempotent.
ALTER TABLE "ExerciseReportVersion" ADD COLUMN IF NOT EXISTS "clientNotifiedAt" TIMESTAMP(3);
ALTER TABLE "ExerciseReportVersion" ADD COLUMN IF NOT EXISTS "clientReminderCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ExerciseReportVersion" ADD COLUMN IF NOT EXISTS "clientLastReminderAt" TIMESTAMP(3);

-- Les versions déjà publiées avant ce circuit ne déclenchent pas d'avis rétroactif.
UPDATE "ExerciseReportVersion" SET "clientNotifiedAt" = "createdAt" WHERE "clientNotifiedAt" IS NULL AND "createdAt" < TIMESTAMP '2026-12-03 18:00:00';

CREATE TABLE IF NOT EXISTS "ExerciseReportClientDecision" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "reportId" TEXT NOT NULL,
  "versionId" TEXT NOT NULL,
  "versionNumber" INTEGER NOT NULL,
  "clientUserId" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "comment" TEXT,
  "ipAddress" TEXT,
  "documentSha256" CHAR(64),
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExerciseReportClientDecision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExerciseReportClientDecision_versionId_clientUserId_key" ON "ExerciseReportClientDecision"("versionId", "clientUserId");
CREATE INDEX IF NOT EXISTS "ExerciseReportClientDecision_reportId_decidedAt_idx" ON "ExerciseReportClientDecision"("reportId", "decidedAt");
CREATE INDEX IF NOT EXISTS "ExerciseReportClientDecision_organizationId_idx" ON "ExerciseReportClientDecision"("organizationId");
