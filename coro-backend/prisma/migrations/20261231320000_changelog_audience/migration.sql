-- Nouveautés : le journal des versions devient visible par les conseillers et/ou les clients.
ALTER TABLE "ChangelogEntry" ADD COLUMN "audience" TEXT NOT NULL DEFAULT 'ADVISORS';
ALTER TABLE "ChangelogEntry" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'NEW';
ALTER TABLE "ChangelogEntry" ADD COLUMN "notifiedAt" TIMESTAMP(3);
ALTER TABLE "ChangelogEntry" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "ChangelogEntry_audience_entryDate_idx" ON "ChangelogEntry"("audience", "entryDate");
