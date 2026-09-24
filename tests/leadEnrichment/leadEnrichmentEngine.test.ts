import { LeadEnrichmentService } from "../../src/services/lead/leadEnrichment.service";
import { LeadEnrichmentAdapter } from "../../src/services/lead/enrichment/leadEnrichmentAdapter";
import { enrichmentProviderRegistry } from "../../src/services/customerEnrichment/enrichmentProvider.interface";
import { MockEnrichmentProvider } from "../../src/services/customerEnrichment/mockEnrichmentProvider";
import { AppError } from "../../src/shared/error";

describe("Lead Enrichment Engine Unit Tests", () => {
  const orgA = "org_lead_enrich_a";
  const orgB = "org_lead_enrich_b";

  let service: LeadEnrichmentService;
  let mockDb: any;
  let adapter: LeadEnrichmentAdapter;

  const baseLead = {
    id: "lead_001",
    organizationId: orgA,
    name: "Bruce Wayne",
    email: "bruce@wayneenterprises.com",
    phone: "+15550199",
    company: "Wayne Enterprises",
    industry: null,
    companySize: null,
    jobTitle: null,
    city: null,
    state: null,
    country: null,
    pinCode: null,
    territory: null,
    enrichmentFields: [],
    activities: [],
  };

  beforeEach(() => {
    enrichmentProviderRegistry.registerProvider(new MockEnrichmentProvider(), true);
    adapter = new LeadEnrichmentAdapter();

    mockDb = {
      lead: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      leadEnrichmentField: {
        upsert: jest.fn(),
        findFirst: jest.fn(),
      },
      leadActivity: {
        create: jest.fn().mockResolvedValue({ id: "act_101", createdAt: new Date(), type: "UPDATED" }),
        findFirst: jest.fn(),
      },
      leadSignal: {
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: "sig_101" }),
      },
      leadSignalEvent: {
        upsert: jest.fn().mockResolvedValue({ id: "evt_101" }),
      },
      $transaction: jest.fn(async (cb: any) => {
        if (typeof cb === "function") return cb(mockDb);
        return Promise.all(cb);
      }),
    };

    service = new LeadEnrichmentService(mockDb as any, adapter);
  });

  it("should enrich empty lead fields with high-confidence provider values", async () => {
    mockDb.lead.findFirst.mockResolvedValueOnce({
      ...baseLead,
      enrichmentFields: [],
    });

    const result = await service.enrichLead(orgA, "lead_001");

    expect(result.leadId).toBe("lead_001");
    expect(result.provider).toBe("mock");
    expect(result.enrichedFieldsCount).toBeGreaterThan(0);
    expect(mockDb.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "lead_001" },
        data: expect.objectContaining({
          company: expect.any(String),
          industry: expect.any(String),
          companySize: expect.any(String),
        }),
      })
    );
    expect(mockDb.leadEnrichmentField.upsert).toHaveBeenCalled();
  });

  it("should perform non-destructive partial enrichment without wiping omitted fields", async () => {
    const partialMock = new MockEnrichmentProvider();
    partialMock.setSimulationOptions({ simulatePartialResponse: true });
    enrichmentProviderRegistry.registerProvider(partialMock, true);

    mockDb.lead.findFirst.mockResolvedValueOnce({
      ...baseLead,
      jobTitle: "Existing CEO",
      enrichmentFields: [],
    });

    const result = await service.enrichLead(orgA, "lead_001");

    expect(result.enrichedFieldsCount).toBeGreaterThan(0);
    // Verified that omitted fields were not included in the update data
    const updateCall = mockDb.lead.update.mock.calls[0][0];
    expect(updateCall.data.city).toBeUndefined();
    expect(updateCall.data.companySize).toBeUndefined();
    expect(updateCall.data.country).toBeUndefined();
  });

  it("should strictly preserve user-overridden fields and not overwrite them", async () => {
    const overriddenField = {
      id: "ef_override_1",
      organizationId: orgA,
      leadId: "lead_001",
      fieldName: "company",
      fieldValue: "Wayne Global Industries (Custom)",
      provider: "manual_override",
      confidence: 1.0,
      isUserOverride: true,
      userOverriddenAt: new Date(),
      overriddenById: "user_001",
      fetchedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000 * 365),
    };

    mockDb.lead.findFirst.mockResolvedValueOnce({
      ...baseLead,
      company: "Wayne Global Industries (Custom)",
      enrichmentFields: [overriddenField],
    });

    const result = await service.enrichLead(orgA, "lead_001");

    expect(result.skippedUserOverrides).toContain("company");
    const updateCall = mockDb.lead.update.mock.calls[0][0];
    expect(updateCall.data.company).toBeUndefined();
  });

  it("should reuse fresh cached fields and skip provider call when not forced", async () => {
    const freshField = {
      id: "ef_fresh_1",
      organizationId: orgA,
      leadId: "lead_001",
      fieldName: "company",
      fieldValue: "Wayne Enterprises",
      provider: "mock",
      confidence: 0.95,
      isUserOverride: false,
      fetchedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000 * 30), // 30 days in future
    };

    mockDb.lead.findFirst.mockResolvedValueOnce({
      ...baseLead,
      enrichmentFields: [freshField],
    });

    const spyFetch = jest.spyOn(adapter, "fetchEnrichment");

    const result = await service.enrichLead(orgA, "lead_001", {
      force: false,
      fields: ["company"],
    });

    expect(spyFetch).not.toHaveBeenCalled();
    expect(result.enrichedFieldsCount).toBe(1);
    expect(result.fields.company).toBe("Wayne Enterprises");
  });

  it("should call provider when force=true even if fields are fresh", async () => {
    const freshField = {
      id: "ef_fresh_1",
      organizationId: orgA,
      leadId: "lead_001",
      fieldName: "company",
      fieldValue: "Wayne Enterprises",
      provider: "mock",
      confidence: 0.95,
      isUserOverride: false,
      fetchedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000 * 30),
    };

    mockDb.lead.findFirst.mockResolvedValueOnce({
      ...baseLead,
      enrichmentFields: [freshField],
    });

    const spyFetch = jest.spyOn(adapter, "fetchEnrichment");

    await service.enrichLead(orgA, "lead_001", {
      force: true,
      fields: ["company"],
    });

    expect(spyFetch).toHaveBeenCalled();
  });

  it("should reject enrichment if lead has active doNotContact restriction", async () => {
    mockDb.lead.findFirst.mockResolvedValueOnce({
      ...baseLead,
      enrichmentFields: [],
    });

    mockDb.leadActivity.findFirst.mockResolvedValueOnce({
      id: "act_created",
      leadId: "lead_001",
      type: "CREATED",
      metadata: {
        consent: {
          consentGiven: false,
          doNotContact: true,
        },
      },
    });

    await expect(service.enrichLead(orgA, "lead_001")).rejects.toThrow(AppError);
  });

  it("should reject cross-tenant lead enrichment with 404", async () => {
    mockDb.lead.findFirst.mockResolvedValueOnce(null);

    await expect(service.enrichLead(orgB, "lead_001")).rejects.toThrow(AppError);
  });

  it("should allow setting manual user override and lock field", async () => {
    mockDb.lead.findFirst.mockResolvedValue({
      ...baseLead,
      enrichmentFields: [],
    });

    mockDb.lead.update.mockResolvedValueOnce({
      ...baseLead,
      industry: "Clean Energy",
    });

    const overrideRes = await service.setUserOverride(
      orgA,
      "lead_001",
      "industry",
      "Clean Energy",
      "usr_admin"
    );

    expect(overrideRes.fieldName).toBe("industry");
    expect(overrideRes.fieldValue).toBe("Clean Energy");
    expect(overrideRes.isUserOverride).toBe(true);
    expect(overrideRes.freshnessStatus).toBe("USER_CORRECTED");
    expect(mockDb.leadSignalEvent.upsert).toHaveBeenCalled();
  });
});
