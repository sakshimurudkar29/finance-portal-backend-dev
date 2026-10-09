-- ═══════════════════════════════════════════════════════════════════════════════
-- Migration: Add TeamMessageReaction Table
-- ═══════════════════════════════════════════════════════════════════════════════

-- CreateTable
CREATE TABLE IF NOT EXISTS "TeamMessageReaction" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamMessageReaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "TeamMessageReaction_messageId_userId_emoji_key" ON "TeamMessageReaction"("messageId", "userId", "emoji");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TeamMessageReaction_messageId_idx" ON "TeamMessageReaction"("messageId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TeamMessageReaction_userId_idx" ON "TeamMessageReaction"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TeamMessageReaction_organizationId_idx" ON "TeamMessageReaction"("organizationId");

-- AddForeignKey
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'TeamMessageReaction_messageId_fkey'
    ) THEN
        ALTER TABLE "TeamMessageReaction" ADD CONSTRAINT "TeamMessageReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "TeamMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'TeamMessageReaction_userId_fkey'
    ) THEN
        ALTER TABLE "TeamMessageReaction" ADD CONSTRAINT "TeamMessageReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'TeamMessageReaction_organizationId_fkey'
    ) THEN
        ALTER TABLE "TeamMessageReaction" ADD CONSTRAINT "TeamMessageReaction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
