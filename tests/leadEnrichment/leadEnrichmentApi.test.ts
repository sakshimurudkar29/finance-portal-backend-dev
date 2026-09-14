import request from "supertest";
import { app } from "../../src/app";
import { signAccessToken } from "../../src/middleware/auth";
import { prisma } from "../../src/lib/prisma";
import { enrichmentProviderRegistry } from "../../src/services/customerEnrichment/enrichmentProvider.interface";
import { MockEnrichmentProvider } from "../../src/services/customerEnrichment/mockEnrichmentProvider";

describe("Lead Enrichment REST API Integration Tests", () => {
  const orgA = "org_enrich_api_1";
  const orgB = "org_enrich_api_2";

  const adminToken = signAccessToken({
    userId: "user_enrich_admin",
    role: "ADMIN",
    organizationId: orgA,
  });

  const orgBToken = signAccessToken({
    userId: "user_org_b",
    role: "ADMIN",
    organizationId: orgB,
  });

  const sampleLead = {
    id: "lead_api_enrich_1",
    organizationId: orgA,
    name: "Tony Stark",
    email: "tony@starkindustries.com",
    phone: "+15551234",
    company: "Stark Industries",
    industry: null,
    companySize: null,
    jobTitle: null,
    city: null,
    state: null,
    country: null,
    pinCode: null,
    territory: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    enrichmentFields: [],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    enrichmentProviderRegistry.registerProvider(new MockEnrichmentProvider(), true);

    jest.spyOn(prisma, "$transaction").mockImplementation(async (cb: any) => {
      if (typeof cb === "function") return cb(prisma);
      return Promise.all(cb);
    });

    jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
      if (where.id === "user_enrich_admin") {
        return {
          id: "user_enrich_admin",
          isActive: true,
          isSuspended: false,
          organizationId: orgA,
          role: "ADMIN",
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
      if (where.id === "lead_api_enrich_1" && where.organizationId === orgA) {
        return sampleLead as any;
      }
      return null;
    });

    jest.spyOn(prisma.lead, "update").mockResolvedValue(sampleLead as any);
    jest.spyOn(prisma.leadEnrichmentField, "upsert").mockResolvedValue({} as any);
    jest.spyOn(prisma.leadActivity, "create").mockResolvedValue({
      id: "act_enrich_1",
      createdAt: new Date(),
      type: "UPDATED",
    } as any);
    jest.spyOn(prisma.leadActivity, "findFirst").mockResolvedValue(null);
    jest.spyOn(prisma.leadSignal, "findUnique").mockResolvedValue(null);
    jest.spyOn(prisma.leadSignal, "create").mockResolvedValue({ id: "sig_1" } as any);
    jest.spyOn(prisma.leadSignalEvent, "upsert").mockResolvedValue({ id: "evt_1" } as any);
  });

  describe("POST /leads/:id/enrichment", () => {
    it("should reject request without bearer authorization with 401", async () => {
      const res = await request(app).post("/leads/lead_api_enrich_1/enrichment");
      expect(res.status).toBe(401);
    });

    it("should return 404 when lead belongs to another organization", async () => {
      const res = await request(app)
        .post("/leads/lead_api_enrich_1/enrichment")
        .set("Authorization", `Bearer ${orgBToken}`)
        .send({});

      expect(res.status).toBe(404);
    });

    it("should successfully trigger enrichment and return 200 with enriched fields", async () => {
      const res = await request(app)
        .post("/leads/lead_api_enrich_1/enrichment")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ force: true });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.leadId).toBe("lead_api_enrich_1");
      expect(res.body.data.provider).toBe("mock");
      expect(res.body.data.enrichedFieldsCount).toBeGreaterThan(0);
    });

    it("should also work seamlessly on /api/leads/:id/enrichment alias", async () => {
      const res = await request(app)
        .post("/api/leads/lead_api_enrich_1/enrichment")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ force: true });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe("GET /leads/:id/enrichment-status", () => {
    it("should return 200 with field freshness details", async () => {
      const res = await request(app)
        .get("/leads/lead_api_enrich_1/enrichment-status")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.leadId).toBe("lead_api_enrich_1");
      expect(res.body.data.overallFreshness).toBeDefined();
      expect(Array.isArray(res.body.data.fields)).toBe(true);
    });
  });

  describe("POST /leads/:id/enrichment/override", () => {
    it("should successfully set user override on field and return 200", async () => {
      const res = await request(app)
        .post("/leads/lead_api_enrich_1/enrichment/override")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          fieldName: "industry",
          fieldValue: "Defense Technology",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.fieldName).toBe("industry");
      expect(res.body.data.isUserOverride).toBe(true);
    });

    it("should reject invalid fieldName with 400", async () => {
      const res = await request(app)
        .post("/leads/lead_api_enrich_1/enrichment/override")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          fieldName: "unsupportedNonExistentField",
          fieldValue: "Some value",
        });

      expect(res.status).toBe(400);
    });
  });
});
