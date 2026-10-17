-- ═══════════════════════════════════════════════════════════════════════════════
-- Migration: Add Threads, Message Reads, and Mentions (Task 2)
-- ═══════════════════════════════════════════════════════════════════════════════

-- AlterTable: Add columns to TeamMessage
ALTER TABLE "TeamMessage" ADD COLUMN IF NOT EXISTS "parentMessageId" TEXT;
ALTER TABLE "TeamMessage" ADD COLUMN IF NOT EXISTS "isEdited" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TeamMessage" ADD COLUMN IF NOT EXISTS "mentionedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "TeamMessage" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TeamMessage_parentMessageId_idx" ON "TeamMessage"("parentMessageId");

-- AddForeignKey: TeamMessage -> TeamMessage (parentMessageId)
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'TeamMessage_parentMessageId_fkey'
    ) THEN
        ALTER TABLE "TeamMessage" ADD CONSTRAINT "TeamMessage_parentMessageId_fkey" FOREIGN KEY ("parentMessageId") REFERENCES "TeamMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- CreateTable: TeamMessageRead
CREATE TABLE IF NOT EXISTS "TeamMessageRead" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamMessageRead_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "TeamMessageRead_messageId_userId_key" ON "TeamMessageRead"("messageId", "userId");
CREATE INDEX IF NOT EXISTS "TeamMessageRead_messageId_idx" ON "TeamMessageRead"("messageId");
CREATE INDEX IF NOT EXISTS "TeamMessageRead_userId_idx" ON "TeamMessageRead"("userId");
CREATE INDEX IF NOT EXISTS "TeamMessageRead_organizationId_idx" ON "TeamMessageRead"("organizationId");
CREATE INDEX IF NOT EXISTS "TeamMessageRead_readAt_idx" ON "TeamMessageRead"("readAt");

-- AddForeignKey: TeamMessageRead -> TeamMessage
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'TeamMessageRead_messageId_fkey'
    ) THEN
        ALTER TABLE "TeamMessageRead" ADD CONSTRAINT "TeamMessageRead_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "TeamMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey: TeamMessageRead -> User
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'TeamMessageRead_userId_fkey'
    ) THEN
        ALTER TABLE "TeamMessageRead" ADD CONSTRAINT "TeamMessageRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey: TeamMessageRead -> Organization
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'TeamMessageRead_organizationId_fkey'
    ) THEN
        ALTER TABLE "TeamMessageRead" ADD CONSTRAINT "TeamMessageRead_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
