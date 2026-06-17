/*
  Warnings:

  - The values [QUALIFIED,PROPOSAL,NEGOTIATION] on the enum `DealStage` will be removed. If these variants are still used in the database, this will fail.
  - The values [CONTACTED,QUALIFIED,CLOSED] on the enum `LeadStatus` will be removed. If these variants are still used in the database, this will fail.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "DealStage_new" AS ENUM ('NEW', 'WARM', 'HOT', 'DEAD', 'WON', 'LOST');
UPDATE "Deal" SET "stage" = 'WARM' WHERE "stage" = 'QUALIFIED';
UPDATE "Deal" SET "stage" = 'HOT' WHERE "stage" = 'PROPOSAL';
UPDATE "Deal" SET "stage" = 'DEAD' WHERE "stage" = 'NEGOTIATION';
UPDATE "DealActivity" SET "oldStage" = 'WARM' WHERE "oldStage" = 'QUALIFIED';
UPDATE "DealActivity" SET "oldStage" = 'HOT' WHERE "oldStage" = 'PROPOSAL';
UPDATE "DealActivity" SET "oldStage" = 'DEAD' WHERE "oldStage" = 'NEGOTIATION';
UPDATE "DealActivity" SET "newStage" = 'WARM' WHERE "newStage" = 'QUALIFIED';
UPDATE "DealActivity" SET "newStage" = 'HOT' WHERE "newStage" = 'PROPOSAL';
UPDATE "DealActivity" SET "newStage" = 'DEAD' WHERE "newStage" = 'NEGOTIATION';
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
UPDATE "Lead" SET "status" = 'WARM' WHERE "status" = 'CONTACTED';
UPDATE "Lead" SET "status" = 'HOT' WHERE "status" = 'QUALIFIED';
UPDATE "Lead" SET "status" = 'LOST' WHERE "status" = 'CLOSED';
UPDATE "LeadStatusHistory" SET "fromStatus" = 'WARM' WHERE "fromStatus" = 'CONTACTED';
UPDATE "LeadStatusHistory" SET "fromStatus" = 'HOT' WHERE "fromStatus" = 'QUALIFIED';
UPDATE "LeadStatusHistory" SET "fromStatus" = 'LOST' WHERE "fromStatus" = 'CLOSED';
UPDATE "LeadStatusHistory" SET "toStatus" = 'WARM' WHERE "toStatus" = 'CONTACTED';
UPDATE "LeadStatusHistory" SET "toStatus" = 'HOT' WHERE "toStatus" = 'QUALIFIED';
UPDATE "LeadStatusHistory" SET "toStatus" = 'LOST' WHERE "toStatus" = 'CLOSED';
ALTER TABLE "Lead" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Lead" ALTER COLUMN "status" TYPE "LeadStatus_new" USING ("status"::text::"LeadStatus_new");
ALTER TABLE "LeadStatusHistory" ALTER COLUMN "fromStatus" TYPE "LeadStatus_new" USING ("fromStatus"::text::"LeadStatus_new");
ALTER TABLE "LeadStatusHistory" ALTER COLUMN "toStatus" TYPE "LeadStatus_new" USING ("toStatus"::text::"LeadStatus_new");
ALTER TYPE "LeadStatus" RENAME TO "LeadStatus_old";
ALTER TYPE "LeadStatus_new" RENAME TO "LeadStatus";
DROP TYPE "LeadStatus_old";
ALTER TABLE "Lead" ALTER COLUMN "status" SET DEFAULT 'NEW';
COMMIT;
