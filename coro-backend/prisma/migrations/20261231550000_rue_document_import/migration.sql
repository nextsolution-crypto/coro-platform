-- Import de documents RUE (PUE, analyse de dispersion) par CORO AI.
CREATE TYPE "RueDocumentImportStatus" AS ENUM ('WAITING_SCAN', 'EXTRACTING', 'READY', 'FAILED', 'DISCARDED');

CREATE TABLE "RueDocumentImport" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "projectFileId" TEXT NOT NULL,
    "documentKind" TEXT NOT NULL DEFAULT 'PUE',
    "status" "RueDocumentImportStatus" NOT NULL DEFAULT 'WAITING_SCAN',
    "proposal" JSONB,
    "pageCount" INTEGER,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "model" TEXT,
    "error" TEXT,
    "appliedItemIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastAppliedAt" TIMESTAMP(3),
    "createdByType" "CoroActorType" NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RueDocumentImport_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RueDocumentImport_buildingId_createdAt_idx" ON "RueDocumentImport"("buildingId", "createdAt");
CREATE INDEX "RueDocumentImport_status_updatedAt_idx" ON "RueDocumentImport"("status", "updatedAt");

ALTER TABLE "RueDocumentImport" ADD CONSTRAINT "RueDocumentImport_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RueDocumentImport" ADD CONSTRAINT "RueDocumentImport_projectFileId_fkey" FOREIGN KEY ("projectFileId") REFERENCES "ProjectFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
