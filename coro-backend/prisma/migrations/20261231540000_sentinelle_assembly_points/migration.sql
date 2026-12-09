-- Points de rassemblement Sentinelle (lot 2, déc. 2026). Ajouts seulement,
-- compatibles avec la version en service.
CREATE TABLE "AssemblyPoint" (
    "id" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT,
    "floors" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "publicToken" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AssemblyPoint_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssemblyPoint_publicToken_key" ON "AssemblyPoint"("publicToken");
CREATE INDEX "AssemblyPoint_buildingId_isActive_idx" ON "AssemblyPoint"("buildingId", "isActive");
CREATE INDEX "AssemblyPoint_organizationId_idx" ON "AssemblyPoint"("organizationId");

ALTER TABLE "EvacuationCheckIn" ADD COLUMN "assemblyPointId" TEXT;
ALTER TABLE "EvacuationCheckIn" ADD COLUMN "selfTokenHash" TEXT;
CREATE UNIQUE INDEX "EvacuationCheckIn_selfTokenHash_key" ON "EvacuationCheckIn"("selfTokenHash");
CREATE INDEX "EvacuationCheckIn_assemblyPointId_idx" ON "EvacuationCheckIn"("assemblyPointId");
