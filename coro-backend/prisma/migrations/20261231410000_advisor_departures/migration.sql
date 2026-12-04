-- Plan de départ d'un conseiller : date du dernier jour, remplaçant par défaut,
-- suivi des rappels. Un seul départ planifié à la fois par conseiller.
-- Migration additive et rejouable.

DO $$ BEGIN
    CREATE TYPE "AdvisorDepartureStatus" AS ENUM ('PLANNED', 'COMPLETED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "AdvisorDeparture" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lastDay" DATE NOT NULL,
    "defaultReplacementUserId" TEXT,
    "reason" TEXT NOT NULL,
    "status" "AdvisorDepartureStatus" NOT NULL DEFAULT 'PLANNED',
    "createdByUserId" TEXT NOT NULL,
    "lastReminderStage" INTEGER,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdvisorDeparture_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AdvisorDeparture_organizationId_status_lastDay_idx" ON "AdvisorDeparture"("organizationId", "status", "lastDay");
CREATE INDEX IF NOT EXISTS "AdvisorDeparture_userId_status_idx" ON "AdvisorDeparture"("userId", "status");
-- Un seul départ planifié actif par conseiller (hors schéma Prisma : index partiel).
CREATE UNIQUE INDEX IF NOT EXISTS "AdvisorDeparture_one_planned_per_user" ON "AdvisorDeparture"("userId") WHERE "status" = 'PLANNED';

DO $$ BEGIN
    ALTER TABLE "AdvisorDeparture" ADD CONSTRAINT "AdvisorDeparture_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "AdvisorDeparture" ADD CONSTRAINT "AdvisorDeparture_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "AdvisorDeparture" ADD CONSTRAINT "AdvisorDeparture_defaultReplacementUserId_fkey" FOREIGN KEY ("defaultReplacementUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "AdvisorDeparture" ADD CONSTRAINT "AdvisorDeparture_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
