-- CORO Network : portefeuilles et régions créés par le client depuis le portail.
ALTER TABLE "CustomerPortfolio" ADD COLUMN "clientId" TEXT;
ALTER TABLE "CustomerPortfolioRegion" ADD COLUMN "clientId" TEXT;

CREATE INDEX "CustomerPortfolio_organizationId_clientId_idx" ON "CustomerPortfolio"("organizationId", "clientId");
CREATE INDEX "CustomerPortfolioRegion_organizationId_clientId_idx" ON "CustomerPortfolioRegion"("organizationId", "clientId");

-- Auteur : un compte de l'application (createdByUserId) OU un compte du
-- portail client (createdByClientUserId), jamais les deux, jamais aucun.
ALTER TABLE "CustomerPortfolio" ALTER COLUMN "createdByUserId" DROP NOT NULL;
ALTER TABLE "CustomerPortfolio" ADD COLUMN "createdByClientUserId" TEXT;
ALTER TABLE "CustomerPortfolio" ADD CONSTRAINT "CustomerPortfolio_createdByClientUserId_fkey"
  FOREIGN KEY ("createdByClientUserId") REFERENCES "ClientUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerPortfolio" ADD CONSTRAINT "CustomerPortfolio_creator_check"
  CHECK (("createdByUserId" IS NULL) <> ("createdByClientUserId" IS NULL));

ALTER TABLE "CustomerPortfolioRegion" ALTER COLUMN "createdByUserId" DROP NOT NULL;
ALTER TABLE "CustomerPortfolioRegion" ADD COLUMN "createdByClientUserId" TEXT;
ALTER TABLE "CustomerPortfolioRegion" ADD CONSTRAINT "CustomerPortfolioRegion_createdByClientUserId_fkey"
  FOREIGN KEY ("createdByClientUserId") REFERENCES "ClientUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerPortfolioRegion" ADD CONSTRAINT "CustomerPortfolioRegion_creator_check"
  CHECK (("createdByUserId" IS NULL) <> ("createdByClientUserId" IS NULL));

ALTER TABLE "CustomerPortfolioRegionLink" ALTER COLUMN "createdByUserId" DROP NOT NULL;
ALTER TABLE "CustomerPortfolioRegionLink" ADD COLUMN "createdByClientUserId" TEXT;
ALTER TABLE "CustomerPortfolioRegionLink" ADD CONSTRAINT "CustomerPortfolioRegionLink_createdByClientUserId_fkey"
  FOREIGN KEY ("createdByClientUserId") REFERENCES "ClientUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerPortfolioRegionLink" ADD CONSTRAINT "CustomerPortfolioRegionLink_creator_check"
  CHECK (("createdByUserId" IS NULL) <> ("createdByClientUserId" IS NULL));

ALTER TABLE "CustomerPortfolioBuildingMembership" ALTER COLUMN "createdByUserId" DROP NOT NULL;
ALTER TABLE "CustomerPortfolioBuildingMembership" ADD COLUMN "createdByClientUserId" TEXT;
ALTER TABLE "CustomerPortfolioBuildingMembership" ADD CONSTRAINT "CustomerPortfolioBuildingMembership_createdByClientUserId_fkey"
  FOREIGN KEY ("createdByClientUserId") REFERENCES "ClientUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerPortfolioBuildingMembership" ADD CONSTRAINT "CustomerPortfolioBuildingMembership_creator_check"
  CHECK (("createdByUserId" IS NULL) <> ("createdByClientUserId" IS NULL));
