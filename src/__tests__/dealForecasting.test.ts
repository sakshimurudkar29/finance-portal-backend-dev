import request from "supertest";
import app from "../app";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import { openApiSpec } from "../docs/swagger";
import { DealAgingVelocityService } from "../services/dealForecast/dealAgingVelocity.service";
import { DealSlippageService } from "../services/dealForecast/dealSlippage.service";
import { CurrencyConversionService } from "../services/dealForecast/currencyConversion.service";
import { DealForecastCategoryService } from "../services/dealForecast/dealForecastCategory.service";

describe("BE-2 Day 4: Forecasting, Deal Aging, Velocity & Multi-Currency Test Suite", () => {
  const orgA = "org_alpha_forecast";
  const orgB = "org_beta_forecast";

  const adminTokenA = signAccessToken({
    userId: "usr_admin_a",
    role: "ADMIN",
    organizationId: orgA,
  });

  const managerTokenA = signAccessToken({
    userId: "usr_manager_a",
    role: "MANAGER",
    organizationId: orgA,
  });

  const userTokenA = signAccessToken({
    userId: "usr_member_a",
    role: "USER",
    organizationId: orgA,
  });

  const viewerTokenA = signAccessToken({
    userId: "usr_viewer_a",
    role: "VIEWER",
    organizationId: orgA,
  });

  const adminTokenB = signAccessToken({
    userId: "usr_admin_b",
    role: "ADMIN",
    organizationId: orgB,
  });

  const asOf = new Date("2026-09-18T12:00:00Z");

  // In-memory mock store
  let mockDeals: any[] = [];
  let mockActivities: any[] = [];
  let mockForecastSnapshots: any[] = [];
  let mockExchangeRates: any[] = [];

  beforeEach(() => {
    mockForecastSnapshots = [];
    mockExchangeRates = [];

    mockDeals = [
      // Deal 1: High Confidence Commit Deal in USD
      {
        id: "deal_commit_1",
        organizationId: orgA,
        name: "Enterprise ERP Cloud",
        stage: "HOT",
        amount: 100000,
        currency: "USD",
        closeDate: new Date("2026-09-25T00:00:00Z"), // Future close date
        createdAt: new Date("2026-08-01T00:00:00Z"), // 48 days ago
        updatedAt: new Date("2026-09-10T00:00:00Z"),
        health: { score: 85.0, status: "HEALTHY" },
        risks: [],
        activities: [
          {
            id: "act_c1",
            dealId: "deal_commit_1",
            type: "STAGE_CHANGE",
            oldStage: "WARM",
            newStage: "HOT",
            createdAt: new Date("2026-09-05T00:00:00Z"), // 13 days in HOT stage
          },
        ],
        snapshots: [],
      },
      // Deal 2: Best Case Deal in EUR (EUR 50,000)
      {
        id: "deal_bestcase_2",
        organizationId: orgA,
        name: "European Expansion Suite",
        stage: "WARM",
        amount: 50000,
        currency: "EUR",
        closeDate: new Date("2026-10-15T00:00:00Z"),
        createdAt: new Date("2026-08-15T00:00:00Z"), // 34 days ago
        updatedAt: new Date("2026-09-01T00:00:00Z"),
        health: { score: 65.0, status: "WARNING" },
        risks: [{ id: "r1", severity: "MEDIUM", isActive: true }],
        activities: [
          {
            id: "act_b1",
            dealId: "deal_bestcase_2",
            type: "STAGE_CHANGE",
            oldStage: "NEW",
            newStage: "WARM",
            createdAt: new Date("2026-08-25T00:00:00Z"), // 24 days in WARM stage
          },
        ],
        snapshots: [],
      },
      // Deal 3: Pipeline Deal in GBP with Expired Close Date (Slipped)
      {
        id: "deal_pipeline_slipped",
        organizationId: orgA,
        name: "London Financial Analytics",
        stage: "NEW",
        amount: 40000,
        currency: "GBP",
        closeDate: new Date("2026-09-01T00:00:00Z"), // Expired 17 days ago
        createdAt: new Date("2026-07-01T00:00:00Z"), // 79 days ago
        updatedAt: new Date("2026-08-20T00:00:00Z"),
        health: { score: 40.0, status: "CRITICAL" },
        risks: [
          { id: "r2", severity: "HIGH", isActive: true },
          { id: "r3", severity: "HIGH", isActive: true },
        ],
        activities: [],
        snapshots: [
          {
            id: "snap_orig",
            dealId: "deal_pipeline_slipped",
            asOfDate: new Date("2026-07-05T00:00:00Z"),
            stage: "NEW",
            amount: 40000,
            currency: "GBP",
            closeDate: new Date("2026-08-15T00:00:00Z"), // Postponed from Aug 15 to Sep 1
          },
        ],
      },
      // Deal 4: Closed Won Deal in USD (Reconciled as Commit)
      {
        id: "deal_won_4",
        organizationId: orgA,
        name: "Acme Signed Contract",
        stage: "WON",
        amount: 60000,
        currency: "USD",
        closeDate: new Date("2026-09-15T00:00:00Z"),
        createdAt: new Date("2026-07-15T00:00:00Z"),
        updatedAt: new Date("2026-09-15T00:00:00Z"),
        health: { score: 95.0, status: "HEALTHY" },
        risks: [],
        activities: [],
        snapshots: [],
      },
      // Deal 5: Deal in Org B (Multi-tenant check)
      {
        id: "deal_org_b_secret",
        organizationId: orgB,
        name: "Org B Confidential Deal",
        stage: "HOT",
        amount: 300000,
        currency: "USD",
        closeDate: new Date("2026-10-01T00:00:00Z"),
        createdAt: new Date("2026-09-01T00:00:00Z"),
        updatedAt: new Date("2026-09-10T00:00:00Z"),
        health: { score: 80.0, status: "HEALTHY" },
        risks: [],
        activities: [],
        snapshots: [],
      },
    ];

    mockActivities = [
      {
        id: "hist_act_1",
        organizationId: orgA,
        dealId: "hist_deal_1",
        type: "STAGE_CHANGE",
        oldStage: "NEW",
        newStage: "WARM",
        createdAt: new Date("2026-05-01T00:00:00Z"),
      },
      {
        id: "hist_act_2",
        organizationId: orgA,
        dealId: "hist_deal_1",
        type: "STAGE_CHANGE",
        oldStage: "WARM",
        newStage: "HOT",
        createdAt: new Date("2026-05-15T00:00:00Z"), // 14 days in WARM
      },
    ];

    // Mock Prisma methods
    jest.spyOn((prisma as any).user, "findUnique").mockImplementation(async (args: any) => {
      const id = args?.where?.id;
      if (id && id.endsWith("_a")) {
        return {
          id,
          name: "User Alpha",
          role: id.includes("admin")
            ? "ADMIN"
            : id.includes("manager")
            ? "MANAGER"
            : id.includes("viewer")
            ? "VIEWER"
            : "USER",
          isActive: true,
          isSuspended: false,
          organizationId: orgA,
        };
      }
      if (id && id.endsWith("_b")) {
        return {
          id,
          name: "User Beta",
          role: "ADMIN",
          isActive: true,
          isSuspended: false,
          organizationId: orgB,
        };
      }
      return null;
    });

    jest.spyOn((prisma as any).deal, "findFirst").mockImplementation(async (args: any) => {
      const { id, organizationId } = args?.where || {};
      return (
        mockDeals.find(
          (d) => d.id === id && (!organizationId || d.organizationId === organizationId)
        ) || null
      );
    });

    jest.spyOn((prisma as any).deal, "findMany").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return mockDeals.filter((d) => {
        if (where.organizationId && d.organizationId !== where.organizationId) return false;
        return true;
      });
    });

    jest.spyOn((prisma as any).dealActivity, "findMany").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return mockActivities.filter((a) => {
        if (where.organizationId && a.organizationId !== where.organizationId) return false;
        if (where.type && a.type !== where.type) return false;
        return true;
      });
    });

    jest.spyOn((prisma as any).organizationExchangeRate, "findMany").mockImplementation(
      async (args: any) => {
        const where = args?.where || {};
        return mockExchangeRates.filter((r) => r.organizationId === where.organizationId);
      }
    );

    jest.spyOn((prisma as any).dealForecastSnapshot, "create").mockImplementation(
      async (args: any) => {
        const record = {
          id: `fsnap_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          ...args.data,
          createdAt: new Date(),
        };
        mockForecastSnapshots.push(record);
        return record;
      }
    );

    jest.spyOn((prisma as any).dealForecastSnapshot, "findMany").mockImplementation(
      async (args: any) => {
        const where = args?.where || {};
        let results = [...mockForecastSnapshots];
        if (where.organizationId) {
          results = results.filter((s) => s.organizationId === where.organizationId);
        }
        results.sort(
          (a, b) =>
            new Date(b.snapshotTimestamp).getTime() - new Date(a.snapshotTimestamp).getTime()
        );
        if (args?.take) {
          results = results.slice(0, args.take);
        }
        return results;
      }
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ==========================================================================
  // 1. DEAL AGING & STAGE VELOCITY
  // ==========================================================================
  describe("1. Deal Aging & Stage Velocity", () => {
    it("should calculate deal open days and current stage age accurately", () => {
      const deal = mockDeals[0]; // Created Aug 1, entered HOT on Sep 5, asOf Sep 18
      const aging = DealAgingVelocityService.calculateDealAging(deal, asOf);

      expect(aging.dealId).toBe("deal_commit_1");
      expect(aging.openDays).toBe(48); // Aug 1 to Sep 18 = 48 days
      expect(aging.currentStageAgeDays).toBe(13); // Sep 5 to Sep 18 = 13 days
      expect(aging.isPastCloseDate).toBe(false); // Close date is Sep 25
      expect(aging.daysPastCloseDate).toBe(0);
    });

    it("should calculate stage dwell times and benchmark velocity from historical transitions", () => {
      const deal = mockDeals[0];
      const transitions = [
        { oldStage: "WARM", durationDays: 14 },
        { oldStage: "HOT", durationDays: 20 },
      ];

      const velocity = DealAgingVelocityService.calculateDealVelocity(deal, transitions, asOf);

      expect(velocity.dealId).toBe("deal_commit_1");
      expect(velocity.currentStage).toBe("HOT");
      expect(velocity.averageStageVelocityDays).toBe(20);
      expect(velocity.timeSpentInPreviousStages.length).toBe(1);
      expect(velocity.timeSpentInPreviousStages[0].stage).toBe("WARM");
      expect(velocity.velocityAssessment).toBe("FAST"); // 13 days < 20 * 0.75 (15 days)
    });
  });

  // ==========================================================================
  // 2. EXPECTED-CLOSE SLIPPAGE DETECTION
  // ==========================================================================
  describe("2. Expected-Close Slippage Detection", () => {
    it("should detect slippage when expected close date has expired in the past", () => {
      const slippedDeal = mockDeals[2]; // Close date was Sep 1, asOf Sep 18
      const slippage = DealSlippageService.detectSlippage(slippedDeal, asOf);

      expect(slippage.isSlipped).toBe(true);
      expect(slippage.daysSlipped).toBe(17); // Sep 1 to Sep 18 = 17 days
      expect(slippage.currentStage).toBe("NEW");
      expect(slippage.reason).toContain("passed target by 17 days");
      expect(slippage.evidence.isPastCloseDate).toBe(true);
    });

    it("should not flag terminal closed deals as slipped", () => {
      const wonDeal = mockDeals[3];
      const slippage = DealSlippageService.detectSlippage(wonDeal, asOf);

      expect(slippage.isSlipped).toBe(false);
      expect(slippage.daysSlipped).toBe(0);
    });
  });

  // ==========================================================================
  // 3. FORECAST CATEGORIES & ROLLUPS RECONCILIATION
  // ==========================================================================
  describe("3. Forecast Categories & Rollups", () => {
    it("should deterministically assign forecast categories based on backend rules", () => {
      const commitDeal = mockDeals[0];
      const bestCaseDeal = mockDeals[1];
      const pipelineDeal = mockDeals[2];

      const aging1 = DealAgingVelocityService.calculateDealAging(commitDeal, asOf);
      const aging2 = DealAgingVelocityService.calculateDealAging(bestCaseDeal, asOf);
      const aging3 = DealAgingVelocityService.calculateDealAging(pipelineDeal, asOf);

      const cat1 = DealForecastCategoryService.assignCategory(commitDeal, aging1);
      const cat2 = DealForecastCategoryService.assignCategory(bestCaseDeal, aging2);
      const cat3 = DealForecastCategoryService.assignCategory(pipelineDeal, aging3);

      expect(cat1.category).toBe("COMMIT");
      expect(cat2.category).toBe("BEST_CASE");
      expect(cat3.category).toBe("PIPELINE");
    });

    it("should reconcile forecast rollups with underlying eligible deals (Rollup = Sum of Deals)", async () => {
      const res = await request(app)
        .get("/api/deals/forecast?asOfDate=2026-09-18T12:00:00Z")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res.status).toBe(200);
      const forecast = res.body;

      expect(forecast.organizationId).toBe(orgA);
      expect(forecast.reportingCurrency).toBe("USD");

      // Verify Commit Rollup: deal_commit_1 ($100k) + deal_won_4 ($60k) = $160k
      expect(forecast.commit.dealCount).toBe(2);
      expect(forecast.commit.convertedAmount).toBe(160000);
      expect(forecast.commit.dealIds).toContain("deal_commit_1");
      expect(forecast.commit.dealIds).toContain("deal_won_4");

      // Verify Best Case Rollup: deal_bestcase_2 (EUR 50,000 * 1.08 = $54,000)
      expect(forecast.bestCase.dealCount).toBe(1);
      expect(forecast.bestCase.convertedAmount).toBe(54000);
      expect(forecast.bestCase.dealIds).toContain("deal_bestcase_2");

      // Verify Pipeline Rollup: deal_pipeline_slipped (GBP 40,000 * 1.28 = $51,200)
      expect(forecast.pipeline.dealCount).toBe(1);
      expect(forecast.pipeline.convertedAmount).toBe(51200);
      expect(forecast.pipeline.dealIds).toContain("deal_pipeline_slipped");

      // Reconciliation check: Total = Commit + Best Case + Pipeline
      const calculatedSum =
        forecast.commit.convertedAmount +
        forecast.bestCase.convertedAmount +
        forecast.pipeline.convertedAmount;
      expect(forecast.totalConvertedAmount).toBe(calculatedSum);
      expect(forecast.totalDealsCount).toBe(4);

      // Issue 8: Verify internal engine rulesVersion is omitted from customer-facing response
      expect(forecast.rulesVersion).toBeUndefined();
    });
  });

  // ==========================================================================
  // 4. MULTI-CURRENCY & EXCHANGE-RATE SNAPSHOT STABILITY
  // ==========================================================================
  describe("4. Multi-Currency & Exchange-Rate Snapshot Stability", () => {
    it("should support conversion to alternate reporting currencies (e.g. EUR)", async () => {
      const res = await request(app)
        .get("/api/deals/forecast?reportingCurrency=EUR&asOfDate=2026-09-18T12:00:00Z")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.reportingCurrency).toBe("EUR");
      expect(res.body.exchangeRates).toBeDefined();
      expect(res.body.exchangeRates["EUR"]).toBe(1.0);
    });

    it("should preserve historical snapshot amounts even if exchange rates change later", async () => {
      // 1. Take initial forecast snapshot
      const res1 = await request(app)
        .get("/api/deals/forecast?asOfDate=2026-09-18T12:00:00Z")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res1.status).toBe(200);
      const initialSnapshotId = res1.body.snapshotId;
      const initialTotal = res1.body.totalConvertedAmount;

      // 2. Query historical forecast snapshots endpoint
      const res2 = await request(app)
        .get("/api/deals/forecast/snapshots")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res2.status).toBe(200);
      expect(res2.body.count).toBeGreaterThanOrEqual(1);

      const storedSnapshot = res2.body.snapshots.find((s: any) => s.id === initialSnapshotId);
      expect(storedSnapshot).toBeDefined();
      expect(storedSnapshot.totalConvertedAmount).toBe(initialTotal);
      expect(storedSnapshot.exchangeRates["EUR"]).toBe(1.08);

      // 3. Simulate organization exchange rate update in database (e.g. EUR goes to 1.50)
      mockExchangeRates.push({
        id: "cr_eur_update",
        organizationId: orgA,
        sourceCurrency: "EUR",
        targetCurrency: "USD",
        rate: 1.5,
        effectiveDate: new Date(),
      });

      // 4. Historical snapshot MUST remain stable and unchanged
      const res3 = await request(app)
        .get("/api/deals/forecast/snapshots")
        .set("Authorization", `Bearer ${adminTokenA}`);

      const postUpdateSnapshot = res3.body.snapshots.find((s: any) => s.id === initialSnapshotId);
      expect(postUpdateSnapshot.totalConvertedAmount).toBe(initialTotal);
      expect(postUpdateSnapshot.exchangeRates["EUR"]).toBe(1.08); // Frozen rate
    });
  });

  // ==========================================================================
  // 5. DEAL FORECAST DETAILS API
  // ==========================================================================
  describe("5. Deal Forecast Detail API", () => {
    it("should return comprehensive forecast details, aging, velocity, and slippage for single deal", async () => {
      const res = await request(app)
        .get("/api/deals/deal_commit_1/forecast?asOfDate=2026-09-18T12:00:00Z")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.dealId).toBe("deal_commit_1");
      expect(res.body.forecastCategory).toBe("COMMIT");
      expect(res.body.convertedAmount).toBe(100000);
      expect(res.body.aging.openDays).toBe(48);
      expect(res.body.velocity.currentStage).toBe("HOT");
      expect(res.body.slippage.isSlipped).toBe(false);
      expect(res.body.timestamps.asOfDate).toBeDefined();
    });
  });

  // ==========================================================================
  // 6. SECURITY & MULTI-TENANT ISOLATION
  // ==========================================================================
  describe("6. Security & Multi-Tenant Organization Isolation", () => {
    it("should prevent Organization B from accessing Organization A's deal forecast (404 Not Found)", async () => {
      const res = await request(app)
        .get("/api/deals/deal_commit_1/forecast")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(404);
    });

    it("should isolate Organization B from seeing Organization A deals in organization forecast rollups", async () => {
      const res = await request(app)
        .get("/api/deals/forecast")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(200);
      expect(res.body.organizationId).toBe(orgB);
      // Org B only has deal_org_b_secret ($300,000)
      expect(res.body.commit.dealIds).not.toContain("deal_commit_1");
      expect(res.body.totalDealsCount).toBe(1);
      expect(res.body.totalConvertedAmount).toBe(300000);
    });

    it("should reject unauthenticated requests with 401 Unauthorized", async () => {
      const res1 = await request(app).get("/api/deals/forecast");
      expect(res1.status).toBe(401);

      const res2 = await request(app).get("/api/deals/forecast/snapshots");
      expect(res2.status).toBe(401);

      const res3 = await request(app).get("/api/deals/deal_commit_1/forecast");
      expect(res3.status).toBe(401);
    });

    it("should allow regular USER and VIEWER in Organization A to view forecast data", async () => {
      const userRes = await request(app)
        .get("/api/deals/forecast")
        .set("Authorization", `Bearer ${userTokenA}`);
      expect(userRes.status).toBe(200);

      const viewerRes = await request(app)
        .get("/api/deals/deal_commit_1/forecast")
        .set("Authorization", `Bearer ${viewerTokenA}`);
      expect(viewerRes.status).toBe(200);
    });
  });

  // ==========================================================================
  // 7. SWAGGER / OPENAPI DOCUMENTATION
  // ==========================================================================
  describe("7. Swagger / OpenAPI Documentation", () => {
    it("should document all 3 Day 4 forecast endpoints in openApiSpec", () => {
      const paths = openApiSpec.paths;
      expect(paths["/api/deals/forecast"]).toBeDefined();
      expect(paths["/api/deals/forecast"].get).toBeDefined();

      expect(paths["/api/deals/forecast/snapshots"]).toBeDefined();
      expect(paths["/api/deals/forecast/snapshots"].get).toBeDefined();

      expect(paths["/api/deals/{id}/forecast"]).toBeDefined();
      expect(paths["/api/deals/{id}/forecast"].get).toBeDefined();
    });
  });
});
