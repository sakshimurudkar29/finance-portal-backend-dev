-- Migration: 20261019150000_enforce_lead_normalized_identity_uniqueness
-- Adds normalizedEmail and normalizedPhone to Lead, creates conflict audit table,
-- safely backfills existing records without deleting data, and enforces organization-scoped partial unique indexes.

-- Step 1: Add normalized columns to Lead table
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "normalizedEmail" TEXT;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "normalizedPhone" TEXT;

-- Step 2: Create LeadMigrationConflict audit table
CREATE TABLE IF NOT EXISTS "LeadMigrationConflict" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "conflictType" TEXT NOT NULL,
    "conflictValue" TEXT NOT NULL,
    "existingEmail" TEXT,
    "existingPhone" TEXT,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolutionNotes" TEXT,

    CONSTRAINT "LeadMigrationConflict_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "LeadMigrationConflict_organizationId_conflictType_idx" ON "LeadMigrationConflict"("organizationId", "conflictType");
CREATE INDEX IF NOT EXISTS "LeadMigrationConflict_leadId_idx" ON "LeadMigrationConflict"("leadId");

DO $$ BEGIN
    ALTER TABLE "LeadMigrationConflict" ADD CONSTRAINT "LeadMigrationConflict_organizationId_fkey" 
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Step 3: Backfill normalizedEmail from existing email
UPDATE "Lead"
SET "normalizedEmail" = LOWER(TRIM("email"))
WHERE "email" IS NOT NULL AND TRIM("email") != '' AND "normalizedEmail" IS NULL;

-- Step 4: Audit historical email duplicates and apply conflict suffix to prevent constraint failure without data loss
WITH duplicate_emails AS (
    SELECT
        id,
        "organizationId",
        "email",
        "normalizedEmail",
        ROW_NUMBER() OVER (
            PARTITION BY "organizationId", "normalizedEmail"
            ORDER BY "createdAt" ASC, "id" ASC
        ) as rn
    FROM "Lead"
    WHERE "normalizedEmail" IS NOT NULL
)
INSERT INTO "LeadMigrationConflict" ("id", "organizationId", "leadId", "conflictType", "conflictValue", "existingEmail", "resolutionNotes")
SELECT
    'conflict_email_' || id,
    "organizationId",
    id,
    'EMAIL',
    "normalizedEmail",
    "email",
    'Detected during normalized email uniqueness migration. Original lead preserved.'
FROM duplicate_emails
WHERE rn > 1
ON CONFLICT ("id") DO NOTHING;

WITH duplicate_emails AS (
    SELECT
        id,
        "organizationId",
        "normalizedEmail",
        ROW_NUMBER() OVER (
            PARTITION BY "organizationId", "normalizedEmail"
            ORDER BY "createdAt" ASC, "id" ASC
        ) as rn
    FROM "Lead"
    WHERE "normalizedEmail" IS NOT NULL
)
UPDATE "Lead" l
SET "normalizedEmail" = l."normalizedEmail" || '#duplicate-conflict-' || l."id"
FROM duplicate_emails d
WHERE l.id = d.id AND d.rn > 1;

-- Step 5: Backfill normalizedPhone from existing phone
UPDATE "Lead"
SET "normalizedPhone" = CASE
    WHEN "phone" IS NULL OR TRIM("phone") = '' THEN NULL
    WHEN "phone" LIKE '+%' THEN '+' || REGEXP_REPLACE("phone", '\D', '', 'g')
    WHEN "phone" LIKE '00%' THEN '+' || SUBSTRING(REGEXP_REPLACE("phone", '\D', '', 'g') FROM 3)
    WHEN LENGTH(REGEXP_REPLACE("phone", '\D', '', 'g')) = 10 THEN '+91' || REGEXP_REPLACE("phone", '\D', '', 'g')
    WHEN LENGTH(REGEXP_REPLACE("phone", '\D', '', 'g')) >= 7 THEN REGEXP_REPLACE("phone", '\D', '', 'g')
    ELSE NULL
END
WHERE "phone" IS NOT NULL AND "normalizedPhone" IS NULL;

-- Step 6: Audit historical phone duplicates and apply conflict suffix without data loss
WITH duplicate_phones AS (
    SELECT
        id,
        "organizationId",
        "phone",
        "normalizedPhone",
        ROW_NUMBER() OVER (
            PARTITION BY "organizationId", "normalizedPhone"
            ORDER BY "createdAt" ASC, "id" ASC
        ) as rn
    FROM "Lead"
    WHERE "normalizedPhone" IS NOT NULL
)
INSERT INTO "LeadMigrationConflict" ("id", "organizationId", "leadId", "conflictType", "conflictValue", "existingPhone", "resolutionNotes")
SELECT
    'conflict_phone_' || id,
    "organizationId",
    id,
    'PHONE',
    "normalizedPhone",
    "phone",
    'Detected during normalized phone uniqueness migration. Original lead preserved.'
FROM duplicate_phones
WHERE rn > 1
ON CONFLICT ("id") DO NOTHING;

WITH duplicate_phones AS (
    SELECT
        id,
        "organizationId",
        "normalizedPhone",
        ROW_NUMBER() OVER (
            PARTITION BY "organizationId", "normalizedPhone"
            ORDER BY "createdAt" ASC, "id" ASC
        ) as rn
    FROM "Lead"
    WHERE "normalizedPhone" IS NOT NULL
)
UPDATE "Lead" l
SET "normalizedPhone" = l."normalizedPhone" || '#duplicate-conflict-' || l."id"
FROM duplicate_phones d
WHERE l.id = d.id AND d.rn > 1;

-- Step 7: Create organization-scoped partial unique indexes on non-null normalized identities
CREATE UNIQUE INDEX IF NOT EXISTS "Lead_organizationId_normalizedEmail_key"
ON "Lead"("organizationId", "normalizedEmail")
WHERE "normalizedEmail" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "Lead_organizationId_normalizedPhone_key"
ON "Lead"("organizationId", "normalizedPhone")
WHERE "normalizedPhone" IS NOT NULL;

