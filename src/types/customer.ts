import { CustomerCanonicalType, CustomerLifecycleState, Prisma } from "@prisma/client";

export { CustomerCanonicalType, CustomerLifecycleState };

export type PreflightAction = "allow_create" | "link_existing" | "merge_required";

export interface CustomerDTO {
  id: string;
  customerId: string;
  organizationId: string;
  canonicalType: CustomerCanonicalType;
  name: string;
  email: string | null;
  normalizedEmail: string | null;
  phone: string | null;
  normalizedPhone: string | null;
  externalId: string | null;
  externalSystem: string | null;
  ownerId: string | null;
  lifecycleState: CustomerLifecycleState;
  identityConfidence: number;
  companyId: string | null;
  contactId: string | null;
  leadId: string | null;
  doNotContact: boolean;
  preferredChannel: string | null;
  language: string | null;
  timezone: string | null;
  consentStatus: string | null;
  importantDates: Prisma.JsonValue | null;
  team: string | null;
  accountPlan: string | null;
  preferences: Prisma.JsonValue | null;
  isMerged: boolean;
  mergedIntoId: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
  owner?: {
    id: string;
    name: string;
    email: string;
  } | null;
  company?: {
    id: string;
    name: string;
    website: string | null;
  } | null;
  contact?: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
  } | null;
  lead?: {
    id: string;
    name: string;
    status: string;
  } | null;
}

export interface CreateCustomerInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  externalId?: string | null;
  externalSystem?: string | null;
  canonicalType?: CustomerCanonicalType;
  ownerId?: string | null;
  lifecycleState?: CustomerLifecycleState;
  companyId?: string | null;
  contactId?: string | null;
  leadId?: string | null;
  doNotContact?: boolean;
  preferredChannel?: string | null;
  language?: string | null;
  timezone?: string | null;
  consentStatus?: string | null;
  importantDates?: Record<string, any> | null;
  team?: string | null;
  accountPlan?: string | null;
  preferences?: Record<string, any> | null;
  metadata?: Record<string, any> | null;
}

export interface UpdateCustomerInput {
  name?: string;
  email?: string | null;
  phone?: string | null;
  externalId?: string | null;
  externalSystem?: string | null;
  canonicalType?: CustomerCanonicalType;
  ownerId?: string | null;
  lifecycleState?: CustomerLifecycleState;
  companyId?: string | null;
  contactId?: string | null;
  leadId?: string | null;
  doNotContact?: boolean;
  preferredChannel?: string | null;
  language?: string | null;
  timezone?: string | null;
  consentStatus?: string | null;
  importantDates?: Record<string, any> | null;
  team?: string | null;
  accountPlan?: string | null;
  preferences?: Record<string, any> | null;
  metadata?: Record<string, any> | null;
}

export interface ResolveCustomerInput {
  email?: string | null;
  phone?: string | null;
  externalId?: string | null;
  externalSystem?: string | null;
  contactId?: string | null;
  companyId?: string | null;
  leadId?: string | null;
  name?: string | null;
}

export interface PreflightCandidateSummary {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  canonicalType: CustomerCanonicalType;
  lifecycleState: CustomerLifecycleState;
  confidence: number;
  reasons: string[];
}

export interface PreflightCustomerInput extends ResolveCustomerInput {}

export interface PreflightCustomerResult {
  action: PreflightAction;
  confidence: number;
  matched: boolean;
  matchReasons: string[];
  candidateIds: string[];
  candidates: PreflightCandidateSummary[];
  conflictingSignals: string[];
  isAmbiguous: boolean;
  message: string;
  recommendedCustomerId?: string | null;
}

export interface CustomerResolutionResult {
  matched: boolean;
  customerId: string | null;
  canonicalType: CustomerCanonicalType | null;
  ownerId: string | null;
  lifecycleState: CustomerLifecycleState | null;
  identityConfidence: number;
  matchReasons: string[];
  isAmbiguous: boolean;
  candidateCustomerIds?: string[];
  customer?: CustomerDTO | null;
}

export interface CustomerFieldOverrides {
  name?: string;
  email?: string | null;
  phone?: string | null;
  externalId?: string | null;
  externalSystem?: string | null;
  canonicalType?: CustomerCanonicalType;
  lifecycleState?: CustomerLifecycleState;
  ownerId?: string | null;
  companyId?: string | null;
  contactId?: string | null;
  leadId?: string | null;
  doNotContact?: boolean;
  preferredChannel?: string | null;
  language?: string | null;
  timezone?: string | null;
  consentStatus?: string | null;
  importantDates?: Record<string, any> | null;
  team?: string | null;
  accountPlan?: string | null;
  preferences?: Record<string, any> | null;
  metadata?: Record<string, any> | null;
}

export interface MergeCustomersInput {
  survivorId?: string;
  loserIds: string[];
  fieldOverrides?: CustomerFieldOverrides;
}

export interface CustomerMergeChange {
  field: string;
  previousValue: any;
  newValue: any;
  winningRecord: string;
  reason: string;
}

export interface RepointedEntityCounts {
  deals: number;
  contacts: number;
  leads: number;
  timelineEvents: number;
  graphNodes: number;
}

export interface CustomerMergeAuditDTO {
  id: string;
  organizationId: string;
  survivorId: string;
  survivorName?: string | null;
  loserIds: string[];
  loserNames?: string[];
  fieldOverrides: Record<string, any> | null;
  changes: CustomerMergeChange[];
  repointedCounts: RepointedEntityCounts | null;
  mergedById: string | null;
  mergedBy?: {
    id: string;
    name: string;
    email: string;
  } | null;
  createdAt: Date;
}

export interface CustomerPreferencesDTO {
  customerId: string;
  organizationId: string;
  language: string | null;
  timezone: string | null;
  preferredChannel: string | null;
  consentStatus: string | null;
  doNotContact: boolean;
  importantDates: Prisma.JsonValue | null;
  preferences: Prisma.JsonValue | null;
  updatedAt: Date;
}

export interface UpdateCustomerPreferencesInput {
  language?: string | null;
  timezone?: string | null;
  preferredChannel?: string | null;
  consentStatus?: string | null;
  doNotContact?: boolean;
  importantDates?: Record<string, any> | null;
  preferences?: Record<string, any> | null;
}

export interface UpdateCustomerOwnershipInput {
  ownerId?: string | null;
  team?: string | null;
  accountPlan?: string | null;
}

export interface ConvertLeadInput {
  leadId: string;
  companyId?: string | null;
  ownerId?: string | null;
  createDeal?: boolean;
  dealName?: string | null;
  dealAmount?: number | null;
}

export interface ConvertCompanyInput {
  companyId: string;
  ownerId?: string | null;
  lifecycleState?: CustomerLifecycleState;
  canonicalType?: CustomerCanonicalType;
}
