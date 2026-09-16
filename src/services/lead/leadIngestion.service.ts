import { createHash } from "crypto";
import {
  AutomationTrigger,
  Lead,
  LeadActivityType,
  LeadStatus,
  Prisma,
  WebhookEventStatus,
} from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { logger } from "../../shared/logger";
import {
  LeadIngestionChannel,
  LeadIngestionRequest,
  LeadIngestionResult,
  NormalizedLeadContract,
} from "../../contracts/leadIngestion.contract";
import { normalizedLeadContractSchema } from "../../validators/leadIngestion.validator";
import { channelAdapterRegistry } from "./adapters";
import { assignLeadByRule } from "../assignmentEngine.service";
import { runAutomation } from "../automation.service";
import { publishActivitySignal } from "../leadSignalEvent.service";
import { resolveCustomerIdentity } from "../customerResolutionService";

export interface IngestLeadOptions {
  organizationId: string;
  createdById?: string;
  channel?: LeadIngestionChannel;
  source?: string;
  sourceId?: string;
  eventId?: string;
  assignedToId?: string;
  payload: unknown;
  rawPayloadRef?: string;
}

export class LeadIngestionService {
  /**
   * Main entry point for ingesting leads from any supported channel.
   * Enforces normalization, validation, tenant scoping, durable idempotency,
   * customer identity resolution, transactional persistence, and assignment rules.
   */
  async ingestLead(options: IngestLeadOptions): Promise<LeadIngestionResult> {
    const { organizationId, payload, createdById } = options;

    if (!organizationId) {
      throw AppError.badRequest("Organization ID is required for lead ingestion.");
    }

    // 1. Resolve Adapter & Channel
    const channelName = options.channel || options.source || "FORMS";
    const adapter = channelAdapterRegistry.getAdapter(channelName);

    // 2. Normalize Payload into Canonical Contract
    const rawContract = await adapter.normalize(payload, {
      organizationId,
      source: options.source,
      sourceId: options.sourceId,
      eventId: options.eventId,
      assignedToId: options.assignedToId,
      receivedAt: new Date(),
    });

    // 3. Validate Normalized Contract against Zod schema
    const contract = normalizedLeadContractSchema.parse(rawContract) as unknown as NormalizedLeadContract;

    // 4. Compute Durable Event Idempotency Key
    const eventId = contract.eventId || options.eventId;
    const sourceId = contract.sourceId || options.sourceId;
    const eventIdempotencyKey = createHash("sha256")
      .update(
        [
          organizationId,
          contract.channel.toLowerCase(),
          eventId || sourceId || contract.identityKeys.dedupeKey,
        ].join(":")
      )
      .digest("hex");

    // 5. Pre-transaction Idempotency Check via WebhookEvent
    if (eventId) {
      try {
        const existingEvent = await prisma.webhookEvent.findUnique({
          where: {
            organizationId_source_eventId: {
              organizationId,
              source: contract.source,
              eventId,
            },
          },
        });

        if (existingEvent && (existingEvent.status === WebhookEventStatus.PROCESSED || (existingEvent.status as any) === "COMPLETED")) {
          logger.info(
            { organizationId, source: contract.source, eventId },
            "Duplicate lead ingestion event detected via WebhookEvent - returning idempotent result"
          );

          // Find associated lead if possible
          const matchedLead = await this.findLeadByIdentifiers(
            prisma,
            organizationId,
            contract
          );

          if (matchedLead) {
            return this.buildIngestionResponse(
              matchedLead,
              contract,
              false,
              "DUPLICATE_IDEMPOTENT",
              { matched: false }
            );
          }
        }
      } catch (err) {
        logger.warn({ err }, "Non-fatal error querying WebhookEvent idempotency guard");
      }
    }

    // 6. Identity Resolution Integration with Canonical Customer Model
    let customerIdentityMatch = {
      matched: false,
      customerId: null as string | null,
      contactId: null as string | null,
      matchReason: null as string | null,
    };

    try {
      const resolution = await resolveCustomerIdentity(organizationId, {
        email: contract.normalizedEmail,
        phone: contract.normalizedPhone,
        externalId: sourceId ?? undefined,
        externalSystem: contract.channel,
      });

      if (resolution.matched && resolution.customer) {
        customerIdentityMatch = {
          matched: true,
          customerId: resolution.customer.id,
          contactId: resolution.customer.contactId || null,
          matchReason: resolution.matchReasons.join(", "),
        };
      }
    } catch (err) {
      logger.warn({ err }, "Non-fatal error resolving canonical customer identity for lead");
    }

    // 7. Atomic Transaction: Find Duplicate / Create Lead / Timeline Activity / Signals
    try {
      const result = await prisma.$transaction(async (tx) => {
        // Safe tenant-scoped externalId mapping to avoid cross-tenant unique constraint collision
        const tenantScopedExternalId = sourceId
          ? `${organizationId}:${contract.channel}:${sourceId}`
          : undefined;

        // Check if an existing lead already exists in this tenant
        const existingLead = await this.findLeadByIdentifiers(
          tx,
          organizationId,
          contract,
          tenantScopedExternalId
        );

        if (existingLead) {
          // If lead exists in this tenant, safely enrich with note, tags, and activity
          if (contract.tags.length > 0) {
            await tx.leadTag.createMany({
              data: contract.tags.map((label) => ({
                leadId: existingLead.id,
                label,
              })),
              skipDuplicates: true,
            });
          }

          if (contract.note) {
            await tx.leadNote.create({
              data: {
                leadId: existingLead.id,
                createdById: createdById || existingLead.assignedToId || undefined as any,
                note: `[${contract.channel} Ingestion] ${contract.note}`,
              },
            }).catch(() => {
              // createdById may be absent in webhook scenarios
            });
          }

          // Create LeadActivity for update
          const updateActivity = await tx.leadActivity.create({
            data: {
              leadId: existingLead.id,
              type: LeadActivityType.UPDATED,
              message: `Lead updated from ${contract.channel} (${contract.source})`,
              createdById: createdById || null,
              metadata: {
                channel: contract.channel,
                source: contract.source,
                sourceId,
                eventId,
                sourceMetadata: contract.sourceMetadata,
                identityKeys: contract.identityKeys,
                consent: contract.consent,
                identityResolution: customerIdentityMatch,
              } as unknown as Prisma.InputJsonValue,
            },
          });

          // Publish Signal
          await publishActivitySignal(tx, {
            organizationId,
            leadId: existingLead.id,
            sourceId: updateActivity.id,
            occurredAt: updateActivity.createdAt,
            payload: {
              activityType: updateActivity.type,
              message: updateActivity.message,
              channel: contract.channel,
              source: contract.source,
              eventIdempotencyKey,
            },
          }).catch((sigErr) => {
            logger.warn({ err: sigErr }, "Non-fatal signal publish error during lead update");
          });

          // Record WebhookEvent for durable idempotency
          if (eventId) {
            await tx.webhookEvent.upsert({
              where: {
                organizationId_source_eventId: {
                  organizationId,
                  source: contract.source,
                  eventId,
                },
              },
              create: {
                organizationId,
                source: contract.source,
                eventId,
                eventType: "LEAD_INGESTION",
                status: WebhookEventStatus.PROCESSED,
                payload: (contract.sourceMetadata as Prisma.InputJsonValue) ?? {},
                processedAt: new Date(),
              },
              update: {
                status: WebhookEventStatus.PROCESSED,
                processedAt: new Date(),
              },
            }).catch(() => {});
          }

          return { lead: existingLead, isNew: false };
        }

        // Create new Lead entity strictly scoped to organizationId
        const createdLead = await tx.lead.create({
          data: {
            organizationId,
            externalId: tenantScopedExternalId,
            name: contract.name,
            phone: contract.normalizedPhone || contract.phone || null,
            email: contract.normalizedEmail || contract.email || null,
            company: contract.company || null,
            industry: contract.industry || null,
            companySize: contract.companySize || null,
            jobTitle: contract.jobTitle || null,
            city: contract.city || null,
            state: contract.state || null,
            country: contract.country || null,
            language: contract.language || null,
            pinCode: contract.pinCode || null,
            territory: contract.territory || null,
            product: contract.product || null,
            budget: contract.budget || null,
            source: contract.source,
            status: contract.status || LeadStatus.NEW,
            assignedToId: contract.assignedToId || null,
          },
        });

        // Add tags
        if (contract.tags.length > 0) {
          await tx.leadTag.createMany({
            data: contract.tags.map((label) => ({
              leadId: createdLead.id,
              label,
            })),
            skipDuplicates: true,
          });
        }

        // Add note
        if (contract.note) {
          await tx.leadNote.create({
            data: {
              leadId: createdLead.id,
              createdById: createdById || createdLead.assignedToId || undefined as any,
              note: contract.note,
            },
          }).catch(() => {});
        }

        // Status history
        await tx.leadStatusHistory.create({
          data: {
            leadId: createdLead.id,
            fromStatus: null,
            toStatus: LeadStatus.NEW,
          },
        });

        // Lead Activity
        const createdActivity = await tx.leadActivity.create({
          data: {
            leadId: createdLead.id,
            type: LeadActivityType.CREATED,
            message: `Lead ingested from ${contract.channel} (${contract.source})`,
            createdById: createdById || null,
            metadata: {
              channel: contract.channel,
              source: contract.source,
              sourceId,
              eventId,
              sourceMetadata: contract.sourceMetadata,
              identityKeys: contract.identityKeys,
              consent: contract.consent,
              identityResolution: customerIdentityMatch,
            } as unknown as Prisma.InputJsonValue,
          },
        });

        // Publish Activity Signal
        await publishActivitySignal(tx, {
          organizationId,
          leadId: createdLead.id,
          sourceId: createdActivity.id,
          occurredAt: createdActivity.createdAt,
          payload: {
            activityType: createdActivity.type,
            message: createdActivity.message,
            channel: contract.channel,
            source: contract.source,
            eventIdempotencyKey,
          },
        }).catch((sigErr) => {
          logger.warn({ err: sigErr }, "Non-fatal signal publish error during lead creation");
        });

        // Record WebhookEvent for durable idempotency
        if (eventId) {
          await tx.webhookEvent.upsert({
            where: {
              organizationId_source_eventId: {
                organizationId,
                source: contract.source,
                eventId,
              },
            },
            create: {
              organizationId,
              source: contract.source,
              eventId,
              eventType: "LEAD_INGESTION",
              status: WebhookEventStatus.PROCESSED,
              payload: (contract.sourceMetadata as Prisma.InputJsonValue) ?? {},
              processedAt: new Date(),
            },
            update: {
              status: WebhookEventStatus.PROCESSED,
              processedAt: new Date(),
            },
          }).catch(() => {});
        }

        return { lead: createdLead, isNew: true };
      });

      // 8. Post-Transaction Assignment Rules & Automations
      if (result.isNew) {
        try {
          await assignLeadByRule({
            leadId: result.lead.id,
            organizationId,
            createdById: createdById || "",
          });
        } catch (ruleErr) {
          logger.warn({ err: ruleErr, leadId: result.lead.id }, "Assignment rule evaluation failed for ingested lead");
        }

        try {
          await runAutomation(AutomationTrigger.LEAD_CREATED, {
            organizationId,
            leadId: result.lead.id,
          });
        } catch (autoErr) {
          logger.warn({ err: autoErr, leadId: result.lead.id }, "Lead created automation failed for ingested lead");
        }
      }

      // Fetch fresh representation
      const finalLead = await prisma.lead.findUnique({
        where: { id: result.lead.id },
      });

      return this.buildIngestionResponse(
        finalLead ?? result.lead,
        contract,
        result.isNew,
        result.isNew ? "PROCESSED" : "UPDATED",
        customerIdentityMatch
      );
    } catch (error) {
      // Graceful concurrency / race-condition handling for duplicate database keys
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        logger.info(
          { organizationId, sourceId, eventId },
          "Handled concurrent unique constraint collision (P2002) - resolving existing lead"
        );

        const existingLead = await this.findLeadByIdentifiers(
          prisma,
          organizationId,
          contract
        );

        if (existingLead) {
          return this.buildIngestionResponse(
            existingLead,
            contract,
            false,
            "DUPLICATE_IDEMPOTENT",
            customerIdentityMatch
          );
        }
      }

      throw error;
    }
  }

  /**
   * Scoped lead deduplication lookup within the given tenant.
   */
  private async findLeadByIdentifiers(
    client: Prisma.TransactionClient | typeof prisma,
    organizationId: string,
    contract: NormalizedLeadContract,
    tenantScopedExternalId?: string
  ): Promise<Lead | null> {
    if (tenantScopedExternalId) {
      const match = await client.lead.findFirst({
        where: {
          organizationId,
          externalId: tenantScopedExternalId,
        },
      });
      if (match) return match;
    }

    const email = contract.normalizedEmail || contract.email;
    if (email) {
      const match = await client.lead.findFirst({
        where: {
          organizationId,
          email,
        },
      });
      if (match) return match;
    }

    const phone = contract.normalizedPhone || contract.phone;
    if (phone) {
      const match = await client.lead.findFirst({
        where: {
          organizationId,
          phone,
        },
      });
      if (match) return match;
    }

    return null;
  }

  /**
   * Formats the final typed response contract.
   */
  private buildIngestionResponse(
    lead: Lead,
    contract: NormalizedLeadContract,
    isNew: boolean,
    idempotencyResult: "PROCESSED" | "DUPLICATE_IDEMPOTENT" | "UPDATED",
    customerIdentityMatch: {
      matched: boolean;
      customerId?: string | null;
      contactId?: string | null;
      matchReason?: string | null;
    }
  ): LeadIngestionResult {
    return {
      leadId: lead.id,
      organizationId: lead.organizationId,
      channel: contract.channel,
      source: contract.source,
      sourceId: contract.sourceId || null,
      isNewLead: isNew,
      idempotencyResult,
      identityResolution: customerIdentityMatch,
      lead: {
        id: lead.id,
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        company: lead.company,
        status: lead.status,
        source: lead.source,
        assignedToId: lead.assignedToId,
        createdAt: lead.createdAt,
        updatedAt: lead.updatedAt,
      },
      receivedAt: new Date().toISOString(),
    };
  }
}

export const leadIngestionService = new LeadIngestionService();
