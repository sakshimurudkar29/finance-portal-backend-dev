import {
  CompanyEnrichmentIdentifiers,
  ContactEnrichmentIdentifiers,
  EnrichmentFieldPayload,
  EnrichmentProviderResponse,
} from "../../types/customerEnrichment";
import {
  EnrichmentProvider,
  EnrichmentProviderError,
  enrichmentProviderRegistry,
} from "./enrichmentProvider.interface";

import { AppError, ErrorCode } from "../../shared/error";

export interface MockProviderSimulateOptions {
  name?: string;
  simulateTimeout?: boolean;
  simulateRateLimit?: boolean;
  simulateNetworkError?: boolean;
  simulateError?: boolean;
  simulateInvalidPayload?: boolean;
  simulateMissingConfidence?: boolean;
  simulatePartialResponse?: boolean;
  customFields?: Record<string, EnrichmentFieldPayload>;
  confidence?: number;
}

export class MockEnrichmentProvider implements EnrichmentProvider {
  public readonly name: string;
  private options: MockProviderSimulateOptions = {};

  constructor(options: MockProviderSimulateOptions = {}) {
    this.options = options;
    this.name = options.name || "mock";
  }

  public setSimulationOptions(options: MockProviderSimulateOptions): void {
    this.options = { ...this.options, ...options };
  }

  public resetSimulationOptions(): void {
    this.options = {};
  }

  async enrichCompany(
    identifiers: CompanyEnrichmentIdentifiers
  ): Promise<EnrichmentProviderResponse> {
    this.checkSimulatedFailures();

    const fetchedAt = new Date();
    const domain = identifiers.domain || (identifiers.email ? identifiers.email.split("@")[1] : null);
    const domainPart = domain ? domain.split(".")[0] : null;
    const name = identifiers.name || (domainPart ? domainPart.charAt(0).toUpperCase() + domainPart.slice(1) : "Acme Corporation");

    if (this.options.customFields) {
      return {
        success: true,
        provider: this.name,
        fetchedAt,
        fields: this.options.customFields,
      };
    }

    if (this.options.simulatePartialResponse) {
      return {
        success: true,
        provider: this.name,
        fetchedAt,
        fields: {
          companyName: {
            value: `${name} Inc.`,
            confidence: this.options.simulateMissingConfidence ? undefined : (this.options.confidence ?? 0.95),
            rawSource: "mock_registry",
          },
          industry: {
            value: "Software & Technology",
            confidence: this.options.simulateMissingConfidence ? undefined : (this.options.confidence ?? 0.90),
            rawSource: "mock_registry",
          },
        },
      };
    }

    const defaultConfidence = this.options.simulateMissingConfidence ? undefined : (this.options.confidence ?? 0.92);

    const fields: Record<string, EnrichmentFieldPayload> = {
      name: {
        value: name,
        confidence: defaultConfidence,
        rawSource: "mock_registry",
      },
      companyName: {
        value: `${name} Inc.`,
        confidence: defaultConfidence,
        rawSource: "mock_registry",
      },
      legalName: {
        value: `${name} Incorporated`,
        confidence: defaultConfidence ? Math.min(1.0, defaultConfidence + 0.05) : undefined,
        rawSource: "mock_registry",
      },
      industry: {
        value: "Information Technology & Services",
        confidence: defaultConfidence,
        rawSource: "mock_industry_classifier",
      },
      companySize: {
        value: "51-200",
        confidence: defaultConfidence ? Math.max(0.1, defaultConfidence - 0.1) : undefined,
        rawSource: "mock_employee_scraper",
      },
      description: {
        value: `${name} is a leading provider of enterprise CRM, intelligence, and business automation solutions.`,
        confidence: defaultConfidence,
        rawSource: "mock_website_nlp",
      },
      website: {
        value: domain ? `https://${domain}` : `https://${name.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`,
        confidence: defaultConfidence ? Math.min(1.0, defaultConfidence + 0.05) : undefined,
        rawSource: "mock_dns",
      },
      phone: {
        value: identifiers.phone || "+1-800-555-0199",
        confidence: defaultConfidence ? Math.max(0.1, defaultConfidence - 0.15) : undefined,
        rawSource: "mock_directory",
      },
      email: {
        value: identifiers.email || `contact@${domain || "acme.com"}`,
        confidence: defaultConfidence,
        rawSource: "mock_mx",
      },
      addressLine1: {
        value: "100 Market St, Suite 400",
        confidence: defaultConfidence ? Math.max(0.1, defaultConfidence - 0.05) : undefined,
        rawSource: "mock_address",
      },
      city: {
        value: "San Francisco",
        confidence: defaultConfidence,
        rawSource: "mock_address",
      },
      state: {
        value: "CA",
        confidence: defaultConfidence,
        rawSource: "mock_address",
      },
      country: {
        value: "United States",
        confidence: defaultConfidence ? Math.min(1.0, defaultConfidence + 0.05) : undefined,
        rawSource: "mock_address",
      },
      pincode: {
        value: "94105",
        confidence: defaultConfidence,
        rawSource: "mock_address",
      },
    };

    const confidenceMap: Record<string, number> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (typeof v.confidence === "number") {
        confidenceMap[k] = v.confidence;
      }
    }

    return {
      success: true,
      provider: this.name,
      fetchedAt,
      fields,
      confidence: confidenceMap,
      rawMetadata: {
        enrichedBy: "MockEnrichmentProvider",
        version: "1.0.0",
      },
    };
  }

  async enrichContact(
    identifiers: ContactEnrichmentIdentifiers
  ): Promise<EnrichmentProviderResponse> {
    this.checkSimulatedFailures();

    const fetchedAt = new Date();
    const email = identifiers.email || null;
    const name = identifiers.name || (email ? email.split("@")[0].replace(".", " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Jane Doe");

    if (this.options.customFields) {
      return {
        success: true,
        provider: this.name,
        fetchedAt,
        fields: this.options.customFields,
      };
    }

    if (this.options.simulatePartialResponse) {
      return {
        success: true,
        provider: this.name,
        fetchedAt,
        fields: {
          position: {
            value: "Director of Product Management",
            confidence: this.options.simulateMissingConfidence ? undefined : (this.options.confidence ?? 0.88),
            rawSource: "mock_professional_graph",
          },
        },
      };
    }

    const defaultConfidence = this.options.simulateMissingConfidence ? undefined : (this.options.confidence ?? 0.89);

    const fields: Record<string, EnrichmentFieldPayload> = {
      name: {
        value: name,
        confidence: defaultConfidence,
        rawSource: "mock_identity",
      },
      email: {
        value: email || (identifiers.name ? `${identifiers.name.toLowerCase().replace(/\s+/g, ".")}@example.com` : "contact@example.com"),
        confidence: defaultConfidence,
        rawSource: "mock_mx",
      },
      position: {
        value: "Chief Technology Officer",
        confidence: defaultConfidence,
        rawSource: "mock_professional_graph",
      },
      phone: {
        value: identifiers.phone || "+1-555-0144",
        confidence: defaultConfidence ? Math.max(0.1, defaultConfidence - 0.1) : undefined,
        rawSource: "mock_phone_intel",
      },
      city: {
        value: "New York",
        confidence: defaultConfidence,
        rawSource: "mock_geo",
      },
    };

    const confidenceMap: Record<string, number> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (typeof v.confidence === "number") {
        confidenceMap[k] = v.confidence;
      }
    }

    return {
      success: true,
      provider: this.name,
      fetchedAt,
      fields,
      confidence: confidenceMap,
      rawMetadata: {
        enrichedBy: "MockEnrichmentProvider",
        version: "1.0.0",
      },
    };
  }

  private checkSimulatedFailures(): void {
    if (this.options.simulateTimeout) {
      throw EnrichmentProviderError.timeout(this.name, "External enrichment request exceeded 5000ms threshold.");
    }
    if (this.options.simulateRateLimit) {
      throw EnrichmentProviderError.rateLimited(this.name, "API rate limit reached (429 Too Many Requests).");
    }
    if (this.options.simulateError || this.options.simulateNetworkError) {
      throw new EnrichmentProviderError(this.name, "DNS lookup failure / connection refused.", ErrorCode.ENRICHMENT_PROVIDER_ERROR, 502, true);
    }
    if (this.options.simulateInvalidPayload) {
      throw new EnrichmentProviderError(this.name, "Received non-JSON HTML error page from provider upstream.", ErrorCode.ENRICHMENT_PROVIDER_ERROR, 502, false);
    }
  }
}

export const defaultMockEnrichmentProvider = new MockEnrichmentProvider({ name: "mock" });
enrichmentProviderRegistry.registerProvider(defaultMockEnrichmentProvider, true);
// Also register alias
enrichmentProviderRegistry.registerProvider(new MockEnrichmentProvider({ name: "mock-enrichment" }), false);

