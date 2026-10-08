-- ─────────────────────────────────────────────────────────────────────────────
-- Migration: 20260925180000_sales_execution_day1_to_day3
-- Purpose: Complete BE-2 Sales Execution Day 1–3 schema migration.
-- Models:
--   1. NormalizedActivityEvent
--   2. MeetingIntelligence
--   3. SalesSequence
--   4. SalesSequenceStep
--   5. SalesSequenceEnrollment
--   6. SalesSequenceStepExecution
--   7. SalesPlaybook
--   8. SalesPlaybookVersion
--   9. SalesPlaybookRecommendation
--  10. Quote
--  11. QuoteItem
--  12. QuoteESignEnvelope
-- Safety: 100% Additive, Idempotent, Zero destructive drops
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Create Enums (Idempotent)
DO $$ BEGIN
    CREATE TYPE "ActivityEventStatus" AS ENUM ('PENDING', 'PROCESSED', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "MeetingIntelligenceStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "SequenceStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "SequenceStepType" AS ENUM ('EMAIL', 'TASK', 'CALL', 'WAIT', 'LINKEDIN');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "SequenceEnrollmentStatus" AS ENUM ('ACTIVE', 'WAITING', 'PAUSED', 'COMPLETED', 'REPLIED', 'OPTED_OUT', 'CONVERTED', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "SequenceExecutionStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'SKIPPED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "PlaybookRecommendationStatus" AS ENUM ('ACTIVE', 'ACCEPTED', 'DISMISSED', 'COMPLETED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "QuoteStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SENT', 'VIEWED', 'SIGNED', 'DECLINED', 'EXPIRED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "ESignEnvelopeStatus" AS ENUM ('SENT', 'DELIVERED', 'SIGNED', 'DECLINED', 'EXPIRED', 'VOIDED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 2. Create NormalizedActivityEvent
CREATE TABLE IF NOT EXISTS "NormalizedActivityEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "dealId" TEXT,
    "contactId" TEXT,
    "leadId" TEXT,
    "actorId" TEXT,
    "actorType" TEXT DEFAULT 'USER',
    "payload" JSONB NOT NULL,
    "status" "ActivityEventStatus" NOT NULL DEFAULT 'PENDING',
    "processedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NormalizedActivityEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "NormalizedActivityEvent_organizationId_idempotencyKey_key" 
ON "NormalizedActivityEvent"("organizationId", "idempotencyKey");

CREATE INDEX IF NOT EXISTS "NormalizedActivityEvent_organizationId_eventType_idx" 
ON "NormalizedActivityEvent"("organizationId", "eventType");

CREATE INDEX IF NOT EXISTS "NormalizedActivityEvent_organizationId_entityType_entityId_idx" 
ON "NormalizedActivityEvent"("organizationId", "entityType", "entityId");

CREATE INDEX IF NOT EXISTS "NormalizedActivityEvent_dealId_idx" 
ON "NormalizedActivityEvent"("dealId");

CREATE INDEX IF NOT EXISTS "NormalizedActivityEvent_contactId_idx" 
ON "NormalizedActivityEvent"("contactId");

CREATE INDEX IF NOT EXISTS "NormalizedActivityEvent_leadId_idx" 
ON "NormalizedActivityEvent"("leadId");

CREATE INDEX IF NOT EXISTS "NormalizedActivityEvent_status_idx" 
ON "NormalizedActivityEvent"("status");

-- 3. Create / Enhance MeetingIntelligence
CREATE TABLE IF NOT EXISTS "MeetingIntelligence" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "meetingId" TEXT,
    "activityId" TEXT,
    "dealId" TEXT,
    "customerId" TEXT,
    "contactId" TEXT,
    "transcript" TEXT,
    "status" "MeetingIntelligenceStatus" NOT NULL DEFAULT 'PENDING',
    "summary" TEXT,
    "actionItems" JSONB,
    "commitments" JSONB,
    "objections" JSONB,
    "requirements" JSONB,
    "importantTopics" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "risks" JSONB,
    "participants" JSONB,
    "modelMetadata" JSONB,
    "errorMessage" TEXT,
    "processedAt" TIMESTAMP(3),
    "prepBrief" JSONB,
    "keyPoints" JSONB,
    "decisions" JSONB,
    "suggestedActions" JSONB,
    "tokensUsed" INTEGER,
    "modelName" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeetingIntelligence_pkey" PRIMARY KEY ("id")
);

-- Ensure Day 1 columns exist if table pre-existed
ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "prepBrief" JSONB;
ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "keyPoints" JSONB;
ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "decisions" JSONB;
ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "suggestedActions" JSONB;
ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "tokensUsed" INTEGER;
ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "modelName" TEXT;
ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "lastError" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "MeetingIntelligence_meetingId_key" 
ON "MeetingIntelligence"("meetingId");

CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_status_idx" 
ON "MeetingIntelligence"("organizationId", "status");

CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_meetingId_idx" 
ON "MeetingIntelligence"("organizationId", "meetingId");

CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_activityId_idx" 
ON "MeetingIntelligence"("organizationId", "activityId");

CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_dealId_idx" 
ON "MeetingIntelligence"("organizationId", "dealId");

CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_customerId_idx" 
ON "MeetingIntelligence"("organizationId", "customerId");

CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_createdAt_idx" 
ON "MeetingIntelligence"("organizationId", "createdAt" DESC);

-- 4. Create Sequences Models
CREATE TABLE IF NOT EXISTS "SalesSequence" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "SequenceStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesSequence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SalesSequence_organizationId_idx" 
ON "SalesSequence"("organizationId");

CREATE INDEX IF NOT EXISTS "SalesSequence_status_idx" 
ON "SalesSequence"("status");

CREATE TABLE IF NOT EXISTS "SalesSequenceStep" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "stepOrder" INTEGER NOT NULL,
    "stepType" "SequenceStepType" NOT NULL,
    "delayDays" INTEGER NOT NULL DEFAULT 0,
    "delayHours" INTEGER NOT NULL DEFAULT 0,
    "templateId" TEXT,
    "subject" TEXT,
    "content" TEXT,
    "config" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesSequenceStep_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SalesSequenceStep_sequenceId_stepOrder_key" 
ON "SalesSequenceStep"("sequenceId", "stepOrder");

CREATE INDEX IF NOT EXISTS "SalesSequenceStep_sequenceId_idx" 
ON "SalesSequenceStep"("sequenceId");

CREATE INDEX IF NOT EXISTS "SalesSequenceStep_organizationId_idx" 
ON "SalesSequenceStep"("organizationId");

CREATE TABLE IF NOT EXISTS "SalesSequenceEnrollment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "dealId" TEXT,
    "contactId" TEXT,
    "leadId" TEXT,
    "currentStepIndex" INTEGER NOT NULL DEFAULT 0,
    "status" "SequenceEnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastExecutedAt" TIMESTAMP(3),
    "nextRunAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesSequenceEnrollment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SalesSequenceEnrollment_organizationId_sequenceId_idx" 
ON "SalesSequenceEnrollment"("organizationId", "sequenceId");

CREATE INDEX IF NOT EXISTS "SalesSequenceEnrollment_organizationId_status_idx" 
ON "SalesSequenceEnrollment"("organizationId", "status");

CREATE INDEX IF NOT EXISTS "SalesSequenceEnrollment_dealId_idx" 
ON "SalesSequenceEnrollment"("dealId");

CREATE INDEX IF NOT EXISTS "SalesSequenceEnrollment_contactId_idx" 
ON "SalesSequenceEnrollment"("contactId");

CREATE INDEX IF NOT EXISTS "SalesSequenceEnrollment_leadId_idx" 
ON "SalesSequenceEnrollment"("leadId");

CREATE TABLE IF NOT EXISTS "SalesSequenceStepExecution" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "stepIndex" INTEGER NOT NULL,
    "status" "SequenceExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "executionKey" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "executedAt" TIMESTAMP(3),
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesSequenceStepExecution_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SalesSequenceStepExecution_executionKey_key" 
ON "SalesSequenceStepExecution"("executionKey");

CREATE INDEX IF NOT EXISTS "SalesSequenceStepExecution_enrollmentId_idx" 
ON "SalesSequenceStepExecution"("enrollmentId");

CREATE INDEX IF NOT EXISTS "SalesSequenceStepExecution_stepId_idx" 
ON "SalesSequenceStepExecution"("stepId");

CREATE INDEX IF NOT EXISTS "SalesSequenceStepExecution_status_idx" 
ON "SalesSequenceStepExecution"("status");

CREATE INDEX IF NOT EXISTS "SalesSequenceStepExecution_organizationId_idx" 
ON "SalesSequenceStepExecution"("organizationId");

-- 5. Create Playbook Models
CREATE TABLE IF NOT EXISTS "SalesPlaybook" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "dealType" "OpportunityType",
    "dealStage" "DealStage",
    "targetAudience" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesPlaybook_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SalesPlaybook_organizationId_idx" 
ON "SalesPlaybook"("organizationId");

CREATE INDEX IF NOT EXISTS "SalesPlaybook_dealType_idx" 
ON "SalesPlaybook"("dealType");

CREATE INDEX IF NOT EXISTS "SalesPlaybook_dealStage_idx" 
ON "SalesPlaybook"("dealStage");

CREATE INDEX IF NOT EXISTS "SalesPlaybook_isActive_idx" 
ON "SalesPlaybook"("isActive");

CREATE TABLE IF NOT EXISTS "SalesPlaybookVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "playbookId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
    "rules" JSONB,
    "steps" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesPlaybookVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SalesPlaybookVersion_playbookId_versionNumber_key" 
ON "SalesPlaybookVersion"("playbookId", "versionNumber");

CREATE INDEX IF NOT EXISTS "SalesPlaybookVersion_playbookId_idx" 
ON "SalesPlaybookVersion"("playbookId");

CREATE INDEX IF NOT EXISTS "SalesPlaybookVersion_organizationId_idx" 
ON "SalesPlaybookVersion"("organizationId");

CREATE TABLE IF NOT EXISTS "SalesPlaybookRecommendation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "playbookId" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "versionId" TEXT,
    "status" "PlaybookRecommendationStatus" NOT NULL DEFAULT 'ACTIVE',
    "contextMatchScore" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "recommendedSteps" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesPlaybookRecommendation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SalesPlaybookRecommendation_organizationId_dealId_idx" 
ON "SalesPlaybookRecommendation"("organizationId", "dealId");

CREATE INDEX IF NOT EXISTS "SalesPlaybookRecommendation_dealId_status_idx" 
ON "SalesPlaybookRecommendation"("dealId", "status");

CREATE INDEX IF NOT EXISTS "SalesPlaybookRecommendation_playbookId_idx" 
ON "SalesPlaybookRecommendation"("playbookId");

-- 6. Create Quote Models
CREATE TABLE IF NOT EXISTS "Quote" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "dealId" TEXT,
    "contactId" TEXT,
    "quoteNumber" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "QuoteStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "subtotal" DOUBLE PRECISION NOT NULL,
    "discountPercentage" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "discountAmount" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "termsAndConditions" TEXT,
    "validUntil" TIMESTAMP(3),
    "requiresApproval" BOOLEAN NOT NULL DEFAULT false,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "templateId" TEXT,
    "documentId" TEXT,
    "documentUrl" TEXT,
    "documentStorageKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Quote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Quote_organizationId_quoteNumber_version_key" 
ON "Quote"("organizationId", "quoteNumber", "version");

CREATE INDEX IF NOT EXISTS "Quote_organizationId_idx" 
ON "Quote"("organizationId");

CREATE INDEX IF NOT EXISTS "Quote_dealId_idx" 
ON "Quote"("dealId");

CREATE INDEX IF NOT EXISTS "Quote_status_idx" 
ON "Quote"("status");

CREATE TABLE IF NOT EXISTS "QuoteItem" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "productId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "totalPrice" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuoteItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "QuoteItem_quoteId_idx" 
ON "QuoteItem"("quoteId");

CREATE INDEX IF NOT EXISTS "QuoteItem_productId_idx" 
ON "QuoteItem"("productId");

CREATE TABLE IF NOT EXISTS "QuoteESignEnvelope" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "externalEnvelopeId" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'INTERNAL_ESIGN',
    "status" "ESignEnvelopeStatus" NOT NULL DEFAULT 'SENT',
    "signers" JSONB NOT NULL,
    "webhookEvents" JSONB,
    "lastWebhookEventId" TEXT,
    "signedDocumentUrl" TEXT,
    "signedDocumentStorageKey" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuoteESignEnvelope_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "QuoteESignEnvelope_quoteId_key" 
ON "QuoteESignEnvelope"("quoteId");

CREATE UNIQUE INDEX IF NOT EXISTS "QuoteESignEnvelope_externalEnvelopeId_key" 
ON "QuoteESignEnvelope"("externalEnvelopeId");

CREATE INDEX IF NOT EXISTS "QuoteESignEnvelope_organizationId_idx" 
ON "QuoteESignEnvelope"("organizationId");

CREATE INDEX IF NOT EXISTS "QuoteESignEnvelope_quoteId_idx" 
ON "QuoteESignEnvelope"("quoteId");

CREATE INDEX IF NOT EXISTS "QuoteESignEnvelope_status_idx" 
ON "QuoteESignEnvelope"("status");

CREATE INDEX IF NOT EXISTS "QuoteESignEnvelope_externalEnvelopeId_idx" 
ON "QuoteESignEnvelope"("externalEnvelopeId");

-- 7. Add Foreign Key Constraints (Safe, Idempotent)
DO $$ BEGIN
    ALTER TABLE "NormalizedActivityEvent"
        ADD CONSTRAINT "NormalizedActivityEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "NormalizedActivityEvent"
        ADD CONSTRAINT "NormalizedActivityEvent_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "NormalizedActivityEvent"
        ADD CONSTRAINT "NormalizedActivityEvent_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "NormalizedActivityEvent"
        ADD CONSTRAINT "NormalizedActivityEvent_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "MeetingIntelligence"
        ADD CONSTRAINT "MeetingIntelligence_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "MeetingIntelligence"
        ADD CONSTRAINT "MeetingIntelligence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesSequence"
        ADD CONSTRAINT "SalesSequence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesSequenceStep"
        ADD CONSTRAINT "SalesSequenceStep_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "SalesSequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesSequenceEnrollment"
        ADD CONSTRAINT "SalesSequenceEnrollment_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "SalesSequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesSequenceEnrollment"
        ADD CONSTRAINT "SalesSequenceEnrollment_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesSequenceEnrollment"
        ADD CONSTRAINT "SalesSequenceEnrollment_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesSequenceEnrollment"
        ADD CONSTRAINT "SalesSequenceEnrollment_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesSequenceStepExecution"
        ADD CONSTRAINT "SalesSequenceStepExecution_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "SalesSequenceEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesSequenceStepExecution"
        ADD CONSTRAINT "SalesSequenceStepExecution_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "SalesSequenceStep"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesPlaybook"
        ADD CONSTRAINT "SalesPlaybook_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesPlaybookVersion"
        ADD CONSTRAINT "SalesPlaybookVersion_playbookId_fkey" FOREIGN KEY ("playbookId") REFERENCES "SalesPlaybook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesPlaybookRecommendation"
        ADD CONSTRAINT "SalesPlaybookRecommendation_playbookId_fkey" FOREIGN KEY ("playbookId") REFERENCES "SalesPlaybook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesPlaybookRecommendation"
        ADD CONSTRAINT "SalesPlaybookRecommendation_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "SalesPlaybookRecommendation"
        ADD CONSTRAINT "SalesPlaybookRecommendation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Quote"
        ADD CONSTRAINT "Quote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Quote"
        ADD CONSTRAINT "Quote_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Quote"
        ADD CONSTRAINT "Quote_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuoteItem"
        ADD CONSTRAINT "QuoteItem_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuoteItem"
        ADD CONSTRAINT "QuoteItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuoteESignEnvelope"
        ADD CONSTRAINT "QuoteESignEnvelope_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "QuoteESignEnvelope"
        ADD CONSTRAINT "QuoteESignEnvelope_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
