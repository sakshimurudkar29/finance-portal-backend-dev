-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "MessageVisibility" AS ENUM ('INTERNAL', 'CLIENT_VISIBLE');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "ChannelAudience" AS ENUM ('INTERNAL', 'CLIENT_SHARED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "MemberRestriction" AS ENUM ('NONE', 'READ_ONLY');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable Channel
ALTER TABLE "Channel" ADD COLUMN IF NOT EXISTS "audience" "ChannelAudience" NOT NULL DEFAULT 'INTERNAL';
ALTER TABLE "Channel" ADD COLUMN IF NOT EXISTS "clientId" TEXT;
ALTER TABLE "Channel" ADD COLUMN IF NOT EXISTS "archivedById" TEXT;
ALTER TABLE "Channel" ADD COLUMN IF NOT EXISTS "isReadOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Channel" ADD COLUMN IF NOT EXISTS "ownerTransferredAt" TIMESTAMP(3);

-- AlterTable ChannelMember
ALTER TABLE "ChannelMember" ADD COLUMN IF NOT EXISTS "mutedAt" TIMESTAMP(3);
ALTER TABLE "ChannelMember" ADD COLUMN IF NOT EXISTS "restriction" "MemberRestriction" NOT NULL DEFAULT 'NONE';
ALTER TABLE "ChannelMember" ADD COLUMN IF NOT EXISTS "restrictedUntil" TIMESTAMP(3);

-- AlterTable Message
ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "visibility" "MessageVisibility" NOT NULL DEFAULT 'INTERNAL';
ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "deletedById" TEXT;
ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "purgedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Channel_organizationId_audience_idx" ON "Channel"("organizationId", "audience");
CREATE INDEX IF NOT EXISTS "Channel_clientId_idx" ON "Channel"("clientId");
CREATE INDEX IF NOT EXISTS "ChannelMember_organizationId_restriction_idx" ON "ChannelMember"("organizationId", "restriction");
CREATE INDEX IF NOT EXISTS "ChannelMember_organizationId_mutedAt_restrictedUntil_idx" ON "ChannelMember"("organizationId", "mutedAt", "restrictedUntil");
CREATE INDEX IF NOT EXISTS "Message_organizationId_visibility_idx" ON "Message"("organizationId", "visibility");
CREATE INDEX IF NOT EXISTS "Message_organizationId_deletedAt_purgedAt_idx" ON "Message"("organizationId", "deletedAt", "purgedAt");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "Channel" ADD CONSTRAINT "Channel_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Channel" ADD CONSTRAINT "Channel_archivedById_fkey" FOREIGN KEY ("archivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "Message" ADD CONSTRAINT "Message_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
