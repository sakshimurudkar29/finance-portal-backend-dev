-- CreateTable
CREATE TABLE IF NOT EXISTS "CustomerEnrichmentField" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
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

    CONSTRAINT "CustomerEnrichmentField_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerEnrichmentField_organizationId_customerId_fieldName_key" ON "CustomerEnrichmentField"("organizationId", "customerId", "fieldName");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CustomerEnrichmentField_organizationId_customerId_idx" ON "CustomerEnrichmentField"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CustomerEnrichmentField_organizationId_expiresAt_idx" ON "CustomerEnrichmentField"("organizationId", "expiresAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CustomerEnrichmentField_customerId_isUserOverride_idx" ON "CustomerEnrichmentField"("customerId", "isUserOverride");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "CustomerEnrichmentField" ADD CONSTRAINT "CustomerEnrichmentField_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "CustomerEnrichmentField" ADD CONSTRAINT "CustomerEnrichmentField_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "CustomerEnrichmentField" ADD CONSTRAINT "CustomerEnrichmentField_overriddenById_fkey" FOREIGN KEY ("overriddenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

