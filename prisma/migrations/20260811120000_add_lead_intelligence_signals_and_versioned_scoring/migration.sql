-- Canonical CRM intelligence signals and append-only scoring configuration.
CREATE TYPE "LeadSignalSource" AS ENUM ('LEAD', 'ACTIVITY', 'EMAIL', 'MEETING', 'WEBHOOK', 'TIMELINE');

CREATE TABLE "LeadSignal" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "source" "LeadSignalSource" NOT NULL,
    "eventType" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LeadSignal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrgScoringConfig" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sourceWeights" JSONB NOT NULL,
    "statusWeights" JSONB NOT NULL,
    "emailWeight" INTEGER NOT NULL DEFAULT 2,
    "callWeight" INTEGER NOT NULL DEFAULT 5,
    "meetingWeight" INTEGER NOT NULL DEFAULT 10,
    "assignedWeight" INTEGER NOT NULL DEFAULT 5,
    "newLeadWeight" INTEGER NOT NULL DEFAULT 10,
    "agingPenaltyPerDay" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrgScoringConfig_pkey" PRIMARY KEY ("id")
);

-- Preserve every existing flat configuration as immutable version 1.
INSERT INTO "OrgScoringConfig" (
    "id", "organizationId", "version", "isActive", "sourceWeights", "statusWeights",
    "emailWeight", "callWeight", "meetingWeight", "assignedWeight", "newLeadWeight",
    "agingPenaltyPerDay", "createdAt"
)
SELECT "id", "organizationId", 1, true, "sourceWeights", "statusWeights",
       "emailWeight", "callWeight", "meetingWeight", "assignedWeight", "newLeadWeight",
       "agingPenaltyPerDay", "createdAt"
FROM "LeadScoreConfig";

CREATE TABLE "ScoreDimension" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "configId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScoreDimension_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LeadScoreSnapshot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "configId" TEXT NOT NULL,
    "totalScore" DOUBLE PRECISION NOT NULL,
    "maxScore" DOUBLE PRECISION,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LeadScoreSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NextBestActionSuggestion" (
    "id" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NextBestActionSuggestion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ScoreFactorEvidence" (
    "id" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "dimensionId" TEXT,
    "signalId" TEXT,
    "factorKey" TEXT NOT NULL,
    "contribution" DOUBLE PRECISION NOT NULL,
    "evidence" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScoreFactorEvidence_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "LeadScoreConfig" DROP CONSTRAINT "LeadScoreConfig_organizationId_fkey";
DROP TABLE "LeadScoreConfig";

CREATE UNIQUE INDEX "LeadSignal_idempotencyKey_key" ON "LeadSignal"("idempotencyKey");
CREATE INDEX "LeadSignal_organizationId_leadId_occurredAt_idx" ON "LeadSignal"("organizationId", "leadId", "occurredAt");
CREATE INDEX "LeadSignal_organizationId_source_eventType_idx" ON "LeadSignal"("organizationId", "source", "eventType");
CREATE UNIQUE INDEX "OrgScoringConfig_organizationId_version_key" ON "OrgScoringConfig"("organizationId", "version");
CREATE INDEX "OrgScoringConfig_organizationId_isActive_idx" ON "OrgScoringConfig"("organizationId", "isActive");
CREATE UNIQUE INDEX "ScoreDimension_configId_key_key" ON "ScoreDimension"("configId", "key");
CREATE INDEX "ScoreDimension_organizationId_key_idx" ON "ScoreDimension"("organizationId", "key");
CREATE INDEX "LeadScoreSnapshot_organizationId_leadId_generatedAt_idx" ON "LeadScoreSnapshot"("organizationId", "leadId", "generatedAt");
CREATE INDEX "LeadScoreSnapshot_configId_idx" ON "LeadScoreSnapshot"("configId");
CREATE INDEX "NextBestActionSuggestion_snapshotId_priority_idx" ON "NextBestActionSuggestion"("snapshotId", "priority");
CREATE INDEX "ScoreFactorEvidence_snapshotId_idx" ON "ScoreFactorEvidence"("snapshotId");
CREATE INDEX "ScoreFactorEvidence_signalId_idx" ON "ScoreFactorEvidence"("signalId");

ALTER TABLE "LeadSignal" ADD CONSTRAINT "LeadSignal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadSignal" ADD CONSTRAINT "LeadSignal_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrgScoringConfig" ADD CONSTRAINT "OrgScoringConfig_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScoreDimension" ADD CONSTRAINT "ScoreDimension_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScoreDimension" ADD CONSTRAINT "ScoreDimension_configId_fkey" FOREIGN KEY ("configId") REFERENCES "OrgScoringConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadScoreSnapshot" ADD CONSTRAINT "LeadScoreSnapshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadScoreSnapshot" ADD CONSTRAINT "LeadScoreSnapshot_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadScoreSnapshot" ADD CONSTRAINT "LeadScoreSnapshot_configId_fkey" FOREIGN KEY ("configId") REFERENCES "OrgScoringConfig"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NextBestActionSuggestion" ADD CONSTRAINT "NextBestActionSuggestion_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "LeadScoreSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScoreFactorEvidence" ADD CONSTRAINT "ScoreFactorEvidence_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "LeadScoreSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScoreFactorEvidence" ADD CONSTRAINT "ScoreFactorEvidence_dimensionId_fkey" FOREIGN KEY ("dimensionId") REFERENCES "ScoreDimension"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ScoreFactorEvidence" ADD CONSTRAINT "ScoreFactorEvidence_signalId_fkey" FOREIGN KEY ("signalId") REFERENCES "LeadSignal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
