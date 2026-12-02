-- CORO Display : contenus de rotation, réglages par client, preuve de diffusion.
ALTER TYPE "DisplayPermission" ADD VALUE IF NOT EXISTS 'DISPLAY_CLIENT_CONTENT_SUBMIT';

DO $$ BEGIN
  CREATE TYPE "DisplayContentKind" AS ENUM ('COMMUNICATION', 'SAFETY');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "DisplayContentSource" AS ENUM ('CORO', 'CLIENT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "DisplayContentStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'RETIRED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "DisplayContent" (
  "id" TEXT NOT NULL,
  "source" "DisplayContentSource" NOT NULL,
  "organizationId" TEXT,
  "clientId" TEXT,
  "kind" "DisplayContentKind" NOT NULL,
  "sponsored" BOOLEAN NOT NULL DEFAULT false,
  "advertiserName" TEXT,
  "title" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "sha256" CHAR(64) NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "validFrom" TIMESTAMP(3),
  "validUntil" TIMESTAMP(3),
  "targetClientIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "targetBuildingIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "status" "DisplayContentStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
  "submittedByUserId" TEXT,
  "submittedByClientUserId" TEXT,
  "submittedByName" TEXT NOT NULL,
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DisplayContent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DisplayContent_storageKey_key" ON "DisplayContent"("storageKey");
CREATE INDEX IF NOT EXISTS "DisplayContent_status_kind_idx" ON "DisplayContent"("status", "kind");
CREATE INDEX IF NOT EXISTS "DisplayContent_clientId_status_idx" ON "DisplayContent"("clientId", "status");

CREATE TABLE IF NOT EXISTS "DisplayRotationSetting" (
  "id" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "includeCoroContent" BOOLEAN NOT NULL DEFAULT true,
  "planSeconds" INTEGER NOT NULL DEFAULT 40,
  "communicationSeconds" INTEGER NOT NULL DEFAULT 10,
  "safetySeconds" INTEGER NOT NULL DEFAULT 10,
  "coroRevenueSharePercent" INTEGER NOT NULL DEFAULT 0,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DisplayRotationSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DisplayRotationSetting_clientId_key" ON "DisplayRotationSetting"("clientId");

CREATE TABLE IF NOT EXISTS "DisplayContentPlay" (
  "id" TEXT NOT NULL,
  "contentId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "buildingId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "plays" INTEGER NOT NULL DEFAULT 0,
  "seconds" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DisplayContentPlay_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DisplayContentPlay_contentId_locationId_day_key" ON "DisplayContentPlay"("contentId", "locationId", "day");
CREATE INDEX IF NOT EXISTS "DisplayContentPlay_day_idx" ON "DisplayContentPlay"("day");
DO $$ BEGIN
  ALTER TABLE "DisplayContentPlay" ADD CONSTRAINT "DisplayContentPlay_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "DisplayContent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
