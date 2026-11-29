-- Réglage par client : approbation des documents déposés par le client (désactivée par défaut).
ALTER TABLE "Client" ADD COLUMN "clientDocumentApproval" BOOLEAN NOT NULL DEFAULT false;
