import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

/**
 * Merge Lead WhatsApp Conversations
 */
export async function mergeLeadWhatsapp(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const {
    tx,
    organizationId,
    primaryLead,
    duplicateLead,
  } = context;

  const result = await tx.whatsAppConversation.updateMany({
    where: {
      organizationId,

      leadId: duplicateLead.id,
    },

    data: {
      leadId: primaryLead.id,
    },
  });

  return {
    affectedRows: result.count,
  };
}