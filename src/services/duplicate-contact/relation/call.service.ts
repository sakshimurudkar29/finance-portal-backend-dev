import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

export async function mergeContactCalls(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const result =
    await context.tx.call.updateMany({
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