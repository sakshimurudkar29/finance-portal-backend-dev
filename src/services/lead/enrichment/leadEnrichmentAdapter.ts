import {
  enrichmentProviderRegistry,
  EnrichmentProvider,
  EnrichmentProviderError,
} from "../../customerEnrichment/enrichmentProvider.interface";
import {
  CompanyEnrichmentIdentifiers,
  ContactEnrichmentIdentifiers,
  EnrichmentFieldPayload,
  EnrichmentProviderResponse,
} from "../../../types/customerEnrichment";
import { AppError, ErrorCode } from "../../../shared/error";
import {
  LeadEnrichmentIdentifiers,
  LeadEnrichmentSupportedField,
  LEAD_ENRICHMENT_SUPPORTED_FIELDS,
} from "./leadEnrichment.interface";

export interface NormalizedEnrichmentField {
  value: string | number;
  confidence: number;
  rawSource: string;
}

export interface LeadEnrichmentAdapterResponse {
  success: boolean;
  provider: string;
  fetchedAt: Date;
  fields: Partial<Record<LeadEnrichmentSupportedField, NormalizedEnrichmentField>>;
  rawMetadata?: Record<string, any>;
}

export class LeadEnrichmentAdapter {
  private readonly defaultTimeoutMs: number;

  constructor(timeoutMs = 5000) {
    this.defaultTimeoutMs = timeoutMs;
  }

  public getProvider(name?: string): EnrichmentProvider {
    return enrichmentProviderRegistry.getProvider(name);
  }

  public extractDomain(input?: string | null): string | null {
    if (!input) return null;
    const clean = input.trim().toLowerCase();
    if (clean.includes("@")) {
      const parts = clean.split("@");
      return parts[1] || null;
    }
    try {
      const url = clean.startsWith("http://") || clean.startsWith("https://")
        ? new URL(clean)
        : new URL(`https://${clean}`);
      return url.hostname.replace(/^www\./, "");
    } catch {
      return clean.replace(/^www\./, "");
    }
  }

  public async fetchEnrichment(
    identifiers: LeadEnrichmentIdentifiers,
    providerName?: string,
    timeoutMs = this.defaultTimeoutMs
  ): Promise<LeadEnrichmentAdapterResponse> {
    const provider = this.getProvider(providerName);
    const domain = identifiers.domain || this.extractDomain(identifiers.website) || this.extractDomain(identifiers.email);

    const companyId: CompanyEnrichmentIdentifiers = {
      domain,
      name: identifiers.company || null,
      email: identifiers.email || null,
      phone: identifiers.phone || null,
    };

    const contactId: ContactEnrichmentIdentifiers = {
      email: identifiers.email || null,
      phone: identifiers.phone || null,
      name: identifiers.name || null,
      companyDomain: domain,
    };

    const runWithTimeout = <T>(promise: Promise<T>, opName: string): Promise<T> => {
      return Promise.race([
        promise,
        new Promise<T>((_, reject) =>
          setTimeout(
            () => reject(EnrichmentProviderError.timeout(provider.name, `${opName} request timed out after ${timeoutMs}ms`)),
            timeoutMs
          )
        ),
      ]);
    };

    let companyResp: EnrichmentProviderResponse | null = null;
    let contactResp: EnrichmentProviderResponse | null = null;

    try {
      // Fetch company and contact enrichment in parallel with timeout protection
      [companyResp, contactResp] = await Promise.all([
        companyId.domain || companyId.name
          ? runWithTimeout(provider.enrichCompany(companyId), "enrichCompany").catch((err) => {
              if (err instanceof EnrichmentProviderError) throw err;
              throw new EnrichmentProviderError(
                provider.name,
                err?.message || "Error enriching company",
                ErrorCode.ENRICHMENT_PROVIDER_ERROR,
                502,
                true,
                err
              );
            })
          : Promise.resolve(null),
        contactId.email || contactId.phone || contactId.name
          ? runWithTimeout(provider.enrichContact(contactId), "enrichContact").catch((err) => {
              if (err instanceof EnrichmentProviderError) throw err;
              throw new EnrichmentProviderError(
                provider.name,
                err?.message || "Error enriching contact",
                ErrorCode.ENRICHMENT_PROVIDER_ERROR,
                502,
                true,
                err
              );
            })
          : Promise.resolve(null),
      ]);
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new EnrichmentProviderError(
        provider.name,
        err?.message || "Provider communication failure",
        ErrorCode.ENRICHMENT_PROVIDER_ERROR,
        502,
        false,
        err
      );
    }

    const mergedFields: Partial<Record<LeadEnrichmentSupportedField, NormalizedEnrichmentField>> = {};

    // 1. Process Company Response
    if (companyResp?.success && companyResp.fields) {
      this.mapField(companyResp.fields, ["companyName", "name", "legalName"], "company", mergedFields, provider.name);
      this.mapField(companyResp.fields, ["industry", "sector"], "industry", mergedFields, provider.name);
      this.mapField(companyResp.fields, ["companySize", "employees", "size"], "companySize", mergedFields, provider.name);
      this.mapField(companyResp.fields, ["city"], "city", mergedFields, provider.name);
      this.mapField(companyResp.fields, ["state", "region"], "state", mergedFields, provider.name);
      this.mapField(companyResp.fields, ["country"], "country", mergedFields, provider.name);
      this.mapField(companyResp.fields, ["pincode", "pinCode", "postalCode"], "pinCode", mergedFields, provider.name);
    }

    // 2. Process Contact Response (overrides or supplements contact-specific location and title)
    if (contactResp?.success && contactResp.fields) {
      this.mapField(contactResp.fields, ["position", "jobTitle", "title"], "jobTitle", mergedFields, provider.name);
      this.mapField(contactResp.fields, ["city"], "city", mergedFields, provider.name);
      this.mapField(contactResp.fields, ["state"], "state", mergedFields, provider.name);
      this.mapField(contactResp.fields, ["country"], "country", mergedFields, provider.name);
      this.mapField(contactResp.fields, ["pincode", "pinCode", "postalCode"], "pinCode", mergedFields, provider.name);
      this.mapField(contactResp.fields, ["territory", "region"], "territory", mergedFields, provider.name);
    }

    return {
      success: true,
      provider: provider.name,
      fetchedAt: new Date(),
      fields: mergedFields,
    };
  }

  private mapField(
    sourceMap: Record<string, EnrichmentFieldPayload>,
    candidateKeys: string[],
    targetField: LeadEnrichmentSupportedField,
    destination: Partial<Record<LeadEnrichmentSupportedField, NormalizedEnrichmentField>>,
    providerName: string
  ): void {
    for (const key of candidateKeys) {
      const payload = sourceMap[key];
      if (payload && payload.value !== undefined && payload.value !== null) {
        const strVal = String(payload.value).trim();
        if (strVal.length > 0) {
          const confidence = typeof payload.confidence === "number" && !isNaN(payload.confidence)
            ? Math.min(1.0, Math.max(0.0, payload.confidence))
            : 0.9;

          destination[targetField] = {
            value: strVal,
            confidence,
            rawSource: payload.rawSource || providerName,
          };
          break;
        }
      }
    }
  }
}

export const leadEnrichmentAdapter = new LeadEnrichmentAdapter();
