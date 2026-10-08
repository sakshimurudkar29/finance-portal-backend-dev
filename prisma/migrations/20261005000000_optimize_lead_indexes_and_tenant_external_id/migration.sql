-- AlterTable: Drop global unique constraint on externalId and create organization-scoped unique index
DROP INDEX IF EXISTS "Lead_externalId_key";

CREATE UNIQUE INDEX IF NOT EXISTS "Lead_organizationId_externalId_key" ON "Lead"("organizationId", "externalId");

-- Drop obsolete single-column email and phone indexes
DROP INDEX IF EXISTS "Lead_email_idx";
DROP INDEX IF EXISTS "Lead_phone_idx";

-- Create composite tenant-scoped indexes for high-throughput email and phone lookups
CREATE INDEX IF NOT EXISTS "Lead_organizationId_email_idx" ON "Lead"("organizationId", "email");
CREATE INDEX IF NOT EXISTS "Lead_organizationId_phone_idx" ON "Lead"("organizationId", "phone");
