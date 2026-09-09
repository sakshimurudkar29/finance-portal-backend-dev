export type EnrichmentTargetType = "COMPANY" | "CONTACT" | "CUSTOMER";

export type FieldFreshnessStatus =
  | "FRESH"
  | "STALE"
  | "EXPIRED"
  | "USER_CORRECTED"
  | "NOT_ENRICHED";

export type OverallFreshnessStatus =
  | "FRESH"
  | "STALE"
  | "MIXED"
  | "NOT_ENRICHED";

export interface EnrichmentFieldPayload {
  value: any;
  confidence?: number;
  rawSource?: string;
}

export interface CompanyEnrichmentIdentifiers {
  domain?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  externalId?: string | null;
}

export interface ContactEnrichmentIdentifiers {
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  companyDomain?: string | null;
  externalId?: string | null;
}

export interface EnrichmentProviderRequest {
  targetType: EnrichmentTargetType;
  identifiers: CompanyEnrichmentIdentifiers & ContactEnrichmentIdentifiers;
  fieldsToEnrich?: string[];
}

export interface EnrichmentProviderResponse {
  success: boolean;
  provider: string;
  fetchedAt: Date;
  fields: Record<string, EnrichmentFieldPayload>;
  confidence?: Record<string, number>;
  rawMetadata?: Record<string, any>;
}

export interface CustomerEnrichmentFieldStatus {
  fieldName: string;
  currentValue: any;
  provider: string | null;
  confidence: number | null;
  fetchedAt: Date | null;
  expiresAt: Date | null;
  freshnessStatus: FieldFreshnessStatus;
  isUserOverride: boolean;
  userOverriddenAt: Date | null;
  overriddenById: string | null;
  isFresh: boolean;
  isStale: boolean;
  isExpired: boolean;
  isEnriched: boolean;
  explanation: string;
}

export interface CustomerEnrichmentStatusResult {
  customerId: string;
  overallFreshness: OverallFreshnessStatus;
  fields: CustomerEnrichmentFieldStatus[];
  lastRefreshedAt: Date | null;
  summary: {
    totalFields: number;
    totalEnrichedFields?: number;
    freshFields?: number;
    staleFields?: number;
    userOverriddenFields?: number;
    notEnrichedFields?: number;
    freshCount: number;
    staleCount: number;
    userCorrectedCount: number;
    notEnrichedCount: number;
  };
}

export interface EnrichmentRefreshOptions {
  force?: boolean;
  fields?: string[];
  provider?: string;
  now?: Date;
}

export interface EnrichmentRefreshResult {
  customerId: string;
  provider: string;
  enrichedFieldsCount: number;
  updatedFields: string[];
  skippedUserOverrides: string[];
  skippedFreshFields: string[];
  fields: Record<
    string,
    {
      status: "APPLIED" | "SKIPPED_USER_OVERRIDE" | "SKIPPED_FRESH" | "UNAVAILABLE";
      value: any;
      providerValue?: any;
      confidence?: number;
      expiresAt?: Date;
      isUserOverride?: boolean;
    }
  >;
  fieldResults?: Record<
    string,
    {
      status: "APPLIED" | "SKIPPED_USER_OVERRIDE" | "SKIPPED_FRESH" | "UNAVAILABLE";
      value: any;
      providerValue?: any;
      confidence?: number;
      expiresAt?: Date;
      isUserOverride?: boolean;
    }
  >;
  refreshedAt: Date;
}
