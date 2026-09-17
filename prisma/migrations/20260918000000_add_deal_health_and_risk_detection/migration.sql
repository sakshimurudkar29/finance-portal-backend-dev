-- CreateTable DealHealth
CREATE TABLE "DealHealth" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL,
    "factorScores" JSONB NOT NULL,
    "factors" JSONB,
    "modelVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealHealth_pkey" PRIMARY KEY ("id")
);

-- CreateTable DealRisk
CREATE TABLE "DealRisk" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "riskType" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "evidenceTimestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "detector" TEXT NOT NULL,
    "detectorVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "resolvedAt" TIMESTAMP(3),
    "resolvedBy" TEXT,
    "resolutionNotes" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealRisk_pkey" PRIMARY KEY ("id")
);

-- CreateTable DealRiskDetectorConfig
CREATE TABLE "DealRiskDetectorConfig" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "detector" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "parameters" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealRiskDetectorConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex DealHealth
CREATE UNIQUE INDEX "DealHealth_dealId_key" ON "DealHealth"("dealId");
CREATE INDEX "DealHealth_organizationId_idx" ON "DealHealth"("organizationId");
CREATE INDEX "DealHealth_organizationId_status_idx" ON "DealHealth"("organizationId", "status");
CREATE INDEX "DealHealth_organizationId_score_idx" ON "DealHealth"("organizationId", "score");
CREATE INDEX "DealHealth_dealId_idx" ON "DealHealth"("dealId");

-- CreateIndex DealRisk
CREATE INDEX "DealRisk_dealId_idx" ON "DealRisk"("dealId");
CREATE INDEX "DealRisk_organizationId_idx" ON "DealRisk"("organizationId");
CREATE INDEX "DealRisk_dealId_isActive_idx" ON "DealRisk"("dealId", "isActive");
CREATE INDEX "DealRisk_organizationId_riskType_idx" ON "DealRisk"("organizationId", "riskType");
CREATE INDEX "DealRisk_organizationId_severity_idx" ON "DealRisk"("organizationId", "severity");
CREATE INDEX "DealRisk_organizationId_isActive_idx" ON "DealRisk"("organizationId", "isActive");

-- CreateIndex DealRiskDetectorConfig
CREATE UNIQUE INDEX "DealRiskDetectorConfig_organizationId_detector_key" ON "DealRiskDetectorConfig"("organizationId", "detector");
CREATE INDEX "DealRiskDetectorConfig_organizationId_idx" ON "DealRiskDetectorConfig"("organizationId");

-- AddForeignKey DealHealth
ALTER TABLE "DealHealth" ADD CONSTRAINT "DealHealth_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DealHealth" ADD CONSTRAINT "DealHealth_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey DealRisk
ALTER TABLE "DealRisk" ADD CONSTRAINT "DealRisk_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DealRisk" ADD CONSTRAINT "DealRisk_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey DealRiskDetectorConfig
ALTER TABLE "DealRiskDetectorConfig" ADD CONSTRAINT "DealRiskDetectorConfig_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

