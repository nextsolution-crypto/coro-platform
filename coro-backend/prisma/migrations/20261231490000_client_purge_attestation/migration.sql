-- Purge d'une fiche client en fin de pilote : attestation conservée après la suppression.
CREATE TYPE "ClientPurgeStatus" AS ENUM ('STORAGE_PENDING', 'SEALED');

CREATE TABLE "ClientPurgeAttestation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedByName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ClientPurgeStatus" NOT NULL DEFAULT 'STORAGE_PENDING',
    "tableCounts" JSONB NOT NULL,
    "totalRows" INTEGER NOT NULL,
    "storageReferences" INTEGER NOT NULL,
    "protectedTables" JSONB,
    "storageDeleted" INTEGER NOT NULL DEFAULT 0,
    "storageAbsent" INTEGER NOT NULL DEFAULT 0,
    "storageFailures" JSONB,
    "backupsExpireBy" TIMESTAMP(3) NOT NULL,
    "sha256" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sealedAt" TIMESTAMP(3),

    CONSTRAINT "ClientPurgeAttestation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ClientPurgeAttestation_organizationId_createdAt_idx" ON "ClientPurgeAttestation"("organizationId", "createdAt");

ALTER TABLE "ClientPurgeAttestation" ADD CONSTRAINT "ClientPurgeAttestation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Une attestation scellée ne change plus et aucune attestation ne se supprime.
CREATE FUNCTION "ClientPurgeAttestation_protect"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ClientPurgeAttestation is append-only';
  END IF;
  IF OLD."status" = 'SEALED' THEN
    RAISE EXCEPTION 'ClientPurgeAttestation is sealed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ClientPurgeAttestation_protect"
BEFORE UPDATE OR DELETE ON "ClientPurgeAttestation"
FOR EACH ROW EXECUTE FUNCTION "ClientPurgeAttestation_protect"();
