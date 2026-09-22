-- AlterTable: Add snoozedUntil and dismissedAt to notifications
ALTER TABLE "notifications"
    ADD COLUMN IF NOT EXISTS "snoozedUntil" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "dismissedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "notifications_userId_snoozedUntil_idx"
    ON "notifications"("userId", "snoozedUntil");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "notifications_userId_dismissedAt_idx"
    ON "notifications"("userId", "dismissedAt");
