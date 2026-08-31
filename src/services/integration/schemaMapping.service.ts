// ────────────────────────────────────────────────────────────────────────────
// schemaMapping.service.ts — Schema Inference & Field Mapping Service (D8)
// ────────────────────────────────────────────────────────────────────────────
//
// Provides two capabilities:
//   1. Schema Discovery  — extracts available fields from a sample 3rd-party
//      payload, producing a flat list of { path, type, example } descriptors.
//   2. Mapping Persistence — creates or updates an IntegrationMapping record
//      that stores how external fields map to Zyoris database columns.
//
// Consumed by the Schema Mapping route layer (src/routes/schemaMapping.ts).
// ────────────────────────────────────────────────────────────────────────────

import { Prisma, SyncDirection } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";

// ── Public Types ────────────────────────────────────────────────────────────

/** Describes a single field discovered from a sample payload. */
export interface DiscoveredField {
  /** Dot-notated path, e.g. "properties.email" */
  path: string;
  /** JSON-compatible type descriptor */
  type: "string" | "number" | "boolean" | "object" | "array" | "null";
  /** Example value (first occurrence) — truncated to 200 chars for safety */
  example: string | null;
  /** Whether this field appeared inside an array element */
  isNested: boolean;
}

/** The output of schema discovery. */
export interface SchemaDiscoveryResult {
  /** Total number of unique field paths found */
  totalFields: number;
  /** Ordered list of discovered fields */
  fields: DiscoveredField[];
  /** ISO 8601 timestamp of when the inference was performed */
  inferredAt: string;
}

/** A single source → target field mapping entry persisted in `fieldMappings`. */
export interface FieldMappingEntry {
  /** Dot-notated path in the external payload (e.g. "properties.email") */
  sourceField: string;
  /** Column / path in the Zyoris target entity (e.g. "email") */
  targetField: string;
  /** Optional static transform to apply: lowercase, uppercase, trim, none */
  transform?: "lowercase" | "uppercase" | "trim" | "none";
  /** Optional fallback value if the source field is missing */
  defaultValue?: string | null;
}

/** Parameters for creating or updating a mapping record. */
export interface SaveMappingParams {
  organizationId: string;
  integrationId: string;
  sourceEntity: string;
  targetEntity: string;
  direction: SyncDirection;
  fieldMappings: FieldMappingEntry[];
  transformRules?: Record<string, unknown> | null;
  filterConfig?: Record<string, unknown> | null;
}

// ── Schema Discovery ────────────────────────────────────────────────────────

/**
 * Recursively walks a JSON payload and extracts every leaf and branch path
 * together with its JS type and a truncated example value.
 *
 * Array elements are merged — the first element is used as the representative
 * shape so that `contacts[0].name` becomes `contacts[].name`.
 */
export function discoverSchema(samplePayload: unknown): SchemaDiscoveryResult {
  const fields: DiscoveredField[] = [];
  const visited = new Set<string>();

  function walk(value: unknown, prefix: string, nested: boolean): void {
    if (value === null || value === undefined) {
      addField(prefix, "null", null, nested);
      return;
    }

    if (Array.isArray(value)) {
      addField(prefix, "array", `[${value.length} items]`, nested);
      if (value.length > 0) {
        walk(value[0], `${prefix}[]`, true);
      }
      return;
    }

    if (typeof value === "object") {
      // Emit the object node itself only when it is NOT the root
      if (prefix !== "") {
        addField(prefix, "object", null, nested);
      }
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        const childPath = prefix ? `${prefix}.${key}` : key;
        walk(child, childPath, nested);
      }
      return;
    }

    // Primitive leaf
    const jsType = typeof value as "string" | "number" | "boolean";
    const example = String(value).slice(0, 200);
    addField(prefix, jsType, example, nested);
  }

  function addField(
    path: string,
    type: DiscoveredField["type"],
    example: string | null,
    isNested: boolean,
  ): void {
    if (!path || visited.has(path)) return;
    visited.add(path);
    fields.push({ path, type, example, isNested });
  }

  walk(samplePayload, "", false);

  logger.info({ totalFields: fields.length }, "Schema discovery completed");

  return {
    totalFields: fields.length,
    fields,
    inferredAt: new Date().toISOString(),
  };
}

// ── Mapping Persistence ─────────────────────────────────────────────────────

/**
 * Creates or updates (upserts) an `IntegrationMapping` record for the given
 * integration + entity pair.  Uses the Prisma-level composite unique
 * constraint `[organizationId, integrationId, sourceEntity, targetEntity, direction]`.
 */
export async function saveMapping(params: SaveMappingParams) {
  const {
    organizationId,
    integrationId,
    sourceEntity,
    targetEntity,
    direction,
    fieldMappings,
    transformRules,
    filterConfig,
  } = params;

  // Verify the integration belongs to this organization
  const integration = await prisma.integration.findFirst({
    where: { id: integrationId, organizationId },
  });

  if (!integration) {
    return null; // caller should throw NOT_FOUND
  }

  const mapping = await prisma.integrationMapping.upsert({
    where: {
      organizationId_integrationId_sourceEntity_targetEntity_direction: {
        organizationId,
        integrationId,
        sourceEntity,
        targetEntity,
        direction,
      },
    },
    update: {
      fieldMappings: fieldMappings as unknown as Prisma.InputJsonValue,
      transformRules: transformRules as Prisma.InputJsonValue ?? Prisma.JsonNull,
      filterConfig: filterConfig as Prisma.InputJsonValue ?? Prisma.JsonNull,
      isActive: true,
    },
    create: {
      organizationId,
      integrationId,
      sourceEntity,
      targetEntity,
      direction,
      fieldMappings: fieldMappings as unknown as Prisma.InputJsonValue,
      transformRules: transformRules as Prisma.InputJsonValue ?? Prisma.JsonNull,
      filterConfig: filterConfig as Prisma.InputJsonValue ?? Prisma.JsonNull,
      isActive: true,
    },
  });

  logger.info(
    { mappingId: mapping.id, integrationId, sourceEntity, targetEntity },
    "Integration mapping saved",
  );

  return mapping;
}

/**
 * Fetches all active mappings for a given integration.
 */
export async function getMappings(organizationId: string, integrationId: string) {
  return prisma.integrationMapping.findMany({
    where: { organizationId, integrationId, isActive: true },
    orderBy: { createdAt: "desc" },
  });
}
