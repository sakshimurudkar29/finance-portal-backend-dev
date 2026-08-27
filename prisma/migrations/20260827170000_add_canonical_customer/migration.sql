-- CreateEnum
CREATE TYPE "CustomerCanonicalType" AS ENUM ('INDIVIDUAL', 'ORGANIZATION', 'ACCOUNT', 'CONTACT');

-- CreateEnum
CREATE TYPE "CustomerLifecycleState" AS ENUM ('PROSPECT', 'LEAD', 'QUALIFIED', 'ACTIVE', 'CHURNED', 'INACTIVE');

-- AlterTable
ALTER TABLE "Deal" ADD COLUMN "customerId" TEXT;

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "canonicalType" "CustomerCanonicalType" NOT NULL DEFAULT 'INDIVIDUAL',
    "name" TEXT NOT NULL,
    "email" TEXT,
    "normalizedEmail" TEXT,
    "phone" TEXT,
    "normalizedPhone" TEXT,
    "externalId" TEXT,
    "externalSystem" TEXT,
    "ownerId" TEXT,
    "lifecycleState" "CustomerLifecycleState" NOT NULL DEFAULT 'PROSPECT',
    "identityConfidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "companyId" TEXT,
    "contactId" TEXT,
    "leadId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Customer_organizationId_normalizedEmail_key" ON "Customer"("organizationId", "normalizedEmail");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_organizationId_normalizedPhone_key" ON "Customer"("organizationId", "normalizedPhone");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_organizationId_externalSystem_externalId_key" ON "Customer"("organizationId", "externalSystem", "externalId");

-- CreateIndex
CREATE INDEX "Customer_organizationId_idx" ON "Customer"("organizationId");

-- CreateIndex
CREATE INDEX "Customer_organizationId_lifecycleState_idx" ON "Customer"("organizationId", "lifecycleState");

-- CreateIndex
CREATE INDEX "Customer_organizationId_canonicalType_idx" ON "Customer"("organizationId", "canonicalType");

-- CreateIndex
CREATE INDEX "Customer_organizationId_ownerId_idx" ON "Customer"("organizationId", "ownerId");

-- CreateIndex
CREATE INDEX "Customer_companyId_idx" ON "Customer"("companyId");

-- CreateIndex
CREATE INDEX "Customer_contactId_idx" ON "Customer"("contactId");

-- CreateIndex
CREATE INDEX "Customer_leadId_idx" ON "Customer"("leadId");

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
