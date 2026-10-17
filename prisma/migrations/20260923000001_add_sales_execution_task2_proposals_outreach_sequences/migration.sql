-- ═══════════════════════════════════════════════════════════════════════════════
-- Migration: Add Sales Execution Task 2 - Proposals, Outreach, Sequences
-- ═══════════════════════════════════════════════════════════════════════════════

-- 1. Enums
DO $$ BEGIN
    ALTER TYPE "ProposalStatus" ADD VALUE 'CANCELLED';
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "ProposalApprovalRequirement" AS ENUM ('AUTO_APPLY', 'REQUIRES_APPROVAL', 'BLOCKED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "OutreachChannel" AS ENUM ('EMAIL', 'WHATSAPP', 'CALL_SCRIPT', 'LINKEDIN');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "OutreachDraftStatus" AS ENUM ('DRAFT', 'APPROVED', 'SENT', 'DISCARDED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "SequenceStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "SequenceStepType" AS ENUM ('SEND_EMAIL', 'SEND_WHATSAPP', 'CALL_TASK', 'WAIT_DELAY', 'WAIT_CONDITION', 'BRANCH_CONDITION', 'CUSTOM_ACTION');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "SequenceEnrollmentStatus" AS ENUM ('ACTIVE', 'PAUSED', 'COMPLETED', 'TERMINATED_REPLY', 'TERMINATED_OPT_OUT', 'TERMINATED_CONVERTED', 'CANCELLED', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "SequenceExecutionStatus" AS ENUM ('PENDING', 'EXECUTING', 'COMPLETED', 'FAILED', 'SKIPPED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 2. Alter CrmUpdateProposal columns
ALTER TABLE "CrmUpdateProposal"
    ADD COLUMN IF NOT EXISTS "field" TEXT,
    ADD COLUMN IF NOT EXISTS "currentValue" JSONB,
    ADD COLUMN IF NOT EXISTS "proposedValue" JSONB,
    ADD COLUMN IF NOT EXISTS "confidence" DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS "riskCategory" TEXT,
    ADD COLUMN IF NOT EXISTS "approvalRequirement" "ProposalApprovalRequirement" NOT NULL DEFAULT 'REQUIRES_APPROVAL',
    ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT,
    ADD COLUMN IF NOT EXISTS "appliedById" TEXT,
    ADD COLUMN IF NOT EXISTS "appliedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "triggeringSignal" TEXT,
    ADD COLUMN IF NOT EXISTS "source" TEXT;

CREATE INDEX IF NOT EXISTS "CrmUpdateProposal_organizationId_status_idx" ON "CrmUpdateProposal"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "CrmUpdateProposal_organizationId_riskLevel_idx" ON "CrmUpdateProposal"("organizationId", "riskLevel");

DO $$ BEGIN
    ALTER TABLE "CrmUpdateProposal"
        ADD CONSTRAINT "CrmUpdateProposal_appliedById_fkey"
        FOREIGN KEY ("appliedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 3. Create CrmApprovalRule
CREATE TABLE IF NOT EXISTS "CrmApprovalRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "targetEntityType" TEXT NOT NULL,
    "fieldName" TEXT NOT NULL,
    "riskLevel" "ProposalRiskLevel" NOT NULL DEFAULT 'LOW',
    "approvalRequirement" "ProposalApprovalRequirement" NOT NULL DEFAULT 'REQUIRES_APPROVAL',
    "minConfidenceAutoApply" DOUBLE PRECISION,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmApprovalRule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CrmApprovalRule_organizationId_targetEntityType_fieldName_key"
    ON "CrmApprovalRule"("organizationId", "targetEntityType", "fieldName");
CREATE INDEX IF NOT EXISTS "CrmApprovalRule_organizationId_isActive_idx"
    ON "CrmApprovalRule"("organizationId", "isActive");

DO $$ BEGIN
    ALTER TABLE "CrmApprovalRule"
        ADD CONSTRAINT "CrmApprovalRule_organizationId_fkey"
        FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 4. Create OutreachDraft
CREATE TABLE IF NOT EXISTS "OutreachDraft" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "targetEntityType" TEXT NOT NULL,
    "targetEntityId" TEXT NOT NULL,
    "channel" "OutreachChannel" NOT NULL DEFAULT 'EMAIL',
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "tone" TEXT,
    "callToAction" TEXT,
    "groundingMetadata" JSONB NOT NULL,
    "templateId" TEXT,
    "modelMetadata" JSONB,
    "status" "OutreachDraftStatus" NOT NULL DEFAULT 'DRAFT',
    "createdByUserId" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutreachDraft_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "OutreachDraft_organizationId_status_idx"
    ON "OutreachDraft"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "OutreachDraft_organizationId_targetEntityType_targetEntityId_idx"
    ON "OutreachDraft"("organizationId", "targetEntityType", "targetEntityId");

DO $$ BEGIN
    ALTER TABLE "OutreachDraft"
        ADD CONSTRAINT "OutreachDraft_organizationId_fkey"
        FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 5. Create Sequence
CREATE TABLE IF NOT EXISTS "Sequence" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "SequenceStatus" NOT NULL DEFAULT 'DRAFT',
    "exitCriteria" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sequence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Sequence_organizationId_status_idx"
    ON "Sequence"("organizationId", "status");

DO $$ BEGIN
    ALTER TABLE "Sequence"
        ADD CONSTRAINT "Sequence_organizationId_fkey"
        FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 6. Create SequenceStep
CREATE TABLE IF NOT EXISTS "SequenceStep" (
    "id" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "stepOrder" INTEGER NOT NULL,
    "stepType" "SequenceStepType" NOT NULL,
    "name" TEXT,
    "config" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SequenceStep_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SequenceStep_sequenceId_stepOrder_key"
    ON "SequenceStep"("sequenceId", "stepOrder");
CREATE INDEX IF NOT EXISTS "SequenceStep_sequenceId_idx"
    ON "SequenceStep"("sequenceId");

DO $$ BEGIN
    ALTER TABLE "SequenceStep"
        ADD CONSTRAINT "SequenceStep_sequenceId_fkey"
        FOREIGN KEY ("sequenceId") REFERENCES "Sequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 7. Create SequenceEnrollment
CREATE TABLE IF NOT EXISTS "SequenceEnrollment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "targetEntityType" TEXT NOT NULL,
    "targetEntityId" TEXT NOT NULL,
    "status" "SequenceEnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentStepOrder" INTEGER NOT NULL DEFAULT 1,
    "nextExecutionAt" TIMESTAMP(3),
    "enrolledById" TEXT,
    "terminationReason" TEXT,
    "metadata" JSONB,
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SequenceEnrollment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SequenceEnrollment_organizationId_sequenceId_targetEntityType_targetEntityId_key"
    ON "SequenceEnrollment"("organizationId", "sequenceId", "targetEntityType", "targetEntityId");
CREATE INDEX IF NOT EXISTS "SequenceEnrollment_organizationId_status_idx"
    ON "SequenceEnrollment"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "SequenceEnrollment_organizationId_nextExecutionAt_idx"
    ON "SequenceEnrollment"("organizationId", "nextExecutionAt");
CREATE INDEX IF NOT EXISTS "SequenceEnrollment_organizationId_targetEntityType_targetEntityId_idx"
    ON "SequenceEnrollment"("organizationId", "targetEntityType", "targetEntityId");

DO $$ BEGIN
    ALTER TABLE "SequenceEnrollment"
        ADD CONSTRAINT "SequenceEnrollment_organizationId_fkey"
        FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    ALTER TABLE "SequenceEnrollment"
        ADD CONSTRAINT "SequenceEnrollment_sequenceId_fkey"
        FOREIGN KEY ("sequenceId") REFERENCES "Sequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- 8. Create SequenceExecutionLog
CREATE TABLE IF NOT EXISTS "SequenceExecutionLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "stepId" TEXT,
    "stepOrder" INTEGER NOT NULL,
    "status" "SequenceExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "scheduledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "executedAt" TIMESTAMP(3),
    "result" JSONB,
    "errorMessage" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SequenceExecutionLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SequenceExecutionLog_idempotencyKey_key"
    ON "SequenceExecutionLog"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "SequenceExecutionLog_organizationId_enrollmentId_idx"
    ON "SequenceExecutionLog"("organizationId", "enrollmentId");
CREATE INDEX IF NOT EXISTS "SequenceExecutionLog_enrollmentId_stepOrder_idx"
    ON "SequenceExecutionLog"("enrollmentId", "stepOrder");

DO $$ BEGIN
    ALTER TABLE "SequenceExecutionLog"
        ADD CONSTRAINT "SequenceExecutionLog_enrollmentId_fkey"
        FOREIGN KEY ("enrollmentId") REFERENCES "SequenceEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    ALTER TABLE "SequenceExecutionLog"
        ADD CONSTRAINT "SequenceExecutionLog_stepId_fkey"
        FOREIGN KEY ("stepId") REFERENCES "SequenceStep"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
