-- DropIndex
DROP INDEX "DashboardLayout_userId_organizationId_idx";

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "priority" TEXT NOT NULL DEFAULT 'normal';

-- CreateIndex
CREATE INDEX "DashboardLayout_userId_idx" ON "DashboardLayout"("userId");

-- CreateIndex
CREATE INDEX "DashboardLayout_organizationId_isDefault_idx" ON "DashboardLayout"("organizationId", "isDefault");

-- CreateIndex
CREATE INDEX "Notification_userId_priority_idx" ON "Notification"("userId", "priority");
