import request from "supertest";
import app from "../app";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import { openApiSpec } from "../docs/swagger";
import { HistoricalDatasetService } from "../services/dealWinProbability/historicalDataset.service";
import { WinProbabilityEngineService } from "../services/dealWinProbability/winProbabilityEngine.service";
import { WinProbabilityEvaluationService } from "../services/dealWinProbability/winProbabilityEvaluation.service";
import { DealFeatureVector } from "../services/dealWinProbability/types";

describe("BE-2 Day 3: Win Probability, Prediction Snapshots & Calibration Test Suite", () => {
  const orgA = "org_alpha_winprob";
  const orgB = "org_beta_winprob";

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
  let mockSnapshots: any[] = [];
  let mockEvaluations: any[] = [];
  let mockAuditLogs: any[] = [];

  beforeEach(() => {
    mockSnapshots = [];
    mockEvaluations = [];
    mockAuditLogs = [];

    mockDeals = [
      // Target Open Deal in Org A
      {
        id: "deal_target_101",
        organizationId: orgA,
        name: "Acme Global Cloud Transformation",
        stage: "WARM",
        amount: 85000,
        currency: "USD",
        closeDate: new Date("2026-11-15T00:00:00Z"),
        createdAt: new Date("2026-08-10T00:00:00Z"),
        updatedAt: new Date("2026-09-15T10:00:00Z"),
        contact: {
          id: "ct_01",
          name: "Dr. Elena Vance",
          position: "Chief Technology Officer",
        },
        health: {
          score: 82.0,
          status: "HEALTHY",
        },
        risks: [],
        activities: [
          { id: "act_1", type: "CALL", createdAt: new Date("2026-09-10T00:00:00Z") },
          { id: "act_2", type: "STAGE_CHANGE", createdAt: new Date("2026-09-12T00:00:00Z") },
        ],
        emails: [{ id: "em_1", subject: "Architecture Review", createdAt: new Date("2026-09-14T00:00:00Z") }],
        meetings: [{ id: "meet_1", title: "Security Review", startTime: new Date("2026-09-15T00:00:00Z") }],
        Task: [{ id: "tsk_1", title: "Follow up", status: "DONE" }],
        _count: {
          activities: 2,
          emails: 1,
          meetings: 1,
          Task: 1,
        },
      },
      // Target Degraded Deal in Org A
      {
        id: "deal_target_degraded",
        organizationId: orgA,
        name: "Stalled Legacy Deal",
        stage: "NEW",
        amount: 30000,
        currency: "USD",
        closeDate: new Date("2026-10-01T00:00:00Z"),
        createdAt: new Date("2026-05-01T00:00:00Z"), // Old age: >100 days
        updatedAt: new Date("2026-07-01T10:00:00Z"),
        contact: {
          id: "ct_02",
          name: "Bob Assistant",
          position: "Intern",
        },
        health: {
          score: 35.0,
          status: "CRITICAL",
        },
        risks: [
          { id: "rsk_1", riskType: "INACTIVITY", severity: "HIGH", isActive: true },
          { id: "rsk_2", riskType: "MISSING_DECISION_MAKER", severity: "MEDIUM", isActive: true },
        ],
        activities: [],
        emails: [],
        meetings: [],
        Task: [],
        _count: {
          activities: 0,
          emails: 0,
          meetings: 0,
          Task: 0,
        },
      },
      // Historical WON deals in Org A
      {
        id: "hist_won_1",
        organizationId: orgA,
        name: "Historical Won 1",
        stage: "WON",
        amount: 75000,
        currency: "USD",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-03-01T00:00:00Z"),
        health: { score: 90 },
        risks: [],
        _count: { activities: 4, emails: 3, meetings: 2, Task: 1 },
      },
      {
        id: "hist_won_2",
        organizationId: orgA,
        name: "Historical Won 2",
        stage: "WON",
        amount: 120000,
        currency: "USD",
        createdAt: new Date("2026-02-01T00:00:00Z"),
        updatedAt: new Date("2026-04-01T00:00:00Z"),
        health: { score: 85 },
        risks: [],
        _count: { activities: 5, emails: 4, meetings: 3, Task: 2 },
      },
      // Historical LOST deals in Org A
      {
        id: "hist_lost_1",
        organizationId: orgA,
        name: "Historical Lost 1",
        stage: "LOST",
        amount: 40000,
        currency: "USD",
        createdAt: new Date("2026-01-15T00:00:00Z"),
        updatedAt: new Date("2026-02-15T00:00:00Z"),
        health: { score: 40 },
        risks: [{ id: "rsk_h1", isActive: true }],
        _count: { activities: 1, emails: 0, meetings: 0, Task: 0 },
      },
      // Deal in Org B
      {
        id: "deal_org_b_1",
        organizationId: orgB,
        name: "Org B Private Deal",
        stage: "HOT",
        amount: 200000,
        currency: "USD",
        createdAt: new Date("2026-08-01T00:00:00Z"),
        updatedAt: new Date("2026-09-01T00:00:00Z"),
        _count: { activities: 2, emails: 1, meetings: 1, Task: 0 },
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
        if (where.stage?.in && !where.stage.in.includes(d.stage)) return false;
        return true;
      });
    });

    jest.spyOn((prisma as any).dealWinProbabilitySnapshot, "create").mockImplementation(
      async (args: any) => {
        const record = {
          id: `snap_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          ...args.data,
          createdAt: new Date(),
        };
        mockSnapshots.push(record);
        return record;
      }
    );

    jest.spyOn((prisma as any).dealWinProbabilitySnapshot, "findMany").mockImplementation(
      async (args: any) => {
        const where = args?.where || {};
        let results = [...mockSnapshots];
        if (where.organizationId) {
          results = results.filter((s) => s.organizationId === where.organizationId);
        }
        if (where.dealId) {
          results = results.filter((s) => s.dealId === where.dealId);
        }
        if (where.modelVersion) {
          results = results.filter((s) => s.modelVersion === where.modelVersion);
        }
        if (where.deal?.stage?.in) {
          results = results.filter((s) => {
            const matchedDeal = mockDeals.find((d) => d.id === s.dealId);
            return matchedDeal && where.deal.stage.in.includes(matchedDeal.stage);
          });
        }
        // Attach joined deal if requested
        if (args?.include?.deal) {
          results = results.map((s) => ({
            ...s,
            deal: mockDeals.find((d) => d.id === s.dealId) || null,
          }));
        }
        // Sort descending by predictionTimestamp
        results.sort(
          (a, b) =>
            new Date(b.predictionTimestamp).getTime() - new Date(a.predictionTimestamp).getTime()
        );
        if (args?.take) {
          results = results.slice(0, args.take);
        }
        return results;
      }
    );

    jest.spyOn((prisma as any).dealPredictionEvaluation, "create").mockImplementation(
      async (args: any) => {
        const record = {
          id: `eval_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          ...args.data,
          createdAt: new Date(),
        };
        mockEvaluations.push(record);
        return record;
      }
    );

    jest.spyOn((prisma as any).auditLog, "create").mockImplementation(async (args: any) => {
      const record = { id: `audit_${Date.now()}`, ...args.data, createdAt: new Date() };
      mockAuditLogs.push(record);
      return record;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ==========================================================================
  // 1. HISTORICAL FEATURE DATASET CREATION
  // ==========================================================================
  describe("1. Historical Feature Dataset Creation", () => {
    it("should build dataset strictly from actual closed deal outcomes in the database", async () => {
      const dataset = await HistoricalDatasetService.extractHistoricalDataset(orgA);

      expect(dataset.organizationId).toBe(orgA);
      expect(dataset.totalClosed).toBe(3); // 2 won, 1 lost
      expect(dataset.totalWon).toBe(2);
      expect(dataset.totalLost).toBe(1);

      // Laplace smoothing prior: (2 + 1) / (3 + 3) = 3 / 6 = 0.5
      expect(dataset.baseWinRate).toBe(0.5);

      // Verified touchpoints distributions from actual closed deals
      expect(dataset.medianTouchpointsWon).toBeGreaterThanOrEqual(dataset.medianTouchpointsLost);
      expect(dataset.avgHealthScoreWon).toBeGreaterThanOrEqual(dataset.avgHealthScoreLost);
    });

    it("should exclude open deals from the historical outcome dataset", async () => {
      const dataset = await HistoricalDatasetService.extractHistoricalDataset(orgA);
      // Org A has 2 open deals (deal_target_101, deal_target_degraded) and 3 closed deals
      // totalClosed must only count closed deals
      expect(dataset.totalClosed).toBe(3);
    });

    it("should extract structured feature vector from a target deal", () => {
      const targetDeal = mockDeals[0];
      const features = HistoricalDatasetService.extractDealFeatureVector(targetDeal, asOf);

      expect(features.dealId).toBe("deal_target_101");
      expect(features.stage).toBe("WARM");
      expect(features.amount).toBe(85000);
      expect(features.healthScore).toBe(82.0);
      expect(features.activeRisksCount).toBe(0);
      expect(features.hasDecisionMaker).toBe(true);
      expect(features.touchpointsCount).toBe(5);
      expect(features.evidenceTimestamp).toBeDefined();
    });
  });

  // ==========================================================================
  // 2. WIN PROBABILITY CALCULATION & REPRODUCIBILITY
  // ==========================================================================
  describe("2. Win Probability Engine & Reproducibility", () => {
    it("should produce the exact same prediction given identical inputs and reference date (Deterministic)", async () => {
      const dataset = await HistoricalDatasetService.extractHistoricalDataset(orgA);
      const features = HistoricalDatasetService.extractDealFeatureVector(mockDeals[0], asOf);

      const pred1 = WinProbabilityEngineService.calculate(features, dataset, asOf);
      const pred2 = WinProbabilityEngineService.calculate(features, dataset, asOf);

      expect(pred1.probability).toBe(pred2.probability);
      expect(pred1.confidence).toBe(pred2.confidence);
      expect(pred1.modelVersion).toBe("1.0.0");
      expect(pred1.predictedOutcome).toBe(pred2.predictedOutcome);
      expect(pred1.factorBreakdown).toEqual(pred2.factorBreakdown);
    });

    it("should return boundary predictions for terminal stages (WON = 100%, LOST = 0%)", async () => {
      const dataset = await HistoricalDatasetService.extractHistoricalDataset(orgA);

      const wonFeatures: DealFeatureVector = {
        dealId: "d_won",
        stage: "WON",
        amount: 50000,
        currency: "USD",
        ageDays: 30,
        touchpointsCount: 10,
        healthScore: 90,
        activeRisksCount: 0,
        hasDecisionMaker: true,
        pipelineId: null,
        pipelineStageId: null,
        stageOrder: null,
        evidenceTimestamp: asOf,
      };

      const lostFeatures: DealFeatureVector = {
        ...wonFeatures,
        dealId: "d_lost",
        stage: "LOST",
      };

      const wonPred = WinProbabilityEngineService.calculate(wonFeatures, dataset, asOf);
      const lostPred = WinProbabilityEngineService.calculate(lostFeatures, dataset, asOf);

      expect(wonPred.probability).toBe(100.0);
      expect(wonPred.confidence).toBe(1.0);
      expect(wonPred.predictedOutcome).toBe("WON");

      expect(lostPred.probability).toBe(0.0);
      expect(lostPred.confidence).toBe(1.0);
      expect(lostPred.predictedOutcome).toBe("LOST");
    });

    it("should predict higher win probability for healthy, active deals compared to stalled, degraded deals", async () => {
      const dataset = await HistoricalDatasetService.extractHistoricalDataset(orgA);

      const healthyFeatures = HistoricalDatasetService.extractDealFeatureVector(mockDeals[0], asOf);
      const degradedFeatures = HistoricalDatasetService.extractDealFeatureVector(mockDeals[1], asOf);

      const healthyPred = WinProbabilityEngineService.calculate(healthyFeatures, dataset, asOf);
      const degradedPred = WinProbabilityEngineService.calculate(degradedFeatures, dataset, asOf);

      expect(healthyPred.probability).toBeGreaterThan(degradedPred.probability);
      expect(healthyPred.factorBreakdown.healthAdjustment).toBeGreaterThan(
        degradedPred.factorBreakdown.healthAdjustment
      );
      expect(degradedPred.factorBreakdown.riskPenalty).toBeLessThan(0);
    });

    it("should include modelVersion, confidence, and factorBreakdown in output", async () => {
      const dataset = await HistoricalDatasetService.extractHistoricalDataset(orgA);
      const features = HistoricalDatasetService.extractDealFeatureVector(mockDeals[0], asOf);
      const pred = WinProbabilityEngineService.calculate(features, dataset, asOf);

      expect(pred.modelVersion).toBe("1.0.0");
      expect(pred.confidence).toBeGreaterThanOrEqual(0.0);
      expect(pred.confidence).toBeLessThanOrEqual(1.0);
      expect(pred.factorBreakdown).toHaveProperty("baseWinRate");
      expect(pred.factorBreakdown).toHaveProperty("stageRate");
      expect(pred.factorBreakdown).toHaveProperty("engagementMultiplier");
      expect(pred.factorBreakdown).toHaveProperty("healthAdjustment");
      expect(pred.factorBreakdown).toHaveProperty("riskPenalty");
    });
  });

  // ==========================================================================
  // 3. PREDICTION SNAPSHOT PERSISTENCE & TIMELINE
  // ==========================================================================
  describe("3. Prediction Snapshots", () => {
    it("should create and persist an immutable prediction snapshot upon API request", async () => {
      const res = await request(app)
        .get("/api/deals/deal_target_101/win-probability")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.dealId).toBe("deal_target_101");
      expect(typeof res.body.probability).toBe("number");
      expect(typeof res.body.confidence).toBe("number");
      expect(res.body.modelVersion).toBe("1.0.0");
      expect(res.body.evidenceTimestamp).toBeDefined();
      expect(res.body.snapshotId).toBeDefined();

      expect(mockSnapshots.length).toBe(1);
      expect(mockSnapshots[0].dealId).toBe("deal_target_101");
    });

    it("should preserve multiple historical snapshots without overwriting previous predictions", async () => {
      // First prediction snapshot
      await request(app)
        .get("/api/deals/deal_target_101/win-probability?asOfDate=2026-09-10T00:00:00Z")
        .set("Authorization", `Bearer ${adminTokenA}`);

      // Second prediction snapshot
      await request(app)
        .get("/api/deals/deal_target_101/win-probability?asOfDate=2026-09-15T00:00:00Z")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(mockSnapshots.length).toBe(2);

      // Query snapshot timeline
      const res = await request(app)
        .get("/api/deals/deal_target_101/win-probability/snapshots")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.dealId).toBe("deal_target_101");
      expect(res.body.count).toBe(2);
      expect(res.body.snapshots.length).toBe(2);
      expect(res.body.snapshots[0].probability).toBeDefined();
      expect(res.body.snapshots[0].confidence).toBeDefined();
      expect(res.body.snapshots[0].modelVersion).toBe("1.0.0");
      expect(res.body.snapshots[0].predictionTimestamp).toBeDefined();
      expect(res.body.snapshots[0].evidenceTimestamp).toBeDefined();
    });
  });

  // ==========================================================================
  // 4. CALIBRATION & EVALUATION MECHANISM
  // ==========================================================================
  describe("4. Calibration & Model Evaluation", () => {
    it("should evaluate historical predictions against actual outcomes and compute Brier score", async () => {
      // Seed historical prediction snapshots for closed deals
      mockSnapshots.push(
        {
          id: "snap_hist_1",
          dealId: "hist_won_1",
          organizationId: orgA,
          probability: 80.0, // Predicted 0.8, Actual was WON (1)
          confidence: 0.85,
          modelVersion: "1.0.0",
          predictionTimestamp: new Date("2026-02-15T00:00:00Z"),
          evidenceTimestamp: new Date("2026-02-15T00:00:00Z"),
          features: {},
          metadata: {},
        },
        {
          id: "snap_hist_2",
          dealId: "hist_won_2",
          organizationId: orgA,
          probability: 70.0, // Predicted 0.7, Actual was WON (1)
          confidence: 0.8,
          modelVersion: "1.0.0",
          predictionTimestamp: new Date("2026-03-15T00:00:00Z"),
          evidenceTimestamp: new Date("2026-03-15T00:00:00Z"),
          features: {},
          metadata: {},
        },
        {
          id: "snap_hist_3",
          dealId: "hist_lost_1",
          organizationId: orgA,
          probability: 25.0, // Predicted 0.25, Actual was LOST (0)
          confidence: 0.75,
          modelVersion: "1.0.0",
          predictionTimestamp: new Date("2026-02-01T00:00:00Z"),
          evidenceTimestamp: new Date("2026-02-01T00:00:00Z"),
          features: {},
          metadata: {},
        }
      );

      const evalResult = await WinProbabilityEvaluationService.evaluateModel(orgA, "1.0.0", {
        asOfDate: asOf,
        userId: "usr_admin_a",
      });

      expect(evalResult.sampleSize).toBe(3);
      expect(evalResult.actualWinRate).toBe(0.667); // 2 out of 3 = 66.7%
      expect(evalResult.predictedWinRate).toBeCloseTo(0.583, 2); // (0.8 + 0.7 + 0.25) / 3 = 0.583

      // Brier score: ((0.8-1)^2 + (0.7-1)^2 + (0.25-0)^2) / 3 = (0.04 + 0.09 + 0.0625) / 3 = 0.0642
      expect(evalResult.brierScore).toBeLessThan(0.15); // Well calibrated
      expect(evalResult.calibrationError).toBeDefined();
      expect(evalResult.buckets.length).toBe(5);
      expect(evalResult.modelVersion).toBe("1.0.0");

      // Verify evaluation was persisted in DealPredictionEvaluation
      expect(mockEvaluations.length).toBe(1);
      expect(mockEvaluations[0].organizationId).toBe(orgA);
      expect(mockEvaluations[0].sampleSize).toBe(3);

      // Verify audit event was logged
      expect(mockAuditLogs.some((l) => l.action === "MODEL_PREDICTION_EVALUATED")).toBe(true);
    });

    it("should return empty metrics gracefully when no closed predictions exist for evaluation", async () => {
      const evalResult = await WinProbabilityEvaluationService.evaluateModel("org_empty", "1.0.0");
      expect(evalResult.sampleSize).toBe(0);
      expect(evalResult.brierScore).toBe(0);
      expect(evalResult.actualWinRate).toBe(0);
    });
  });

  // ==========================================================================
  // 5. SECURITY & MULTI-TENANT ISOLATION
  // ==========================================================================
  describe("5. Security & Multi-Tenant Organization Isolation", () => {
    it("should prevent Organization B from accessing Organization A's deal win probability (404 Not Found)", async () => {
      const res = await request(app)
        .get("/api/deals/deal_target_101/win-probability")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(404);
    });

    it("should prevent Organization B from accessing Organization A's win probability snapshots (404 Not Found)", async () => {
      const res = await request(app)
        .get("/api/deals/deal_target_101/win-probability/snapshots")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(404);
    });

    it("should reject unauthenticated requests with 401 Unauthorized", async () => {
      const res = await request(app).get("/api/deals/deal_target_101/win-probability");
      expect(res.status).toBe(401);
    });

    it("should allow regular USER and VIEWER in the organization to read win probability without exposing technical model internals (Issue 11)", async () => {
      const userRes = await request(app)
        .get("/api/deals/deal_target_101/win-probability")
        .set("Authorization", `Bearer ${userTokenA}`);
      expect(userRes.status).toBe(200);
      expect(userRes.body.dealId).toBe("deal_target_101");
      expect(userRes.body.probability).toBeDefined();
      // Issue 11: model internals omitted for customer-facing views
      expect(userRes.body.modelVersion).toBeUndefined();
      expect(userRes.body.snapshotId).toBeUndefined();
      expect(userRes.body.evidenceTimestamp).toBeUndefined();

      const viewerRes = await request(app)
        .get("/api/deals/deal_target_101/win-probability")
        .set("Authorization", `Bearer ${viewerTokenA}`);
      expect(viewerRes.status).toBe(200);
      expect(viewerRes.body.probability).toBeDefined();
      expect(viewerRes.body.modelVersion).toBeUndefined();
    });
  });

  // ==========================================================================
  // 6. SWAGGER / OPENAPI DOCUMENTATION
  // ==========================================================================
  describe("6. Swagger / OpenAPI Documentation", () => {
    it("should document both win probability endpoints in openApiSpec", () => {
      const paths = openApiSpec.paths;
      expect(paths["/api/deals/{id}/win-probability"]).toBeDefined();
      expect(paths["/api/deals/{id}/win-probability"].get).toBeDefined();

      expect(paths["/api/deals/{id}/win-probability/snapshots"]).toBeDefined();
      expect(paths["/api/deals/{id}/win-probability/snapshots"].get).toBeDefined();
    });
  });
});

