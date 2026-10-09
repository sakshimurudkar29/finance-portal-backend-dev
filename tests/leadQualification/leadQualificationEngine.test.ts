import { LeadQualificationService } from "../../src/services/lead/leadQualification.service";
import * as customerResolution from "../../src/services/customerResolutionService";
import * as leadScoreConfig from "../../src/services/leadScoreConfig.service";

describe("Lead Qualification Engine Unit Tests", () => {
  const orgId = "org_qual_engine_1";
  let service: LeadQualificationService;
  let mockDb: any;

  const sampleLead = {
    id: "lead_qual_001",
    organizationId: orgId,
    name: "Pepper Potts",
    email: "pepper@stark.com",
    phone: "+15559876",
    company: "Stark Industries",
    industry: "defense",
    companySize: "1000+",
    jobTitle: "Chief Executive Officer",
    city: "New York",
    state: "NY",
    country: "USA",
    budget: 85000,
    source: "FORMS",
    status: "NEW",
    createdAt: new Date(),
    activities: [
      {
        id: "act_create_1",
        type: "CREATED",
        message: "Lead created via FORMS",
        createdAt: new Date(),
        metadata: { channel: "FORMS" },
      },
      {
        id: "act_note_1",
        type: "NOTE_ADDED",
        message: "Prospect asked for urgent enterprise contract terms",
        createdAt: new Date(),
        metadata: {},
      },
    ],
    signals: [
      {
        id: "sig_1",
        source: "WEBHOOK",
        eventType: "DEMO.REQUESTED",
        occurredAt: new Date(),
        payload: { demoRequests: 2, pricingChecks: 3 },
      },
    ],
    enrichmentFields: [
      {
        id: "ef_1",
        fieldName: "industry",
        fieldValue: "Defense Technology",
        provider: "mock",
        confidence: 0.95,
        fetchedAt: new Date(),
      },
    ],
    followUps: [],
    qualifications: [],
  };

  beforeEach(() => {
    jest.clearAllMocks();

    mockDb = {
      lead: {
        findFirst: jest.fn(),
      },
      leadQualification: {
        create: jest.fn().mockImplementation(async ({ data }: any) => ({
          id: "qual_rec_1",
          ...data,
        })),
        findFirst: jest.fn(),
      },
      leadActivity: {
        create: jest.fn().mockResolvedValue({ id: "act_qual_1", createdAt: new Date(), type: "STATUS_CHANGED" }),
      },
      leadSignal: {
        findUnique: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: "sig_qual_1" }),
      },
      leadSignalEvent: {
        upsert: jest.fn().mockResolvedValue({ id: "evt_qual_1" }),
      },
      $transaction: jest.fn(async (cb: any) => {
        if (typeof cb === "function") return cb(mockDb);
        return Promise.all(cb);
      }),
    };

    service = new LeadQualificationService(mockDb as any);

    jest.spyOn(leadScoreConfig, "getActiveConfig").mockResolvedValue({
      id: "cfg_1",
      organizationId: orgId,
      version: 1,
      isActive: true,
      sourceWeights: {},
      statusWeights: {},
      icpCriteria: {
        industry: { weight: 20, values: ["defense", "technology", "software"] },
        size: { weight: 20, values: ["1000+", "enterprise"] },
        title: { weight: 20, values: ["ceo", "executive", "vp", "director"] },
        budget: { weight: 20, min: 20000 },
      },
    } as any);
  });

  it("should qualify high-fit, high-intent lead with explainable factors and high score", async () => {
    mockDb.lead.findFirst.mockResolvedValueOnce(sampleLead);

    jest.spyOn(customerResolution, "resolveCustomerIdentity").mockResolvedValueOnce({
      matched: true,
      customerId: "cust_canonical_99",
      identityConfidence: 0.95,
      matchReasons: ["EMAIL"],
      canonicalType: null,
      ownerId: null,
      lifecycleState: null,
      isAmbiguous: false,
      customer: {
        id: "cust_canonical_99",
        name: "Stark Industries Corp",
        createdAt: new Date(),
      } as any,
    });

    const result = await service.qualifyLead(orgId, "lead_qual_001");

    expect(result.leadId).toBe("lead_qual_001");
    expect(result.status).toBe("QUALIFIED");
    expect(result.score).toBeGreaterThan(60);
    expect(result.fitScore).toBeGreaterThan(50);
    expect(result.intentLevel).toMatch(/HIGH|VERY_HIGH/);
    expect(result.confidence).toBeGreaterThanOrEqual(0.7);

    // Verify explainable factors and real evidence references
    expect(result.factors.length).toBeGreaterThan(3);
    const fitFactor = result.factors.find((f) => f.factorId.startsWith("fit."));
    expect(fitFactor).toBeDefined();
    expect(fitFactor?.explanation).toContain("matches");

    const customerMatchEvidence = result.evidence.find((e) => e.type === "CUSTOMER_MATCH");
    expect(customerMatchEvidence).toBeDefined();
    expect(customerMatchEvidence?.id).toBe("cust_canonical_99");
  });

  it("should evaluate low-fit, zero-intent lead as UNQUALIFIED", async () => {
    const lowFitLead = {
      ...sampleLead,
      company: "Small Corner Store",
      industry: "Retail Convenience",
      companySize: "1-5",
      jobTitle: "Cashier",
      budget: 50,
      activities: [],
      signals: [],
      enrichmentFields: [],
    };

    mockDb.lead.findFirst.mockResolvedValueOnce(lowFitLead);

    jest.spyOn(customerResolution, "resolveCustomerIdentity").mockResolvedValueOnce({
      matched: false,
      customerId: null,
      identityConfidence: 0,
      matchReasons: [],
      canonicalType: null,
      ownerId: null,
      lifecycleState: null,
      isAmbiguous: false,
    });

    const result = await service.qualifyLead(orgId, "lead_qual_001");

    expect(result.status).toBe("UNQUALIFIED");
    expect(result.score).toBeLessThan(40);
  });

  it("should flag lead with active doNotContact restriction as UNQUALIFIED regardless of score", async () => {
    const doNotContactLead = {
      ...sampleLead,
      activities: [
        {
          id: "act_dnc",
          type: "CREATED",
          createdAt: new Date(),
          metadata: {
            consent: {
              consentGiven: false,
              doNotContact: true,
            },
          },
        },
      ],
    };

    mockDb.lead.findFirst.mockResolvedValueOnce(doNotContactLead);

    const result = await service.qualifyLead(orgId, "lead_qual_001");

    expect(result.status).toBe("UNQUALIFIED");
    expect(result.reasons).toEqual(expect.arrayContaining([expect.stringContaining("doNotContact")]));
  });

  it("should allow manual qualification override and preserve audit reason and user ID", async () => {
    mockDb.lead.findFirst.mockResolvedValue({
      ...sampleLead,
      qualifications: [{ score: 75, fitScore: 70, intentScore: 60, engagementScore: 60, intentLevel: "HIGH" }],
    });

    const result = await service.overrideQualification(
      orgId,
      "lead_qual_001",
      {
        status: "QUALIFIED",
        reason: "Met in person at corporate gala, CEO confirmed buying timeline.",
      },
      "usr_executive"
    );

    expect(result.status).toBe("QUALIFIED");
    expect(result.isManualOverride).toBe(true);
    expect(result.overriddenById).toBe("usr_executive");
    expect(result.overrideReason).toContain("corporate gala");
    expect(mockDb.leadSignalEvent.upsert).toHaveBeenCalled();
  });

  it("should preserve manual override on subsequent automatic qualification runs", async () => {
    const existingManualOverride = {
      id: "qual_manual_1",
      leadId: "lead_qual_001",
      organizationId: orgId,
      status: "QUALIFIED",
      score: 90,
      fitScore: 85,
      intentScore: 80,
      engagementScore: 70,
      confidence: 1.0,
      intentLevel: "HIGH",
      factors: [],
      reasons: ["Manual override by manager"],
      evidence: [],
      isManualOverride: true,
      overriddenById: "usr_manager",
      overrideReason: "Direct deal closing",
      overriddenAt: new Date(),
      modelVersion: "1.0.0-manual",
      calculatedAt: new Date(),
    };

    mockDb.lead.findFirst.mockResolvedValueOnce({
      ...sampleLead,
      qualifications: [existingManualOverride],
    });

    const result = await service.qualifyLead(orgId, "lead_qual_001", { forceRecalculate: false });

    expect(result.status).toBe("QUALIFIED");
    expect(result.isManualOverride).toBe(true);
    expect(mockDb.leadQualification.create).not.toHaveBeenCalled();
  });
});
