import request from "supertest";
import { app } from "../src/app";
import { signAccessToken } from "../src/middleware/auth";
import { prisma } from "../src/lib/prisma";
import { enrichmentProviderRegistry } from "../src/services/customerEnrichment/enrichmentProvider.interface";
import { MockEnrichmentProvider } from "../src/services/customerEnrichment/mockEnrichmentProvider";

describe("Customer Enrichment & Field Freshness REST API Integration Tests", () => {
  const orgA = "org_enrich_api_a";
  const orgB = "org_enrich_api_b";

  const tokenOrgA = signAccessToken({
    userId: "user_enrich_1",
    role: "ADMIN",
    organizationId: orgA,
  });

  const tokenOrgB = signAccessToken({
    userId: "user_enrich_2",
    role: "ADMIN",
    organizationId: orgB,
  });

  const sampleCustomer = {
    id: "cust_enrich_1",
    organizationId: orgA,
    name: "Wayne Enterprises",
    canonicalType: "COMPANY",
    companyId: "comp_w1",
    contactId: null,
    company: {
      id: "comp_w1",
      name: "Wayne Enterprises",
      website: "https://wayneenterprises.com",
      email: "contact@wayneenterprises.com",
      phone: "+18005559296",
      industry: "Defense & Aeronautics",
      companySize: "10,000+",
    },
    contact: null,
    enrichmentFields: [
      {
        id: "ef_1",
        organizationId: orgA,
        customerId: "cust_enrich_1",
        fieldName: "industry",
        fieldValue: "Defense & Aeronautics",
        provider: "manual",
        confidence: 1.0,
        isUserOverride: true,
        userOverriddenAt: new Date(),
        overriddenById: "user_enrich_1",
        fetchedAt: new Date(),
        expiresAt: new Date(Date.now() + 10 * 365 * 86400000),
      },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    enrichmentProviderRegistry.registerProvider(new MockEnrichmentProvider());

    jest.spyOn(prisma, "$transaction").mockImplementation(async (cb: any) => cb(prisma));
    jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
      if (where.id === "user_enrich_1") {
        return { id: "user_enrich_1", isActive: true, isSuspended: false, organizationId: orgA } as any;
      }
      if (where.id === "user_enrich_2") {
        return { id: "user_enrich_2", isActive: true, isSuspended: false, organizationId: orgB } as any;
      }
      if (where.id === "user_no_org") {
        return { id: "user_no_org", isActive: true, isSuspended: false, organizationId: null } as any;
      }
      return null;
    });

    jest.spyOn(prisma.customer, "findFirst").mockImplementation(async ({ where }: any) => {
      if (where.id === "cust_enrich_1" && where.organizationId === orgA) {
        return sampleCustomer as any;
      }
      return null;
    });

    jest.spyOn(prisma.customerEnrichmentField, "upsert").mockResolvedValue({} as any);
    jest.spyOn(prisma.customer, "update").mockResolvedValue(sampleCustomer as any);
    jest.spyOn(prisma.company, "update").mockResolvedValue({} as any);
    jest.spyOn(prisma.contact, "update").mockResolvedValue({} as any);
  });

  describe("Authentication and Organization Context", () => {
    it("should return 401 when no authorization token is provided", async () => {
      const res = await request(app).post("/api/customers/cust_enrich_1/enrichment/refresh");
      expect(res.status).toBe(401);
    });

    it("should return 403 when user has no organizationId in token", async () => {
      const tokenNoOrg = signAccessToken({
        userId: "user_no_org",
        role: "ADMIN",
        organizationId: null as any,
      });

      const res = await request(app)
        .post("/api/customers/cust_enrich_1/enrichment/refresh")
        .set("Authorization", `Bearer ${tokenNoOrg}`);
      expect(res.status).toBe(403);
    });
  });

  describe("POST /api/customers/:id/enrichment/refresh", () => {
    it("should successfully refresh enrichment and return typed result", async () => {
      const res = await request(app)
        .post("/api/customers/cust_enrich_1/enrichment/refresh")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({ force: true });

      expect(res.status).toBe(200);
      expect(res.body.customerId).toBe("cust_enrich_1");
      expect(res.body.provider).toBe("mock");
      expect(Array.isArray(res.body.updatedFields)).toBe(true);
      expect(res.body.skippedUserOverrides).toContain("industry");
      expect(res.body.fieldResults).toBeDefined();
      expect(res.body.fieldResults.industry.status).toBe("SKIPPED_USER_OVERRIDE");
    });

    it("should return 404 when customer does not exist", async () => {
      const res = await request(app)
        .post("/api/customers/non_existent_cust/enrichment/refresh")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(404);
      expect(res.body.error).toBeDefined();
    });

    it("should enforce tenant isolation (returns 404 for customer in another tenant)", async () => {
      // cust_enrich_1 belongs to orgA, request with orgB's token
      const res = await request(app)
        .post("/api/customers/cust_enrich_1/enrichment/refresh")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
    });

    it("should map provider timeout to 504 Gateway Timeout", async () => {
      enrichmentProviderRegistry.registerProvider(
        new MockEnrichmentProvider({ simulateTimeout: true, name: "timeout-test" })
      );

      const res = await request(app)
        .post("/api/customers/cust_enrich_1/enrichment/refresh")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({ provider: "timeout-test" });

      expect(res.status).toBe(504);
    });

    it("should map provider rate limit to 429 Too Many Requests", async () => {
      enrichmentProviderRegistry.registerProvider(
        new MockEnrichmentProvider({ simulateRateLimit: true, name: "ratelimit-test" })
      );

      const res = await request(app)
        .post("/api/customers/cust_enrich_1/enrichment/refresh")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({ provider: "ratelimit-test" });

      expect(res.status).toBe(429);
    });
  });

  describe("GET /api/customers/:id/enrichment-status", () => {
    it("should return enrichment status and freshness summary", async () => {
      const res = await request(app)
        .get("/api/customers/cust_enrich_1/enrichment-status")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.customerId).toBe("cust_enrich_1");
      expect(res.body.overallFreshness).toBeDefined();
      expect(Array.isArray(res.body.fields)).toBe(true);
      expect(res.body.summary).toBeDefined();
      expect(res.body.summary.totalEnrichedFields).toBe(1);
      expect(res.body.summary.userOverriddenFields).toBe(1);
    });

    it("should return 404 for customer in another tenant", async () => {
      const res = await request(app)
        .get("/api/customers/cust_enrich_1/enrichment-status")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/customers/:id/enrichment/status (Alias)", () => {
    it("should support /enrichment/status path alias", async () => {
      const res = await request(app)
        .get("/api/customers/cust_enrich_1/enrichment/status")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.customerId).toBe("cust_enrich_1");
      expect(res.body.summary).toBeDefined();
    });
  });
});
