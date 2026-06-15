/*
  Warnings:

  - The values [QUALIFIED,PROPOSAL,NEGOTIATION] on the enum `DealStage` will be removed. If these variants are still used in the database, this will fail.
  - The values [CONTACTED,QUALIFIED,CLOSED] on the enum `LeadStatus` will be removed. If these variants are still used in the database, this will fail.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "DealStage_new" AS ENUM ('NEW', 'WARM', 'HOT', 'DEAD', 'WON', 'LOST');
ALTER TABLE "Deal" ALTER COLUMN "stage" TYPE "DealStage_new" USING ("stage"::text::"DealStage_new");
ALTER TABLE "DealActivity" ALTER COLUMN "oldStage" TYPE "DealStage_new" USING ("oldStage"::text::"DealStage_new");
ALTER TABLE "DealActivity" ALTER COLUMN "newStage" TYPE "DealStage_new" USING ("newStage"::text::"DealStage_new");
ALTER TYPE "DealStage" RENAME TO "DealStage_old";
ALTER TYPE "DealStage_new" RENAME TO "DealStage";
DROP TYPE "DealStage_old";
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "LeadStatus_new" AS ENUM ('NEW', 'WARM', 'HOT', 'DEAD', 'WON', 'LOST');
ALTER TABLE "Lead" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Lead" ALTER COLUMN "status" TYPE "LeadStatus_new" USING ("status"::text::"LeadStatus_new");
ALTER TABLE "LeadStatusHistory" ALTER COLUMN "fromStatus" TYPE "LeadStatus_new" USING ("fromStatus"::text::"LeadStatus_new");
ALTER TABLE "LeadStatusHistory" ALTER COLUMN "toStatus" TYPE "LeadStatus_new" USING ("toStatus"::text::"LeadStatus_new");
ALTER TYPE "LeadStatus" RENAME TO "LeadStatus_old";
ALTER TYPE "LeadStatus_new" RENAME TO "LeadStatus";
DROP TYPE "LeadStatus_old";
ALTER TABLE "Lead" ALTER COLUMN "status" SET DEFAULT 'NEW';
COMMIT;
