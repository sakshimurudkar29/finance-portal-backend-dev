/*
  Warnings:

  - You are about to drop the column `owner` on the `Deal` table. All the data in the column will be lost.
  - Changed the type of `stage` on the `Deal` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.

*/
-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DealStage') THEN
    CREATE TYPE "DealStage" AS ENUM ('NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST');
  END IF;
END
$$;

-- DropIndex
DROP INDEX IF EXISTS "Deal_organizationId_createdAt_idx";

-- DropIndex
DROP INDEX IF EXISTS "Deal_organizationId_stage_idx";

-- AlterTable
ALTER TABLE "Deal" DROP COLUMN "owner",
ADD COLUMN     "assignedToId" TEXT,
ADD COLUMN     "companyId" TEXT,
ADD COLUMN     "contactId" TEXT;

-- AlterTable
ALTER TABLE "Deal" ADD COLUMN "stage_new" TEXT NOT NULL DEFAULT 'NEW';

-- Migrate existing stage values into the new text column.
UPDATE "Deal" SET "stage_new" = CASE
  WHEN "stage" = 'NEW' THEN 'NEW'
  WHEN "stage" = 'QUALIFIED' THEN 'QUALIFIED'
  WHEN "stage" = 'PROPOSAL' THEN 'PROPOSAL'
  WHEN "stage" = 'NEGOTIATION' THEN 'NEGOTIATION'
  WHEN "stage" IN ('Closed Won', 'CLOSED WON', 'Won', 'WON') THEN 'WON'
  WHEN "stage" IN ('Closed Lost', 'CLOSED LOST', 'Lost', 'LOST') THEN 'LOST'
  ELSE 'NEW'
END;

ALTER TABLE "Deal" ALTER COLUMN "stage_new" DROP DEFAULT;
ALTER TABLE "Deal" ALTER COLUMN "stage_new" TYPE "DealStage" USING "stage_new"::"DealStage";
ALTER TABLE "Deal" DROP COLUMN "stage";
ALTER TABLE "Deal" RENAME COLUMN "stage_new" TO "stage";
ALTER TABLE "Deal" ALTER COLUMN "stage" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Email" ADD COLUMN IF NOT EXISTS "providerMessageId" TEXT;

-- CreateTable
CREATE TABLE "DealActivity" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "oldStage" "DealStage",
    "newStage" "DealStage",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "organizationId" TEXT,

    CONSTRAINT "DealActivity_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealActivity" ADD CONSTRAINT "DealActivity_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealActivity" ADD CONSTRAINT "DealActivity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
