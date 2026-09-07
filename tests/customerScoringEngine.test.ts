import { CustomerHealthService, DEFAULT_HEALTH_WEIGHTS, DEFAULT_DECAY_LAMBDAS } from "../src/services/customerScoring/customerHealthService";
import { AppError } from "../src/shared/error";

describe("Customer Health & Engagement Scoring Engine Unit Tests", () => {
  const org1 = "org_health_alpha";
  const org2 = "org_health_beta";

  let service: CustomerHealthService;
  let mockDb: any;

  beforeEach(() => {
    mockDb = {
      customer: {
        findFirst: jest.fn(),
      },
      customerTimelineEvent: {
        findMany: jest.fn(),
      },
      invoice: {
        findMany: jest.fn(),
      },
      customerScoreSnapshot: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        count: jest.fn(),
      },
      customerScoringConfig: {
        findFirst: jest.fn(),
        upsert: jest.fn(),
      },
    };

    service = new CustomerHealthService(mockDb as any);
  });

  describe("Deterministic Health Score Calculation & Factors", () => {
    it("should calculate health score for an active customer with rich activity", async () => {
      const now = new Date("2026-09-08T00:00:00.000Z");

      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_healthy_1",
        organizationId: org1,
        name: "Acme Enterprise",
        lifecycleState: "ACTIVE",
        doNotContact: false,
        companyId: "comp_1",
        deals: [
          { id: "deal_1", stage: "WON", amount: 50000, updatedAt: now },
          { id: "deal_2", stage: "IN_PROGRESS", amount: 20000, updatedAt: now },
        ],
      });

      mockDb.customerTimelineEvent.findMany.mockResolvedValue([
        {
          id: "ev_1",
          eventType: "EMAIL_SENT",
          channel: "EMAIL",
          timestamp: new Date("2026-09-07T00:00:00.000Z"), // 1 day ago
          createdAt: new Date("2026-09-07T00:00:00.000Z"),
        },
        {
          id: "ev_2",
          eventType: "CALL_COMPLETED",
          channel: "CALL",
          timestamp: new Date("2026-09-05T00:00:00.000Z"), // 3 days ago
          createdAt: new Date("2026-09-05T00:00:00.000Z"),
        },
      ]);

      mockDb.invoice.findMany.mockResolvedValue([
        { id: "inv_1", status: "PAID", total: 5000, createdAt: now },
        { id: "inv_2", status: "PAID", total: 3000, createdAt: now },
      ]);

      mockDb.customerScoreSnapshot.findFirst.mockResolvedValue(null);
      mockDb.customerScoreSnapshot.create.mockResolvedValue({
        id: "snap_1",
        healthScore: 85,
      });

      const result = await service.calculateCustomerHealth(org1, "cust_healthy_1", { now });

      expect(result.customerId).toBe("cust_healthy_1");
      expect(result.healthScore).toBeGreaterThanOrEqual(70);
      expect(result.tier).toMatch(/EXCELLENT|GOOD/);
      expect(result.trend).toBe("NEW");
      expect(result.modelVersion).toBe("1.0.0");
      expect(result.factors).toHaveLength(5);

      // Verify explainability for each factor
      for (const factor of result.factors) {
        expect(factor.factorId).toBeDefined();
        expect(factor.factorName).toBeDefined();
        expect(factor.explanation).toBeDefined();
        expect(factor.normalizedScore).toBeGreaterThanOrEqual(0);
        expect(factor.normalizedScore).toBeLessThanOrEqual(100);
        expect(factor.weight).toBeGreaterThan(0);
      }

      // Verify evidence references
      expect(result.evidenceIds).toContain("ev_1");
      expect(result.evidenceIds).toContain("deal_1");
      expect(result.evidenceIds).toContain("inv_1");
    });

    it("should handle customer with zero activities, deals, and invoices with neutral fallbacks", async () => {
      const now = new Date("2026-09-08T00:00:00.000Z");

      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_empty",
        organizationId: org1,
        name: "New Blank Customer",
        lifecycleState: "PROSPECT",
        doNotContact: false,
        companyId: null,
        deals: [],
      });

      mockDb.customerTimelineEvent.findMany.mockResolvedValue([]);
      mockDb.invoice.findMany.mockResolvedValue([]);
      mockDb.customerScoreSnapshot.findFirst.mockResolvedValue(null);
      mockDb.customerScoreSnapshot.create.mockResolvedValue({ id: "snap_empty" });

      const result = await service.calculateCustomerHealth(org1, "cust_empty", { now });

      expect(result.healthScore).toBeGreaterThan(0);
      expect(result.healthScore).toBeLessThan(70);
      expect(result.factors).toHaveLength(5);
      const recency = result.factors.find((f) => f.factorId === "RECENCY_DECAY");
      expect(recency?.explanation).toContain("No recent customer activity");
    });

    it("should penalize score when customer is CHURNED and has active doNotContact restriction", async () => {
      const now = new Date("2026-09-08T00:00:00.000Z");

      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_churned",
        organizationId: org1,
        name: "Lost Account",
        lifecycleState: "CHURNED",
        doNotContact: true,
        companyId: null,
        deals: [{ id: "deal_lost", stage: "LOST", amount: 10000, updatedAt: now }],
      });

      mockDb.customerTimelineEvent.findMany.mockResolvedValue([]);
      mockDb.invoice.findMany.mockResolvedValue([]);
      mockDb.customerScoreSnapshot.findFirst.mockResolvedValue(null);
      mockDb.customerScoreSnapshot.create.mockResolvedValue({ id: "snap_churn" });

      const result = await service.calculateCustomerHealth(org1, "cust_churned", { now });

      expect(result.tier).toBe("CRITICAL");
      const lifecycle = result.factors.find((f) => f.factorId === "LIFECYCLE_CONSENT");
      expect(lifecycle?.impact).toBe("NEGATIVE");
      expect(lifecycle?.explanation).toContain("doNotContact");
    });
  });

  describe("Engagement Scoring & Recency Decay", () => {
    it("should decay interaction contributions based on elapsed days and channel lambdas", async () => {
      const now = new Date("2026-09-08T00:00:00.000Z");

      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_eng",
        organizationId: org1,
      });

      mockDb.customerTimelineEvent.findMany.mockResolvedValue([
        {
          id: "ev_recent",
          eventType: "EMAIL_SENT",
          channel: "EMAIL",
          timestamp: new Date("2026-09-07T12:00:00.000Z"), // 0.5 days ago
        },
        {
          id: "ev_old",
          eventType: "EMAIL_SENT",
          channel: "EMAIL",
          timestamp: new Date("2026-08-08T00:00:00.000Z"), // 31 days ago
        },
      ]);

      mockDb.customerScoreSnapshot.findFirst.mockResolvedValue(null);

      const result = await service.calculateCustomerEngagement(org1, "cust_eng", { now });

      expect(result.engagementScore).toBeGreaterThan(0);
      expect(result.channelBreakdown).toHaveLength(1);
      expect(result.channelBreakdown[0].channel).toBe("EMAIL");
      expect(result.channelBreakdown[0].activityCount).toBe(2);

      const recentActivity = result.activities.find((a) => a.id === "ev_recent");
      const oldActivity = result.activities.find((a) => a.id === "ev_old");

      expect(recentActivity!.contribution).toBeGreaterThan(oldActivity!.contribution);
    });

    it("should return 0 engagement score when no timeline events exist", async () => {
      mockDb.customer.findFirst.mockResolvedValue({ id: "cust_zero", organizationId: org1 });
      mockDb.customerTimelineEvent.findMany.mockResolvedValue([]);
      mockDb.customerScoreSnapshot.findFirst.mockResolvedValue(null);

      const result = await service.calculateCustomerEngagement(org1, "cust_zero");
      expect(result.engagementScore).toBe(0);
      expect(result.channelBreakdown).toHaveLength(0);
      expect(result.activities).toHaveLength(0);
    });
  });

  describe("Historical Snapshots & Trend Analysis", () => {
    it("should detect INCREASING trend when current score is significantly higher than previous snapshot", async () => {
      const now = new Date("2026-09-08T00:00:00.000Z");

      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_trend_up",
        organizationId: org1,
        name: "Trending Customer",
        lifecycleState: "ACTIVE",
        doNotContact: false,
        deals: [{ id: "d1", stage: "WON", amount: 10000 }],
      });

      mockDb.customerTimelineEvent.findMany.mockResolvedValue([
        { id: "e1", eventType: "MEETING", channel: "MEETING", timestamp: now },
      ]);
      mockDb.invoice.findMany.mockResolvedValue([]);

      // Previous score was 50, current will be > 70 -> delta > +3.0 -> INCREASING
      mockDb.customerScoreSnapshot.findFirst.mockResolvedValue({
        id: "snap_prev",
        healthScore: 50.0,
        calculatedAt: new Date("2026-09-01T00:00:00.000Z"),
      });
      mockDb.customerScoreSnapshot.create.mockResolvedValue({ id: "snap_curr" });

      const result = await service.calculateCustomerHealth(org1, "cust_trend_up", { now });

      expect(result.trend).toBe("INCREASING");
      expect(result.trendDelta).toBeGreaterThan(3.0);
    });

    it("should detect DECREASING trend when score dropped significantly", async () => {
      const now = new Date("2026-09-08T00:00:00.000Z");

      mockDb.customer.findFirst.mockResolvedValue({
        id: "cust_trend_down",
        organizationId: org1,
        name: "Declining Customer",
        lifecycleState: "INACTIVE",
        doNotContact: true,
        deals: [],
      });

      mockDb.customerTimelineEvent.findMany.mockResolvedValue([]);
      mockDb.invoice.findMany.mockResolvedValue([]);

      // Previous score was 90, current will be ~30 -> DECREASING
      mockDb.customerScoreSnapshot.findFirst.mockResolvedValue({
        id: "snap_prev",
        healthScore: 90.0,
        calculatedAt: new Date("2026-09-01T00:00:00.000Z"),
      });
      mockDb.customerScoreSnapshot.create.mockResolvedValue({ id: "snap_curr" });

      const result = await service.calculateCustomerHealth(org1, "cust_trend_down", { now });

      expect(result.trend).toBe("DECREASING");
      expect(result.trendDelta).toBeLessThan(-3.0);
    });

    it("should retrieve historical snapshots paginated", async () => {
      mockDb.customer.findFirst.mockResolvedValue({ id: "cust_1", organizationId: org1 });
      mockDb.customerScoreSnapshot.findMany.mockResolvedValue([
        { id: "s1", healthScore: 80, calculatedAt: new Date() },
        { id: "s2", healthScore: 75, calculatedAt: new Date() },
      ]);
      mockDb.customerScoreSnapshot.count.mockResolvedValue(2);

      const history = await service.getScoreHistory(org1, "cust_1", 10, 0);
      expect(history.total).toBe(2);
      expect(history.snapshots).toHaveLength(2);
    });
  });

  describe("Tenant Isolation & Error Handling", () => {
    it("should throw 404 when customer belongs to another tenant", async () => {
      mockDb.customer.findFirst.mockResolvedValue(null);

      await expect(service.calculateCustomerHealth(org1, "cust_in_org2")).rejects.toThrow(AppError);
    });

    it("should reject invalid scoring configuration with negative weights", async () => {
      await expect(
        service.updateScoringConfig(org1, {
          healthWeights: { RECENCY_DECAY: -0.5 },
        })
      ).rejects.toThrow(/Invalid weight/);
    });

    it("should reject invalid decay lambdas", async () => {
      await expect(
        service.updateScoringConfig(org1, {
          decayLambdas: { EMAIL: -0.1 },
        })
      ).rejects.toThrow(/Invalid decay lambda/);
    });
  });
});
