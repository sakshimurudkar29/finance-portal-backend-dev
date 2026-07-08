-- CreateEnum
CREATE TYPE "WhatsAppMediaType" AS ENUM ('IMAGE', 'DOCUMENT', 'AUDIO', 'VIDEO', 'STICKER');

-- AlterTable
ALTER TABLE "WhatsAppConversation" ADD COLUMN     "assignedToId" TEXT;

-- AlterTable
ALTER TABLE "WhatsAppMessage" ADD COLUMN     "mediaCaption" TEXT,
ADD COLUMN     "mediaMimeType" TEXT,
ADD COLUMN     "mediaType" "WhatsAppMediaType",
ADD COLUMN     "mediaUrl" TEXT;

-- CreateIndex
CREATE INDEX "WhatsAppConversation_assignedToId_idx" ON "WhatsAppConversation"("assignedToId");

-- AddForeignKey
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
