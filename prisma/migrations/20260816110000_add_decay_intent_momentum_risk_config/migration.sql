-- Shared decay and intelligence-score configuration for each immutable scoring version.
ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "cadenceThresholds" JSONB;
ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "riskRules" JSONB;
ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "aiConfidenceThreshold" DOUBLE PRECISION NOT NULL DEFAULT 0.7;
