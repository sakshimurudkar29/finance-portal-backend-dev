import {
  Lead,
  LeadStatus,
  Prisma,
} from "@prisma/client";

import { PrismaTransactionClient } from "../../lib/prisma";

import {
  ImportContext,
  LeadImportData,
  ValidatedLeadRow,
} from "./types";
import { normalizeEmail, normalizePhone } from "../../utils/identityNormalization";

/**
 * -------------------------------------------------------
 * Shared Transaction Type
 * -------------------------------------------------------
 */
export type DB =
  PrismaTransactionClient;

/**
 * -------------------------------------------------------
 * Internal Persisted Lead
 * -------------------------------------------------------
 */
interface PersistedLead {
  lead: Lead;

  tags: string[];

  note: string | null;
}

/**
 * -------------------------------------------------------
 * Build Lead Create Input
 * -------------------------------------------------------
 */
function buildLeadCreateInput(
  context: ImportContext,
  lead: LeadImportData
): Prisma.LeadCreateInput {
  const normalizedEmail =
    lead.normalizedEmail !== undefined
      ? lead.normalizedEmail
      : lead.email
      ? normalizeEmail(lead.email)
      : null;

  const normalizedPhone =
    lead.normalizedPhone !== undefined
      ? lead.normalizedPhone
      : lead.phone
      ? normalizePhone(lead.phone)
      : null;

  return {
    organization: {
      connect: {
        id: context.organizationId,
      },
    },

    name: lead.name,
    email: lead.email,
    normalizedEmail,
    phone: lead.phone,
    normalizedPhone,
    company: lead.company,
    industry: lead.industry,
    companySize: lead.companySize,
    jobTitle: lead.jobTitle,
    city: lead.city,
    state: lead.state,
    country: lead.country,
    language: lead.language,
    pinCode: lead.pinCode,
    territory: lead.territory,
    product: lead.product,
    budget: lead.budget,
    source: lead.source,
    externalId: lead.externalId,
    status: lead.status ?? LeadStatus.NEW,

    assignedTo: lead.assignedToId
      ? {
          connect: {
            id: lead.assignedToId,
          },
        }
      : undefined,

    ...(lead.customFields ? { customFields: lead.customFields as Prisma.InputJsonValue } : {}),
  } as Prisma.LeadCreateInput;
}

/**
 * -------------------------------------------------------
 * Create Lead
 * -------------------------------------------------------
 */
async function createLead(
  tx: DB,
  context: ImportContext,
  row: ValidatedLeadRow
): Promise<PersistedLead> {
  const lead =
    await tx.lead.create({
      data: buildLeadCreateInput(
        context,
        row.lead
      ),
    });

  return {
    lead,

    tags: row.tags,

    note: row.note,
  };
}

/**
 * -------------------------------------------------------
 * Create Lead Tags
 * -------------------------------------------------------
 */
async function createLeadTags(
  tx: DB,
  leadId: string,
  tags: string[]
): Promise<void> {
  if (tags.length === 0) {
    return;
  }

  await tx.leadTag.createMany({
    data: tags.map((label) => ({
      leadId,
      label,
    })),

    skipDuplicates: true,
  });
}

/**
 * -------------------------------------------------------
 * Create Lead Note
 * -------------------------------------------------------
 */
async function createLeadNote(
  tx: DB,
  leadId: string,
  context: ImportContext,
  note: string | null
): Promise<void> {
  if (!note) {
    return;
  }

  await tx.leadNote.create({
    data: {
      leadId,

      createdById:
        context.createdById,

      note,
    },
  });
}

/**
 * -------------------------------------------------------
 * Create Initial Status History
 * -------------------------------------------------------
 */
async function createStatusHistory(
  tx: DB,
  leadId: string,
  status: LeadStatus
): Promise<void> {
  await tx.leadStatusHistory.create({
    data: {
      leadId,

      fromStatus: null,

      toStatus: status,
    },
  });
}

// part 2

/**
 * -------------------------------------------------------
 * Persist One Lead Import
 *
 * Creates:
 *  • Lead
 *  • Lead Tags
 *  • Lead Note
 *  • Initial Status History
 *
 * Everything executes inside the caller's
 * Prisma transaction.
 * -------------------------------------------------------
 */
export async function persistLeadImport(
  tx: DB,
  context: ImportContext,
  row: ValidatedLeadRow
): Promise<Lead> {
  const persisted = await createLead(
    tx,
    context,
    row
  );

  await createLeadTags(
    tx,
    persisted.lead.id,
    persisted.tags
  );

  await createLeadNote(
    tx,
    persisted.lead.id,
    context,
    persisted.note
  );

  await createStatusHistory(
    tx,
    persisted.lead.id,
    persisted.lead.status
  );

  return persisted.lead;
}

/**
 * -------------------------------------------------------
 * Persist Lead Batch
 *
 * Rows are intentionally processed sequentially.
 *
 * Reasons:
 *  • predictable transaction behaviour
 *  • easier debugging
 *  • stable database load
 *  • activity logging requires created Lead
 *    objects immediately after persistence
 *
 * The orchestrator already imports in
 * 500-row batches, so controlled concurrency
 * is unnecessary unless future profiling
 * demonstrates a bottleneck.
 * -------------------------------------------------------
 */
export async function persistLeadBatch(
  tx: DB,
  context: ImportContext,
  rows: ValidatedLeadRow[]
): Promise<Lead[]> {
  const leads: Lead[] = [];

  for (const row of rows) {
    const lead =
      await persistLeadImport(
        tx,
        context,
        row
      );

    leads.push(lead);
  }

  return leads;
}