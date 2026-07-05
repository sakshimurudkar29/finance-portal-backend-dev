import {
  ActivityEntityType,
} from "@prisma/client";

import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

/**
 * Merge Organization Activities
 */
export async function mergeOrganizationActivities(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const {
    tx,
    organizationId,
    primaryLead,
    duplicateLead,
  } = context;

  const result = await tx.activity.updateMany({
    where: {
      organizationId,

      entityType: ActivityEntityType.LEAD,

      entityId: duplicateLead.id,
    },

    data: {
      entityId: primaryLead.id,
    },
  });

  return {
    affectedRows: result.count,
  };
}