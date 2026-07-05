-- DropIndex
DROP INDEX "Contact_email_organizationId_key";

-- CreateIndex
CREATE INDEX "Contact_email_idx" ON "Contact"("email");
