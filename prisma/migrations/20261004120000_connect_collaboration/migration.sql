-- CreateEnum
CREATE TYPE "MessageLinkTargetType" AS ENUM ('TASK', 'LEAD', 'DEAL', 'CONTACT', 'COMPANY', 'MEETING', 'PROJECT', 'DOCUMENT');

-- CreateTable
CREATE TABLE "MessageLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "targetType" "MessageLinkTargetType" NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MessageLink_organizationId_targetType_targetId_idx" ON "MessageLink"("organizationId", "targetType", "targetId");

-- CreateIndex
CREATE INDEX "MessageLink_messageId_idx" ON "MessageLink"("messageId");

-- CreateIndex
CREATE UNIQUE INDEX "MessageLink_messageId_targetType_targetId_key" ON "MessageLink"("messageId", "targetType", "targetId");

-- AddForeignKey
ALTER TABLE "MessageLink" ADD CONSTRAINT "MessageLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageLink" ADD CONSTRAINT "MessageLink_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageLink" ADD CONSTRAINT "MessageLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

