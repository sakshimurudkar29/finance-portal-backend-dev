-- CreateEnum
CREATE TYPE "TranscriptionStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- AlterTable
ALTER TABLE "Call" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "recordingDuration" INTEGER,
ADD COLUMN     "recordingFormat" TEXT,
ADD COLUMN     "recordingSizeBytes" INTEGER,
ADD COLUMN     "recordingUrl" TEXT,
ADD COLUMN     "transcriptText" TEXT,
ADD COLUMN     "transcriptionError" TEXT,
ADD COLUMN     "transcriptionStatus" "TranscriptionStatus",
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "CallNote" (
    "id" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CallNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CallNote_callId_createdAt_idx" ON "CallNote"("callId", "createdAt");

-- CreateIndex
CREATE INDEX "Call_transcriptionStatus_idx" ON "Call"("transcriptionStatus");

-- AddForeignKey
ALTER TABLE "Call" ADD CONSTRAINT "Call_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallNote" ADD CONSTRAINT "CallNote_callId_fkey" FOREIGN KEY ("callId") REFERENCES "Call"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallNote" ADD CONSTRAINT "CallNote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
