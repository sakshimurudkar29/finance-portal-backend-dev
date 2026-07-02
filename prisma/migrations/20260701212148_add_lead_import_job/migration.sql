-- CreateEnum
CREATE TYPE "LeadImportStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "LeadImportJob" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "uploadFilePath" TEXT,
    "status" "LeadImportStatus" NOT NULL DEFAULT 'PENDING',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "processedRows" INTEGER NOT NULL DEFAULT 0,
    "successRows" INTEGER NOT NULL DEFAULT 0,
    "failedRows" INTEGER NOT NULL DEFAULT 0,
    "errorCsvPath" TEXT,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeadImportJob_organizationId_idx" ON "LeadImportJob"("organizationId");

-- CreateIndex
CREATE INDEX "LeadImportJob_createdById_idx" ON "LeadImportJob"("createdById");

-- CreateIndex
CREATE INDEX "LeadImportJob_status_idx" ON "LeadImportJob"("status");

-- CreateIndex
CREATE INDEX "LeadImportJob_createdAt_idx" ON "LeadImportJob"("createdAt");

-- CreateIndex
CREATE INDEX "LeadImportJob_startedAt_idx" ON "LeadImportJob"("startedAt");

-- AddForeignKey
ALTER TABLE "LeadImportJob" ADD CONSTRAINT "LeadImportJob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadImportJob" ADD CONSTRAINT "LeadImportJob_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
