-- Connexion unique OIDC par organisation (Okta pour GardaWorld, générique).
ALTER TABLE "RefreshToken" ADD COLUMN "absoluteExpiresAt" TIMESTAMP(3);

CREATE TABLE "OrganizationSsoConfig" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "providerLabel" TEXT NOT NULL DEFAULT 'Okta',
    "issuer" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientSecretCipher" TEXT NOT NULL,
    "tokenAuthMethod" TEXT NOT NULL DEFAULT 'client_secret_basic',
    "emailDomains" TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enforced" BOOLEAN NOT NULL DEFAULT false,
    "sessionHours" INTEGER NOT NULL DEFAULT 12,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OrganizationSsoConfig_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OrganizationSsoConfig_sessionHours_check" CHECK ("sessionHours" BETWEEN 1 AND 24),
    CONSTRAINT "OrganizationSsoConfig_tokenAuthMethod_check" CHECK ("tokenAuthMethod" IN ('client_secret_basic', 'client_secret_post'))
);
CREATE UNIQUE INDEX "OrganizationSsoConfig_organizationId_key" ON "OrganizationSsoConfig"("organizationId");
ALTER TABLE "OrganizationSsoConfig" ADD CONSTRAINT "OrganizationSsoConfig_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "SsoLoginState" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "codeVerifier" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "emailHint" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SsoLoginState_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SsoLoginState_expiresAt_idx" ON "SsoLoginState"("expiresAt");
