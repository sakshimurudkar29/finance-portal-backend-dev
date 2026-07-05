import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

export async function mergeContactWhatsapp(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const result =
    await context.tx.whatsAppConversation.updateMany({
      where: {
        organizationId:
          context.organizationId,

        contactId:
          context.duplicateContact.id,
      },

      data: {
        contactId:
          context.primaryContact.id,
      },
    });

  return {
    affectedRows:
      result.count,
  };
}