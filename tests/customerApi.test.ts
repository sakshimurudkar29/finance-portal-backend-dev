import request from "supertest";
import { app } from "../src/app";
import { signAccessToken } from "../src/middleware/auth";
import { prisma } from "../src/lib/prisma";
import { CustomerCanonicalType, CustomerLifecycleState } from "../src/types/customer";

describe("Customer REST API Integration Tests", () => {
  const orgA = "org_api_alpha";
  const orgB = "org_api_beta";

  const tokenOrgA = signAccessToken({
    userId: "user_alpha_1",
    role: "ADMIN",
    organizationId: orgA,
  });

  const tokenOrgB = signAccessToken({
    userId: "user_beta_1",
    role: "ADMIN",
    organizationId: orgB,
  });

  const sampleCustomer = {
    id: "cust_api_1",
    organizationId: orgA,
    canonicalType: CustomerCanonicalType.INDIVIDUAL,
    name: "Bruce Wayne",
    email: "bruce@wayne.com",
    normalizedEmail: "bruce@wayne.com",
    phone: "+15551234567",
    normalizedPhone: "+15551234567",
    externalId: "ext_wayne_01",
    externalSystem: "stripe",
    ownerId: null,
    lifecycleState: CustomerLifecycleState.ACTIVE,
    identityConfidence: 1.0,
    companyId: null,
    contactId: null,
    leadId: null,
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    owner: null,
    company: null,
    contact: null,
    lead: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(prisma, "$transaction").mockImplementation(async (cb: any) => cb(prisma));
    jest.spyOn(prisma.customerEnrichmentField, "upsert").mockResolvedValue({} as any);
    jest.spyOn(prisma.customerEnrichmentField, "findMany").mockResolvedValue([]);
    jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
      if (where.id === "user_alpha_1") {
        return { id: "user_alpha_1", isActive: true, isSuspended: false, organizationId: orgA } as any;
      }
      if (where.id === "user_beta_1") {
        return { id: "user_beta_1", isActive: true, isSuspended: false, organizationId: orgB } as any;
      }
      if (where.id === "user_no_org") {
        return { id: "user_no_org", isActive: true, isSuspended: false, organizationId: null } as any;
      }
      return { id: where.id, isActive: true, isSuspended: false, organizationId: orgA } as any;
    });
  });

  describe("Authentication and Organization Context", () => {
    it("should return 401 when no token is provided", async () => {
      const res = await request(app).get("/api/customers");
      expect(res.status).toBe(401);
      expect(res.body.error).toBe("UNAUTHORIZED");
    });

    it("should return 403 when user has no organizationId in token", async () => {
      const noOrgToken = signAccessToken({
        userId: "user_no_org",
        role: "ADMIN",
        organizationId: null,
      });

      const res = await request(app)
        .get("/api/customers")
        .set("Authorization", `Bearer ${noOrgToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe("ORGANIZATION_REQUIRED");
    });
  });

  describe("GET /api/customers", () => {
    it("should list customers scoped to organization", async () => {
      jest.spyOn(prisma.customer, "findMany").mockResolvedValueOnce([sampleCustomer] as any);
      jest.spyOn(prisma.customer, "count").mockResolvedValueOnce(1);

      const res = await request(app)
        .get("/api/customers")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe("cust_api_1");
      expect(res.body.pagination).toBeDefined();
      expect(res.body.pagination.total).toBe(1);
    });
  });

  describe("POST /api/customers", () => {
    it("should validate and create a customer", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValue(null);
      jest.spyOn(prisma.customer, "create").mockResolvedValueOnce(sampleCustomer as any);

      const res = await request(app)
        .post("/api/customers")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          name: "Bruce Wayne",
          email: "bruce@wayne.com",
          phone: "+1 (555) 123-4567",
          externalId: "ext_wayne_01",
          externalSystem: "stripe",
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBe("cust_api_1");
      expect(res.body.customerId).toBe("cust_api_1");
      expect(res.body.name).toBe("Bruce Wayne");
    });

    it("should reject invalid email format with 400 validation error", async () => {
      const res = await request(app)
        .post("/api/customers")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          name: "Bruce Wayne",
          email: "not-an-email",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });

    it("should reject empty name with 400 validation error", async () => {
      const res = await request(app)
        .post("/api/customers")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          name: "",
          email: "valid@email.com",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });
  });

  describe("GET /api/customers/:id", () => {
    it("should return customer if belonging to current tenant", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(sampleCustomer as any);

      const res = await request(app)
        .get("/api/customers/cust_api_1")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe("cust_api_1");
      expect(res.body.customerId).toBe("cust_api_1");
      expect(res.body.identityConfidence).toBe(1.0);
    });

    it("should return 404 if customer belongs to another tenant", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(null);

      const res = await request(app)
        .get("/api/customers/cust_api_1")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("CUSTOMER_NOT_FOUND");
    });
  });

  describe("PATCH /api/customers/:id", () => {
    it("should update customer belonging to current tenant", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(sampleCustomer as any);
      jest.spyOn(prisma.customer, "update").mockResolvedValueOnce({
        ...sampleCustomer,
        name: "Batman",
      } as any);

      const res = await request(app)
        .patch("/api/customers/cust_api_1")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          name: "Batman",
        });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe("Batman");
    });

    it("should return 404 when patching customer from another tenant", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(null);

      const res = await request(app)
        .patch("/api/customers/cust_api_1")
        .set("Authorization", `Bearer ${tokenOrgB}`)
        .send({
          name: "Intruder Edit",
        });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("CUSTOMER_NOT_FOUND");
    });
  });

  describe("DELETE /api/customers/:id", () => {
    it("should delete customer within current tenant", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(sampleCustomer as any);
      jest.spyOn(prisma.customer, "delete").mockResolvedValueOnce(sampleCustomer as any);

      const res = await request(app)
        .delete("/api/customers/cust_api_1")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it("should return 404 when deleting customer from another tenant", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(null);

      const res = await request(app)
        .delete("/api/customers/cust_api_1")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("CUSTOMER_NOT_FOUND");
    });
  });

  describe("POST /api/customers/resolve", () => {
    it("should resolve identity and return confidence score and DTO", async () => {
      jest.spyOn(prisma.customer, "findMany").mockResolvedValueOnce([sampleCustomer] as any);

      const res = await request(app)
        .post("/api/customers/resolve")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          email: "BRUCE@wayne.com",
          externalId: "ext_wayne_01",
          externalSystem: "STRIPE",
        });

      expect(res.status).toBe(200);
      expect(res.body.matched).toBe(true);
      expect(res.body.customerId).toBe("cust_api_1");
      expect(res.body.identityConfidence).toBe(1.0);
      expect(res.body.canonicalType).toBe("INDIVIDUAL");
      expect(res.body.lifecycleState).toBe("ACTIVE");
      expect(res.body.matchReasons).toContain("EMAIL_MATCH");
      expect(res.body.matchReasons).toContain("EXTERNAL_ID_MATCH");
    });
  });

  describe("POST /api/customers/preflight", () => {
    it("should return preflight decision allow_create when no candidate exists", async () => {
      jest.spyOn(prisma.customer, "findMany").mockResolvedValueOnce([]);
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(null);

      const res = await request(app)
        .post("/api/customers/preflight")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          email: "brandnew@corp.com",
        });

      expect(res.status).toBe(200);
      expect(res.body.action).toBe("allow_create");
      expect(res.body.matched).toBe(false);
    });

    it("should return preflight decision link_existing when high-confidence candidate exists", async () => {
      jest.spyOn(prisma.customer, "findMany").mockResolvedValueOnce([sampleCustomer] as any);

      const res = await request(app)
        .post("/api/customers/preflight")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          email: "bruce@wayne.com",
        });

      expect(res.status).toBe(200);
      expect(res.body.action).toBe("link_existing");
      expect(res.body.matched).toBe(true);
      expect(res.body.recommendedCustomerId).toBe("cust_api_1");
    });
  });

  describe("POST /api/customers/:id/merge", () => {
    it("should merge duplicate customer and return updated customer with audit record", async () => {
      const loserCustomer = {
        ...sampleCustomer,
        id: "cust_loser_99",
        name: "Bruce Duplicate",
        email: "bruce.alt@wayne.com",
      };

      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(sampleCustomer as any);
      jest.spyOn(prisma.customer, "findMany").mockResolvedValueOnce([loserCustomer] as any);
      jest.spyOn(prisma.deal, "updateMany").mockResolvedValueOnce({ count: 1 });
      jest.spyOn(prisma.customer, "update").mockResolvedValueOnce({
        ...sampleCustomer,
        name: "Bruce Wayne Merged",
      } as any);
      jest.spyOn(prisma.customer, "updateMany").mockResolvedValueOnce({ count: 1 });
      jest.spyOn(prisma.customerMergeAudit, "create").mockResolvedValueOnce({
        id: "audit_api_1",
        organizationId: orgA,
        survivorId: "cust_api_1",
        loserIds: ["cust_loser_99"],
        fieldOverrides: null,
        changes: [],
        repointedCounts: { deals: 1, contacts: 0, leads: 0, timelineEvents: 0, graphNodes: 0 },
        mergedById: "user_alpha_1",
        mergedBy: { id: "user_alpha_1", name: "Admin Alpha", email: "alpha@test.com" },
        createdAt: new Date(),
      } as any);

      const res = await request(app)
        .post("/api/customers/cust_api_1/merge")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          loserIds: ["cust_loser_99"],
        });

      expect(res.status).toBe(200);
      expect(res.body.customer.id).toBe("cust_api_1");
      expect(res.body.audit.survivorId).toBe("cust_api_1");
      expect(res.body.audit.loserIds).toContain("cust_loser_99");
    });

    it("should reject self-merge with 400", async () => {
      const res = await request(app)
        .post("/api/customers/cust_api_1/merge")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          loserIds: ["cust_api_1"],
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("CUSTOMER_SELF_MERGE");
    });
  });

  describe("GET /api/customers/:id/merge-audit", () => {
    it("should get merge audit history for a customer", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(sampleCustomer as any);
      jest.spyOn(prisma.customerMergeAudit, "findMany").mockResolvedValueOnce([
        {
          id: "audit_api_1",
          organizationId: orgA,
          survivorId: "cust_api_1",
          loserIds: ["cust_loser_99"],
          fieldOverrides: null,
          changes: [],
          repointedCounts: { deals: 1, contacts: 0, leads: 0, timelineEvents: 0, graphNodes: 0 },
          mergedById: "user_alpha_1",
          mergedBy: { id: "user_alpha_1", name: "Admin Alpha", email: "alpha@test.com" },
          createdAt: new Date(),
        },
      ] as any);

      const res = await request(app)
        .get("/api/customers/cust_api_1/merge-audit")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body[0].survivorId).toBe("cust_api_1");
    });
  });

  describe("Customer Preferences & Ownership Endpoints", () => {
    it("GET /api/customers/:id/preferences should return preferences DTO", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce({
        ...sampleCustomer,
        language: "en",
        timezone: "America/New_York",
        preferredChannel: "EMAIL",
        consentStatus: "OPTED_IN",
        doNotContact: false,
        importantDates: null,
        preferences: { promo: true },
      } as any);

      const res = await request(app)
        .get("/api/customers/cust_api_1/preferences")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.language).toBe("en");
      expect(res.body.timezone).toBe("America/New_York");
      expect(res.body.doNotContact).toBe(false);
    });

    it("PATCH /api/customers/:id/preferences should update preferences", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(sampleCustomer as any);
      jest.spyOn(prisma.customer, "update").mockResolvedValueOnce({
        ...sampleCustomer,
        language: "fr",
        timezone: "Europe/Paris",
        preferredChannel: "WHATSAPP",
        consentStatus: "OPTED_IN",
        doNotContact: false,
      } as any);

      const res = await request(app)
        .patch("/api/customers/cust_api_1/preferences")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          language: "fr",
          timezone: "Europe/Paris",
          preferredChannel: "WHATSAPP",
        });

      expect(res.status).toBe(200);
      expect(res.body.language).toBe("fr");
      expect(res.body.preferredChannel).toBe("WHATSAPP");
    });

    it("PATCH /api/customers/:id/ownership should update owner and team", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValueOnce(sampleCustomer as any);
      jest.spyOn(prisma.user, "findFirst").mockResolvedValueOnce({
        id: "user_alpha_1",
        organizationId: orgA,
      } as any);
      jest.spyOn(prisma.customer, "update").mockResolvedValueOnce({
        ...sampleCustomer,
        ownerId: "user_alpha_1",
        team: "Global Sales",
        accountPlan: "TIER_1",
        owner: { id: "user_alpha_1", name: "Admin Alpha", email: "alpha@test.com" },
      } as any);

      const res = await request(app)
        .patch("/api/customers/cust_api_1/ownership")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          ownerId: "user_alpha_1",
          team: "Global Sales",
          accountPlan: "TIER_1",
        });

      expect(res.status).toBe(200);
      expect(res.body.ownerId).toBe("user_alpha_1");
      expect(res.body.team).toBe("Global Sales");
      expect(res.body.accountPlan).toBe("TIER_1");
    });
  });
});
