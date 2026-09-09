import {
  CustomerEnrichmentService,
} from "../src/services/customerEnrichment/customerEnrichmentService";
import {
  enrichmentProviderRegistry,
  EnrichmentProvider,
  EnrichmentProviderError,
} from "../src/services/customerEnrichment/enrichmentProvider.interface";
import { MockEnrichmentProvider } from "../src/services/customerEnrichment/mockEnrichmentProvider";
import {
  computeFieldFreshness,
  computeOverallFreshness,
  calculateFieldExpiresAt,
  DEFAULT_FIELD_TTLS_DAYS,
} from "../src/services/customerEnrichment/enrichmentFreshness";
import { AppError, ErrorCode } from "../src/shared/error";

describe("Customer Enrichment Engine Unit Tests", () => {
  const orgId = "org_enrich_001";
  const otherOrgId = "org_enrich_002";

  let service: CustomerEnrichmentService;
  let mockDb: any;

  beforeEach(() => {
    mockDb = {
      customer: {
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      company: {
        update: jest.fn(),
      },
      contact: {
        update: jest.fn(),
      },
      customerEnrichmentField: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        upsert: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      $transaction: jest.fn(async (cb) => cb(mockDb)),
    };

    service = new CustomerEnrichmentService(mockDb as any);

    // Reset default mock provider in registry
    enrichmentProviderRegistry.registerProvider(new MockEnrichmentProvider());
  });

  describe("Provider Abstraction & Registry", () => {
    it("should retrieve the default mock provider", () => {
      const provider = enrichmentProviderRegistry.getProvider();
      expect(provider).toBeDefined();
      expect(provider.name).toBe("mock");
    });

    it("should register and retrieve a custom provider", () => {
      const customProvider: EnrichmentProvider = {
        name: "custom-clearbit",
        enrichCompany: jest.fn().mockResolvedValue({
          provider: "custom-clearbit",
          fetchedAt: new Date(),
          success: true,
          fields: { legalName: "Custom Clearbit Corp" },
        }),
        enrichContact: jest.fn().mockResolvedValue({
          provider: "custom-clearbit",
          fetchedAt: new Date(),
          success: true,
          fields: { position: "VP Engineering" },
        }),
      };

      enrichmentProviderRegistry.registerProvider(customProvider);
      expect(enrichmentProviderRegistry.listProviders()).toContain("custom-clearbit");
      expect(enrichmentProviderRegistry.getProvider("custom-clearbit").name).toBe("custom-clearbit");
    });

    it("should throw badRequest if requested provider does not exist", () => {
      expect(() => {
        enrichmentProviderRegistry.getProvider("non-existent-provider");
      }).toThrow(AppError);
    });
  });

  describe("Mock Enrichment Provider", () => {
    const mockProvider = new MockEnrichmentProvider();

    it("should enrich company with default realistic fields and high confidence", async () => {
      const res = await mockProvider.enrichCompany({
        domain: "acme.com",
        name: "Acme Corp",
      });

      expect(res.success).toBe(true);
      expect(res.provider).toBe("mock");
      expect(res.fields.name.value).toBe("Acme Corp");
      expect(res.fields.industry).toBeDefined();
      expect(res.fields.website.value).toBe("https://acme.com");
      expect(res.confidence!.industry).toBeGreaterThanOrEqual(0.7);
    });

    it("should enrich contact with realistic metadata", async () => {
      const res = await mockProvider.enrichContact({
        email: "alice@acme.com",
        name: "Alice Johnson",
      });

      expect(res.success).toBe(true);
      expect(res.provider).toBe("mock");
      expect(res.fields.email.value).toBe("alice@acme.com");
      expect(res.fields.position).toBeDefined();
      expect(res.confidence!.position).toBeGreaterThanOrEqual(0.7);
    });

    it("should simulate provider timeouts cleanly", async () => {
      const timeoutProvider = new MockEnrichmentProvider({ simulateTimeout: true });
      await expect(timeoutProvider.enrichCompany({ domain: "timeout.com" })).rejects.toThrow(
        EnrichmentProviderError
      );
    });

    it("should simulate rate limits with HTTP 429", async () => {
      const rateLimitProvider = new MockEnrichmentProvider({ simulateRateLimit: true });
      try {
        await rateLimitProvider.enrichCompany({ domain: "ratelimit.com" });
        throw new Error("Should have thrown rate limit error");
      } catch (err: any) {
        expect(err).toBeInstanceOf(EnrichmentProviderError);
        expect(err.statusCode).toBe(429);
        expect(err.code).toBe(ErrorCode.ENRICHMENT_RATE_LIMITED);
      }
    });

    it("should simulate generic provider failure with HTTP 502", async () => {
      const failProvider = new MockEnrichmentProvider({ simulateError: true });
      try {
        await failProvider.enrichContact({ email: "error@fail.com" });
        throw new Error("Should have thrown error");
      } catch (err: any) {
        expect(err).toBeInstanceOf(EnrichmentProviderError);
        expect(err.statusCode).toBe(502);
        expect(err.code).toBe(ErrorCode.ENRICHMENT_PROVIDER_ERROR);
      }
    });
  });

  describe("Freshness Engine & Staleness Calculations", () => {
    it("should return USER_CORRECTED if field has manual override", () => {
      const status = computeFieldFreshness({
        fieldName: "industry",
        isUserOverride: true,
        fetchedAt: new Date(),
        expiresAt: new Date(Date.now() + 100000),
      });
      expect(status.status).toBe("USER_CORRECTED");
      expect(status.isFresh).toBe(false);
    });

    it("should return NOT_ENRICHED if fetchedAt is missing", () => {
      const status = computeFieldFreshness({
        fieldName: "website",
        isUserOverride: false,
      });
      expect(status.status).toBe("NOT_ENRICHED");
      expect(status.isExpired).toBe(true);
    });

    it("should return EXPIRED if current time exceeds expiresAt", () => {
      const now = new Date("2026-09-08T12:00:00.000Z");
      const status = computeFieldFreshness(
        {
          fieldName: "industry",
          isUserOverride: false,
          fetchedAt: new Date("2026-01-01T00:00:00.000Z"),
          expiresAt: new Date("2026-06-01T00:00:00.000Z"), // in the past
        },
        now
      );
      expect(status.status).toBe("EXPIRED");
      expect(status.isExpired).toBe(true);
    });

    it("should return STALE if age is between 75% and 100% of TTL", () => {
      const fetchedAt = new Date("2026-01-01T00:00:00.000Z");
      const expiresAt = new Date("2026-01-11T00:00:00.000Z"); // 10 days TTL
      // 8 days elapsed = 80% through the lifespan
      const now = new Date("2026-01-09T00:00:00.000Z");

      const status = computeFieldFreshness(
        {
          fieldName: "companySize",
          isUserOverride: false,
          fetchedAt,
          expiresAt,
        },
        now
      );
      expect(status.status).toBe("STALE");
      expect(status.isStale).toBe(true);
    });

    it("should return FRESH if age is within 75% of TTL", () => {
      const fetchedAt = new Date("2026-01-01T00:00:00.000Z");
      const expiresAt = new Date("2026-01-11T00:00:00.000Z");
      // 2 days elapsed = 20% through lifespan
      const now = new Date("2026-01-03T00:00:00.000Z");

      const status = computeFieldFreshness(
        {
          fieldName: "companySize",
          isUserOverride: false,
          fetchedAt,
          expiresAt,
        },
        now
      );
      expect(status.status).toBe("FRESH");
      expect(status.isFresh).toBe(true);
    });

    it("should clamp clock skew where fetchedAt is slightly in the future", () => {
      const now = new Date("2026-09-08T12:00:00.000Z");
      const fetchedAt = new Date("2026-09-08T12:05:00.000Z"); // 5 mins in the future
      const expiresAt = new Date("2026-10-08T12:05:00.000Z");

      const status = computeFieldFreshness(
        {
          fieldName: "website",
          isUserOverride: false,
          fetchedAt,
          expiresAt,
        },
        now
      );
      expect(status.status).toBe("FRESH");
      expect(status.isFresh).toBe(true);
    });

    it("should calculate overall freshness status accurately", () => {
      expect(computeOverallFreshness([])).toBe("NOT_ENRICHED");

      expect(
        computeOverallFreshness([
          { freshnessStatus: "FRESH" },
          { freshnessStatus: "FRESH" },
          { freshnessStatus: "USER_CORRECTED" },
        ])
      ).toBe("FRESH");

      expect(
        computeOverallFreshness([
          { freshnessStatus: "STALE" },
          { freshnessStatus: "EXPIRED" },
        ])
      ).toBe("STALE");

      expect(
        computeOverallFreshness([
          { freshnessStatus: "FRESH" },
          { freshnessStatus: "STALE" },
        ])
      ).toBe("MIXED");
    });
  });

  describe("CustomerEnrichmentService - Company Refresh", () => {
    it("should enrich company customer and propagate fields to Customer and Company", async () => {
      const now = new Date("2026-09-08T12:00:00.000Z");

      const customerRecord = {
        id: "cust_comp_1",
        organizationId: orgId,
        name: "Cyberdyne Systems",
        canonicalType: "COMPANY",
        companyId: "comp_1",
        contactId: null,
        email: "info@cyberdyne.com",
        phone: null,
        company: {
          id: "comp_1",
          name: "Cyberdyne Systems",
          website: "cyberdyne.com",
          email: "info@cyberdyne.com",
          phone: null,
          industry: null,
          companySize: null,
        },
        contact: null,
        enrichmentFields: [],
      };

      mockDb.customer.findFirst.mockResolvedValue(customerRecord);
      mockDb.customerEnrichmentField.upsert.mockResolvedValue({});
      mockDb.customer.update.mockResolvedValue({});
      mockDb.company.update.mockResolvedValue({});

      const result = await service.refreshCustomerEnrichment(orgId, "cust_comp_1", { now });

      expect(result.customerId).toBe("cust_comp_1");
      expect(result.provider).toBe("mock");
      expect(result.updatedFields.length).toBeGreaterThan(0);
      expect(result.skippedUserOverrides).toEqual([]);
      expect(mockDb.customerEnrichmentField.upsert).toHaveBeenCalled();
      expect(mockDb.company.update).toHaveBeenCalled();
    });

    it("should throw notFound if customer belongs to another tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValue(null);

      await expect(
        service.refreshCustomerEnrichment(otherOrgId, "cust_comp_1")
      ).rejects.toThrow(AppError);
    });
  });

  describe("CustomerEnrichmentService - Contact Refresh", () => {
    it("should enrich contact customer and update contact-specific fields", async () => {
      const now = new Date("2026-09-08T12:00:00.000Z");

      const customerRecord = {
        id: "cust_cont_1",
        organizationId: orgId,
        name: "Sarah Connor",
        canonicalType: "INDIVIDUAL",
        companyId: null,
        contactId: "contact_1",
        email: "sarah@resistance.org",
        phone: null,
        company: null,
        contact: {
          id: "contact_1",
          name: "Sarah Connor",
          email: "sarah@resistance.org",
          phone: null,
          position: null,
          city: null,
        },
        enrichmentFields: [],
      };

      mockDb.customer.findFirst.mockResolvedValue(customerRecord);
      mockDb.customerEnrichmentField.upsert.mockResolvedValue({});
      mockDb.customer.update.mockResolvedValue({});
      mockDb.contact.update.mockResolvedValue({});

      const result = await service.refreshCustomerEnrichment(orgId, "cust_cont_1", { now });

      expect(result.customerId).toBe("cust_cont_1");
      expect(result.updatedFields).toContain("position");
      expect(mockDb.contact.update).toHaveBeenCalled();
    });
  });

  describe("User Override Protection Invariant", () => {
    it("should strictly preserve user overrides and skip overwriting them during refresh", async () => {
      const now = new Date("2026-09-08T12:00:00.000Z");

      // Customer has a user override on 'industry' and 'companyName'
      const customerRecord = {
        id: "cust_override_1",
        organizationId: orgId,
        name: "Wayne Enterprises",
        canonicalType: "COMPANY",
        companyId: "comp_wayne",
        contactId: null,
        email: "bruce@wayne.com",
        phone: null,
        company: {
          id: "comp_wayne",
          name: "Wayne Enterprises",
          website: "wayne.com",
          industry: "Defense Contracting",
        },
        contact: null,
        enrichmentFields: [
          {
            id: "ef_1",
            fieldName: "industry",
            fieldValue: "Defense Contracting",
            isUserOverride: true,
            userOverriddenAt: new Date("2026-09-01T00:00:00.000Z"),
            fetchedAt: new Date("2026-09-01T00:00:00.000Z"),
            expiresAt: new Date("2036-09-01T00:00:00.000Z"),
          },
        ],
      };

      mockDb.customer.findFirst.mockResolvedValue(customerRecord);
      mockDb.customerEnrichmentField.upsert.mockResolvedValue({});
      mockDb.customer.update.mockResolvedValue({});
      mockDb.company.update.mockResolvedValue({});

      const result = await service.refreshCustomerEnrichment(orgId, "cust_override_1", {
        now,
        force: true, // Even with force: true, user override must never be overwritten!
      });

      expect(result.skippedUserOverrides).toContain("industry");
      expect(result.fieldResults.industry.status).toBe("SKIPPED_USER_OVERRIDE");
      expect(result.fieldResults.industry.isUserOverride).toBe(true);

      // Verify upsert was NOT called with provider's industry value
      const upsertCalls = mockDb.customerEnrichmentField.upsert.mock.calls;
      const industryUpsert = upsertCalls.find((call: any) => call[0].where.organizationId_customerId_fieldName.fieldName === "industry");
      expect(industryUpsert).toBeUndefined();
    });

    it("should mark user edits as overrides via markUserOverrides", async () => {
      mockDb.customerEnrichmentField.upsert.mockResolvedValue({});

      await service.markUserOverrides(
        orgId,
        "cust_1",
        {
          name: "Corrected Name",
          phone: "+15559876543",
          organizationId: orgId, // System key, should be ignored
        },
        "user_editor_1"
      );

      expect(mockDb.customerEnrichmentField.upsert).toHaveBeenCalledTimes(2); // name & phone, not organizationId
      const calls = mockDb.customerEnrichmentField.upsert.mock.calls;
      const nameCall = calls.find((c: any) => c[0].where.organizationId_customerId_fieldName.fieldName === "name");
      expect(nameCall[0].create.isUserOverride).toBe(true);
      expect(nameCall[0].create.overriddenById).toBe("user_editor_1");
    });
  });

  describe("Safe Partial Updates & Empty Value Protection", () => {
    it("should not overwrite existing data when provider returns empty or null fields", async () => {
      const partialProvider: EnrichmentProvider = {
        name: "partial-provider",
        enrichCompany: jest.fn().mockResolvedValue({
          provider: "partial-provider",
          fetchedAt: new Date(),
          success: true,
          fields: {
            industry: "", // Empty string
            website: null as any, // Null
            legalName: "Valid Legal Name", // Only valid field
          },
        }),
        enrichContact: jest.fn(),
      };
      enrichmentProviderRegistry.registerProvider(partialProvider);

      const customerRecord = {
        id: "cust_partial_1",
        organizationId: orgId,
        name: "Partial Corp",
        canonicalType: "COMPANY",
        companyId: "comp_part",
        contactId: null,
        company: {
          id: "comp_part",
          name: "Partial Corp",
          industry: "Existing Industry",
          website: "https://existing.com",
        },
        contact: null,
        enrichmentFields: [],
      };

      mockDb.customer.findFirst.mockResolvedValue(customerRecord);
      mockDb.customerEnrichmentField.upsert.mockResolvedValue({});
      mockDb.company.update.mockResolvedValue({});

      const result = await service.refreshCustomerEnrichment(orgId, "cust_partial_1", {
        provider: "partial-provider",
      });

      expect(result.updatedFields).toEqual(["legalName"]);
      expect(result.updatedFields).not.toContain("industry");
      expect(result.updatedFields).not.toContain("website");
    });
  });

  describe("Idempotency & Safe Refresh Behavior", () => {
    it("should skip fields that are already FRESH unless force: true is specified", async () => {
      const now = new Date("2026-09-08T12:00:00.000Z");

      const customerRecord = {
        id: "cust_fresh_1",
        organizationId: orgId,
        name: "Fresh Inc",
        canonicalType: "COMPANY",
        companyId: "comp_fresh",
        contactId: null,
        company: { id: "comp_fresh", name: "Fresh Inc" },
        contact: null,
        enrichmentFields: [
          {
            id: "ef_fresh_1",
            fieldName: "industry",
            fieldValue: "Technology",
            isUserOverride: false,
            fetchedAt: new Date("2026-09-08T00:00:00.000Z"),
            expiresAt: new Date("2026-12-08T00:00:00.000Z"), // Valid for 3 months
          },
        ],
      };

      mockDb.customer.findFirst.mockResolvedValue(customerRecord);
      mockDb.customerEnrichmentField.upsert.mockResolvedValue({});
      mockDb.company.update.mockResolvedValue({});

      // Call without force
      const resultNoForce = await service.refreshCustomerEnrichment(orgId, "cust_fresh_1", {
        now,
        force: false,
      });

      expect(resultNoForce.skippedFreshFields).toContain("industry");
      expect(resultNoForce.updatedFields).not.toContain("industry");

      // Call with force: true
      const resultWithForce = await service.refreshCustomerEnrichment(orgId, "cust_fresh_1", {
        now,
        force: true,
      });

      expect(resultWithForce.skippedFreshFields).not.toContain("industry");
      expect(resultWithForce.updatedFields).toContain("industry");
    });
  });

  describe("Provider Error Handling", () => {
    it("should throw ENRICHMENT_TIMEOUT on provider timeout", async () => {
      enrichmentProviderRegistry.registerProvider(
        new MockEnrichmentProvider({ simulateTimeout: true, name: "timeout-mock" })
      );

      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_err_1",
        organizationId: orgId,
        name: "Err Corp",
        canonicalType: "COMPANY",
        companyId: null,
        contactId: null,
        enrichmentFields: [],
      });

      await expect(
        service.refreshCustomerEnrichment(orgId, "cust_err_1", { provider: "timeout-mock" })
      ).rejects.toMatchObject({
        code: ErrorCode.ENRICHMENT_TIMEOUT,
        statusCode: 504,
      });
    });

    it("should throw ENRICHMENT_RATE_LIMITED on provider rate limit", async () => {
      enrichmentProviderRegistry.registerProvider(
        new MockEnrichmentProvider({ simulateRateLimit: true, name: "ratelimit-mock" })
      );

      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_err_2",
        organizationId: orgId,
        name: "Rate Corp",
        canonicalType: "COMPANY",
        companyId: null,
        contactId: null,
        enrichmentFields: [],
      });

      await expect(
        service.refreshCustomerEnrichment(orgId, "cust_err_2", { provider: "ratelimit-mock" })
      ).rejects.toMatchObject({
        code: ErrorCode.ENRICHMENT_RATE_LIMITED,
        statusCode: 429,
      });
    });
  });

  describe("Enrichment Status Reporting", () => {
    it("should return detailed status and overall freshness summary", async () => {
      const now = new Date("2026-09-08T12:00:00.000Z");

      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_status_1",
        organizationId: orgId,
        name: "Status Corp",
        enrichmentFields: [
          {
            id: "ef_s1",
            fieldName: "industry",
            fieldValue: "SaaS",
            provider: "mock",
            confidence: 0.95,
            isUserOverride: false,
            userOverriddenAt: null,
            fetchedAt: new Date("2026-09-07T00:00:00.000Z"),
            expiresAt: new Date("2026-10-07T00:00:00.000Z"),
          },
          {
            id: "ef_s2",
            fieldName: "phone",
            fieldValue: "+1234567890",
            provider: "manual",
            confidence: 1.0,
            isUserOverride: true,
            userOverriddenAt: new Date("2026-09-05T00:00:00.000Z"),
            fetchedAt: new Date("2026-09-05T00:00:00.000Z"),
            expiresAt: new Date("2036-09-05T00:00:00.000Z"),
          },
        ],
      });

      const status = await service.getCustomerEnrichmentStatus(orgId, "cust_status_1", now);

      expect(status.customerId).toBe("cust_status_1");
      expect(status.overallFreshness).toBe("FRESH");
      expect(status.summary.totalEnrichedFields).toBe(2);
      expect(status.summary.freshFields).toBe(1);
      expect(status.summary.userOverriddenFields).toBe(1);
    });
  });

  describe("Merge Survivorship Reconciliation", () => {
    it("should reconcile enrichment records during customer merge cleanly", async () => {
      const survivorId = "cust_survivor";
      const loserId = "cust_loser";

      const survivorFields = [
        {
          id: "sf_1",
          organizationId: orgId,
          customerId: survivorId,
          fieldName: "name",
          fieldValue: "Survivor Preferred Name",
          isUserOverride: true, // Survivor has user override
          fetchedAt: new Date("2026-09-01T00:00:00.000Z"),
          expiresAt: new Date("2036-09-01T00:00:00.000Z"),
        },
        {
          id: "sf_2",
          organizationId: orgId,
          customerId: survivorId,
          fieldName: "industry",
          fieldValue: "Old Industry",
          isUserOverride: false,
          fetchedAt: new Date("2026-08-01T00:00:00.000Z"), // Older
          expiresAt: new Date("2026-11-01T00:00:00.000Z"),
        },
      ];

      const loserFields = [
        {
          id: "lf_1",
          organizationId: orgId,
          customerId: loserId,
          fieldName: "name",
          fieldValue: "Loser Name",
          isUserOverride: false,
          fetchedAt: new Date("2026-09-02T00:00:00.000Z"),
          expiresAt: new Date("2026-12-02T00:00:00.000Z"),
        },
        {
          id: "lf_2",
          organizationId: orgId,
          customerId: loserId,
          fieldName: "industry",
          fieldValue: "New Fresher Industry",
          isUserOverride: false,
          fetchedAt: new Date("2026-09-05T00:00:00.000Z"), // Fresher!
          expiresAt: new Date("2026-12-05T00:00:00.000Z"),
        },
        {
          id: "lf_3",
          organizationId: orgId,
          customerId: loserId,
          fieldName: "companySize",
          fieldValue: "50-200",
          isUserOverride: false,
          fetchedAt: new Date("2026-09-05T00:00:00.000Z"),
          expiresAt: new Date("2026-12-05T00:00:00.000Z"),
        },
      ];

      const mockTx = {
        customerEnrichmentField: {
          findMany: jest.fn().mockImplementation(({ where }: any) => {
            if (where.customerId === survivorId) return Promise.resolve(survivorFields);
            return Promise.resolve(loserFields);
          }),
          update: jest.fn().mockResolvedValue({}),
          delete: jest.fn().mockResolvedValue({}),
        },
      };

      await service.repointEnrichmentOnMerge(mockTx, orgId, survivorId, [loserId]);

      // 1. sf_1 is user override -> lf_1 must be deleted, sf_1 not modified
      expect(mockTx.customerEnrichmentField.delete).toHaveBeenCalledWith({ where: { id: "lf_1" } });

      // 2. lf_2 is fresher than sf_2 -> sf_2 updated with lf_2 data, lf_2 deleted
      expect(mockTx.customerEnrichmentField.update).toHaveBeenCalledWith({
        where: { id: "sf_2" },
        data: expect.objectContaining({
          fieldValue: "New Fresher Industry",
        }),
      });
      expect(mockTx.customerEnrichmentField.delete).toHaveBeenCalledWith({ where: { id: "lf_2" } });

      // 3. lf_3 does not exist on survivor -> repointed to survivorId
      expect(mockTx.customerEnrichmentField.update).toHaveBeenCalledWith({
        where: { id: "lf_3" },
        data: { customerId: survivorId },
      });
    });
  });
});
