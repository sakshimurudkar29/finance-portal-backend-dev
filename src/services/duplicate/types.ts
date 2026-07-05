import {
  Lead,
  Prisma,
} from "@prisma/client";

/**
 * -------------------------------------------------------
 * Duplicate Detection
 * Shared Types
 * -------------------------------------------------------
 *
 * Shared contracts used across the duplicate
 * detection and merge workflow.
 *
 * Public Services
 * ----------------
 * • duplicateFinder.service.ts
 * • mergeLead.service.ts
 * • mergeActivity.service.ts
 * • leadDuplicate.service.ts
 *
 * Internal relation-specific types belong in:
 *
 * services/duplicate/relation/types.ts
 * -------------------------------------------------------
 */

/**
 * -------------------------------------------------------
 * Duplicate Detection Reason
 * -------------------------------------------------------
 */
export type DuplicateReason =
  | "email"
  | "phone";

/**
 * -------------------------------------------------------
 * Lightweight Lead
 * -------------------------------------------------------
 *
 * Used during duplicate detection to avoid
 * loading unnecessary relations.
 * -------------------------------------------------------
 */
export interface DuplicateLead {
  id: string;

  organizationId: string;

  name: string;

  email: string | null;

  phone: string | null;

  company: string | null;

  city: string | null;

  source: string | null;

  status: Lead["status"];

  assignedToId: string | null;

  createdAt: Date;

  updatedAt: Date;
}

/**
 * -------------------------------------------------------
 * Duplicate Group
 * -------------------------------------------------------
 */
export interface DuplicateGroup {
  /**
   * Duplicate value
   *
   * Example:
   * john@gmail.com
   * or
   * 919876543210
   */
  value: string;

  /**
   * Duplicate reason.
   */
  reason: DuplicateReason;

  /**
   * Suggested surviving lead.
   */
  primaryLead: DuplicateLead;

  /**
   * Duplicate leads.
   */
  duplicates: DuplicateLead[];

  /**
   * Number of leads in the group.
   */
  totalRecords: number;
}

/**
 * -------------------------------------------------------
 * Find Duplicate Request
 * -------------------------------------------------------
 */
export interface FindLeadDuplicatesInput {
  organizationId: string;

  search?: string;

  limit?: number;
}

/**
 * -------------------------------------------------------
 * Find Duplicate Response
 * -------------------------------------------------------
 */
export interface FindLeadDuplicatesResponse {
  data: DuplicateGroup[];

  pagination: {
    total: number;

    returned: number;

    limit: number;

    hasMore: boolean;
  };
}

/**
 * -------------------------------------------------------
 * Merge Lead Request
 * -------------------------------------------------------
 */
export interface MergeLeadInput {
  organizationId: string;

  primaryLeadId: string;

  duplicateLeadId: string;

  mergedById: string;
}

/**
 * -------------------------------------------------------
 * Merge Context
 * -------------------------------------------------------
 *
 * Created once by mergeLead.service.ts.
 *
 * Reused throughout the merge process.
 *
 * Relation services should receive the
 * RelationMergeContext defined under
 * relation/types.ts.
 * -------------------------------------------------------
 */
export interface MergeContext {
  tx: Prisma.TransactionClient;

  organizationId: string;

  mergedById: string;

  primaryLead: Lead;

  duplicateLead: Lead;
}

/**
 * -------------------------------------------------------
 * Merge Result
 * -------------------------------------------------------
 */
export interface MergeLeadResult {
  success: true;

  lead: Lead;

  mergedLeadId: string;

  message: string;
}

/**
 * -------------------------------------------------------
 * Nullable Lead Fields
 * -------------------------------------------------------
 */
export type NullableLeadField =
  | "email"
  | "phone"
  | "company"
  | "city"
  | "source"
  | "assignedToId";

/**
 * -------------------------------------------------------
 * Duplicate Lookup
 * -------------------------------------------------------
 */
export interface DuplicateLookup {
  email: Map<
    string,
    DuplicateLead[]
  >;

  phone: Map<
    string,
    DuplicateLead[]
  >;
}

/**
 * -------------------------------------------------------
 * Merge Summary
 * -------------------------------------------------------
 *
 * Statistics describing the completed
 * merge operation.
 * -------------------------------------------------------
 */
export interface MergeSummary {
  /**
   * Total related records moved.
   */
  totalMerged: number;

  /**
   * Lead Notes.
   */
  notesMerged: number;

  /**
   * Lead Tags.
   */
  tagsMerged: number;

  /**
   * Lead Activities.
   */
  activitiesMerged: number;

  /**
   * Organization Activities.
   */
  organizationActivitiesMerged: number;

  /**
   * Lead Status History.
   */
  statusHistoryMerged: number;

  /**
   * Lead Assignment History.
   */
  assignmentsMerged: number;

  /**
   * Lead Tasks.
   */
  tasksMerged: number;

  /**
   * Lead Meetings.
   */
  meetingsMerged: number;

  /**
   * Lead Emails.
   */
  emailsMerged: number;

  /**
   * Deals.
   */
  dealsMerged: number;

  /**
   * WhatsApp Conversations.
   */
  whatsappMerged: number;

  /**
   * Total execution time.
   */
  durationMs: number;
}