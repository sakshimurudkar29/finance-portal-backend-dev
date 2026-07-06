-- CreateTable
CREATE TABLE "LeadScoreConfig" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sourceWeights" JSONB NOT NULL,
    "statusWeights" JSONB NOT NULL,
    "emailWeight" INTEGER NOT NULL DEFAULT 2,
    "callWeight" INTEGER NOT NULL DEFAULT 5,
    "meetingWeight" INTEGER NOT NULL DEFAULT 10,
    "assignedWeight" INTEGER NOT NULL DEFAULT 5,
    "newLeadWeight" INTEGER NOT NULL DEFAULT 10,
    "agingPenaltyPerDay" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadScoreConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeadScoreConfig_organizationId_key" ON "LeadScoreConfig"("organizationId");

-- AddForeignKey
ALTER TABLE "LeadScoreConfig" ADD CONSTRAINT "LeadScoreConfig_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
