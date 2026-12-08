-- Fin de pilote : la purge peut viser un seul projet (mandat) plutôt que toute la fiche client.
-- Ajout de colonnes seulement ; les attestations existantes restent de portée « CLIENT ».
CREATE TYPE "PurgeScope" AS ENUM ('PROJECT', 'CLIENT');

ALTER TABLE "ClientPurgeAttestation"
  ADD COLUMN "scope" "PurgeScope" NOT NULL DEFAULT 'CLIENT',
  ADD COLUMN "projectId" TEXT,
  ADD COLUMN "projectName" TEXT;
