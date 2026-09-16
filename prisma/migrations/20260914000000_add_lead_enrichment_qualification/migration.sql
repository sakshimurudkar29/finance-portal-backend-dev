-- CreateTable
CREATE TABLE IF NOT EXISTS "LeadEnrichmentField" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "fieldName" TEXT NOT NULL,
    "fieldValue" TEXT,
    "provider" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "isUserOverride" BOOLEAN NOT NULL DEFAULT false,
    "userOverriddenAt" TIMESTAMP(3),
    "overriddenById" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadEnrichmentField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LeadQualification" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "fitScore" DOUBLE PRECISION NOT NULL,
    "intentScore" DOUBLE PRECISION NOT NULL,
    "engagementScore" DOUBLE PRECISION NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "intentLevel" TEXT NOT NULL,
    "factors" JSONB NOT NULL,
    "reasons" JSONB NOT NULL,
    "evidence" JSONB NOT NULL,
    "isManualOverride" BOOLEAN NOT NULL DEFAULT false,
    "overriddenById" TEXT,
    "overrideReason" TEXT,
    "overriddenAt" TIMESTAMP(3),
    "modelVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadQualification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex LeadEnrichmentField
CREATE UNIQUE INDEX IF NOT EXISTS "LeadEnrichmentField_organizationId_leadId_fieldName_key" ON "LeadEnrichmentField"("organizationId", "leadId", "fieldName");
CREATE INDEX IF NOT EXISTS "LeadEnrichmentField_organizationId_leadId_idx" ON "LeadEnrichmentField"("organizationId", "leadId");
CREATE INDEX IF NOT EXISTS "LeadEnrichmentField_organizationId_expiresAt_idx" ON "LeadEnrichmentField"("organizationId", "expiresAt");
CREATE INDEX IF NOT EXISTS "LeadEnrichmentField_leadId_isUserOverride_idx" ON "LeadEnrichmentField"("leadId", "isUserOverride");

-- CreateIndex LeadQualification
CREATE INDEX IF NOT EXISTS "LeadQualification_organizationId_leadId_calculatedAt_idx" ON "LeadQualification"("organizationId", "leadId", "calculatedAt");
CREATE INDEX IF NOT EXISTS "LeadQualification_organizationId_status_idx" ON "LeadQualification"("organizationId", "status");

-- AddForeignKey LeadEnrichmentField -> Organization
DO $$ BEGIN
    ALTER TABLE "LeadEnrichmentField" ADD CONSTRAINT "LeadEnrichmentField_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey LeadEnrichmentField -> Lead
DO $$ BEGIN
    ALTER TABLE "LeadEnrichmentField" ADD CONSTRAINT "LeadEnrichmentField_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey LeadEnrichmentField -> User
DO $$ BEGIN
    ALTER TABLE "LeadEnrichmentField" ADD CONSTRAINT "LeadEnrichmentField_overriddenById_fkey" FOREIGN KEY ("overriddenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey LeadQualification -> Organization
DO $$ BEGIN
    ALTER TABLE "LeadQualification" ADD CONSTRAINT "LeadQualification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey LeadQualification -> Lead
DO $$ BEGIN
    ALTER TABLE "LeadQualification" ADD CONSTRAINT "LeadQualification_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey LeadQualification -> User
DO $$ BEGIN
    ALTER TABLE "LeadQualification" ADD CONSTRAINT "LeadQualification_overriddenById_fkey" FOREIGN KEY ("overriddenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
