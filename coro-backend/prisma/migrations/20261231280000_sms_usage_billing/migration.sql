-- Refacturation des SMS : journal d'usage et réglages (ajouts seulement, rétrocompatible).
ALTER TABLE "PlatformControlCenterSetting"
  ADD COLUMN "smsBillingEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "smsCreditCostMicros" INTEGER,
  ADD COLUMN "smsMarkupPercent" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN "smsBillingActorUserId" TEXT;

CREATE TABLE "SmsUsageEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "operation" VARCHAR(80) NOT NULL,
    "segments" INTEGER NOT NULL,
    "credits" DECIMAL(12,4),
    "providerMessageId" VARCHAR(120),
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "billingPeriod" VARCHAR(7),
    "billedInvoiceId" TEXT,
    "billedAt" TIMESTAMP(3),
    CONSTRAINT "SmsUsageEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SmsUsageEvent_organizationId_sentAt_idx" ON "SmsUsageEvent"("organizationId", "sentAt");
CREATE INDEX "SmsUsageEvent_billedInvoiceId_sentAt_idx" ON "SmsUsageEvent"("billedInvoiceId", "sentAt");
