import { Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { logger } from "../../shared/logger";
import {
  ActivityChannel,
  ActivityIngestionRequest,
  ActivityIngestionResult,
  NormalizedActivityContract,
} from "../../contracts/capturedActivity.contract";
import { activityAdapterRegistry } from "./adapters/registry";
import { activityDeduplicationService } from "./activityDeduplication.service";
import { activityIdentityResolutionService } from "./activityIdentityResolution.service";
import { publishActivitySignal } from "../leadSignalEvent.service";

export interface IngestActivityOptions extends ActivityIngestionRequest {
  organizationId: string;
  createdById?: string;
}

export interface ListActivitiesFilters {
  channel?: ActivityChannel;
  customerId?: string;
  dealId?: string;
  contactId?: string;
  companyId?: string;
  leadId?: string;
  identityStatus?: string;
  fromDate?: string | Date;
  toDate?: string | Date;
  page?: number;
  limit?: number;
}

export class ActivityCaptureService {
  /**
   * Main entry point for automatic activity capture from Email, Calendar, Calls, Meetings, and WhatsApp.
   * Enforces:
   * 1. Channel normalization via adapter.
   * 2. Idempotency & race handling (Prisma P2002 safe recovery).
   * 3. Deterministic duplicate prevention.
   * 4. Deterministic-first identity resolution.
   * 5. Durable manual review record creation for ambiguous identity matches.
   * 6. Transactional persistence and outbox signaling.
   */
  async captureActivity(
    options: IngestActivityOptions,
    tx: any = defaultPrisma
  ): Promise<ActivityIngestionResult> {
    const { organizationId, payload } = options;

    if (!organizationId) {
      throw AppError.badRequest("Organization ID is required for activity capture.");
    }

    if (!payload || typeof payload !== "object") {
      throw AppError.badRequest("Payload is required and must be an object.");
    }

    // 1. Resolve Adapter by Channel or Source
    const channelName = options.channel || options.source || "EMAIL";
    const adapter = activityAdapterRegistry.getAdapter(channelName, payload);

    // 2. Validate and Normalize Inbound Event
    const validatedInput = adapter.validate(payload);
    const contract: NormalizedActivityContract = await adapter.normalize(validatedInput, {
      organizationId,
      source: options.source,
      externalId: options.externalId,
      customerId: options.customerId,
      contactId: options.contactId,
      companyId: options.companyId,
      dealId: options.dealId,
      leadId: options.leadId,
      occurredAt: options.occurredAt ? new Date(options.occurredAt) : undefined,
      receivedAt: new Date(),
    });

    // 3. Evaluate Idempotency & Deduplication
    const dedupeResult = await activityDeduplicationService.evaluateDeduplication(contract, tx);

    if (dedupeResult.isDuplicate && dedupeResult.existingActivityId) {
      logger.info(
        { organizationId, dedupeResult },
        "Duplicate activity prevented by deduplication layer."
      );

      const existingActivity = await tx.capturedActivity.findUnique({
        where: { id: dedupeResult.existingActivityId },
        include: {
          customer: { select: { id: true, name: true, email: true } },
          deal: { select: { id: true, name: true, stage: true } },
          contact: { select: { id: true, name: true, email: true } },
        },
      });

      return {
        activity: existingActivity,
        isDuplicate: true,
        duplicateStatus: dedupeResult.duplicateStatus,
        deduplicationReason: dedupeResult.reason,
        identityStatus: existingActivity?.identityStatus as any || "RESOLVED",
        identityConfidence: existingActivity?.identityConfidence ?? undefined,
        manualReviewRequired: false,
      };
    }

    // 4. Resolve Identity (Deterministic First -> Confidence Second)
    const identityResult = await activityIdentityResolutionService.resolveActivityIdentity(contract, tx);

    // 5. Transactional Persistence with Race-Condition Safety (Prisma P2002)
    const executePersistence = async (client: any) => {
      let createdActivity: any;
      let manualReviewRecord: any = null;

      try {
        createdActivity = await client.capturedActivity.create({
          data: {
            organizationId,
            channel: contract.channel,
            activityType: contract.activityType,
            source: contract.source,
            externalId: contract.externalId || null,
            idempotencyKey: dedupeResult.idempotencyKey,
            fingerprint: dedupeResult.fingerprint,
            duplicateStatus: dedupeResult.duplicateStatus,
            identityStatus: identityResult.identityStatus,
            identityConfidence: identityResult.confidence,
            identityMatchReasons: identityResult.matchReasons,
            customerId: identityResult.customerId,
            contactId: identityResult.contactId,
            companyId: identityResult.companyId,
            dealId: identityResult.dealId,
            leadId: identityResult.leadId,
            subject: contract.subject || null,
            content: contract.content || null,
            participants: contract.participants as unknown as Prisma.InputJsonValue,
            actor: (contract.actor || null) as unknown as Prisma.InputJsonValue,
            sourceMetadata: contract.sourceMetadata as unknown as Prisma.InputJsonValue,
            rawPayload: (contract.rawPayload || null) as unknown as Prisma.InputJsonValue,
            processingStatus: "COMPLETED",
            occurredAt: contract.occurredAt,
            receivedAt: contract.receivedAt,
          },
          include: {
            customer: { select: { id: true, name: true, email: true } },
            deal: { select: { id: true, name: true, stage: true } },
            contact: { select: { id: true, name: true, email: true } },
          },
        });
      } catch (err: any) {
        // Safe concurrent duplicate handling: if P2002 unique constraint on idempotencyKey occurs
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          logger.warn(
            { organizationId, idempotencyKey: dedupeResult.idempotencyKey },
            "Concurrent duplicate activity caught via unique constraint P2002."
          );

          const existing = await client.capturedActivity.findUnique({
            where: {
              organizationId_idempotencyKey: {
                organizationId,
                idempotencyKey: dedupeResult.idempotencyKey,
              },
            },
            include: {
              customer: { select: { id: true, name: true, email: true } },
              deal: { select: { id: true, name: true, stage: true } },
              contact: { select: { id: true, name: true, email: true } },
            },
          });

          return {
            activity: existing,
            isDuplicate: true,
            duplicateStatus: "EXACT_DUPLICATE" as const,
            deduplicationReason: "Concurrent identical activity delivery caught by database unique constraint.",
            identityStatus: existing?.identityStatus as any || "RESOLVED",
            identityConfidence: existing?.identityConfidence ?? undefined,
            manualReviewRequired: false,
          };
        }
        throw err;
      }

      // If ambiguous, create durable manual review record
      if (identityResult.manualReviewRequired) {
        manualReviewRecord = await client.activityManualReview.create({
          data: {
            organizationId,
            activityId: createdActivity.id,
            candidateCustomerIds: identityResult.candidateCustomerIds,
            candidateDealIds: identityResult.candidateDealIds,
            candidateContactIds: identityResult.candidateContactIds,
            candidateIdentities: (identityResult.candidateIdentities || []) as unknown as Prisma.InputJsonValue,
            confidence: identityResult.confidence,
            evidence: { matchReasons: identityResult.matchReasons } as unknown as Prisma.InputJsonValue,
            conflictingFields: identityResult.conflictingFields || [],
            reason: identityResult.reviewReason || "Ambiguous identity match across multiple candidates.",
            reviewStatus: "PENDING",
          },
        });
      }

      // Transactional Outbox Signal Publishing if linked to Lead
      if (identityResult.leadId && client.leadSignal) {
        try {
          await publishActivitySignal(client, {
            organizationId,
            leadId: identityResult.leadId,
            sourceId: createdActivity.id,
            occurredAt: createdActivity.occurredAt,
            payload: {
              activityId: createdActivity.id,
              channel: createdActivity.channel,
              activityType: createdActivity.activityType,
              subject: createdActivity.subject,
            },
          });
        } catch (signalErr) {
          logger.warn({ err: signalErr }, "Failed publishing activity signal to outbox, continuing activity persistence.");
        }
      }

      // Check Sequence Termination on Incoming Reply / Activity (Task 2)
      try {
        const { SequenceEngineService } = await import("../sales/sequenceEngine.service");
        await SequenceEngineService.handleActivitySignal({
          organizationId,
          channel: createdActivity.channel,
          activityType: createdActivity.activityType,
          customerId: identityResult.customerId || createdActivity.customerId,
          contactId: identityResult.contactId || createdActivity.contactId,
          leadId: identityResult.leadId || createdActivity.leadId,
        });
      } catch (seqErr) {
        logger.warn({ err: seqErr }, "Failed checking sequence reply signal, continuing activity capture.");
      }

      return {
        activity: createdActivity,
        isDuplicate: false,
        duplicateStatus: "UNIQUE" as const,
        identityStatus: identityResult.identityStatus,
        identityConfidence: identityResult.confidence,
        manualReviewRequired: identityResult.manualReviewRequired,
        manualReviewId: manualReviewRecord?.id,
      };
    };

    if (tx.$transaction) {
      return await tx.$transaction(executePersistence);
    }
    return await executePersistence(tx);
  }

  async getActivityById(organizationId: string, id: string, tx: any = defaultPrisma) {
    const activity = await tx.capturedActivity.findFirst({
      where: { id, organizationId },
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true } },
        deal: { select: { id: true, name: true, stage: true, amount: true, currency: true } },
        contact: { select: { id: true, name: true, email: true, phone: true } },
        company: { select: { id: true, name: true, website: true } },
        manualReviews: true,
        meetingIntelligences: true,
      },
    });

    if (!activity) {
      throw AppError.notFound(`Captured activity '${id}' not found.`);
    }

    return activity;
  }

  async listActivities(organizationId: string, filters: ListActivitiesFilters, tx: any = defaultPrisma) {
    const {
      channel,
      customerId,
      dealId,
      contactId,
      companyId,
      leadId,
      identityStatus,
      fromDate,
      toDate,
      page = 1,
      limit = 20,
    } = filters;

    const skip = (page - 1) * limit;

    const where: Prisma.CapturedActivityWhereInput = {
      organizationId,
      ...(channel ? { channel } : {}),
      ...(customerId ? { customerId } : {}),
      ...(dealId ? { dealId } : {}),
      ...(contactId ? { contactId } : {}),
      ...(companyId ? { companyId } : {}),
      ...(leadId ? { leadId } : {}),
      ...(identityStatus ? { identityStatus } : {}),
      ...((fromDate || toDate)
        ? {
            occurredAt: {
              ...(fromDate ? { gte: new Date(fromDate) } : {}),
              ...(toDate ? { lte: new Date(toDate) } : {}),
            },
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      tx.capturedActivity.count({ where }),
      tx.capturedActivity.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, email: true } },
          deal: { select: { id: true, name: true, stage: true } },
          contact: { select: { id: true, name: true, email: true } },
        },
        orderBy: { occurredAt: "desc" },
        skip,
        take: limit,
      }),
    ]);

    return {
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}

export const activityCaptureService = new ActivityCaptureService();
