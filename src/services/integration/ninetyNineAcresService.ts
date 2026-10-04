import { LeadActivityType, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { AppError, ErrorCode } from "../../shared/error";
import { config } from "../../shared/config";
import type { NinetyNineAcresLeadPayload } from "./schemas/ninetyNineAcresSchema";

// ────────────────────────────────────────────────────────────────────────────
// Constants
// ────────────────────────────────────────────────────────────────────────────

const SOURCE_TAG      = "99acres" as const;
const EXTERNAL_PREFIX = "99acres_" as const;

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

export interface IngestResult {
  externalId: string;
  leadId:     string;
  action:     "created" | "updated";
}

export interface BatchIngestResult {
  processed: number;
  created:   number;
  updated:   number;
  failed:    number;
  results:   IngestResult[];
  errors:    Array<{ externalId: string; error: string }>;
}

// ────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────

/**
 * Resolve the organization ID for this integration.
 * Uses the configured default org, falling back to the first active org.
 */
async function resolveOrganizationId(): Promise<string> {
  const configuredOrgId = config.integrations.ninetyNineAcres.defaultOrgId;

  if (configuredOrgId) {
    const org = await prisma.organization.findFirst({
      where: { id: configuredOrgId, isActive: true },
      select: { id: true },
    });

    if (org) return org.id;

    logger.warn(
      { configuredOrgId },
      "Configured NINETYNINEACRES_DEFAULT_ORG_ID does not match an active organization. Falling back.",
    );
  }

  // Fallback: pick the first active organization (same pattern as ingestionService.ts)
  const fallback = await prisma.organization.findFirst({
    where: { isActive: true },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });

  if (!fallback) {
    throw new AppError(
      ErrorCode.BAD_REQUEST,
      "No active organization found. Cannot ingest leads without an organization context.",
      400,
    );
  }

  return fallback.id;
}

/**
 * Build a deterministic external ID from the 99acres lead_id.
 * Format: `99acres_{lead_id}` — used as the upsert key.
 */
function buildExternalId(leadId: string): string {
  return `${EXTERNAL_PREFIX}${leadId}`;
}

/**
 * Build a "company" string from the real estate metadata.
 * This maps property info into the Lead.company field so sales reps
 * see property context at a glance.
 */
function buildCompanyField(payload: NinetyNineAcresLeadPayload): string | null {
  const parts: string[] = [];

  if (payload.project_name) parts.push(payload.project_name);
  if (payload.property_type) parts.push(`[${payload.property_type}]`);
  if (payload.budget_min !== undefined && payload.budget_min !== null || payload.budget_max !== undefined && payload.budget_max !== null) {
    const min = payload.budget_min !== undefined && payload.budget_min !== null ? formatINR(payload.budget_min) : "?";
    const max = payload.budget_max !== undefined && payload.budget_max !== null ? formatINR(payload.budget_max) : "?";
    parts.push(`Budget: ${min} – ${max}`);
  }

  return parts.length > 0 ? parts.join(" | ") : null;
}

/** Format a number as a compact INR string (e.g. 75,00,000 → ₹75L) */
function formatINR(amount: number): string {
  if (amount >= 1_00_00_000) return `₹${(amount / 1_00_00_000).toFixed(1)}Cr`;
  if (amount >= 1_00_000) return `₹${(amount / 1_00_000).toFixed(1)}L`;
  if (amount >= 1_000) return `₹${(amount / 1_000).toFixed(0)}K`;
  return `₹${amount}`;
}

/**
 * Build metadata JSON for the LeadActivity record.
 * Stores the full 99acres context for audit trail.
 */
function buildActivityMetadata(payload: NinetyNineAcresLeadPayload): Record<string, unknown> {
  return {
    source: SOURCE_TAG,
    externalLeadId: payload.lead_id,
    propertyType: payload.property_type ?? null,
    projectName: payload.project_name ?? null,
    locality: payload.locality ?? null,
    budgetMin: payload.budget_min ?? null,
    budgetMax: payload.budget_max ?? null,
    message: payload.message ?? null,
    externalTimestamp: payload.timestamp ?? null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Core Service: Single Lead Ingest
// ────────────────────────────────────────────────────────────────────────────

/**
 * Ingest a single 99acres lead into the Zyoris CRM.
 *
 * - Maps the 99acres payload → Zyoris Lead model fields
 * - Uses `prisma.lead.upsert()` on `externalId` for idempotency
 * - Creates a `LeadActivity` record for audit trail
 * - Returns whether the lead was created or updated
 */
export async function ingestNinetyNineAcresLead(
  payload: NinetyNineAcresLeadPayload,
): Promise<IngestResult> {
  const organizationId = await resolveOrganizationId();
  const externalId     = buildExternalId(payload.lead_id);

  const leadData = {
    name:    payload.name,
    phone:   payload.phone,
    email:   payload.email,
    city:    payload.city,
    company: buildCompanyField(payload),
    source:  SOURCE_TAG,
  };

  // Check if this lead already exists (for action reporting)
  const existing = await prisma.lead.findUnique({
    where: {
      organizationId_externalId: {
        organizationId,
        externalId,
      },
    },
    select: { id: true },
  });

  const action: IngestResult["action"] = existing ? "updated" : "created";

  // Idempotent upsert — safe to call multiple times with the same payload
  const lead = await prisma.lead.upsert({
    where: {
      organizationId_externalId: {
        organizationId,
        externalId,
      },
    },
    create: {
      externalId,
      organizationId,
      ...leadData,
    },
    update: {
      ...leadData,
    },
    select: { id: true },
  });

  // Log activity for audit trail (non-blocking — don't let activity failure block the response)
  try {
    await prisma.leadActivity.create({
      data: {
        leadId:  lead.id,
        type:    action === "created" ? LeadActivityType.CREATED : LeadActivityType.UPDATED,
        message: action === "created"
          ? `Lead ingested from 99acres (Lead ID: ${payload.lead_id})`
          : `Lead updated from 99acres (Lead ID: ${payload.lead_id})`,
        metadata: buildActivityMetadata(payload) as Prisma.InputJsonValue,
      },
    });
  } catch (activityErr) {
    // Activity logging is non-critical — log and continue
    logger.warn(
      { err: activityErr, externalId, leadId: lead.id },
      "Failed to create LeadActivity for 99acres lead — continuing",
    );
  }

  logger.info(
    { externalId, leadId: lead.id, action, source: SOURCE_TAG },
    `99acres lead ${action}`,
  );

  return { externalId, leadId: lead.id, action };
}

// ────────────────────────────────────────────────────────────────────────────
// Core Service: Batch Lead Ingest
// ────────────────────────────────────────────────────────────────────────────

/**
 * Ingest multiple 99acres leads in sequence.
 *
 * Each lead is processed independently — a single failure does NOT
 * abort the entire batch. Errors are collected and returned in the
 * response so the caller can retry failed items.
 */
export async function ingestNinetyNineAcresLeadBatch(
  payloads: NinetyNineAcresLeadPayload[],
): Promise<BatchIngestResult> {
  const results: IngestResult[] = [];
  const errors: Array<{ externalId: string; error: string }> = [];
  let created = 0;
  let updated = 0;

  for (const payload of payloads) {
    try {
      const result = await ingestNinetyNineAcresLead(payload);
      results.push(result);
      if (result.action === "created") created++;
      else updated++;
    } catch (err) {
      const externalId = buildExternalId(payload.lead_id);
      const message = err instanceof Error ? err.message : "Unknown error";
      errors.push({ externalId, error: message });

      logger.error(
        { err, externalId, leadId: payload.lead_id },
        "Failed to ingest 99acres lead in batch",
      );
    }
  }

  return {
    processed: payloads.length,
    created,
    updated,
    failed: errors.length,
    results,
    errors,
  };
}
