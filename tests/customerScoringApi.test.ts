import request from "supertest";
import { app } from "../src/app";
import { signAccessToken } from "../src/middleware/auth";
import { prisma } from "../src/lib/prisma";

describe("Customer Health & Engagement Scoring REST API Integration Tests", () => {
  const orgA = "org_score_alpha";
  const orgB = "org_score_beta";

  const tokenOrgA = signAccessToken({
    userId: "user_score_1",
    role: "ADMIN",
    organizationId: orgA,
  });

  const tokenOrgB = signAccessToken({
    userId: "user_score_2",
    role: "ADMIN",
    organizationId: orgB,
  });

  const sampleCustomer = {
    id: "cust_score_1",
    organizationId: orgA,
    name: "Stark Industries",
    lifecycleState: "ACTIVE",
    doNotContact: false,
    companyId: null,
    deals: [
      { id: "deal_s1", stage: "WON", amount: 100000, updatedAt: new Date(), organizationId: orgA },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(prisma, "$transaction").mockImplementation(async (cb: any) => cb(prisma));
    jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
      if (where.id === "user_score_1") {
        return { id: "user_score_1", isActive: true, isSuspended: false, organizationId: orgA } as any;
      }
      if (where.id === "user_score_2") {
        return { id: "user_score_2", isActive: true, isSuspended: false, organizationId: orgB } as any;
      }
      if (where.id === "user_no_org") {
        return { id: "user_no_org", isActive: true, isSuspended: false, organizationId: null } as any;
      }
      return null;
    });
    jest.spyOn(prisma.invoice, "findMany").mockResolvedValue([]);
    jest.spyOn(prisma.customerScoringConfig, "findUnique").mockResolvedValue(null);
    jest.spyOn(prisma.customerScoringConfig, "findFirst").mockResolvedValue(null);
  });

  describe("Authentication and Organization Context", () => {
    it("should return 401 when no token is provided", async () => {
      const res = await request(app).get("/api/customers/cust_score_1/health");
      expect(res.status).toBe(401);
    });

    it("should return 403 when user has no organizationId in token", async () => {
      const tokenNoOrg = signAccessToken({
        userId: "user_no_org",
        role: "ADMIN",
        organizationId: null as any,
      });

      const res = await request(app)
        .get("/api/customers/cust_score_1/health")
        .set("Authorization", `Bearer ${tokenNoOrg}`);
      expect(res.status).toBe(403);
    });
  });

  describe("GET /api/customers/scoring/config", () => {
    it("should return tenant scoring configuration", async () => {
      jest.spyOn(prisma.customerScoringConfig, "findFirst").mockResolvedValue(null);

      const res = await request(app)
        .get("/api/customers/scoring/config")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.modelVersion).toBe("1.0.0");
      expect(res.body.healthWeights.RECENCY_DECAY).toBeDefined();
      expect(res.body.decayLambdas.EMAIL).toBeDefined();
    });
  });

  describe("PUT /api/customers/scoring/config", () => {
    it("should update scoring configuration", async () => {
      jest.spyOn(prisma.customerScoringConfig, "upsert").mockResolvedValue({
        id: "conf_1",
        organizationId: orgA,
        modelVersion: "2.0.0",
        isActive: true,
        healthWeights: { RECENCY_DECAY: 0.3, ENGAGEMENT_BREADTH: 0.3 },
        decayLambdas: { EMAIL: 0.04 },
        thresholds: { trendWindowDays: 60, trendDeltaThreshold: 5.0 },
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const res = await request(app)
        .put("/api/customers/scoring/config")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          modelVersion: "2.0.0",
          healthWeights: { RECENCY_DECAY: 0.3, ENGAGEMENT_BREADTH: 0.3 },
          decayLambdas: { EMAIL: 0.04 },
          thresholds: { trendWindowDays: 60 },
        });

      expect(res.status).toBe(200);
      expect(res.body.modelVersion).toBe("2.0.0");
    });

    it("should reject negative weights with 400 validation error", async () => {
      const res = await request(app)
        .put("/api/customers/scoring/config")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          healthWeights: { RECENCY_DECAY: -5 },
        });

      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/customers/:id/health", () => {
    it("should calculate and return health score result with explainability", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValue(sampleCustomer as any);
      jest.spyOn(prisma.customerScoringConfig, "findFirst").mockResolvedValue(null);
      jest.spyOn(prisma.customerTimelineEvent, "findMany").mockResolvedValue([
        {
          id: "ev_1",
          eventType: "EMAIL_SENT",
          channel: "EMAIL",
          timestamp: new Date(),
          createdAt: new Date(),
        } as any,
      ]);
      jest.spyOn(prisma.customerScoreSnapshot, "findFirst").mockResolvedValue(null);
      jest.spyOn(prisma.customerScoreSnapshot, "create").mockResolvedValue({ id: "snap_res" } as any);

      const res = await request(app)
        .get("/api/customers/cust_score_1/health")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.customerId).toBe("cust_score_1");
      expect(res.body.healthScore).toBeGreaterThanOrEqual(0);
      expect(res.body.tier).toBeDefined();
      expect(res.body.factors).toHaveLength(5);
      expect(res.body.modelVersion).toBe("1.0.0");
    });

    it("should return 404 when customer belongs to another organization", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValue(null);

      const res = await request(app)
        .get("/api/customers/cust_score_1/health")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/customers/:id/engagement", () => {
    it("should calculate and return engagement score with channel breakdown", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValue({ id: "cust_score_1" } as any);
      jest.spyOn(prisma.customerScoringConfig, "findFirst").mockResolvedValue(null);
      jest.spyOn(prisma.customerTimelineEvent, "findMany").mockResolvedValue([
        {
          id: "ev_call",
          eventType: "CALL_COMPLETED",
          channel: "CALL",
          timestamp: new Date(),
          createdAt: new Date(),
        } as any,
      ]);
      jest.spyOn(prisma.customerScoreSnapshot, "findFirst").mockResolvedValue(null);

      const res = await request(app)
        .get("/api/customers/cust_score_1/engagement")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.customerId).toBe("cust_score_1");
      expect(res.body.engagementScore).toBeGreaterThanOrEqual(0);
      expect(res.body.channelBreakdown).toHaveLength(1);
      expect(res.body.channelBreakdown[0].channel).toBe("CALL");
    });
  });

  describe("POST /api/customers/:id/health/calculate", () => {
    it("should force calculate and persist a new snapshot", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValue(sampleCustomer as any);
      jest.spyOn(prisma.customerScoringConfig, "findFirst").mockResolvedValue(null);
      jest.spyOn(prisma.customerTimelineEvent, "findMany").mockResolvedValue([]);
      jest.spyOn(prisma.customerScoreSnapshot, "findFirst").mockResolvedValue(null);
      jest.spyOn(prisma.customerScoreSnapshot, "create").mockResolvedValue({ id: "snap_persisted" } as any);

      const res = await request(app)
        .post("/api/customers/cust_score_1/health/calculate")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.snapshotId).toBe("snap_persisted");
    });
  });

  describe("GET /api/customers/:id/health/history", () => {
    it("should return paginated historical score snapshots", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValue({ id: "cust_score_1" } as any);
      jest.spyOn(prisma.customerScoreSnapshot, "findMany").mockResolvedValue([
        { id: "snap_1", healthScore: 88, calculatedAt: new Date() } as any,
      ]);
      jest.spyOn(prisma.customerScoreSnapshot, "count").mockResolvedValue(1);

      const res = await request(app)
        .get("/api/customers/cust_score_1/health/history?limit=10&offset=0")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.snapshots).toHaveLength(1);
      expect(res.body.limit).toBe(10);
      expect(res.body.offset).toBe(0);
    });

    it("should return 404 when querying score history for customer in another organization", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValue(null);

      const res = await request(app)
        .get("/api/customers/cust_score_1/health/history")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/customers/:id/engagement/history", () => {
    it("should return paginated engagement score history", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValue({ id: "cust_score_1" } as any);
      jest.spyOn(prisma.customerScoreSnapshot, "findMany").mockResolvedValue([
        { id: "snap_eng_1", engagementScore: 92, calculatedAt: new Date() } as any,
      ]);
      jest.spyOn(prisma.customerScoreSnapshot, "count").mockResolvedValue(1);

      const res = await request(app)
        .get("/api/customers/cust_score_1/engagement/history?limit=5&offset=0")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.snapshots[0].engagementScore).toBe(92);
    });
  });

  describe("Query Parameters & Deterministic Options", () => {
    it("should accept asOf and modelVersion query params for historical calculation", async () => {
      jest.spyOn(prisma.customer, "findFirst").mockResolvedValue(sampleCustomer as any);
      jest.spyOn(prisma.customerScoringConfig, "findFirst").mockResolvedValue(null);
      jest.spyOn(prisma.customerTimelineEvent, "findMany").mockResolvedValue([]);
      jest.spyOn(prisma.customerScoreSnapshot, "findFirst").mockResolvedValue(null);

      const res = await request(app)
        .get("/api/customers/cust_score_1/health?asOf=2026-08-01T00:00:00.000Z&persist=false&modelVersion=1.0.0")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.customerId).toBe("cust_score_1");
      expect(res.body.modelVersion).toBe("1.0.0");
      expect(new Date(res.body.calculatedAt).toISOString()).toBe("2026-08-01T00:00:00.000Z");
    });
  });
});
