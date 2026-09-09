-- CreateIndex
CREATE INDEX IF NOT EXISTS "Company_organizationId_name_idx" ON "Company"("organizationId", "name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Deal_organizationId_name_idx" ON "Deal"("organizationId", "name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Contact_organizationId_name_idx" ON "Contact"("organizationId", "name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Customer_organizationId_name_idx" ON "Customer"("organizationId", "name");
