-- CreateTable CapturedActivity
CREATE TABLE IF NOT EXISTS "CapturedActivity" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "activityType" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "duplicateStatus" TEXT NOT NULL DEFAULT 'UNIQUE',
    "identityStatus" TEXT NOT NULL DEFAULT 'UNRESOLVED',
    "identityConfidence" DOUBLE PRECISION,
    "identityMatchReasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "customerId" TEXT,
    "contactId" TEXT,
    "companyId" TEXT,
    "dealId" TEXT,
    "leadId" TEXT,
    "subject" TEXT,
    "content" TEXT,
    "participants" JSONB,
    "actor" JSONB,
    "sourceMetadata" JSONB,
    "rawPayload" JSONB,
    "processingStatus" TEXT NOT NULL DEFAULT 'COMPLETED',
    "errorMessage" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CapturedActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable ActivityManualReview
CREATE TABLE IF NOT EXISTS "ActivityManualReview" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "candidateCustomerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "candidateDealIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "candidateContactIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "candidateIdentities" JSONB,
    "confidence" DOUBLE PRECISION,
    "evidence" JSONB,
    "conflictingFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reason" TEXT NOT NULL,
    "reviewStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "resolutionDecision" TEXT,
    "resolvedCustomerId" TEXT,
    "resolvedDealId" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityManualReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable MeetingIntelligence
CREATE TABLE IF NOT EXISTS "MeetingIntelligence" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "meetingId" TEXT,
    "activityId" TEXT,
    "dealId" TEXT,
    "customerId" TEXT,
    "contactId" TEXT,
    "transcript" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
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
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeetingIntelligence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex CapturedActivity
CREATE UNIQUE INDEX IF NOT EXISTS "CapturedActivity_organizationId_idempotencyKey_key" ON "CapturedActivity"("organizationId", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "CapturedActivity_organizationId_fingerprint_idx" ON "CapturedActivity"("organizationId", "fingerprint");
CREATE INDEX IF NOT EXISTS "CapturedActivity_organizationId_channel_occurredAt_idx" ON "CapturedActivity"("organizationId", "channel", "occurredAt" DESC);
CREATE INDEX IF NOT EXISTS "CapturedActivity_organizationId_customerId_idx" ON "CapturedActivity"("organizationId", "customerId");
CREATE INDEX IF NOT EXISTS "CapturedActivity_organizationId_dealId_idx" ON "CapturedActivity"("organizationId", "dealId");
CREATE INDEX IF NOT EXISTS "CapturedActivity_organizationId_contactId_idx" ON "CapturedActivity"("organizationId", "contactId");
CREATE INDEX IF NOT EXISTS "CapturedActivity_organizationId_companyId_idx" ON "CapturedActivity"("organizationId", "companyId");
CREATE INDEX IF NOT EXISTS "CapturedActivity_organizationId_leadId_idx" ON "CapturedActivity"("organizationId", "leadId");
CREATE INDEX IF NOT EXISTS "CapturedActivity_organizationId_identityStatus_idx" ON "CapturedActivity"("organizationId", "identityStatus");
CREATE INDEX IF NOT EXISTS "CapturedActivity_organizationId_externalId_idx" ON "CapturedActivity"("organizationId", "externalId");

-- CreateIndex ActivityManualReview
CREATE INDEX IF NOT EXISTS "ActivityManualReview_organizationId_reviewStatus_idx" ON "ActivityManualReview"("organizationId", "reviewStatus");
CREATE INDEX IF NOT EXISTS "ActivityManualReview_organizationId_activityId_idx" ON "ActivityManualReview"("organizationId", "activityId");
CREATE INDEX IF NOT EXISTS "ActivityManualReview_reviewedById_idx" ON "ActivityManualReview"("reviewedById");

-- CreateIndex MeetingIntelligence
CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_status_idx" ON "MeetingIntelligence"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_meetingId_idx" ON "MeetingIntelligence"("organizationId", "meetingId");
CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_activityId_idx" ON "MeetingIntelligence"("organizationId", "activityId");
CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_dealId_idx" ON "MeetingIntelligence"("organizationId", "dealId");
CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_customerId_idx" ON "MeetingIntelligence"("organizationId", "customerId");
CREATE INDEX IF NOT EXISTS "MeetingIntelligence_organizationId_createdAt_idx" ON "MeetingIntelligence"("organizationId", "createdAt" DESC);

-- Foreign Keys: CapturedActivity
DO $$ BEGIN
    ALTER TABLE "CapturedActivity" ADD CONSTRAINT "CapturedActivity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "CapturedActivity" ADD CONSTRAINT "CapturedActivity_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "CapturedActivity" ADD CONSTRAINT "CapturedActivity_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "CapturedActivity" ADD CONSTRAINT "CapturedActivity_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "CapturedActivity" ADD CONSTRAINT "CapturedActivity_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "CapturedActivity" ADD CONSTRAINT "CapturedActivity_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- Foreign Keys: ActivityManualReview
DO $$ BEGIN
    ALTER TABLE "ActivityManualReview" ADD CONSTRAINT "ActivityManualReview_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "ActivityManualReview" ADD CONSTRAINT "ActivityManualReview_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "CapturedActivity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "ActivityManualReview" ADD CONSTRAINT "ActivityManualReview_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- Foreign Keys: MeetingIntelligence
DO $$ BEGIN
    ALTER TABLE "MeetingIntelligence" ADD CONSTRAINT "MeetingIntelligence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "MeetingIntelligence" ADD CONSTRAINT "MeetingIntelligence_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "MeetingIntelligence" ADD CONSTRAINT "MeetingIntelligence_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "CapturedActivity"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "MeetingIntelligence" ADD CONSTRAINT "MeetingIntelligence_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "MeetingIntelligence" ADD CONSTRAINT "MeetingIntelligence_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "MeetingIntelligence" ADD CONSTRAINT "MeetingIntelligence_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
