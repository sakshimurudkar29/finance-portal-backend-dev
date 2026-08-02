ALTER TABLE "Email"
  ADD COLUMN "isRead" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "isStarred" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "isArchived" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Email_organizationId_gmailThreadId_idx" ON "Email"("organizationId", "gmailThreadId");
