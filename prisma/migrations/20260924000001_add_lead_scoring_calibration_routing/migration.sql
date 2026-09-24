-- ═══════════════════════════════════════════════════════════════════════════════
-- Migration: Add Lead Scoring Calibration and Routing Fields
-- ═══════════════════════════════════════════════════════════════════════════════

-- 1. Add leadScore column to Lead table if not exists
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "leadScore" DOUBLE PRECISION;

-- 2. Add rawScore, calibratedScore, and calibrationMetadata columns to LeadScoreSnapshot table if not exists
ALTER TABLE "LeadScoreSnapshot" ADD COLUMN IF NOT EXISTS "rawScore" DOUBLE PRECISION;
ALTER TABLE "LeadScoreSnapshot" ADD COLUMN IF NOT EXISTS "calibratedScore" DOUBLE PRECISION;
ALTER TABLE "LeadScoreSnapshot" ADD COLUMN IF NOT EXISTS "calibrationMetadata" JSONB;
