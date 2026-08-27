import {
  Lead,
  } from "@prisma/client";

import { prisma, PrismaTransactionClient } from "../../lib/prisma";

import { AppError } from "../../shared/error";

import {
  MERGE_SUCCESS_MESSAGE,
} from "./constants";

import {
  buildLeadMergePayload,
} from "./mergeFields";

import {
  mergeRelations,
} from "./relationMerge.service";

import {
  createMergeActivities,
} from "./mergeActivity.service";

import {
  MergeContext,
  MergeLeadInput,
  MergeLeadResult,
} from "./types";

interface LoadedLeads {
  primaryLead: Lead;

  duplicateLead: Lead;
}

async function loadLeadOrThrow(
  tx: PrismaTransactionClient,
  organizationId: string,
  leadId: string
): Promise<Lead> {
  const lead = await tx.lead.findFirst({
    where: {
      id: leadId,
      organizationId,
    },
  });

  if (!lead) {
    throw AppError.notFound(
      "Lead not found.",
      "LEAD_NOT_FOUND"
    );
  }

  return lead;
}

async function loadMergeLeads(
  tx: PrismaTransactionClient,
  input: MergeLeadInput
): Promise<LoadedLeads> {
  const [
    primaryLead,
    duplicateLead,
  ] = await Promise.all([
    loadLeadOrThrow(
      tx,
      input.organizationId,
      input.primaryLeadId
    ),
    loadLeadOrThrow(
      tx,
      input.organizationId,
      input.duplicateLeadId
    ),
  ]);

  return {
    primaryLead,
    duplicateLead,
  };
}

function validateMerge(
  leads: LoadedLeads
): void {
  if (
    leads.primaryLead.id ===
    leads.duplicateLead.id
  ) {
    throw AppError.badRequest(
      "Primary lead and duplicate lead must be different."
    );
  }
}

function buildMergeContext(
  tx: PrismaTransactionClient,
  input: MergeLeadInput,
  leads: LoadedLeads
): MergeContext {
  return {
    tx,
    organizationId:
      input.organizationId,
    mergedById:
      input.mergedById,
    primaryLead:
      leads.primaryLead,
    duplicateLead:
      leads.duplicateLead,
  };
}

export async function mergeLead(
  input: MergeLeadInput
): Promise<MergeLeadResult> {
  return prisma.$transaction(
    async (tx) => {
      const leads =
        await loadMergeLeads(
          tx,
          input
        );

      validateMerge(leads);

      const context =
        buildMergeContext(
          tx,
          input,
          leads
        );

      const updateData =
        buildLeadMergePayload(
          context.primaryLead,
          context.duplicateLead
        );

      const mergedLead =
        await tx.lead.update({
          where: {
            id: context.primaryLead.id,
          },
          data: updateData,
        });

      context.primaryLead =
        mergedLead;
     
      await mergeRelations(
        context
      );

      await createMergeActivities(
        context
      );

      await tx.lead.delete({
        where: {
          id: context.duplicateLead.id,
        },
      });

      return {
        success: true,
        lead: mergedLead,
        mergedLeadId:
          mergedLead.id,
        message:
          MERGE_SUCCESS_MESSAGE,
      };
    },
    {
      timeout: 30000,
    }
  );
}