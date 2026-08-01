ALTER TABLE "Organization"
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
  ADD COLUMN "website" TEXT,
  ADD COLUMN "gstNumber" TEXT,
  ADD COLUMN "panNumber" TEXT,
  ADD COLUMN "cinNumber" TEXT,
  ADD COLUMN "bankName" TEXT,
  ADD COLUMN "accountHolderName" TEXT,
  ADD COLUMN "accountNumber" TEXT,
  ADD COLUMN "ifscCode" TEXT;

ALTER TABLE "Contact"
  ADD COLUMN "position" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "source" TEXT,
  ADD COLUMN "status" TEXT,
  ADD COLUMN "notes" TEXT;
