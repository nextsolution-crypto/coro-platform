-- Crédits de recommandation déduits des factures (ajout seulement, rétrocompatible).
ALTER TABLE "ReferralCredit" ADD COLUMN "appliedInvoiceId" TEXT;
CREATE INDEX "ReferralCredit_appliedInvoiceId_idx" ON "ReferralCredit"("appliedInvoiceId");
