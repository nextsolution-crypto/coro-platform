-- Approbation des documents déposés par le client, par son gestionnaire.
ALTER TABLE "ProjectFile" ADD COLUMN "approvedByClientId" TEXT;
