import { prisma } from "../../lib/prisma";
import { WebhookLeadSource } from "./webhookSourceMapper.service";
import { leadIngestionService } from "./leadIngestion.service";
import { LeadIngestionChannel } from "../../contracts/leadIngestion.contract";

export interface ProcessWebhookLeadInput {
  organizationId: string;
  createdById: string;
  source: WebhookLeadSource;
  payload: unknown;
}

/**
 * Maps legacy WebhookLeadSource to canonical LeadIngestionChannel.
 */
function mapSourceToChannel(source: WebhookLeadSource): LeadIngestionChannel {
  switch (source) {
    case "FACEBOOK":
    case "GOOGLE":
    case "WEBSITE":
      return "FORMS";
    case "CRM":
    default:
      return "FORMS";
  }
}

/**
 * Processes a webhook lead by delegating to the unified LeadIngestionService.
 * Maintains complete backward compatibility with existing route callers.
 */
export async function processWebhookLead(input: ProcessWebhookLeadInput) {
  const result = await leadIngestionService.ingestLead({
    organizationId: input.organizationId,
    createdById: input.createdById,
    channel: mapSourceToChannel(input.source),
    source: input.source,
    payload: input.payload,
  });

  return prisma.lead.findUnique({
    where: {
      id: result.leadId,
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
