import {
  ActivityEntityType,
  LeadActivityType,
  Prisma,
} from "@prisma/client";

import {
  RelationMergeContext,
} from "./relation";

import {
  MERGE_ACTIVITY_MESSAGE,
  MERGE_ACTIVITY_TYPE,
  ORGANIZATION_ACTIVITY_TYPE,
} from "./constants";

/**
 * Merge Activity Service
 */

function buildLeadActivityMetadata(
  context: RelationMergeContext
): Prisma.InputJsonObject {
  return {
    mergedLeadId:
      context.duplicateLead.id,

    mergedLeadName:
      context.duplicateLead.name,

    mergedById:
      context.mergedById,

    mergedAt:
      new Date().toISOString(),
  };
}

function buildOrganizationActivityMetadata(
  context: RelationMergeContext
): Prisma.InputJsonObject {
  return {
    primaryLeadId:
      context.primaryLead.id,

    primaryLeadName:
      context.primaryLead.name,

    mergedLeadId:
      context.duplicateLead.id,

    mergedLeadName:
      context.duplicateLead.name,

    mergedById:
      context.mergedById,

    mergedAt:
      new Date().toISOString(),
  };
}

async function createLeadMergeActivity(
  context: RelationMergeContext
): Promise<void> {
  await context.tx.leadActivity.create({
    data: {
      leadId:
        context.primaryLead.id,

      type:
        MERGE_ACTIVITY_TYPE,

      message:
        MERGE_ACTIVITY_MESSAGE,

      createdById:
        context.mergedById,

      metadata:
        buildLeadActivityMetadata(
          context
        ),
    },
  });
}

async function createOrganizationMergeActivity(
  context: RelationMergeContext
): Promise<void> {
  await context.tx.activity.create({
    data: {
      organizationId:
        context.organizationId,

      entityType:
        ActivityEntityType.LEAD,

      entityId:
        context.primaryLead.id,

      type:
        ORGANIZATION_ACTIVITY_TYPE,

      message:
        MERGE_ACTIVITY_MESSAGE,

      createdById:
        context.mergedById,

      metadata:
        buildOrganizationActivityMetadata(
          context
        ),
    },
  });
}

export async function createMergeActivities(
  context: RelationMergeContext
): Promise<void> {
  await createLeadMergeActivity(
    context
  );

  await createOrganizationMergeActivity(
    context
  );
}