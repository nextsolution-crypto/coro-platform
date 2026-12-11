-- Facturation automatique des abonnements et dépôt des factures aux organisations.
ALTER TABLE "PlatformControlCenterSetting" ADD COLUMN "subscriptionBillingEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PlatformControlCenterSetting" ADD COLUMN "subscriptionBillingEnabledAt" TIMESTAMP(3);
ALTER TABLE "PlatformControlCenterSetting" ADD COLUMN "subscriptionBillingActorUserId" TEXT;
ALTER TABLE "PlatformControlCenterSetting" ADD COLUMN "invoicePaymentInstructions" TEXT;

ALTER TABLE "CommercialInvoice" ADD COLUMN "kind" VARCHAR(30);
ALTER TABLE "CommercialInvoice" ADD COLUMN "issuerSnapshot" JSONB;
ALTER TABLE "CommercialInvoice" ADD COLUMN "billToSnapshot" JSONB;
ALTER TABLE "CommercialInvoice" ADD COLUMN "deliveredAt" TIMESTAMP(3);
ALTER TABLE "CommercialInvoice" ADD COLUMN "deliveryRecipients" JSONB;

CREATE TABLE "CommercialInvoiceNumberCounter" (
    "year" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CommercialInvoiceNumberCounter_pkey" PRIMARY KEY ("year")
);
