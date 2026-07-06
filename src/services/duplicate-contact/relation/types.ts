import {
  Contact,
  Prisma,
} from "@prisma/client";

import {
  MergeSummary,
} from "../types";

export type RelationTransaction =
  Prisma.TransactionClient;

export interface RelationMergeContext {
  tx: RelationTransaction;

  organizationId: string;

  mergedById: string;

  primaryContact: Contact;

  duplicateContact: Contact;
}

export interface RelationMergeResult {
  affectedRows: number;
}

export type MergeRelationFunction = (
  context: RelationMergeContext
) => Promise<RelationMergeResult>;

export type RelationServiceName =
  | "emails"
  | "calls"
  | "meetings"
  | "deals"
  | "whatsapp";

export interface RelationServiceResult {
  service: RelationServiceName;

  affectedRows: number;
}

export interface RelationMergeError {
  service: RelationServiceName;

  contactId: string;

  message: string;

  cause?: unknown;
}

export type RelationMergeSummary =
  MergeSummary;