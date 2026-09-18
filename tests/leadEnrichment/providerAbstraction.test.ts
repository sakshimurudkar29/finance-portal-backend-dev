import {
  enrichmentProviderRegistry,
  EnrichmentProvider,
  EnrichmentProviderError,
} from "../../src/services/customerEnrichment/enrichmentProvider.interface";
import { MockEnrichmentProvider } from "../../src/services/customerEnrichment/mockEnrichmentProvider";
import { leadEnrichmentAdapter } from "../../src/services/lead/enrichment/leadEnrichmentAdapter";
import { AppError } from "../../src/shared/error";

describe("Lead Enrichment Provider Abstraction & Swappability Tests", () => {
  beforeEach(() => {
    // Reset registry to default mock provider
    enrichmentProviderRegistry.registerProvider(new MockEnrichmentProvider(), true);
  });

  it("should retrieve default mock provider from registry", () => {
    const provider = enrichmentProviderRegistry.getProvider();
    expect(provider).toBeDefined();
    expect(provider.name).toBe("mock");
  });

  it("should throw badRequest when requested provider is not registered", () => {
    expect(() => {
      enrichmentProviderRegistry.getProvider("unknown-provider-xyz");
    }).toThrow(AppError);
  });

  it("should allow dynamic registration and swapping of a custom provider", async () => {
    const customProvider: EnrichmentProvider = {
      name: "apollo-custom",
      enrichCompany: jest.fn().mockResolvedValue({
        success: true,
        provider: "apollo-custom",
        fetchedAt: new Date(),
        fields: {
          companyName: { value: "Apollo Enterprise Ltd", confidence: 0.98, rawSource: "apollo" },
          industry: { value: "Aerospace", confidence: 0.95, rawSource: "apollo" },
        },
      }),
      enrichContact: jest.fn().mockResolvedValue({
        success: true,
        provider: "apollo-custom",
        fetchedAt: new Date(),
        fields: {
          position: { value: "Chief Technology Officer", confidence: 0.96, rawSource: "apollo" },
          city: { value: "Houston", confidence: 0.90, rawSource: "apollo" },
        },
      }),
    };

    enrichmentProviderRegistry.registerProvider(customProvider);
    expect(enrichmentProviderRegistry.listProviders()).toContain("apollo-custom");

    const fetched = await leadEnrichmentAdapter.fetchEnrichment(
      {
        name: "Neil Armstrong",
        email: "neil@apollo.com",
        company: "Apollo Enterprise",
      },
      "apollo-custom"
    );

    expect(fetched.success).toBe(true);
    expect(fetched.provider).toBe("apollo-custom");
    expect(fetched.fields.company?.value).toBe("Apollo Enterprise Ltd");
    expect(fetched.fields.industry?.value).toBe("Aerospace");
    expect(fetched.fields.jobTitle?.value).toBe("Chief Technology Officer");
    expect(fetched.fields.city?.value).toBe("Houston");
  });

  it("should handle provider timeout gracefully", async () => {
    const slowMock = new MockEnrichmentProvider();
    slowMock.setSimulationOptions({ simulateTimeout: true });
    enrichmentProviderRegistry.registerProvider(slowMock, true);

    await expect(
      leadEnrichmentAdapter.fetchEnrichment({ name: "Jane", email: "jane@test.com" }, "mock", 50)
    ).rejects.toThrow(EnrichmentProviderError);
  });

  it("should handle provider rate limiting gracefully", async () => {
    const rateLimitedMock = new MockEnrichmentProvider();
    rateLimitedMock.setSimulationOptions({ simulateRateLimit: true });
    enrichmentProviderRegistry.registerProvider(rateLimitedMock, true);

    await expect(
      leadEnrichmentAdapter.fetchEnrichment({ name: "Jane", email: "jane@test.com" }, "mock")
    ).rejects.toThrow(EnrichmentProviderError);
  });

  it("should handle partial provider responses without failing", async () => {
    const partialMock = new MockEnrichmentProvider();
    partialMock.setSimulationOptions({ simulatePartialResponse: true });
    enrichmentProviderRegistry.registerProvider(partialMock, true);

    const res = await leadEnrichmentAdapter.fetchEnrichment(
      { name: "John", email: "john@acme.com", company: "Acme" },
      "mock"
    );

    expect(res.success).toBe(true);
    expect(res.fields.company).toBeDefined();
    expect(res.fields.industry).toBeDefined();
    expect(res.fields.jobTitle).toBeDefined();
    // city, country, companySize are omitted by partial response
    expect(res.fields.city).toBeUndefined();
    expect(res.fields.country).toBeUndefined();
    expect(res.fields.companySize).toBeUndefined();
  });

  it("should normalize confidence bounds between 0.0 and 1.0", async () => {
    const outOfBoundsProvider: EnrichmentProvider = {
      name: "out-of-bounds",
      enrichCompany: jest.fn().mockResolvedValue({
        success: true,
        provider: "out-of-bounds",
        fetchedAt: new Date(),
        fields: {
          companyName: { value: "Test Corp", confidence: 1.5 },
          industry: { value: "Tech", confidence: -0.5 },
        },
      }),
      enrichContact: jest.fn().mockResolvedValue({
        success: true,
        provider: "out-of-bounds",
        fetchedAt: new Date(),
        fields: {},
      }),
    };

    enrichmentProviderRegistry.registerProvider(outOfBoundsProvider);

    const res = await leadEnrichmentAdapter.fetchEnrichment(
      { company: "Test Corp", email: "admin@test.com" },
      "out-of-bounds"
    );

    expect(res.fields.company?.confidence).toBe(1.0);
    expect(res.fields.industry?.confidence).toBe(0.0);
  });
});
