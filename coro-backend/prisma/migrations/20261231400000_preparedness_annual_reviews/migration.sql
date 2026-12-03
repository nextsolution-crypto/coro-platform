-- Avancement et bilans annuels : indicateurs des rapports d'exercice, catégories
-- des constats, appréciation annuelle par bâtiment et bilan annuel du client.
-- Migration additive et rejouable.

ALTER TABLE "ExerciseReport" ADD COLUMN IF NOT EXISTS "occupantCount" INTEGER;
ALTER TABLE "ExerciseReport" ADD COLUMN IF NOT EXISTS "occupantCountNote" TEXT;
ALTER TABLE "ExerciseReport" ADD COLUMN IF NOT EXISTS "evacuationSeconds" INTEGER;

ALTER TABLE "ExerciseFinding" ADD COLUMN IF NOT EXISTS "category" TEXT;
ALTER TABLE "ExerciseFinding" ADD COLUMN IF NOT EXISTS "urgent" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ExerciseFinding" ADD COLUMN IF NOT EXISTS "verifyBy" TEXT;

CREATE TABLE IF NOT EXISTS "BuildingYearAssessment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "rating" INTEGER,
    "comment" TEXT,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BuildingYearAssessment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BuildingYearAssessment_buildingId_year_key" ON "BuildingYearAssessment"("buildingId", "year");
CREATE INDEX IF NOT EXISTS "BuildingYearAssessment_organizationId_clientId_year_idx" ON "BuildingYearAssessment"("organizationId", "clientId", "year");

DO $$ BEGIN
    CREATE TYPE "AnnualReviewStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'PUBLISHED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "AnnualReview" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "AnnualReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "lockVersion" INTEGER NOT NULL DEFAULT 0,
    "computed" JSONB NOT NULL,
    "content" JSONB NOT NULL,
    "aiModel" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "reviewSubmittedById" TEXT,
    "reviewSubmittedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AnnualReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AnnualReview_clientId_year_key" ON "AnnualReview"("clientId", "year");
CREATE INDEX IF NOT EXISTS "AnnualReview_organizationId_year_idx" ON "AnnualReview"("organizationId", "year");

CREATE TABLE IF NOT EXISTS "AnnualReviewVersion" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "pdfStorageKey" TEXT,
    "pdfSize" INTEGER,
    "documentSha256" TEXT,
    "publishedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientNotifiedAt" TIMESTAMP(3),
    "clientReminderCount" INTEGER NOT NULL DEFAULT 0,
    "clientLastReminderAt" TIMESTAMP(3),
    CONSTRAINT "AnnualReviewVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AnnualReviewVersion_reviewId_versionNumber_key" ON "AnnualReviewVersion"("reviewId", "versionNumber");
CREATE INDEX IF NOT EXISTS "AnnualReviewVersion_reviewId_idx" ON "AnnualReviewVersion"("reviewId");
DO $$ BEGIN
    ALTER TABLE "AnnualReviewVersion" ADD CONSTRAINT "AnnualReviewVersion_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "AnnualReview"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "AnnualReviewClientDecision" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "clientUserId" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "comment" TEXT,
    "ipAddress" TEXT,
    "documentSha256" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AnnualReviewClientDecision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AnnualReviewClientDecision_versionId_clientUserId_key" ON "AnnualReviewClientDecision"("versionId", "clientUserId");
CREATE INDEX IF NOT EXISTS "AnnualReviewClientDecision_versionId_idx" ON "AnnualReviewClientDecision"("versionId");
DO $$ BEGIN
    ALTER TABLE "AnnualReviewClientDecision" ADD CONSTRAINT "AnnualReviewClientDecision_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "AnnualReviewVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
