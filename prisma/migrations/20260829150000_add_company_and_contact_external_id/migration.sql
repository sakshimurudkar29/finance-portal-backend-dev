-- AlterTable
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "externalId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Company_externalId_key" ON "Company"("externalId");

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "externalId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Contact_externalId_key" ON "Contact"("externalId");
