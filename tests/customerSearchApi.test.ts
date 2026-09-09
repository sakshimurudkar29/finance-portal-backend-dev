import request from "supertest";
import { app } from "../src/app";
import { signAccessToken } from "../src/middleware/auth";
import { prisma } from "../src/lib/prisma";

describe("Universal Customer Search REST API Integration Tests", () => {
  const orgA = "org_search_api_a";
  const orgB = "org_search_api_b";

  const tokenOrgA = signAccessToken({
    userId: "user_search_a",
    role: "ADMIN",
    organizationId: orgA,
  });

  const tokenOrgB = signAccessToken({
    userId: "user_search_b",
    role: "ADMIN",
    organizationId: orgB,
  });

  const sampleCustomersOrgA = [
    {
      id: "cust_search_1",
      organizationId: orgA,
      name: "Stark Industries",
      email: "tony@starkindustries.com",
      normalizedEmail: "tony@starkindustries.com",
      phone: "+15551234567",
      normalizedPhone: "+15551234567",
      externalId: "STARK-001",
      externalSystem: "SALESFORCE",
      lifecycleState: "ACTIVE",
      canonicalType: "ORGANIZATION",
      isMerged: false,
      company: { id: "comp_1", name: "Stark Industries" },
      contact: null,
      owner: { id: "user_1", name: "Owner Name", email: "owner@test.com" },
    },
    {
      id: "cust_search_2",
      organizationId: orgA,
      name: "Stark International",
      email: "info@starkintl.com",
      normalizedEmail: "info@starkintl.com",
      phone: "+15559876543",
      normalizedPhone: "+15559876543",
      externalId: "STARK-002",
      externalSystem: "HUBSPOT",
      lifecycleState: "QUALIFIED",
      canonicalType: "ORGANIZATION",
      isMerged: false,
      company: null,
      contact: null,
      owner: null,
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();

    jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
      if (where.id === "user_search_a") {
        return { id: "user_search_a", isActive: true, isSuspended: false, organizationId: orgA } as any;
      }
      if (where.id === "user_search_b") {
        return { id: "user_search_b", isActive: true, isSuspended: false, organizationId: orgB } as any;
      }
      if (where.id === "user_no_org") {
        return { id: "user_no_org", isActive: true, isSuspended: false, organizationId: null } as any;
      }
      return null;
    });

    jest.spyOn(prisma.customer, "findMany").mockImplementation(async ({ where }: any) => {
      if (where.organizationId === orgA) {
        return sampleCustomersOrgA as any;
      }
      return [] as any;
    });

    jest.spyOn(prisma.company, "findMany").mockResolvedValue([]);
    jest.spyOn(prisma.contact, "findMany").mockResolvedValue([]);
    jest.spyOn(prisma.deal, "findMany").mockResolvedValue([]);
    jest.spyOn(prisma.customerTimelineEvent, "findMany").mockResolvedValue([]);
    jest.spyOn(prisma.email, "findMany").mockResolvedValue([]);
    if ((prisma as any).whatsAppConversation) {
      jest.spyOn((prisma as any).whatsAppConversation, "findMany").mockResolvedValue([]);
    }
    jest.spyOn(prisma.meeting, "findMany").mockResolvedValue([]);
    jest.spyOn(prisma.call, "findMany").mockResolvedValue([]);
  });

  describe("Authentication and Organization Context", () => {
    it("should return 401 when no token is provided", async () => {
      const res = await request(app).get("/api/customers/search?q=stark");
      expect(res.status).toBe(401);
    });

    it("should return 403 when user has no organization context in token", async () => {
      const tokenNoOrg = signAccessToken({
        userId: "user_no_org",
        role: "ADMIN",
        organizationId: null as any,
      });

      const res = await request(app)
        .get("/api/customers/search?q=stark")
        .set("Authorization", `Bearer ${tokenNoOrg}`);

      expect(res.status).toBe(403);
    });
  });

  describe("Tenant Isolation", () => {
    it("should enforce tenant isolation (Org B cannot view Org A customers)", async () => {
      const res = await request(app)
        .get("/api/customers/search?q=stark")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(200);
      expect(res.body.results).toEqual([]);
      expect(res.body.pagination.totalMatches).toBe(0);
    });
  });

  describe("Query Validation & Parameters", () => {
    it("should return 200 with empty results on empty query", async () => {
      const res = await request(app)
        .get("/api/customers/search")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.results).toEqual([]);
      expect(res.body.pagination.totalMatches).toBe(0);
      expect(res.body.pagination.hasMore).toBe(false);
    });

    it("should return 400 when query string exceeds 200 characters", async () => {
      const longQ = "q".repeat(201);
      const res = await request(app)
        .get(`/api/customers/search?q=${longQ}`)
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("BAD_REQUEST");
    });

    it("should return 400 when invalid type is provided in types filter", async () => {
      const res = await request(app)
        .get("/api/customers/search?q=stark&types=customer,invalid_entity_type")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("BAD_REQUEST");
    });

    it("should return 400 when invalid pagination cursor is provided", async () => {
      const res = await request(app)
        .get("/api/customers/search?q=stark&cursor=invalid_bad_cursor")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("BAD_REQUEST");
    });
  });

  describe("Successful Search Execution & Response Structure", () => {
    it("should return ranked results matching the search contract", async () => {
      const res = await request(app)
        .get("/api/customers/search?q=tony@starkindustries.com")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty("results");
      expect(res.body).toHaveProperty("pagination");
      expect(res.body).toHaveProperty("query");

      expect(res.body.results.length).toBeGreaterThan(0);
      const firstResult = res.body.results[0];
      expect(firstResult.id).toBe("cust_search_1");
      expect(firstResult.displayName).toBe("Stark Industries");
      expect(firstResult.score).toBe(90); // EXACT_EMAIL
      expect(firstResult.matchedFields.some((f: any) => f.matchType === "EXACT_EMAIL")).toBe(true);
      expect(firstResult.summary.email).toBe("tony@starkindustries.com");
    });

    it("should support filtering by types (e.g. types=customer)", async () => {
      const res = await request(app)
        .get("/api/customers/search?q=stark&types=customer")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.query.types).toEqual(["customer"]);
    });

    it("should support cursor pagination via limit and cursor query params", async () => {
      // Page 1 with limit 1
      const resPage1 = await request(app)
        .get("/api/customers/search?q=stark&limit=1")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(resPage1.status).toBe(200);
      expect(resPage1.body.results).toHaveLength(1);
      expect(resPage1.body.pagination.hasMore).toBe(true);
      expect(resPage1.body.pagination.nextCursor).not.toBeNull();

      const nextCursor = resPage1.body.pagination.nextCursor;

      // Page 2 using cursor
      const resPage2 = await request(app)
        .get(`/api/customers/search?q=stark&limit=1&cursor=${nextCursor}`)
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(resPage2.status).toBe(200);
      expect(resPage2.body.results).toHaveLength(1);
      expect(resPage2.body.results[0].id).not.toBe(resPage1.body.results[0].id);
    });
  });
});
