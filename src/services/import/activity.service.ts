import {
  ActivityEntityType,
  Lead,
  LeadActivityType,
  Prisma,
} from "@prisma/client";

import { PrismaTransactionClient } from "../../lib/prisma";
import { ImportContext } from "./types";
import { publishActivitySignal } from "../leadSignalEvent.service";

type DB = PrismaTransactionClient;

/**
 * -------------------------------------------------------
 * Build LeadActivity createMany payload
 * -------------------------------------------------------
 */
function buildLeadActivities(
  context: ImportContext,
  leads: Lead[],
  importedAt: string
): Prisma.LeadActivityCreateManyInput[] {
  return leads.map((lead) => ({
    leadId: lead.id,

    type: LeadActivityType.CREATED,

    message: "Lead imported from CSV.",

    createdById: context.createdById,

    metadata: {
      importJobId: context.jobId,

      source: "CSV_IMPORT",

      importedAt,
    },
  }));
}

/**
 * -------------------------------------------------------
 * Build Organization Activity createMany payload
 * -------------------------------------------------------
 */
function buildOrganizationActivities(
  context: ImportContext,
  leads: Lead[],
  importedAt: string
): Prisma.ActivityCreateManyInput[] {
  return leads.map((lead) => ({
    organizationId:
      context.organizationId,

    entityType:
      ActivityEntityType.LEAD,

    entityId: lead.id,

    type: "IMPORT",

    message: `Lead "${lead.name}" imported successfully.`,

    createdById:
      context.createdById,

    metadata: {
      importJobId:
        context.jobId,

      source: "CSV_IMPORT",

      importedAt,

      leadId: lead.id,

      leadName: lead.name,

      email: lead.email,

      phone: lead.phone,
    },
  }));
}

/**
 * -------------------------------------------------------
 * Bulk Insert LeadActivity
 * -------------------------------------------------------
 */
async function createLeadActivitiesBatch(
  tx: DB,
  context: ImportContext,
  leads: Lead[],
  importedAt: string
): Promise<void> {
  if (leads.length === 0) {
    return;
  }

  await tx.leadActivity.createMany({
    data: buildLeadActivities(
      context,
      leads,
      importedAt
    ),
  });
  const occurredAt = new Date(importedAt);
  await Promise.all(leads.map((lead) => publishActivitySignal(tx, {
    organizationId: context.organizationId,
    leadId: lead.id,
    sourceId: `${context.jobId}:${lead.id}:created`,
    occurredAt,
    payload: { activityType: LeadActivityType.CREATED, source: "CSV_IMPORT", importJobId: context.jobId },
  })));
}
// part 2
/**
 * -------------------------------------------------------
 * Bulk Insert Organization Activities
 * -------------------------------------------------------
 */
async function createOrganizationActivitiesBatch(
  tx: DB,
  context: ImportContext,
  leads: Lead[],
  importedAt: string
): Promise<void> {
  if (leads.length === 0) {
    return;
  }

  await tx.activity.createMany({
    data: buildOrganizationActivities(
      context,
      leads,
      importedAt
    ),
  });
}

/**
 * -------------------------------------------------------
 * Log Lead Import Batch
 *
 * Creates:
 *  • LeadActivity records
 *  • Organization Activity records
 *
 * Uses createMany() for maximum throughput.
 *
 * This function is intended to be called
 * after persistLeadBatch() inside the same
 * Prisma transaction.
 * -------------------------------------------------------
 */
export async function logLeadImportBatch(
  tx: DB,
  context: ImportContext,
  leads: Lead[]
): Promise<void> {
  if (leads.length === 0) {
    return;
  }

  const importedAt =
    new Date().toISOString();

  await createLeadActivitiesBatch(
    tx,
    context,
    leads,
    importedAt
  );

  await createOrganizationActivitiesBatch(
    tx,
    context,
    leads,
    importedAt
  );
}
