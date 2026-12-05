-- CORO Network : portefeuilles et régions créés par le client depuis le portail.
ALTER TABLE "CustomerPortfolio" ADD COLUMN "clientId" TEXT;
ALTER TABLE "CustomerPortfolioRegion" ADD COLUMN "clientId" TEXT;

CREATE INDEX "CustomerPortfolio_organizationId_clientId_idx" ON "CustomerPortfolio"("organizationId", "clientId");
CREATE INDEX "CustomerPortfolioRegion_organizationId_clientId_idx" ON "CustomerPortfolioRegion"("organizationId", "clientId");
