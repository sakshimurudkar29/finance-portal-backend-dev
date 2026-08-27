import crypto from "crypto";
import { prisma } from "../../lib/prisma";
import { LeadSignal, LeadSignalSource } from "@prisma/client";
import { riskExtractionService } from "./riskExtraction.service";

type RiskSourceType = "EMAIL" | "WHATSAPP" | "CALL" | "MEETING" | "OTHER";

const SOURCE_TYPE_TO_SIGNAL_SOURCE: Record<RiskSourceType, LeadSignalSource | null> = {
  EMAIL: LeadSignalSource.EMAIL,
  WHATSAPP: LeadSignalSource.WHATSAPP,
  CALL: LeadSignalSource.CALL,
  MEETING: LeadSignalSource.MEETING,
  OTHER: null, // OTHER has no direct enum match; falls back to WEBHOOK below
};

function buildIdempotencyKey(leadId: string, sourceType: string, evidence: string): string {
  return crypto
    .createHash("sha256")
    .update(`risk:${leadId}:${sourceType}:${evidence}`)
    .digest("hex");
}

/**
 * Runs risk extraction on a transcript and persists any detected risks as
 * LeadSignal rows. Throws on failure — use this from API endpoints that
 * need to return the result. For fire-and-forget usage (e.g. background
 * hooks), use extractAndPersistRisksBackground instead.
 */
export async function extractAndPersistRisks(params: {
  organizationId: string;
  leadId: string;
  sourceText: string;
  sourceType: RiskSourceType;
}): Promise<LeadSignal[]> {
  const { organizationId, leadId, sourceText, sourceType } = params;

  if (!sourceText || sourceText.trim().length === 0) {
    return [];
  }

  const risks = await riskExtractionService.extractRisks(sourceText, sourceType);

  if (risks.length === 0) {
    return [];
  }

  const signalSource = SOURCE_TYPE_TO_SIGNAL_SOURCE[sourceType] ?? LeadSignalSource.WEBHOOK;
  const occurredAt = new Date();
  const saved: LeadSignal[] = [];

  for (const risk of risks) {
    const idempotencyKey = buildIdempotencyKey(leadId, sourceType, risk.evidence);

    const signal = await prisma.leadSignal.upsert({
      where: { idempotencyKey },
      update: {}, // already recorded — skip duplicate
      create: {
        organizationId,
        leadId,
        source: signalSource,
        eventType: `RISK_${risk.type}`,
        occurredAt,
        idempotencyKey,
        payload: {
          type: risk.type,
          severity: risk.severity,
          evidence: risk.evidence,
          confidence: risk.confidence,
          sourceType,
        },
      },
    });

    saved.push(signal);
  }

  return saved;
}

/**
 * Fire-and-forget wrapper for background hooks (e.g. follow-up creation).
 * Never throws — logs and swallows errors so the calling flow is never
 * blocked or broken by a risk-extraction failure.
 */
export function extractAndPersistRisksBackground(params: {
  organizationId: string;
  leadId: string;
  sourceText: string;
  sourceType: RiskSourceType;
}): void {
  extractAndPersistRisks(params).catch((err) => {
    console.error("[RiskExtraction] Background extraction failed:", err);
  });
}

/**
 * Fetches previously saved risk signals for a lead.
 */
export async function getSavedRisks(organizationId: string, leadId: string) {
  return prisma.leadSignal.findMany({
    where: {
      organizationId,
      leadId,
      eventType: { startsWith: "RISK_" },
    },
    orderBy: { occurredAt: "desc" },
  });
}