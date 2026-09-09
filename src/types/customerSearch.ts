export type SearchScopeType =
  | "customer"
  | "company"
  | "contact"
  | "deal"
  | "timeline"
  | "communication";

export const VALID_SEARCH_SCOPE_TYPES: readonly SearchScopeType[] = [
  "customer",
  "company",
  "contact",
  "deal",
  "timeline",
  "communication",
] as const;

export type SearchMatchType =
  | "EXACT_CUSTOMER_ID"
  | "EXACT_EXTERNAL_ID"
  | "EXACT_EMAIL"
  | "EXACT_PHONE"
  | "EXACT_NAME"
  | "PREFIX_NAME"
  | "TOKEN_NAME"
  | "FUZZY_NAME"
  | "RELATED_EXACT"
  | "RELATED_PARTIAL";

export interface MatchedFieldInfo {
  field: string;
  matchType: SearchMatchType;
  score: number;
  value?: string | null;
  entityType: string;
  entityId: string;
}

export interface RelatedMatchSummary {
  entityType: "COMPANY" | "CONTACT" | "DEAL" | "TIMELINE" | "COMMUNICATION";
  entityId: string;
  title: string;
  detail?: string | null;
  matchReason: string;
  matchedFields: string[];
}

export interface CustomerSearchResultItem {
  id: string; // The primary entity id or canonical customer id
  customerId: string | null; // Canonical customer cuid if resolved, or null
  entityType: "CUSTOMER" | "COMPANY" | "CONTACT" | "DEAL" | "TIMELINE" | "COMMUNICATION";
  displayName: string;
  summary: {
    email?: string | null;
    phone?: string | null;
    companyName?: string | null;
    lifecycleState?: string | null;
    canonicalType?: string | null;
    externalId?: string | null;
    externalSystem?: string | null;
  };
  score: number; // 0 - 100 deterministic relevance score
  matchedFields: MatchedFieldInfo[];
  matchedReasons: string[];
  relatedMatches: RelatedMatchSummary[];
}

export interface CustomerSearchResponse {
  results: CustomerSearchResultItem[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
    totalMatches: number;
  };
  query: {
    q: string;
    normalizedQuery: string;
    types: SearchScopeType[];
  };
}

export interface CustomerSearchParams {
  q: string;
  types?: string[];
  limit?: number;
  cursor?: string;
}

export interface SearchCursorPayload {
  score: number;
  id: string;
}
