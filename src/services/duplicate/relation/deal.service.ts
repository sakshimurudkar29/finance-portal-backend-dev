import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

/**
 * Merge Lead Deals
 */
export async function mergeLeadDeals(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const {
    tx,
    organizationId,
    primaryLead,
    duplicateLead,
  } = context;

  const result = await tx.deal.updateMany({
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