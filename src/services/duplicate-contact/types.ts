import {
  Contact,
  Prisma,
} from "@prisma/client";

export type DuplicateReason =
  | "email"
  | "phone";

export interface DuplicateContact {
  id: string;

  organizationId: string;

  name: string;

  email: string | null;

  phone: string | null;

  companyId: string | null;

  clientId: string | null;

  createdAt: Date;

  updatedAt: Date;
}

export interface DuplicateGroup {
  value: string;

  reason: DuplicateReason;

  primaryContact: DuplicateContact;

  duplicates: DuplicateContact[];

  totalRecords: number;
}

export interface FindContactDuplicatesInput {
  organizationId: string;

  search?: string;

  limit?: number;
}

export interface FindContactDuplicatesResponse {
  data: DuplicateGroup[];

  pagination: {
    total: number;

    returned: number;

    limit: number;

    hasMore: boolean;
  };
}

export interface MergeContactInput {
  organizationId: string;

  primaryContactId: string;

  duplicateContactId: string;

  mergedById: string;
}

export interface MergeContext {
  tx: Prisma.TransactionClient;

  organizationId: string;

  mergedById: string;

  primaryContact: Contact;

  duplicateContact: Contact;
}

export interface MergeContactResult {
  success: true;

  contact: Contact;

  mergedContactId: string;

  message: string;
}

export type NullableContactField =
  | "email"
  | "phone"
  | "companyId"
  | "clientId";

export interface DuplicateLookup {
  email: Map<
    string,
    DuplicateContact[]
  >;

  phone: Map<
    string,
    DuplicateContact[]
  >;
}

export interface MergeSummary {
  totalMerged: number;

  emailsMerged: number;

  callsMerged: number;

  meetingsMerged: number;

  dealsMerged: number;

  whatsappMerged: number;

  durationMs: number;
}