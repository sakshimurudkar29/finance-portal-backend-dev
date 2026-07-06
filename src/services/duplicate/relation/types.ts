import {
  Lead,
  Prisma,
} from "@prisma/client";

import {
  MergeSummary,
} from "../types";

/**
 * Relation Merge Types
 */

export interface RelationMergeContext {
  tx: Prisma.TransactionClient;

  organizationId: string;

  mergedById: string;

  primaryLead: Lead;

  duplicateLead: Lead;
}

export interface RelationMergeResult {
  affectedRows: number;
}

export type MergeRelationFunction = (
  context: RelationMergeContext
) => Promise<RelationMergeResult>;

export interface MergeRelationsResult {
  summary: MergeSummary;
}

export type RelationServiceName =
  | "notes"
  | "activities"
  | "organizationActivities"
  | "statusHistory"
  | "assignments"
  | "tasks"
  | "meetings"
  | "emails"
  | "deals"
  | "whatsapp"
  | "tags";

export interface RelationServiceResult {
  service: RelationServiceName;

  affectedRows: number;
}

export interface RelationMergeError {
  service: RelationServiceName;

  leadId: string;

  message: string;

  cause?: unknown;
}