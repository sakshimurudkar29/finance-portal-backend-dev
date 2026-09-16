import {
  LeadEnrichmentFieldDTO,
  LeadEnrichmentStatusDTO,
} from "../../../contracts/leadQualification.contract";

export const LEAD_ENRICHMENT_SUPPORTED_FIELDS = [
  "company",
  "industry",
  "companySize",
  "jobTitle",
  "city",
  "state",
  "country",
  "pinCode",
  "territory",
] as const;

export type LeadEnrichmentSupportedField = (typeof LEAD_ENRICHMENT_SUPPORTED_FIELDS)[number];

export interface LeadEnrichmentIdentifiers {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  website?: string | null;
  domain?: string | null;
}

export interface LeadEnrichmentOptions {
  provider?: string;
  force?: boolean;
  fields?: string[];
  now?: Date;
}

export interface LeadEnrichmentResultDTO {
  leadId: string;
  organizationId: string;
  provider: string;
  enrichedFieldsCount: number;
  fields: Record<string, any>;
  skippedUserOverrides: string[];
  fetchedAt: Date;
}

export { LeadEnrichmentFieldDTO, LeadEnrichmentStatusDTO };
