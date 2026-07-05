import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

/**
 * Merge Lead Status History
 */
export async function mergeLeadStatusHistory(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const {
    tx,
    organizationId,
    primaryLead,
    duplicateLead,
  } = context;

  const result = await tx.leadStatusHistory.updateMany({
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