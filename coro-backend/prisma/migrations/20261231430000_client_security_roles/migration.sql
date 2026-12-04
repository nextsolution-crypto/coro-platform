-- Profils sécurité du portail client (agent, superviseur, responsable).
CREATE TYPE "ClientSecurityRole" AS ENUM ('SECURITY_AGENT', 'SECURITY_SUPERVISOR', 'SECURITY_MANAGER');

ALTER TABLE "ClientUser" ADD COLUMN "securityRole" "ClientSecurityRole";
ALTER TABLE "ClientUser" ADD COLUMN "jobTitle" TEXT;

-- Un compte sécurité est toujours limité à des bâtiments précis.
ALTER TABLE "ClientUser" ADD CONSTRAINT "ClientUser_security_role_scope_check"
  CHECK ("securityRole" IS NULL OR "role" = 'CLIENT_MANAGER');
