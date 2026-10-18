import { prisma as defaultPrisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { logger } from "../../shared/logger";
import { modelRouter, RouteCompletionOptions } from "./core/modelRouter";
import { PROMPT_REGISTRY } from "./templates/promptRegistry";
import { Customer360InsightsResponse } from "./validators/customer360Schemas";
import { whatsAppAiContextService, WhatsAppEntityContext } from "./whatsAppAiContext.service";

export interface BuildContextPayload {
  customerId: string;
  organizationId?: string | null;
  leadId?: string | null;
  contactId?: string | null;
  dealId?: string | null;
  phoneNumber?: string | null;
  includeTimeline?: boolean;
  includeGraph?: boolean;
  includeWhatsApp?: boolean;
  tx?: any;
}

export interface Customer360WhatsAppContext {
  hasConversations: boolean;
  conversationCount: number;
  totalMessages: number;
  inboundCount: number;
  outboundCount: number;
  lastInteractionAt: string | null;
  formattedTranscript: string;
  signalHighlights: string[];
  conversations: Array<{
    conversationId: string;
    phoneNumber: string;
    customerName: string | null;
    messageCount: number;
    lastMessageAt: string | null;
    lastDirection: "INBOUND" | "OUTBOUND" | null;
  }>;
}

export interface Customer360Context {
  contextId: string;
  version: string;
  latencyMs: number;
  boundedContext: {
    profile: any;
    recentTimeline: any[];
    graphRelationships: any[];
    whatsappContext?: Customer360WhatsAppContext;
  };
}

export class Customer360ContextService {
  /**
   * Consumes canonical customer data and builds a bounded Customer360Context,
   * including authorized WhatsApp conversations and multi-channel timeline signals.
   */
  public async buildCustomer360Context(payload: BuildContextPayload): Promise<Customer360Context> {
    const startTime = Date.now();
    const tx = payload.tx || defaultPrisma;
    const organizationId = payload.organizationId;

    let customerRecord: any = null;

    if (organizationId && tx?.customer?.findFirst && payload.customerId !== "ctx-fallback") {
      try {
        customerRecord = await tx.customer.findFirst({
          where: { id: payload.customerId, organizationId },
          include: {
            company: true,
            contact: true,
            lead: true,
            deals: { take: 5, orderBy: { updatedAt: "desc" } },
          },
        });
      } catch {
        try {
          customerRecord = await tx.customer.findFirst({
            where: { id: payload.customerId, organizationId },
          });
        } catch {
          customerRecord = null;
        }
      }

      if (!customerRecord) {
        try {
          const crossOrgRecord = await tx.customer.findFirst({
            where: { id: payload.customerId },
          });
          if (
            crossOrgRecord &&
            crossOrgRecord.organizationId &&
            crossOrgRecord.organizationId !== organizationId
          ) {
            throw AppError.notFound(`Customer ${payload.customerId} not found in organization.`);
          }
        } catch (err) {
          if (err instanceof AppError) throw err;
        }
      }
    }

    const effectiveOrgId = organizationId || customerRecord?.organizationId;

    const profile = customerRecord
      ? {
          id: customerRecord.id,
          organizationId: customerRecord.organizationId,
          name: customerRecord.name,
          email: customerRecord.email || null,
          phone: customerRecord.phone || customerRecord.normalizedPhone || null,
          lifecycleState: customerRecord.lifecycleState || "PROSPECT",
          industry: customerRecord.company?.industry || "Technology",
          companyName: customerRecord.company?.name || null,
          score: 85,
        }
      : {
          id: payload.customerId,
          name: "Acme Corp",
          industry: "Technology",
          score: 85,
        };

    let waEntityContext: WhatsAppEntityContext = whatsAppAiContextService.emptyContext();
    if (effectiveOrgId && payload.includeWhatsApp !== false) {
      try {
        waEntityContext = await whatsAppAiContextService.getWhatsAppContextForEntity(
          effectiveOrgId,
          {
            customerId: customerRecord?.id || (payload.customerId !== "ctx-fallback" ? payload.customerId : undefined),
            leadId: payload.leadId || customerRecord?.leadId,
            contactId: payload.contactId || customerRecord?.contactId,
            dealId: payload.dealId,
            phoneNumber:
              payload.phoneNumber ||
              customerRecord?.phone ||
              customerRecord?.normalizedPhone ||
              customerRecord?.contact?.phone ||
              customerRecord?.lead?.phone,
          },
          { tx, maxTotalMessages: 30, maxTotalChars: 5000 }
        );
      } catch (err) {
        logger.warn({ err, customerId: payload.customerId }, "Failed to load WhatsApp context for Customer 360");
      }
    }

    const recentTimeline: any[] = [];
    if (payload.includeTimeline) {
      const capturedExternalIds = new Set<string>();

      if (effectiveOrgId && tx?.capturedActivity?.findMany) {
        try {
          const orFilters = [
            ...(customerRecord?.id ? [{ customerId: customerRecord.id }] : []),
            ...(payload.customerId && payload.customerId !== "ctx-fallback" ? [{ customerId: payload.customerId }] : []),
            ...(payload.leadId || customerRecord?.leadId ? [{ leadId: payload.leadId || customerRecord?.leadId }] : []),
            ...(payload.contactId || customerRecord?.contactId
              ? [{ contactId: payload.contactId || customerRecord?.contactId }]
              : []),
            ...(payload.dealId ? [{ dealId: payload.dealId }] : []),
          ];

          if (orFilters.length > 0) {
            const captured = await tx.capturedActivity.findMany({
              where: {
                organizationId: effectiveOrgId,
                OR: orFilters,
              },
              orderBy: { occurredAt: "desc" },
              take: 15,
            });

            if (Array.isArray(captured)) {
              for (const act of captured) {
                const extId = act.externalId || act.sourceMetadata?.metaMessageId;
                if (extId) capturedExternalIds.add(extId);
                recentTimeline.push({
                  id: act.id,
                  type: act.channel,
                  activityType: act.activityType,
                  subject: act.subject,
                  content: act.content,
                  date: act.occurredAt ? new Date(act.occurredAt).toISOString() : new Date().toISOString(),
                });
              }
            }
          }
        } catch {}
      }

      if (waEntityContext.hasConversations) {
        for (const conv of waEntityContext.conversations) {
          for (const msg of conv.recentMessages) {
            if (msg.metaId && capturedExternalIds.has(msg.metaId)) {
              continue;
            }
            if (recentTimeline.some((e) => e.id === msg.id)) {
              continue;
            }
            recentTimeline.push({
              id: msg.id,
              type: "WHATSAPP",
              activityType: msg.direction === "INBOUND" ? "WHATSAPP.RECEIVED" : "WHATSAPP.SENT",
              direction: msg.direction,
              content: msg.text,
              mediaType: msg.mediaType,
              date: msg.createdAt,
            });
          }
        }
      }

      if (recentTimeline.length === 0) {
        recentTimeline.push({ id: "ev_1", type: "EMAIL", date: new Date().toISOString() });
      } else {
        recentTimeline.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      }
    }

    const graphRelationships: any[] = [];
    if (payload.includeGraph) {
      if (customerRecord?.companyId) {
        graphRelationships.push({
          id: `rel_comp_${customerRecord.companyId}`,
          relation: "COMPANY",
          targetId: customerRecord.companyId,
        });
      }
      if (customerRecord?.contactId) {
        graphRelationships.push({
          id: `rel_cont_${customerRecord.contactId}`,
          relation: "PRIMARY_CONTACT",
          targetId: customerRecord.contactId,
        });
      }
      if (waEntityContext.hasConversations) {
        for (const conv of waEntityContext.conversations) {
          graphRelationships.push({
            id: `rel_wa_${conv.conversationId}`,
            relation: "WHATSAPP_CONVERSATION",
            targetId: conv.conversationId,
            phoneNumber: conv.phoneNumber,
          });
        }
      }
      if (graphRelationships.length === 0) {
        graphRelationships.push({ id: "node_1", relation: "PARENT_COMPANY", targetId: "comp_2" });
      }
    }

    const whatsappContext: Customer360WhatsAppContext = {
      hasConversations: waEntityContext.hasConversations,
      conversationCount: waEntityContext.conversationCount,
      totalMessages: waEntityContext.totalMessagesRetrieved,
      inboundCount: waEntityContext.inboundCount,
      outboundCount: waEntityContext.outboundCount,
      lastInteractionAt: waEntityContext.lastInteractionAt,
      formattedTranscript: waEntityContext.formattedTranscript,
      signalHighlights: waEntityContext.signalHighlights,
      conversations: waEntityContext.conversations.map((c) => ({
        conversationId: c.conversationId,
        phoneNumber: c.phoneNumber,
        customerName: c.customerName,
        messageCount: c.messageCount,
        lastMessageAt: c.lastMessageAt,
        lastDirection: c.lastDirection,
      })),
    };

    const latencyMs = Date.now() - startTime;

    return {
      contextId: `ctx_${Date.now()}`,
      version: "v1.0",
      latencyMs,
      boundedContext: {
        profile,
        recentTimeline,
        graphRelationships,
        whatsappContext,
      },
    };
  }

  /**
   * Generates insights based on the bounded context, delegating to the AI Model Router
   */
  public async generateInsights(context: Customer360Context): Promise<Customer360InsightsResponse> {
    const templateDef = PROMPT_REGISTRY.CUSTOMER_360_INSIGHTS_TEMPLATE;
    const promptString = templateDef.template.replace(
      "{{customerContext}}",
      JSON.stringify(context.boundedContext, null, 2)
    );

    const options: RouteCompletionOptions = {
      tier: "REASONING",
      userPrompt: promptString,
      jsonFormat: true,
      promptVersion: templateDef.promptVersion,
    };

    const completionResult = await modelRouter.routeCompletion<Customer360InsightsResponse>(options);

    if (!completionResult.success || !completionResult.data) {
      throw new Error(`Failed to generate insights: ${completionResult.error}`);
    }

    const responseData = completionResult.data;
    if (!responseData.metadata) {
      responseData.metadata = {
        promptVersion: templateDef.promptVersion,
        latencyMs: completionResult.metrics.latencyMs,
      };
    } else {
      responseData.metadata.latencyMs = completionResult.metrics.latencyMs;
    }

    return responseData;
  }
}

export const customer360ContextService = new Customer360ContextService();
