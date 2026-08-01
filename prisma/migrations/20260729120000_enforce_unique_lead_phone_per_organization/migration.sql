-- Prevent concurrent webhook deliveries from creating duplicate leads for the
-- same WhatsApp number. PostgreSQL permits multiple NULL phone values here.
CREATE UNIQUE INDEX "Lead_organizationId_phone_key"
ON "Lead"("organizationId", "phone");
