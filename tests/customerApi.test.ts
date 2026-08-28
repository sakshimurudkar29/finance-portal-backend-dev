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
});
