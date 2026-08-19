-- Priority tiers are organization configuration, versioned with all scoring inputs.
ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "priorityThresholds" JSONB;
