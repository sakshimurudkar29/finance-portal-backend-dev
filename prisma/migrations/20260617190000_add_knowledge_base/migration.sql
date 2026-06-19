CREATE TABLE IF NOT EXISTS "KnowledgeCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "KnowledgeCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Knowledge" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "organizationId" TEXT NOT NULL,
    "categoryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Knowledge_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "KnowledgeCategory"
ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

ALTER TABLE "Knowledge"
ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

ALTER TABLE "Knowledge"
ALTER COLUMN "tags" SET DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Knowledge"
ALTER COLUMN "tags" SET NOT NULL;

ALTER TABLE "KnowledgeCategory"
ALTER COLUMN "organizationId" SET NOT NULL;

ALTER TABLE "Knowledge"
ALTER COLUMN "organizationId" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "KnowledgeCategory_organizationId_idx"
ON "KnowledgeCategory"("organizationId");

CREATE INDEX IF NOT EXISTS "Knowledge_organizationId_idx"
ON "Knowledge"("organizationId");

CREATE INDEX IF NOT EXISTS "Knowledge_categoryId_idx"
ON "Knowledge"("categoryId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'KnowledgeCategory_organizationId_fkey'
    ) THEN
        ALTER TABLE "KnowledgeCategory"
        ADD CONSTRAINT "KnowledgeCategory_organizationId_fkey"
        FOREIGN KEY ("organizationId")
        REFERENCES "Organization"("id")
        ON DELETE CASCADE
        ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'Knowledge_organizationId_fkey'
    ) THEN
        ALTER TABLE "Knowledge"
        ADD CONSTRAINT "Knowledge_organizationId_fkey"
        FOREIGN KEY ("organizationId")
        REFERENCES "Organization"("id")
        ON DELETE CASCADE
        ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'Knowledge_categoryId_fkey'
    ) THEN
        ALTER TABLE "Knowledge"
        ADD CONSTRAINT "Knowledge_categoryId_fkey"
        FOREIGN KEY ("categoryId")
        REFERENCES "KnowledgeCategory"("id")
        ON DELETE SET NULL
        ON UPDATE CASCADE;
    END IF;
END $$;
