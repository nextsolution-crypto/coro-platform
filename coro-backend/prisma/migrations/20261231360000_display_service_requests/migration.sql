-- CORO Display : demandes de mise en service des clients. Idempotent.
DO $$ BEGIN
  CREATE TYPE "DisplayServiceRequestType" AS ENUM ('NEW_SCREEN', 'PLAN_CHANGE', 'MOVE_SCREEN', 'REMOVE_SCREEN', 'SCREEN_DOWN', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "DisplayServiceRequestStatus" AS ENUM ('RECEIVED', 'PLANNED', 'IN_PROGRESS', 'DONE', 'REFUSED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "DisplayServiceRequest" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "buildingId" TEXT NOT NULL,
  "locationId" TEXT,
  "publicationId" TEXT,
  "pointX" DOUBLE PRECISION,
  "pointY" DOUBLE PRECISION,
  "type" "DisplayServiceRequestType" NOT NULL,
  "status" "DisplayServiceRequestStatus" NOT NULL DEFAULT 'RECEIVED',
  "floorLabel" TEXT,
  "desiredPlace" TEXT,
  "description" TEXT NOT NULL,
  "photoStorageKey" TEXT,
  "photoMimeType" TEXT,
  "plannedFor" TIMESTAMP(3),
  "refusalReason" TEXT,
  "requestedByClientUserId" TEXT,
  "requestedByName" TEXT NOT NULL,
  "completedAt" TIMESTAMP(3),
  "completedPublicationId" TEXT,
  "billable" BOOLEAN NOT NULL DEFAULT false,
  "billingAmountCents" INTEGER,
  "billingNote" TEXT,
  "billedAt" TIMESTAMP(3),
  "billedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DisplayServiceRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DisplayServiceRequest_reference_key" ON "DisplayServiceRequest"("reference");
CREATE INDEX IF NOT EXISTS "DisplayServiceRequest_status_type_idx" ON "DisplayServiceRequest"("status", "type");
CREATE INDEX IF NOT EXISTS "DisplayServiceRequest_clientId_createdAt_idx" ON "DisplayServiceRequest"("clientId", "createdAt");

CREATE TABLE IF NOT EXISTS "DisplayServiceRequestMessage" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "authorType" TEXT NOT NULL,
  "authorName" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DisplayServiceRequestMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "DisplayServiceRequestMessage_requestId_createdAt_idx" ON "DisplayServiceRequestMessage"("requestId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "DisplayServiceRequestMessage" ADD CONSTRAINT "DisplayServiceRequestMessage_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DisplayServiceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
