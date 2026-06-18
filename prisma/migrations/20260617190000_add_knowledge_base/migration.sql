CREATE TABLE "KnowledgeCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "KnowledgeCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Knowledge" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "tags" TEXT[],
    "organizationId" TEXT NOT NULL,
    "categoryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Knowledge_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "KnowledgeCategory_organizationId_idx"
ON "KnowledgeCategory"("organizationId");

CREATE INDEX "Knowledge_organizationId_idx"
ON "Knowledge"("organizationId");

CREATE INDEX "Knowledge_categoryId_idx"
ON "Knowledge"("categoryId");

ALTER TABLE "KnowledgeCategory"
ADD CONSTRAINT "KnowledgeCategory_organizationId_fkey"
FOREIGN KEY ("organizationId")
REFERENCES "Organization"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "Knowledge"
ADD CONSTRAINT "Knowledge_organizationId_fkey"
FOREIGN KEY ("organizationId")
REFERENCES "Organization"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "Knowledge"
ADD CONSTRAINT "Knowledge_categoryId_fkey"
FOREIGN KEY ("categoryId")
REFERENCES "KnowledgeCategory"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;