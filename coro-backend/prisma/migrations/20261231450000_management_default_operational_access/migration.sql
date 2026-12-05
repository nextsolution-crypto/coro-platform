-- Poste de sécurité accordé d'office aux comptes de gestion (5 déc. 2026) :
-- l'affectation peut être accordée par le système, sans employé concédant.
ALTER TABLE "ClientOperationalBuildingAssignment" ALTER COLUMN "grantedByUserId" DROP NOT NULL;
