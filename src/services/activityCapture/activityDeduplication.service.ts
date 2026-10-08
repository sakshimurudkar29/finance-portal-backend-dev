import { createHash } from "crypto";
import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../lib/prisma";
import {
  DeduplicationResult,
  DuplicateStatus,
  NormalizedActivityContract,
} from "../../contracts/capturedActivity.contract";
import { normalizeEmail, normalizePhone } from "../../utils/identityNormalization";

export function computeActivityFingerprint(contract: NormalizedActivityContract): string {
  const orgId = contract.organizationId;
  const channel = contract.channel.toUpperCase();

  const sortedParticipants = contract.participants
    .map((p) => {
      const email = normalizeEmail(p.email) || "";
      const phone = normalizePhone(p.phone) || "";
      return `${p.role || ""}:${email}:${phone}`;
    })
    .sort()
    .join("|");

  const cleanSubject = (contract.subject || "").trim().toLowerCase().replace(/\s+/g, " ");
  const contentSnippet = (contract.content || "").trim().slice(0, 100).toLowerCase().replace(/\s+/g, " ");

  const rawIdentity = [
    orgId,
    channel,
    contract.activityType,
    sortedParticipants,
    cleanSubject,
    contentSnippet,
  ].join("::");

  return createHash("sha256").update(rawIdentity).digest("hex");
}

export function computeActivityIdempotencyKey(
  contract: NormalizedActivityContract,
  fingerprint: string
): string {
  if (contract.externalId) {
    return createHash("sha256")
      .update([contract.organizationId, contract.channel, contract.source, contract.externalId].join("::"))
      .digest("hex");
  }
  return createHash("sha256")
    .update([contract.organizationId, contract.channel, fingerprint, contract.occurredAt.getTime()].join("::"))
    .digest("hex");
}

export class ActivityDeduplicationService {
  async evaluateDeduplication(
    contract: NormalizedActivityContract,
    tx: any = defaultPrisma
  ): Promise<DeduplicationResult> {
    const fingerprint = computeActivityFingerprint(contract);
    const idempotencyKey = computeActivityIdempotencyKey(contract, fingerprint);

    // 1. Check Exact Duplicate via idempotencyKey
    const exactMatch = await tx.capturedActivity.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId: contract.organizationId,
          idempotencyKey,
        },
      },
    });

    if (exactMatch) {
      return {
        isDuplicate: true,
        duplicateStatus: "EXACT_DUPLICATE",
        fingerprint,
        idempotencyKey,
        confidence: 1.0,
        reason: `Exact duplicate detected matching external event identifier or composite idempotency key (${exactMatch.id}).`,
        existingActivityId: exactMatch.id,
      };
    }

    // 2. Check Likely Duplicate via stable fingerprint within 30-minute window
    const windowStart = new Date(contract.occurredAt.getTime() - 30 * 60 * 1000);
    const windowEnd = new Date(contract.occurredAt.getTime() + 30 * 60 * 1000);

    const fingerprintMatch = await tx.capturedActivity.findFirst({
      where: {
        organizationId: contract.organizationId,
        fingerprint,
        occurredAt: {
          gte: windowStart,
          lte: windowEnd,
        },
      },
    });

    if (fingerprintMatch) {
      return {
        isDuplicate: true,
        duplicateStatus: "LIKELY_DUPLICATE",
        fingerprint,
        idempotencyKey,
        confidence: 0.95,
        reason: `Likely duplicate detected with identical participants, channel, and content within 30-minute window (${fingerprintMatch.id}).`,
        existingActivityId: fingerprintMatch.id,
      };
    }

    return {
      isDuplicate: false,
      duplicateStatus: "UNIQUE",
      fingerprint,
      idempotencyKey,
      confidence: 1.0,
      reason: "No duplicate detected. Event is unique.",
    };
  }
}

export const activityDeduplicationService = new ActivityDeduplicationService();
