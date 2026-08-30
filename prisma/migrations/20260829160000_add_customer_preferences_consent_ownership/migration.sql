-- AlterTable: add the missing Customer columns (preferences, consent, ownership/merge state)
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "doNotContact" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "preferredChannel" TEXT;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "language" TEXT;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "timezone" TEXT;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "consentStatus" TEXT;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "importantDates" JSONB;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "team" TEXT;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "accountPlan" TEXT;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "preferences" JSONB;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "isMerged" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "mergedIntoId" TEXT;

-- CreateTable: CustomerMergeAudit (genuinely new table)
CREATE TABLE IF NOT EXISTS "CustomerMergeAudit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "survivorId" TEXT NOT NULL,
    "loserIds" TEXT[],
    "fieldOverrides" JSONB,
    "changes" JSONB NOT NULL,
    "repointedCounts" JSONB,
    "mergedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomerMergeAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Customer_organizationId_doNotContact_idx" ON "Customer"("organizationId", "doNotContact");
CREATE INDEX IF NOT EXISTS "Customer_organizationId_isMerged_idx" ON "Customer"("organizationId", "isMerged");
CREATE INDEX IF NOT EXISTS "CustomerMergeAudit_organizationId_survivorId_idx" ON "CustomerMergeAudit"("organizationId", "survivorId");
CREATE INDEX IF NOT EXISTS "CustomerMergeAudit_organizationId_createdAt_idx" ON "CustomerMergeAudit"("organizationId", "createdAt");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "Customer" ADD CONSTRAINT "Customer_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "CustomerMergeAudit" ADD CONSTRAINT "CustomerMergeAudit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "CustomerMergeAudit" ADD CONSTRAINT "CustomerMergeAudit_survivorId_fkey" FOREIGN KEY ("survivorId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "CustomerMergeAudit" ADD CONSTRAINT "CustomerMergeAudit_mergedById_fkey" FOREIGN KEY ("mergedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
