ALTER TABLE "Company"
  ADD COLUMN "legalName" TEXT,
  ADD COLUMN "businessType" TEXT,
  ADD COLUMN "incorporationDate" TIMESTAMP(3),
  ADD COLUMN "addressLine1" TEXT,
  ADD COLUMN "addressLine2" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "state" TEXT,
  ADD COLUMN "pincode" TEXT,
  ADD COLUMN "country" TEXT,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "gstNumber" TEXT,
  ADD COLUMN "panNumber" TEXT,
  ADD COLUMN "cinNumber" TEXT,
  ADD COLUMN "bankName" TEXT,
  ADD COLUMN "accountHolderName" TEXT,
  ADD COLUMN "accountNumber" TEXT,
  ADD COLUMN "ifscCode" TEXT;

CREATE INDEX "Company_organizationId_city_idx" ON "Company"("organizationId", "city");
CREATE INDEX "Company_organizationId_gstNumber_idx" ON "Company"("organizationId", "gstNumber");
