import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

/**
 * Merge Lead Activities
 */
export async function mergeLeadActivities(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const {
    tx,
    organizationId,
    primaryLead,
    duplicateLead,
  } = context;

  const result = await tx.leadActivity.updateMany({
    where: {
      leadId: duplicateLead.id,

      lead: {
        organizationId,
      },
    },

    data: {
      leadId: primaryLead.id,
    },
  });

  return {
    affectedRows: result.count,
  };
}