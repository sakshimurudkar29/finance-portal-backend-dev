import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

export async function mergeContactEmails(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const result =
    await context.tx.email.updateMany({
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