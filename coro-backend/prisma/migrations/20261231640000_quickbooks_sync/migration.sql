-- Synchronisation comptable CORO → QuickBooks en ligne.
CREATE TABLE "QuickBooksConnection" (
    "id" TEXT NOT NULL DEFAULT 'platform',
    "environment" VARCHAR(20) NOT NULL DEFAULT 'SANDBOX',
    "clientId" TEXT,
    "clientSecretCipher" TEXT,
    "realmId" VARCHAR(40),
    "companyName" TEXT,
    "accessTokenCipher" TEXT,
    "refreshTokenCipher" TEXT,
    "accessExpiresAt" TIMESTAMP(3),
    "refreshExpiresAt" TIMESTAMP(3),
    "oauthStateHash" CHAR(64),
    "oauthStateExpiresAt" TIMESTAMP(3),
    "connectedAt" TIMESTAMP(3),
    "connectedByUserId" TEXT,
    "itemId" VARCHAR(40),
    "itemName" TEXT,
    "taxCodeId" VARCHAR(40),
    "taxCodeName" TEXT,
    "syncEnabled" BOOLEAN NOT NULL DEFAULT false,
    "syncFrom" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "QuickBooksConnection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QuickBooksSyncRecord" (
    "id" TEXT NOT NULL,
    "entityType" VARCHAR(20) NOT NULL,
    "coroId" TEXT NOT NULL,
    "organizationId" TEXT,
    "realmId" VARCHAR(40) NOT NULL,
    "quickbooksId" VARCHAR(40),
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "detail" JSONB,
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "QuickBooksSyncRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "QuickBooksSyncRecord_realmId_entityType_coroId_key" ON "QuickBooksSyncRecord"("realmId", "entityType", "coroId");
CREATE INDEX "QuickBooksSyncRecord_status_nextAttemptAt_idx" ON "QuickBooksSyncRecord"("status", "nextAttemptAt");
CREATE INDEX "QuickBooksSyncRecord_organizationId_entityType_idx" ON "QuickBooksSyncRecord"("organizationId", "entityType");
