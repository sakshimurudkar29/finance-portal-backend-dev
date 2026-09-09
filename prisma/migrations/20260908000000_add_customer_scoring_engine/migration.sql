-- CreateTable
CREATE TABLE IF NOT EXISTS "CustomerScoreSnapshot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "healthScore" DOUBLE PRECISION NOT NULL,
    "engagementScore" DOUBLE PRECISION NOT NULL,
    "trend" TEXT NOT NULL DEFAULT 'NEW',
    "trendDelta" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "modelVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "factors" JSONB NOT NULL,
    "evidenceReferences" JSONB,
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerScoreSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CustomerScoringConfig" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "modelVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "healthWeights" JSONB NOT NULL,
    "decayLambdas" JSONB NOT NULL,
    "thresholds" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerScoringConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CustomerScoreSnapshot_organizationId_customerId_calculatedAt_idx" ON "CustomerScoreSnapshot"("organizationId", "customerId", "calculatedAt" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CustomerScoreSnapshot_organizationId_calculatedAt_idx" ON "CustomerScoreSnapshot"("organizationId", "calculatedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerScoringConfig_organizationId_modelVersion_key" ON "CustomerScoringConfig"("organizationId", "modelVersion");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CustomerScoringConfig_organizationId_isActive_idx" ON "CustomerScoringConfig"("organizationId", "isActive");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "CustomerScoreSnapshot" ADD CONSTRAINT "CustomerScoreSnapshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "CustomerScoreSnapshot" ADD CONSTRAINT "CustomerScoreSnapshot_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "CustomerScoringConfig" ADD CONSTRAINT "CustomerScoringConfig_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
