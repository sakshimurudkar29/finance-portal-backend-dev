-- AlterTable
ALTER TABLE "WhatsAppConversation" ADD COLUMN     "archived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "labels" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "pinned" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "WhatsAppConversation_pinned_idx" ON "WhatsAppConversation"("pinned");

-- CreateIndex
CREATE INDEX "WhatsAppConversation_archived_idx" ON "WhatsAppConversation"("archived");
