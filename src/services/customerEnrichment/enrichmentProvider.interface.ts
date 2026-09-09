import {
  CompanyEnrichmentIdentifiers,
  ContactEnrichmentIdentifiers,
  EnrichmentProviderResponse,
} from "../../types/customerEnrichment";
import { AppError, ErrorCode } from "../../shared/error";

export class EnrichmentProviderError extends AppError {
  public readonly provider: string;
  public readonly isRetryable: boolean;

  constructor(
    provider: string,
    message: string,
    code: ErrorCode = ErrorCode.ENRICHMENT_PROVIDER_ERROR,
    statusCode = 502,
    isRetryable = false,
    details?: unknown
  ) {
    super(code, `[${provider}] ${message}`, statusCode, details);
    this.name = "EnrichmentProviderError";
    this.provider = provider;
    this.isRetryable = isRetryable;
  }

  static timeout(provider: string, message = "Enrichment provider request timed out") {
    return new EnrichmentProviderError(
      provider,
      message,
      ErrorCode.ENRICHMENT_TIMEOUT,
      504,
      true
    );
  }

  static rateLimited(provider: string, message = "Enrichment provider rate limit exceeded") {
    return new EnrichmentProviderError(
      provider,
      message,
      ErrorCode.ENRICHMENT_RATE_LIMITED,
      429,
      true
    );
  }

  static unavailable(provider: string, message = "Enrichment provider is temporarily unavailable") {
    return new EnrichmentProviderError(
      provider,
      message,
      ErrorCode.ENRICHMENT_UNAVAILABLE,
      503,
      true
    );
  }
}

export interface EnrichmentProvider {
  readonly name: string;
  enrichCompany(identifiers: CompanyEnrichmentIdentifiers): Promise<EnrichmentProviderResponse>;
  enrichContact(identifiers: ContactEnrichmentIdentifiers): Promise<EnrichmentProviderResponse>;
}

export class EnrichmentProviderRegistry {
  private static instance: EnrichmentProviderRegistry;
  private providers = new Map<string, EnrichmentProvider>();
  private defaultProviderName = "mock-enrichment";

  public static getInstance(): EnrichmentProviderRegistry {
    if (!EnrichmentProviderRegistry.instance) {
      EnrichmentProviderRegistry.instance = new EnrichmentProviderRegistry();
    }
    return EnrichmentProviderRegistry.instance;
  }

  public registerProvider(provider: EnrichmentProvider, isDefault = false): void {
    this.providers.set(provider.name.toLowerCase(), provider);
    if (isDefault || this.providers.size === 1) {
      this.defaultProviderName = provider.name.toLowerCase();
    }
  }

  public getProvider(name?: string): EnrichmentProvider {
    const targetName = (name || this.defaultProviderName).toLowerCase();
    const provider = this.providers.get(targetName);
    if (!provider) {
      throw AppError.badRequest(
        `Enrichment provider '${name}' is not registered or supported.`
      );
    }
    return provider;
  }

  public getDefaultProviderName(): string {
    return this.defaultProviderName;
  }

  public listProviders(): string[] {
    return Array.from(this.providers.keys());
  }

  public clear(): void {
    this.providers.clear();
  }
}

export const enrichmentProviderRegistry = EnrichmentProviderRegistry.getInstance();
