-- CreateEnum - Only if they don't already exist
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WorkspaceBlockType') THEN
        CREATE TYPE "WorkspaceBlockType" AS ENUM ('TEXT', 'HEADING', 'BULLET_LIST', 'NUMBERED_LIST', 'TODO', 'IMAGE', 'CODE', 'QUOTE', 'DIVIDER', 'TABLE', 'EMBED', 'DATABASE');
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DatabasePropertyType') THEN
        CREATE TYPE "DatabasePropertyType" AS ENUM ('TEXT', 'NUMBER', 'SELECT', 'MULTI_SELECT', 'DATE', 'CHECKBOX', 'URL', 'EMAIL', 'PHONE', 'RELATION', 'FORMULA');
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DatabaseViewType') THEN
        CREATE TYPE "DatabaseViewType" AS ENUM ('TABLE', 'BOARD', 'CALENDAR', 'GALLERY', 'LIST');
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PagePermissionLevel') THEN
        CREATE TYPE "PagePermissionLevel" AS ENUM ('FULL_ACCESS', 'EDITOR', 'COMMENTER', 'VIEWER');
    END IF;
END $$;

-- Ensure projectId column exists on WorkspacePage if table exists
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'WorkspacePage') THEN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'WorkspacePage' AND column_name = 'projectId') THEN
            ALTER TABLE "WorkspacePage" ADD COLUMN "projectId" TEXT;
        END IF;
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'WorkspacePage'
    ) THEN
        CREATE TABLE "WorkspacePage" (
            "id" TEXT NOT NULL,
            "title" TEXT NOT NULL,
            "icon" TEXT,
            "coverImage" TEXT,
            "isArchived" BOOLEAN NOT NULL DEFAULT false,
            "parentId" TEXT,
            "createdById" TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            "projectId" TEXT,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "WorkspacePage_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'WorkspaceBlock'
    ) THEN
        CREATE TABLE "WorkspaceBlock" (
            "id" TEXT NOT NULL,
            "type" "WorkspaceBlockType" NOT NULL,
            "content" JSONB NOT NULL DEFAULT '{}',
            "position" DOUBLE PRECISION NOT NULL DEFAULT 0,
            "pageId" TEXT NOT NULL,
            "parentBlockId" TEXT,
            "organizationId" TEXT NOT NULL,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "WorkspaceBlock_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'WorkspaceDatabase'
    ) THEN
        CREATE TABLE "WorkspaceDatabase" (
            "id" TEXT NOT NULL,
            "name" TEXT NOT NULL,
            "pageId" TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "WorkspaceDatabase_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'DatabaseProperty'
    ) THEN
        CREATE TABLE "DatabaseProperty" (
            "id" TEXT NOT NULL,
            "name" TEXT NOT NULL,
            "type" "DatabasePropertyType" NOT NULL,
            "options" JSONB NOT NULL DEFAULT '{}',
            "databaseId" TEXT NOT NULL,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "DatabaseProperty_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'DatabaseRow'
    ) THEN
        CREATE TABLE "DatabaseRow" (
            "id" TEXT NOT NULL,
            "data" JSONB NOT NULL DEFAULT '{}',
            "databaseId" TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "DatabaseRow_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'DatabaseView'
    ) THEN
        CREATE TABLE "DatabaseView" (
            "id" TEXT NOT NULL,
            "name" TEXT NOT NULL DEFAULT 'Default View',
            "type" "DatabaseViewType" NOT NULL DEFAULT 'TABLE',
            "config" JSONB NOT NULL DEFAULT '{}',
            "databaseId" TEXT NOT NULL,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "DatabaseView_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'PagePermission'
    ) THEN
        CREATE TABLE "PagePermission" (
            "id" TEXT NOT NULL,
            "level" "PagePermissionLevel" NOT NULL DEFAULT 'VIEWER',
            "pageId" TEXT NOT NULL,
            "userId" TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "PagePermission_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'WorkspaceComment'
    ) THEN
        CREATE TABLE "WorkspaceComment" (
            "id" TEXT NOT NULL,
            "content" TEXT NOT NULL,
            "resolvedAt" TIMESTAMP(3),
            "pageId" TEXT NOT NULL,
            "blockId" TEXT,
            "authorId" TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "WorkspaceComment_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'PageRevision'
    ) THEN
        CREATE TABLE "PageRevision" (
            "id" TEXT NOT NULL,
            "snapshot" JSONB NOT NULL,
            "pageId" TEXT NOT NULL,
            "editedById" TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "PageRevision_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateIndex - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE tablename = 'WorkspaceDatabase' AND indexname = 'WorkspaceDatabase_pageId_key'
    ) THEN
        CREATE UNIQUE INDEX "WorkspaceDatabase_pageId_key" ON "WorkspaceDatabase"("pageId");
    END IF;
END $$;

-- CreateIndex - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE tablename = 'PagePermission' AND indexname = 'PagePermission_pageId_userId_key'
    ) THEN
        CREATE UNIQUE INDEX "PagePermission_pageId_userId_key" ON "PagePermission"("pageId", "userId");
    END IF;
END $$;

-- CreateIndex - Remaining indexes wrapped with conditionals
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'WorkspacePage' AND indexname = 'WorkspacePage_organizationId_idx') THEN
        CREATE INDEX "WorkspacePage_organizationId_idx" ON "WorkspacePage"("organizationId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'WorkspacePage' AND indexname = 'WorkspacePage_organizationId_parentId_idx') THEN
        CREATE INDEX "WorkspacePage_organizationId_parentId_idx" ON "WorkspacePage"("organizationId", "parentId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'WorkspacePage' AND indexname = 'WorkspacePage_createdById_idx') THEN
        CREATE INDEX "WorkspacePage_createdById_idx" ON "WorkspacePage"("createdById");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'WorkspacePage' AND indexname = 'WorkspacePage_projectId_idx') THEN
        CREATE INDEX "WorkspacePage_projectId_idx" ON "WorkspacePage"("projectId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'WorkspacePage' AND indexname = 'WorkspacePage_organizationId_projectId_idx') THEN
        CREATE INDEX "WorkspacePage_organizationId_projectId_idx" ON "WorkspacePage"("organizationId", "projectId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'WorkspaceBlock' AND indexname = 'WorkspaceBlock_pageId_position_idx') THEN
        CREATE INDEX "WorkspaceBlock_pageId_position_idx" ON "WorkspaceBlock"("pageId", "position");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'WorkspaceBlock' AND indexname = 'WorkspaceBlock_organizationId_idx') THEN
        CREATE INDEX "WorkspaceBlock_organizationId_idx" ON "WorkspaceBlock"("organizationId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'DatabaseProperty' AND indexname = 'DatabaseProperty_databaseId_idx') THEN
        CREATE INDEX "DatabaseProperty_databaseId_idx" ON "DatabaseProperty"("databaseId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'DatabaseRow' AND indexname = 'DatabaseRow_databaseId_idx') THEN
        CREATE INDEX "DatabaseRow_databaseId_idx" ON "DatabaseRow"("databaseId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'DatabaseRow' AND indexname = 'DatabaseRow_organizationId_idx') THEN
        CREATE INDEX "DatabaseRow_organizationId_idx" ON "DatabaseRow"("organizationId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'DatabaseView' AND indexname = 'DatabaseView_databaseId_idx') THEN
        CREATE INDEX "DatabaseView_databaseId_idx" ON "DatabaseView"("databaseId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'PagePermission' AND indexname = 'PagePermission_organizationId_idx') THEN
        CREATE INDEX "PagePermission_organizationId_idx" ON "PagePermission"("organizationId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'WorkspaceComment' AND indexname = 'WorkspaceComment_pageId_idx') THEN
        CREATE INDEX "WorkspaceComment_pageId_idx" ON "WorkspaceComment"("pageId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'WorkspaceComment' AND indexname = 'WorkspaceComment_blockId_idx') THEN
        CREATE INDEX "WorkspaceComment_blockId_idx" ON "WorkspaceComment"("blockId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'WorkspaceComment' AND indexname = 'WorkspaceComment_organizationId_idx') THEN
        CREATE INDEX "WorkspaceComment_organizationId_idx" ON "WorkspaceComment"("organizationId");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'PageRevision' AND indexname = 'PageRevision_pageId_createdAt_idx') THEN
        CREATE INDEX "PageRevision_pageId_createdAt_idx" ON "PageRevision"("pageId", "createdAt");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'PageRevision' AND indexname = 'PageRevision_organizationId_idx') THEN
        CREATE INDEX "PageRevision_organizationId_idx" ON "PageRevision"("organizationId");
    END IF;
END $$;

-- AddForeignKey constraints - All wrapped with conditionals
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspacePage' AND constraint_name = 'WorkspacePage_parentId_fkey') THEN
        ALTER TABLE "WorkspacePage" ADD CONSTRAINT "WorkspacePage_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "WorkspacePage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspacePage' AND constraint_name = 'WorkspacePage_createdById_fkey') THEN
        ALTER TABLE "WorkspacePage" ADD CONSTRAINT "WorkspacePage_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspacePage' AND constraint_name = 'WorkspacePage_organizationId_fkey') THEN
        ALTER TABLE "WorkspacePage" ADD CONSTRAINT "WorkspacePage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspacePage' AND constraint_name = 'WorkspacePage_projectId_fkey') THEN
        ALTER TABLE "WorkspacePage" ADD CONSTRAINT "WorkspacePage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspaceBlock' AND constraint_name = 'WorkspaceBlock_pageId_fkey') THEN
        ALTER TABLE "WorkspaceBlock" ADD CONSTRAINT "WorkspaceBlock_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "WorkspacePage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspaceBlock' AND constraint_name = 'WorkspaceBlock_parentBlockId_fkey') THEN
        ALTER TABLE "WorkspaceBlock" ADD CONSTRAINT "WorkspaceBlock_parentBlockId_fkey" FOREIGN KEY ("parentBlockId") REFERENCES "WorkspaceBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspaceBlock' AND constraint_name = 'WorkspaceBlock_organizationId_fkey') THEN
        ALTER TABLE "WorkspaceBlock" ADD CONSTRAINT "WorkspaceBlock_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspaceDatabase' AND constraint_name = 'WorkspaceDatabase_pageId_fkey') THEN
        ALTER TABLE "WorkspaceDatabase" ADD CONSTRAINT "WorkspaceDatabase_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "WorkspacePage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspaceDatabase' AND constraint_name = 'WorkspaceDatabase_organizationId_fkey') THEN
        ALTER TABLE "WorkspaceDatabase" ADD CONSTRAINT "WorkspaceDatabase_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'DatabaseProperty' AND constraint_name = 'DatabaseProperty_databaseId_fkey') THEN
        ALTER TABLE "DatabaseProperty" ADD CONSTRAINT "DatabaseProperty_databaseId_fkey" FOREIGN KEY ("databaseId") REFERENCES "WorkspaceDatabase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'DatabaseRow' AND constraint_name = 'DatabaseRow_databaseId_fkey') THEN
        ALTER TABLE "DatabaseRow" ADD CONSTRAINT "DatabaseRow_databaseId_fkey" FOREIGN KEY ("databaseId") REFERENCES "WorkspaceDatabase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'DatabaseRow' AND constraint_name = 'DatabaseRow_organizationId_fkey') THEN
        ALTER TABLE "DatabaseRow" ADD CONSTRAINT "DatabaseRow_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'DatabaseView' AND constraint_name = 'DatabaseView_databaseId_fkey') THEN
        ALTER TABLE "DatabaseView" ADD CONSTRAINT "DatabaseView_databaseId_fkey" FOREIGN KEY ("databaseId") REFERENCES "WorkspaceDatabase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'PagePermission' AND constraint_name = 'PagePermission_pageId_fkey') THEN
        ALTER TABLE "PagePermission" ADD CONSTRAINT "PagePermission_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "WorkspacePage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'PagePermission' AND constraint_name = 'PagePermission_userId_fkey') THEN
        ALTER TABLE "PagePermission" ADD CONSTRAINT "PagePermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'PagePermission' AND constraint_name = 'PagePermission_organizationId_fkey') THEN
        ALTER TABLE "PagePermission" ADD CONSTRAINT "PagePermission_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspaceComment' AND constraint_name = 'WorkspaceComment_pageId_fkey') THEN
        ALTER TABLE "WorkspaceComment" ADD CONSTRAINT "WorkspaceComment_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "WorkspacePage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspaceComment' AND constraint_name = 'WorkspaceComment_blockId_fkey') THEN
        ALTER TABLE "WorkspaceComment" ADD CONSTRAINT "WorkspaceComment_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "WorkspaceBlock"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspaceComment' AND constraint_name = 'WorkspaceComment_authorId_fkey') THEN
        ALTER TABLE "WorkspaceComment" ADD CONSTRAINT "WorkspaceComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'WorkspaceComment' AND constraint_name = 'WorkspaceComment_organizationId_fkey') THEN
        ALTER TABLE "WorkspaceComment" ADD CONSTRAINT "WorkspaceComment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'PageRevision' AND constraint_name = 'PageRevision_pageId_fkey') THEN
        ALTER TABLE "PageRevision" ADD CONSTRAINT "PageRevision_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "WorkspacePage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'PageRevision' AND constraint_name = 'PageRevision_editedById_fkey') THEN
        ALTER TABLE "PageRevision" ADD CONSTRAINT "PageRevision_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name = 'PageRevision' AND constraint_name = 'PageRevision_organizationId_fkey') THEN
        ALTER TABLE "PageRevision" ADD CONSTRAINT "PageRevision_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

