// ────────────────────────────────────────────────────────────────────────────
// HubSpotConnector.ts — HubSpot CRM Connector (Day 5)
// ────────────────────────────────────────────────────────────────────────────
//
// Concrete connector for HubSpot CRM built on the D1-D4 Universal
// Integration Engine foundation.
//
// This module uses COMPOSITION, not inheritance:
//   • GenericRestConnector — paginated fetching + auth injection
//   • OAuth2AuthAdapter    — transparent access-token refresh (via D4)
//   • SyncPipelineService  — batch upsert with dedup & partial failure tolerance
//
// HubSpot API specifics handled here:
//   • Cursor-based pagination (uses `paging.next.after` token)
//   • Contact properties extraction from `results[].properties` bag
//   • Name assembly from `firstname` + `lastname` fields
//   • External ID prefixed with `hubspot_` for cross-system uniqueness
// ────────────────────────────────────────────────────────────────────────────

import { logger } from "../../../../shared/logger";
import { AppError, ErrorCode } from "../../../../shared/error";

import type { OAuth2Credential } from "../../core/IConnector";
import { AuthType } from "../../core/IConnector";
import type { OAuth2RefreshedTokens } from "../../core/OAuth2AuthAdapter";
import {
  GenericRestConnector,
  type PaginatedFetchResult,
} from "../../GenericRestConnector";
import {
  SyncPipelineService,
  syncPipelineService,
  type NormalizedLead,
  type RecordNormalizer,
  type SyncPipelineResult,
} from "../../core/SyncPipelineService";

// ────────────────────────────────────────────────────────────────────────────
// 1. HubSpot API Types
// ────────────────────────────────────────────────────────────────────────────

/**
 * Shape of a single contact returned by the HubSpot CRM v3 API.
 *
 * HubSpot returns contacts as:
 *   {
 *     id: "12345",
 *     properties: {
 *       firstname: "Jane",
 *       lastname:  "Doe",
 *       email:     "jane@example.com",
 *       phone:     "+1-555-0100",
 *       company:   "Acme Corp",
 *       city:      "San Francisco"
 *     },
 *     createdAt: "2024-01-15T10:30:00.000Z",
 *     updatedAt: "2024-06-20T14:15:00.000Z",
 *     archived:  false
 *   }
 */
export interface HubSpotContact {
  id: string;
  properties: {
    firstname?: string | null;
    lastname?: string | null;
    email?: string | null;
    phone?: string | null;
    company?: string | null;
    city?: string | null;
    [key: string]: unknown;
  };
  createdAt?: string;
  updatedAt?: string;
  archived?: boolean;
}

/**
 * Result envelope returned by `syncContacts()`.
 * Wraps the SyncPipelineResult with HubSpot-specific fetch metadata.
 */
export interface HubSpotSyncResult {
  /** HubSpot-specific fetch metadata */
  fetch: {
    totalFetched: number;
    pagesRequested: number;
    fetchDurationMs: number;
    truncated: boolean;
    truncationReason?: string;
  };
  /** Sync pipeline result (create/update/error breakdown) */
  pipeline: SyncPipelineResult;
}

// ────────────────────────────────────────────────────────────────────────────
// 2. HubSpot Contact Properties Requested
// ────────────────────────────────────────────────────────────────────────────

/**
 * The specific contact properties to request from HubSpot.
 * Only these fields are fetched — keeps payloads lean and
 * avoids pulling unnecessary PII.
 */
const HUBSPOT_CONTACT_PROPERTIES = [
  "firstname",
  "lastname",
  "email",
  "phone",
  "company",
  "city",
].join(",");

// ────────────────────────────────────────────────────────────────────────────
// 3. Record Normalizer — HubSpot → NormalizedLead
// ────────────────────────────────────────────────────────────────────────────

/**
 * Transform a raw HubSpot contact into the engine's `NormalizedLead` shape.
 *
 * Handles:
 *   • Name assembly from `firstname` + `lastname` (either can be absent)
 *   • External ID prefixing with `hubspot_` for cross-system uniqueness
 *   • Graceful null returns for truly malformed records (no ID, no name at all)
 *   • Archived contact filtering
 */
export const normalizeHubSpotContact: RecordNormalizer<HubSpotContact> = (
  raw: HubSpotContact,
  index: number,
): NormalizedLead | null => {
  // ── Guard: missing ID ─────────────────────────────────────────────────
  if (!raw.id || typeof raw.id !== "string" || raw.id.trim().length === 0) {
    logger.warn(
      { index, rawId: raw.id },
      "HubSpot contact missing ID — skipping",
    );
    return null;
  }

  // ── Guard: archived contacts ──────────────────────────────────────────
  if (raw.archived === true) {
    logger.debug(
      { index, hubspotId: raw.id },
      "HubSpot contact is archived — skipping",
    );
    return null;
  }

  const props = raw.properties ?? {};

  // ── Assemble name from firstname + lastname ───────────────────────────
  const firstName = props.firstname?.trim() ?? "";
  const lastName = props.lastname?.trim() ?? "";
  const fullName = [firstName, lastName].filter(Boolean).join(" ");

  if (fullName.length === 0) {
    logger.warn(
      { index, hubspotId: raw.id },
      "HubSpot contact has no firstname or lastname — skipping",
    );
    return null;
  }

  return {
    externalId: `hubspot_${raw.id}`,
    name: fullName,
    email: props.email?.trim() || null,
    phone: props.phone?.trim() || null,
    company: props.company?.trim() || null,
    city: props.city?.trim() || null,
    source: "hubspot",
  };
};

// ────────────────────────────────────────────────────────────────────────────
// 4. HubSpotConnector Class
// ────────────────────────────────────────────────────────────────────────────

/**
 * HubSpot CRM Connector — orchestrates contact syncing from HubSpot.
 *
 * Uses composition:
 *   • `GenericRestConnector` for authenticated, paginated HTTP fetching
 *   • `SyncPipelineService` for batch upsert with dedup & partial failure
 *   • `OAuth2AuthAdapter` (resolved internally by HttpExecutionService)
 *
 * Usage:
 * ```ts
 * const connector = new HubSpotConnector(credential, onTokenRefresh);
 * const result = await connector.syncContacts("org_abc123");
 * ```
 */
export class HubSpotConnector {
  private readonly restConnector: GenericRestConnector;
  private readonly pipeline: SyncPipelineService;

  constructor(
    credential: OAuth2Credential,
    onTokenRefresh: (newTokens: OAuth2RefreshedTokens) => Promise<void>,
    pipeline?: SyncPipelineService,
  ) {
    // ── Validate credential type at construction time ────────────────────
    if (credential.authType !== AuthType.OAUTH2) {
      throw new AppError(
        ErrorCode.INTEGRATION_AUTH_FAILED,
        `HubSpotConnector requires OAuth2 credentials, received: ${credential.authType}`,
        400,
        { receivedAuthType: credential.authType },
      );
    }

    // ── Compose the GenericRestConnector with HubSpot-specific config ────
    this.restConnector = new GenericRestConnector({
      config: {
        connectorId: "hubspot",
        displayName: "HubSpot CRM",
        baseUrl: "https://api.hubspot.com",
        defaultTimeoutMs: 30_000,
        credential,
      },
      pagination: {
        type: "cursor" as const,
        cursorParam: "after",
        limitParam: "limit",
        limit: 100,
        nextCursorPath: "paging.next.after",
        cursorPlacement: "query" as const,
      },
      dataPath: "results",
      testEndpoint: {
        path: "/crm/v3/objects/contacts",
        method: "GET" as const,
        params: { limit: 1 },
      },
      fetchLimits: {
        maxPages: 50,
        maxRecords: 5_000,
        interPageDelayMs: 200, // HubSpot rate-limit courtesy
      },
    });

    this.pipeline = pipeline ?? syncPipelineService;

    logger.info(
      { connectorId: "hubspot" },
      "HubSpotConnector initialized — ready to sync",
    );
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Public API: Sync Contacts
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Fetch all contacts from HubSpot and sync them into the local database.
   *
   * Pipeline:
   *   1. Paginated fetch from `/crm/v3/objects/contacts` (cursor-based)
   *   2. Normalize each HubSpot contact into `NormalizedLead` shape
   *   3. Deduplicate against existing records in the database
   *   4. Batch upsert with partial failure tolerance
   *
   * @param organizationId - The target organization for synced leads
   * @returns HubSpotSyncResult with fetch + pipeline metadata
   */
  async syncContacts(organizationId: string): Promise<HubSpotSyncResult> {
    const syncStart = Date.now();

    logger.info(
      { organizationId, connectorId: "hubspot" },
      "HubSpot contact sync started",
    );

    // ── Stage 1: Paginated Fetch ──────────────────────────────────────────
    let fetchResult: PaginatedFetchResult<HubSpotContact>;

    try {
      fetchResult = await this.restConnector.fetchRecords<HubSpotContact>(
        "/crm/v3/objects/contacts",
        {
          params: {
            properties: HUBSPOT_CONTACT_PROPERTIES,
          },
        },
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown fetch error";

      logger.error(
        { organizationId, connectorId: "hubspot", err: error },
        `HubSpot contact fetch failed: ${message}`,
      );

      throw new AppError(
        ErrorCode.EXTERNAL_API_ERROR,
        `HubSpot contact fetch failed: ${message}`,
        502,
        { organizationId, connectorId: "hubspot" },
      );
    }

    logger.info(
      {
        organizationId,
        connectorId: "hubspot",
        totalFetched: fetchResult.totalFetched,
        pagesRequested: fetchResult.pagesRequested,
        fetchDurationMs: fetchResult.totalDurationMs,
        truncated: fetchResult.truncated,
      },
      "HubSpot contact fetch complete — starting sync pipeline",
    );

    // ── Stage 2: Sync Pipeline ────────────────────────────────────────────
    const pipelineResult = await this.pipeline.executeSyncPipeline<HubSpotContact>(
      fetchResult,
      normalizeHubSpotContact,
      organizationId,
      "hubspot",
    );

    const totalDurationMs = Date.now() - syncStart;

    logger.info(
      {
        organizationId,
        connectorId: "hubspot",
        totalCreated: pipelineResult.totalCreated,
        totalUpdated: pipelineResult.totalUpdated,
        totalFailed: pipelineResult.totalFailed,
        totalDurationMs,
      },
      "HubSpot contact sync complete",
    );

    return {
      fetch: {
        totalFetched: fetchResult.totalFetched,
        pagesRequested: fetchResult.pagesRequested,
        fetchDurationMs: fetchResult.totalDurationMs,
        truncated: fetchResult.truncated,
        truncationReason: fetchResult.truncationReason,
      },
      pipeline: pipelineResult,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Public API: Test Connection
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Test the HubSpot API connection using the configured OAuth2 credential.
   * Delegates to the underlying GenericRestConnector's `testConnection()`.
   */
  async testConnection(): Promise<boolean> {
    return this.restConnector.testConnection();
  }
}
