import {
  LeadActivityType,
  LeadStatus,
  } from "@prisma/client";
import { AutomationTrigger } from "@prisma/client";
import { prisma, PrismaTransactionClient } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { assignLeadByRule } from "../assignmentEngine.service";
import { runAutomation } from "../automation.service";

import {
  normalizeWebhookLeadPayload,
  NormalizedWebhookLeadPayload,
  WebhookLeadSource,
} from "./webhookSourceMapper.service";

import {
  findDuplicateWebhookLead,
  createWebhookLeadTags,
  createWebhookLeadNote,
  createWebhookStatusHistory,
  createWebhookActivities,
} from "./webhookLeadActivity.service";

export interface ProcessWebhookLeadInput {
  organizationId: string;
  createdById: string;
  source: WebhookLeadSource;
  payload: unknown;
}

async function createLead(
  tx: PrismaTransactionClient,
  organizationId: string,
  payload: NormalizedWebhookLeadPayload
) {
  return tx.lead.create({
    data: {
      organizationId,
      name: payload.name,
      phone: payload.phone,
      email: payload.email,
      company: payload.company,
      city: payload.city,
      state: payload.state,
      country: payload.country,
      language: payload.language,
      pinCode: payload.pinCode,
      territory: payload.territory,
      product: payload.product,
      budget: payload.budget,
      source: payload.source,
      status: LeadStatus.NEW,
    },
  });
}

export async function processWebhookLead(
  input: ProcessWebhookLeadInput
) {
  const normalized = normalizeWebhookLeadPayload(
    input.source,
    input.payload
  );

  const createdLead = await prisma.$transaction(async (tx) => {
    const duplicate = await findDuplicateWebhookLead(
      tx,
      input.organizationId,
      normalized
    );

    if (duplicate) {
      throw AppError.badRequest(
        "Lead already exists."
      );
    }

    const lead = await createLead(
      tx,
      input.organizationId,
      normalized
    );

    await createWebhookLeadTags(
      tx,
      lead.id,
      normalized.tags
    );

    await createWebhookLeadNote(
      tx,
      lead.id,
      input.createdById,
      normalized.note
    );

    await createWebhookStatusHistory(
      tx,
      lead.id
    );

    await createWebhookActivities(
      tx,
      input.organizationId,
      lead.id,
      input.createdById,
      normalized.note
    );

    return lead;
  });

  await assignLeadByRule({
    leadId: createdLead.id,
    organizationId: input.organizationId,
    createdById: input.createdById,
  });

  await runAutomation(
    AutomationTrigger.LEAD_CREATED,
    {
      organizationId: input.organizationId,
      leadId: createdLead.id,
    }
  );

  return prisma.lead.findUnique({
    where: {
      id: createdLead.id,
    },
    include: {
      tags: true,
      assignedTo: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });
}
