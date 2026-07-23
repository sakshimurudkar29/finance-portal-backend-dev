-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LeadAssignmentStrategy" ADD VALUE 'COUNTRY';
ALTER TYPE "LeadAssignmentStrategy" ADD VALUE 'LANGUAGE';
ALTER TYPE "LeadAssignmentStrategy" ADD VALUE 'PIN_CODE';

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "country" TEXT,
ADD COLUMN     "language" TEXT,
ADD COLUMN     "pinCode" TEXT;

-- AlterTable
ALTER TABLE "LeadAssignmentRule" ADD COLUMN     "countries" TEXT[],
ADD COLUMN     "languages" TEXT[],
ADD COLUMN     "pinCodes" TEXT[];

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "country" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "isOffline" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isSuspended" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "language" TEXT,
ADD COLUMN     "pinCode" TEXT;

-- CreateTable
CREATE TABLE "LeadAssignmentHistory" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "assignmentRuleId" TEXT,
    "strategy" "LeadAssignmentStrategy" NOT NULL,
    "assignedToId" TEXT NOT NULL,
    "assignedById" TEXT,
    "country" TEXT,
    "language" TEXT,
    "pinCode" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadAssignmentHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeadAssignmentHistory_organizationId_idx" ON "LeadAssignmentHistory"("organizationId");

-- CreateIndex
CREATE INDEX "LeadAssignmentHistory_organizationId_leadId_idx" ON "LeadAssignmentHistory"("organizationId", "leadId");

-- CreateIndex
CREATE INDEX "LeadAssignmentHistory_leadId_idx" ON "LeadAssignmentHistory"("leadId");

-- CreateIndex
CREATE INDEX "LeadAssignmentHistory_assignedToId_idx" ON "LeadAssignmentHistory"("assignedToId");

-- CreateIndex
CREATE INDEX "LeadAssignmentHistory_assignmentRuleId_idx" ON "LeadAssignmentHistory"("assignmentRuleId");

-- CreateIndex
CREATE INDEX "LeadAssignmentHistory_createdAt_idx" ON "LeadAssignmentHistory"("createdAt");

-- AddForeignKey
ALTER TABLE "LeadAssignmentHistory" ADD CONSTRAINT "LeadAssignmentHistory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadAssignmentHistory" ADD CONSTRAINT "LeadAssignmentHistory_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadAssignmentHistory" ADD CONSTRAINT "LeadAssignmentHistory_assignmentRuleId_fkey" FOREIGN KEY ("assignmentRuleId") REFERENCES "LeadAssignmentRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadAssignmentHistory" ADD CONSTRAINT "LeadAssignmentHistory_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadAssignmentHistory" ADD CONSTRAINT "LeadAssignmentHistory_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
