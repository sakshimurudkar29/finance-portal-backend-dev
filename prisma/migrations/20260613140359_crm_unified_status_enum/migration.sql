-- AlterEnum
ALTER TYPE "ActivityEntityType" ADD VALUE 'COMPANY';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DealStage" ADD VALUE 'WARM';
ALTER TYPE "DealStage" ADD VALUE 'HOT';
ALTER TYPE "DealStage" ADD VALUE 'DEAD';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LeadStatus" ADD VALUE 'WARM';
ALTER TYPE "LeadStatus" ADD VALUE 'HOT';
ALTER TYPE "LeadStatus" ADD VALUE 'DEAD';
ALTER TYPE "LeadStatus" ADD VALUE 'WON';
ALTER TYPE "LeadStatus" ADD VALUE 'LOST';
