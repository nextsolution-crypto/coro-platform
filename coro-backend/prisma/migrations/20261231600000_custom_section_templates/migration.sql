-- Bibliothèque des sections personnalisées (modèles par organisation).
CREATE TABLE "CustomSectionTemplate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "documentType" "DocumentType",
    "titleFr" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL DEFAULT '',
    "htmlFr" TEXT NOT NULL,
    "htmlEn" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomSectionTemplate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomSectionTemplate_organizationId_isActive_idx" ON "CustomSectionTemplate"("organizationId", "isActive");

ALTER TABLE "CustomSectionTemplate" ADD CONSTRAINT "CustomSectionTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Sections personnalisées reprises lors de la duplication pour l'année suivante.
ALTER TABLE "Project" ADD COLUMN "carriedCustomSections" JSONB;
