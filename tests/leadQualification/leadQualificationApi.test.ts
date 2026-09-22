import request from "supertest";
import { app } from "../../src/app";
import { signAccessToken } from "../../src/middleware/auth";
import { prisma } from "../../src/lib/prisma";
import { enrichmentProviderRegistry } from "../../src/services/customerEnrichment/enrichmentProvider.interface";
import { MockEnrichmentProvider } from "../../src/services/customerEnrichment/mockEnrichmentProvider";
import * as leadScoreConfig from "../../src/services/leadScoreConfig.service";

describe("Lead Qualification & Intelligence REST API Integration Tests", () => {
  const orgA = "org_qual_api_1";
  const orgB = "org_qual_api_2";

  const adminToken = signAccessToken({
    userId: "user_qual_admin",
    role: "ADMIN",
    organizationId: orgA,
  });

  const salesUserToken = signAccessToken({
    userId: "user_sales_1",
    role: "SALES_USER",
    organizationId: orgA,
  });

  const orgBToken = signAccessToken({
    userId: "user_org_b",
    role: "ADMIN",
    organizationId: orgB,
  });

  const sampleLead = {
    id: "lead_api_qual_1",
    organizationId: orgA,
    name: "Steve Rogers",
    email: "steve@avengers.org",
    phone: "+15551941",
    company: "Shield Operations",
    industry: "defense",
    companySize: "500-1000",
    jobTitle: "Captain",
    city: "Brooklyn",
    state: "NY",
    country: "USA",
    budget: 50000,
    source: "FORMS",
    status: "NEW",
    assignedToId: "user_sales_1",
    createdAt: new Date(),
    updatedAt: new Date(),
    activities: [],
    signals: [],
    enrichmentFields: [],
    followUps: [],
    qualifications: [],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    enrichmentProviderRegistry.registerProvider(new MockEnrichmentProvider(), true);

    jest.spyOn(prisma, "$transaction").mockImplementation(async (cb: any) => {
      if (typeof cb === "function") return cb(prisma);
      return Promise.all(cb);
    });

    jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
      if (where.id === "user_qual_admin") {
        return {
          id: "user_qual_admin",
          isActive: true,
          isSuspended: false,
          organizationId: orgA,
          role: "ADMIN",
        } as any;
      }
      if (where.id === "user_sales_1") {
        return {
          id: "user_sales_1",
          isActive: true,
          isSuspended: false,
          organizationId: orgA,
          role: "SALES_USER",
        } as any;
      }
      if (where.id === "user_org_b") {
        return {
          id: "user_org_b",
          isActive: true,
          isSuspended: false,
          organizationId: orgB,
          role: "ADMIN",
        } as any;
      }
      return null;
    });

    jest.spyOn(prisma.lead, "findFirst").mockImplementation(async ({ where }: any) => {
      if (where.id === "lead_api_qual_1" && where.organizationId === orgA) {
        return sampleLead as any;
      }
      return null;
    });

    jest.spyOn(prisma.leadQualification, "create").mockImplementation(async ({ data }: any) => ({
      id: "qual_101",
      ...data,
      factors: data.factors,
      reasons: data.reasons,
      evidence: data.evidence,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    jest.spyOn(prisma.leadQualification, "findFirst").mockResolvedValue(null);
    jest.spyOn(prisma.leadActivity, "create").mockResolvedValue({ id: "act_101", createdAt: new Date() } as any);
    jest.spyOn(prisma.leadActivity, "findFirst").mockResolvedValue(null);
    jest.spyOn(prisma.leadSignal, "findUnique").mockResolvedValue(null);
    jest.spyOn(prisma.leadSignal, "create").mockResolvedValue({ id: "sig_101" } as any);
    jest.spyOn(prisma.leadSignalEvent, "upsert").mockResolvedValue({ id: "evt_101" } as any);

    jest.spyOn(leadScoreConfig, "getActiveConfig").mockResolvedValue({
      id: "cfg_1",
      organizationId: orgA,
      version: 1,
      isActive: true,
      sourceWeights: {},
      statusWeights: {},
      icpCriteria: {
        industry: { weight: 20, values: ["defense", "operations"] },
        size: { weight: 20, values: ["500-1000"] },
        title: { weight: 20, values: ["captain", "lead"] },
        budget: { weight: 20, min: 10000 },
      },
    } as any);
  });

  describe("POST /leads/:id/qualify", () => {
    it("should reject request without bearer authorization with 401", async () => {
      const res = await request(app).post("/leads/lead_api_qual_1/qualify");
      expect(res.status).toBe(401);
    });

    it("should return 404 when lead belongs to another organization", async () => {
      const res = await request(app)
        .post("/leads/lead_api_qual_1/qualify")
        .set("Authorization", `Bearer ${orgBToken}`)
        .send({});

      expect(res.status).toBe(404);
    });

    it("should calculate qualification score and return 200", async () => {
      const res = await request(app)
        .post("/leads/lead_api_qual_1/qualify")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ forceRecalculate: true });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.leadId).toBe("lead_api_qual_1");
      expect(res.body.data.status).toMatch(/QUALIFIED|UNQUALIFIED|REVIEW_NEEDED/);
      expect(typeof res.body.data.score).toBe("number");
      expect(Array.isArray(res.body.data.factors)).toBe(true);
      expect(Array.isArray(res.body.data.evidence)).toBe(true);
    });
  });

  describe("GET /leads/:id/intelligence", () => {
    it("should return unified lead intelligence DTO with 200", async () => {
      const res = await request(app)
        .get("/leads/lead_api_qual_1/intelligence")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const data = res.body.data;
      expect(data.leadId).toBe("lead_api_qual_1");
      expect(data.qualification).toBeDefined();
      expect(data.intent).toBeDefined();
      expect(data.fit).toBeDefined();
      expect(data.engagement).toBeDefined();
      expect(data.confidence).toBeGreaterThan(0);
      expect(Array.isArray(data.factors)).toBe(true);
      expect(Array.isArray(data.reasons)).toBe(true);
      expect(Array.isArray(data.evidence)).toBe(true);
      expect(Array.isArray(data.enrichment)).toBe(true);
    });
  });

  describe("POST /leads/:id/qualification/override", () => {
    it("should reject override request from restricted user with 403", async () => {
      const res = await request(app)
        .post("/leads/lead_api_qual_1/qualification/override")
        .set("Authorization", `Bearer ${salesUserToken}`)
        .send({
          status: "QUALIFIED",
          reason: "Sales rep personal judgment",
        });

      expect(res.status).toBe(403);
    });

    it("should allow manager/admin to manually override qualification with 200", async () => {
      const res = await request(app)
        .post("/leads/lead_api_qual_1/qualification/override")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          status: "QUALIFIED",
          reason: "Approved enterprise pilot program signed offline.",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("QUALIFIED");
      expect(res.body.data.isManualOverride).toBe(true);
      expect(res.body.data.overrideReason).toContain("offline");
    });

    it("should reject invalid status with 400", async () => {
      const res = await request(app)
        .post("/leads/lead_api_qual_1/qualification/override")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          status: "INVALID_STATUS_XYZ",
          reason: "Some reason",
        });

      expect(res.status).toBe(400);
    });
  });
});
