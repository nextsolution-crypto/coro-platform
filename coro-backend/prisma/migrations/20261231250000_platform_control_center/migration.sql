-- Centre de contrôle du fondateur : additif uniquement.
ALTER TABLE "BuildingKioskToken" ADD COLUMN "lastSeenAt" TIMESTAMP(3);

CREATE TABLE "PlatformMetricBucket" (
    "bucketStart" TIMESTAMP(3) NOT NULL,
    "metric" VARCHAR(80) NOT NULL,
    "scope" VARCHAR(64) NOT NULL DEFAULT '',
    "value" BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT "PlatformMetricBucket_pkey" PRIMARY KEY ("bucketStart","metric","scope")
);
CREATE INDEX "PlatformMetricBucket_metric_bucketStart_idx" ON "PlatformMetricBucket"("metric", "bucketStart");

CREATE TABLE "PlatformJobHeartbeat" (
    "jobKey" VARCHAR(80) NOT NULL,
    "lastStartedAt" TIMESTAMP(3),
    "lastSucceededAt" TIMESTAMP(3),
    "lastFailedAt" TIMESTAMP(3),
    "lastError" VARCHAR(300),
    "lastDurationMs" INTEGER,
    "successCount" BIGINT NOT NULL DEFAULT 0,
    "failureCount" BIGINT NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformJobHeartbeat_pkey" PRIMARY KEY ("jobKey")
);

CREATE TABLE "PlatformControlCenterSetting" (
    "id" TEXT NOT NULL DEFAULT 'platform',
    "digestEnabled" BOOLEAN NOT NULL DEFAULT true,
    "digestHourLocal" INTEGER NOT NULL DEFAULT 7,
    "criticalSmsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformControlCenterSetting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlatformAlertNotice" (
    "key" VARCHAR(160) NOT NULL,
    "channel" VARCHAR(20) NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "detail" VARCHAR(300),
    CONSTRAINT "PlatformAlertNotice_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "PlatformAlertNotice_sentAt_idx" ON "PlatformAlertNotice"("sentAt");
