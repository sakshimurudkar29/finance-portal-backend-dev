/*
  Warnings:

  - A unique constraint covering the columns `[organizationId,phoneNumber]` on the table `WhatsAppConversation` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[metaId]` on the table `WhatsAppMessage` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConversation_organizationId_phoneNumber_key" ON "WhatsAppConversation"("organizationId", "phoneNumber");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_metaId_key" ON "WhatsAppMessage"("metaId");
