-- DropIndex
DROP INDEX IF EXISTS "DashboardLayout_userId_organizationId_idx";
DROP INDEX IF EXISTS "DashboardLayout_userId_organizationId_key";

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "priority" TEXT NOT NULL DEFAULT 'normal';

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DashboardLayout_userId_idx" ON "DashboardLayout"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DashboardLayout_organizationId_isDefault_idx" ON "DashboardLayout"("organizationId", "isDefault");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Notification_userId_priority_idx" ON "Notification"("userId", "priority");
