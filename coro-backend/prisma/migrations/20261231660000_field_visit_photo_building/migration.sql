-- Photos de relevé : rattachement au bâtiment (réutilisables d'une année à l'autre)
-- et validation d'office des photos sûres.
ALTER TABLE "FieldVisitPhoto" ADD COLUMN "buildingId" TEXT;
ALTER TABLE "FieldVisitPhoto" ADD COLUMN "autoValidate" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "FieldVisitPhoto" ADD COLUMN "autoValidatedAt" TIMESTAMP(3);

UPDATE "FieldVisitPhoto" AS p
SET "buildingId" = pr."buildingId"
FROM "Project" AS pr
WHERE pr."id" = p."projectId" AND p."buildingId" IS NULL;

CREATE INDEX "FieldVisitPhoto_buildingId_status_idx" ON "FieldVisitPhoto"("buildingId", "status");
