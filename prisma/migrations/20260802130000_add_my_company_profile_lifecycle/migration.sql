ALTER TABLE "Organization"
  ADD COLUMN "isGstRegistered" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "myCompanyProfileCreatedAt" TIMESTAMP(3);
