-- CreateEnum
CREATE TYPE "LeadAssignmentStrategy" AS ENUM ('ROUND_ROBIN', 'EQUAL_DISTRIBUTION');

-- CreateEnum
CREATE TYPE "LeadAssignmentRuleStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "budget" DOUBLE PRECISION,
ADD COLUMN     "product" TEXT,
ADD COLUMN     "state" TEXT,
ADD COLUMN     "territory" TEXT;

-- CreateTable
CREATE TABLE "LeadAssignmentRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "strategy" "LeadAssignmentStrategy" NOT NULL,
    "status" "LeadAssignmentRuleStatus" NOT NULL DEFAULT 'ACTIVE',
    "priority" INTEGER NOT NULL DEFAULT 1,
    "territories" TEXT[],
    "products" TEXT[],
    "cities" TEXT[],
    "states" TEXT[],
    "minBudget" DOUBLE PRECISION,
    "maxBudget" DOUBLE PRECISION,
    "assigneeIds" TEXT[],
    "lastAssignedIndex" INTEGER NOT NULL DEFAULT 0,
    "assignmentCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadAssignmentRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeadAssignmentRule_organizationId_idx" ON "LeadAssignmentRule"("organizationId");

-- CreateIndex
CREATE INDEX "LeadAssignmentRule_organizationId_status_idx" ON "LeadAssignmentRule"("organizationId", "status");

-- CreateIndex
CREATE INDEX "LeadAssignmentRule_organizationId_priority_idx" ON "LeadAssignmentRule"("organizationId", "priority");

-- AddForeignKey
ALTER TABLE "LeadAssignmentRule" ADD CONSTRAINT "LeadAssignmentRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
