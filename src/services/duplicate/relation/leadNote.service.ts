import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

/**
 * Merge Lead Notes
 */
export async function mergeLeadNotes(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const {
    tx,
    organizationId,
    primaryLead,
    duplicateLead,
  } = context;

  const result = await tx.leadNote.updateMany({
    where: {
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