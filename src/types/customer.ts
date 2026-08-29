import { CustomerCanonicalType, CustomerLifecycleState, Prisma } from "@prisma/client";

export { CustomerCanonicalType, CustomerLifecycleState };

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
