import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

/**
 * Merge Lead Assignments
 */
export async function mergeLeadAssignments(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const {
    tx,
    organizationId,
    primaryLead,
    duplicateLead,
  } = context;

  const result = await tx.leadAssignment.updateMany({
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