import request from "supertest";
import app from "../app";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import { openApiSpec } from "../docs/swagger";
import { InactivityDetector } from "../services/dealHealth/detectors/inactivityDetector";
import { MissingDecisionMakerDetector } from "../services/dealHealth/detectors/missingDecisionMakerDetector";
import { WeakEngagementDetector } from "../services/dealHealth/detectors/weakEngagementDetector";
import { PricingIssueDetector } from "../services/dealHealth/detectors/pricingIssueDetector";
import { CompetitorDetector } from "../services/dealHealth/detectors/competitorDetector";
import { LegalProcurementDetector } from "../services/dealHealth/detectors/legalProcurementDetector";
import { DealHealthScoreEngineService } from "../services/dealHealth/dealHealthScoreEngine.service";
import { DealRiskEngineService } from "../services/dealHealth/dealRiskEngine.service";
import { DealDataForAnalysis } from "../services/dealHealth/detectors/types";

describe("BE-2 Day 2: Deal Health Score & Automatic Risk Detection Test Suite", () => {
  const orgA = "org_alpha_health";
  const orgB = "org_beta_health";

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

  const asOf = new Date("2026-09-17T12:00:00Z");

  // In-memory data store for prisma mocks
  let mockDeals: any[] = [];
  let mockDealHealths: any[] = [];
  let mockDealRisks: any[] = [];
  let mockDetectorConfigs: any[] = [];
  let mockAuditLogs: any[] = [];

  beforeEach(() => {
    mockDeals = [
      {
        id: "deal_101",
        organizationId: orgA,
        name: "Enterprise Cloud Suite",
        stage: "WARM",
        amount: 50000,
        currency: "USD",
        closeDate: new Date("2026-10-15T00:00:00Z"),
        createdAt: new Date("2026-08-01T00:00:00Z"),
        updatedAt: new Date("2026-09-16T10:00:00Z"),
        contact: {
          id: "ct_01",
          name: "Sarah Connors",
          position: "Chief Technology Officer",
          email: "sarah@cyberdyne.com",
          notes: "Decision maker for infrastructure",
        },
        activities: [
          {
            id: "act_1",
            type: "CALL",
            message: "Quarterly review call with CTO",
            createdAt: new Date("2026-09-15T10:00:00Z"),
          },
          {
            id: "act_2",
            type: "STAGE_CHANGE",
            message: "Moved to WARM",
            createdAt: new Date("2026-09-10T10:00:00Z"),
          },
        ],
        dealNotes: [
          {
            id: "note_1",
            note: "Customer is excited about Q4 rollout.",
            createdAt: new Date("2026-09-12T10:00:00Z"),
          },
        ],
        meetings: [
          {
            id: "meet_1",
            title: "Architecture Walkthrough",
            startTime: new Date("2026-09-14T10:00:00Z"),
            endTime: new Date("2026-09-14T11:00:00Z"),
          },
        ],
        emails: [
          {
            id: "em_1",
            subject: "Pricing Proposal V2",
            createdAt: new Date("2026-09-11T10:00:00Z"),
          },
        ],
        Task: [
          {
            id: "task_1",
            title: "Legal NDA Review",
            description: "Review standard mutual NDA",
            status: "DONE",
            dueDate: new Date("2026-09-05T00:00:00Z"),
            priority: "MEDIUM",
          },
        ],
        invoices: [],
      },
      {
        id: "deal_inactive_critical",
        organizationId: orgA,
        name: "Stalled Deal with Competitor",
        stage: "HOT",
        amount: 0,
        currency: "USD",
        closeDate: new Date("2026-09-01T00:00:00Z"), // Overdue close date
        createdAt: new Date("2026-07-01T00:00:00Z"),
        updatedAt: new Date("2026-08-01T00:00:00Z"), // 47 days inactive
        contact: null, // Missing decision maker
        activities: [],
        dealNotes: [
          {
            id: "note_bad",
            note: "Customer said Salesforce is 40% cheaper and they have budget constraint.",
            createdAt: new Date("2026-08-01T00:00:00Z"),
          },
        ],
        meetings: [],
        emails: [],
        Task: [
          {
            id: "task_delayed_legal",
            title: "Procurement Security Review",
            description: "Overdue procurement questionnaire",
            status: "IN_PROGRESS",
            dueDate: new Date("2026-08-15T00:00:00Z"), // Overdue
            priority: "HIGH",
          },
        ],
        invoices: [
          {
            id: "inv_overdue",
            status: "PENDING",
            dueDate: new Date("2026-08-20T00:00:00Z"),
            items: [{ price: 10000, quantity: 1 }],
          },
        ],
      },
    ];

    mockDealHealths = [];
    mockDealRisks = [];
    mockDetectorConfigs = [];
    mockAuditLogs = [];

    // Mock Prisma methods
    jest.spyOn((prisma as any).user, "findUnique").mockImplementation(async (args: any) => {
      const id = args?.where?.id;
      if (id && id.endsWith("_a")) {
        return {
          id,
          name: "User Alpha",
          role: id.includes("admin") ? "ADMIN" : id.includes("manager") ? "MANAGER" : id.includes("viewer") ? "VIEWER" : "USER",
          isActive: true,
          isSuspended: false,
          organizationId: orgA,
        } as any;
      }
      if (id && id.endsWith("_b")) {
        return {
          id,
          name: "User Beta",
          role: "ADMIN",
          isActive: true,
          isSuspended: false,
          organizationId: orgB,
        } as any;
      }
      return null;
    });

    jest.spyOn((prisma as any).deal, "findFirst").mockImplementation(async (args: any) => {
      const { id, organizationId } = args?.where || {};
      return mockDeals.find((d) => d.id === id && (!organizationId || d.organizationId === organizationId)) || null;
    });

    jest.spyOn((prisma as any).dealHealth, "findFirst").mockImplementation(async (args: any) => {
      const { dealId, organizationId } = args?.where || {};
      return (
        mockDealHealths.find(
          (h) => h.dealId === dealId && (!organizationId || h.organizationId === organizationId)
        ) || null
      );
    });

    jest.spyOn((prisma as any).dealHealth, "upsert").mockImplementation(async (args: any) => {
      const dealId = args.where.dealId;
      const existingIdx = mockDealHealths.findIndex((h) => h.dealId === dealId);
      const record = {
        id: existingIdx >= 0 ? mockDealHealths[existingIdx].id : `dh_${Date.now()}_${Math.random()}`,
        ...(existingIdx >= 0 ? args.update : args.create),
        dealId,
        createdAt: existingIdx >= 0 ? mockDealHealths[existingIdx].createdAt : new Date(),
        updatedAt: new Date(),
      };
      if (existingIdx >= 0) {
        mockDealHealths[existingIdx] = record;
      } else {
        mockDealHealths.push(record);
      }
      return record;
    });

    jest.spyOn((prisma as any).dealRisk, "findMany").mockImplementation(async (args: any) => {
      let results = [...mockDealRisks];
      const where = args?.where || {};
      if (where.organizationId) {
        results = results.filter((r) => r.organizationId === where.organizationId);
      }
      if (where.dealId) {
        results = results.filter((r) => r.dealId === where.dealId);
      }
      if (where.riskType) {
        results = results.filter((r) => r.riskType === where.riskType);
      }
      if (where.severity) {
        results = results.filter((r) => r.severity === where.severity);
      }
      if (where.isActive !== undefined) {
        results = results.filter((r) => r.isActive === where.isActive);
      }
      return results;
    });

    jest.spyOn((prisma as any).dealRisk, "findFirst").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return (
        mockDealRisks.find((r) => {
          if (where.id && r.id !== where.id) return false;
          if (where.organizationId && r.organizationId !== where.organizationId) return false;
          if (where.dealId && r.dealId !== where.dealId) return false;
          if (where.riskType && r.riskType !== where.riskType) return false;
          if (where.isActive !== undefined && r.isActive !== where.isActive) return false;
          return true;
        }) || null
      );
    });

    jest.spyOn((prisma as any).dealRisk, "count").mockImplementation(async (args: any) => {
      const items = await ((prisma as any).dealRisk.findMany as any)(args);
      return items.length;
    });

    jest.spyOn((prisma as any).dealRisk, "create").mockImplementation(async (args: any) => {
      const record = {
        id: `risk_${Date.now()}_${Math.random()}`,
        ...args.data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockDealRisks.push(record);
      return record;
    });

    jest.spyOn((prisma as any).dealRisk, "update").mockImplementation(async (args: any) => {
      const idx = mockDealRisks.findIndex((r) => r.id === args.where.id);
      if (idx >= 0) {
        mockDealRisks[idx] = { ...mockDealRisks[idx], ...args.data, updatedAt: new Date() };
        return mockDealRisks[idx];
      }
      return null;
    });

    jest.spyOn((prisma as any).dealRisk, "updateMany").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      let count = 0;
      mockDealRisks.forEach((r, idx) => {
        if (
          (!where.dealId || r.dealId === where.dealId) &&
          (!where.organizationId || r.organizationId === where.organizationId) &&
          (where.isActive === undefined || r.isActive === where.isActive) &&
          (!where.riskType?.notIn || !where.riskType.notIn.includes(r.riskType))
        ) {
          mockDealRisks[idx] = { ...r, ...args.data, updatedAt: new Date() };
          count++;
        }
      });
      return { count };
    });

    jest.spyOn((prisma as any).dealRiskDetectorConfig, "findMany").mockImplementation(async (args: any) => {
      const where = args?.where || {};
      return mockDetectorConfigs.filter(
        (c) => !where.organizationId || c.organizationId === where.organizationId
      );
    });

    jest.spyOn((prisma as any).dealRiskDetectorConfig, "findUnique").mockImplementation(async (args: any) => {
      const { organizationId, detector } = args?.where?.organizationId_detector || {};
      return (
        mockDetectorConfigs.find(
          (c) => c.organizationId === organizationId && c.detector === detector
        ) || null
      );
    });

    jest.spyOn((prisma as any).dealRiskDetectorConfig, "upsert").mockImplementation(async (args: any) => {
      const { organizationId, detector } = args.where.organizationId_detector;
      const existingIdx = mockDetectorConfigs.findIndex(
        (c) => c.organizationId === organizationId && c.detector === detector
      );
      const record = {
        id: existingIdx >= 0 ? mockDetectorConfigs[existingIdx].id : `cfg_${Date.now()}`,
        organizationId,
        detector,
        ...(existingIdx >= 0 ? args.update : args.create),
        createdAt: existingIdx >= 0 ? mockDetectorConfigs[existingIdx].createdAt : new Date(),
        updatedAt: new Date(),
      };
      if (existingIdx >= 0) {
        mockDetectorConfigs[existingIdx] = record;
      } else {
        mockDetectorConfigs.push(record);
      }
      return record;
    });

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
  // 1. DETERMINISTIC HEALTH SCORING ENGINE
  // ==========================================================================
  describe("1. Deterministic Health Score Engine", () => {
    it("should produce the exact same health score given identical inputs and reference date", () => {
      const deal = mockDeals[0] as DealDataForAnalysis;
      const detectedRisks: any[] = [];

      const calc1 = DealHealthScoreEngineService.calculate(deal, detectedRisks, asOf);
      const calc2 = DealHealthScoreEngineService.calculate(deal, detectedRisks, asOf);

      expect(calc1.score).toBe(calc2.score);
      expect(calc1.status).toBe(calc2.status);
      expect(calc1.factorScores).toEqual(calc2.factorScores);
      expect(calc1.modelVersion).toBe("1.0.0");
    });

    it("should aggregate all 6 factors properly into a healthy score (>=75)", () => {
      const deal = mockDeals[0] as DealDataForAnalysis;
      const calc = DealHealthScoreEngineService.calculate(deal, [], asOf);

      expect(calc.factorScores.engagement).toBe(20);
      expect(calc.factorScores.inactivity).toBe(20);
      expect(calc.factorScores.stakeholderCoverage).toBe(20);
      expect(calc.factorScores.risk).toBe(20);
      expect(calc.factorScores.pricing).toBe(10);
      expect(calc.factorScores.competition).toBe(10);
      expect(calc.score).toBe(100);
      expect(calc.status).toBe("HEALTHY");
    });

    it("should aggregate degraded factors into a critical score (<50) when risks are detected", () => {
      const badDeal = mockDeals[1] as DealDataForAnalysis;
      const mockRisks = [
        {
          detected: true,
          riskType: "INACTIVITY",
          severity: "HIGH" as const,
          reason: "No activity for 47 days",
          evidence: {},
          evidenceTimestamp: asOf,
          detector: "InactivityDetector",
          detectorVersion: "1.0.0",
        },
        {
          detected: true,
          riskType: "MISSING_DECISION_MAKER",
          severity: "HIGH" as const,
          reason: "No contact attached",
          evidence: {},
          evidenceTimestamp: asOf,
          detector: "MissingDecisionMakerDetector",
          detectorVersion: "1.0.0",
        },
        {
          detected: true,
          riskType: "COMPETITOR_INVOLVEMENT",
          severity: "HIGH" as const,
          reason: "Salesforce active",
          evidence: { detectedCompetitors: ["salesforce"] },
          evidenceTimestamp: asOf,
          detector: "CompetitorDetector",
          detectorVersion: "1.0.0",
        },
      ];

      const calc = DealHealthScoreEngineService.calculate(badDeal, mockRisks, asOf);

      expect(calc.score).toBeLessThan(50);
      expect(calc.status).toBe("CRITICAL");
      expect(calc.factorScores.inactivity).toBe(0); // > 30 days inactive
      expect(calc.factorScores.stakeholderCoverage).toBe(0); // No contact
      expect(calc.factorScores.pricing).toBe(0); // Zero amount
    });
  });

  // ==========================================================================
  // 2. AUTOMATIC RISK DETECTORS
  // ==========================================================================
  describe("2. Automatic Risk Detectors", () => {
    it("InactivityDetector: should fire when days since last touch exceed threshold", () => {
      const deal = mockDeals[1] as DealDataForAnalysis;
      const res = InactivityDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(true);
      expect(res.riskType).toBe("INACTIVITY");
      expect(res.severity).toBe("HIGH");
      expect(res.evidence.daysInactive).toBeGreaterThanOrEqual(40);
      expect(res.evidence.thresholdDays).toBe(14);
      expect(res.evidenceTimestamp).toBeDefined();
    });

    it("InactivityDetector: should NOT fire when deal has recent activity within threshold", () => {
      const deal = mockDeals[0] as DealDataForAnalysis;
      const res = InactivityDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(false);
      expect(res.evidence.daysInactive).toBeLessThan(14);
    });

    it("MissingDecisionMakerDetector: should fire when no contact is attached", () => {
      const deal = mockDeals[1] as DealDataForAnalysis;
      const res = MissingDecisionMakerDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(true);
      expect(res.riskType).toBe("MISSING_DECISION_MAKER");
      expect(res.severity).toBe("HIGH");
      expect(res.evidence.hasContact).toBe(false);
    });

    it("MissingDecisionMakerDetector: should fire when contact has non-executive role", () => {
      const deal = {
        ...mockDeals[0],
        contact: {
          id: "ct_intern",
          name: "Tim Intern",
          position: "Marketing Assistant",
          email: "tim@cyberdyne.com",
        },
      } as DealDataForAnalysis;

      const res = MissingDecisionMakerDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(true);
      expect(res.evidence.isExecutive).toBe(false);
    });

    it("MissingDecisionMakerDetector: should NOT fire when contact is a decision maker (e.g. CTO)", () => {
      const deal = mockDeals[0] as DealDataForAnalysis;
      const res = MissingDecisionMakerDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(false);
      expect(res.evidence.isExecutive).toBe(true);
    });

    it("WeakEngagementDetector: should fire when touchpoints in 30-day window are below threshold", () => {
      const deal = mockDeals[1] as DealDataForAnalysis;
      const res = WeakEngagementDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(true);
      expect(res.riskType).toBe("WEAK_ENGAGEMENT");
      expect(res.evidence.totalTouchpoints).toBe(0);
      expect(res.evidence.minInteractionsThreshold).toBe(3);
    });

    it("WeakEngagementDetector: should NOT fire when deal has sufficient engagement", () => {
      const deal = mockDeals[0] as DealDataForAnalysis;
      const res = WeakEngagementDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(false);
      expect(res.evidence.totalTouchpoints).toBeGreaterThanOrEqual(3);
    });

    it("PricingIssueDetector: should fire on zero amount and pricing objection keywords", () => {
      const deal = mockDeals[1] as DealDataForAnalysis;
      const res = PricingIssueDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(true);
      expect(res.riskType).toBe("PRICING_ISSUE");
      expect(res.evidence.dealAmount).toBe(0);
      expect(res.evidence.zeroOrMissingAmount).toBe(true);
    });

    it("PricingIssueDetector: should NOT fire when amount is positive and no objections exist", () => {
      const deal = mockDeals[0] as DealDataForAnalysis;
      const res = PricingIssueDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(false);
    });

    it("CompetitorDetector: should fire when competitor keywords appear in deal notes", () => {
      const deal = mockDeals[1] as DealDataForAnalysis;
      const res = CompetitorDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(true);
      expect(res.riskType).toBe("COMPETITOR_INVOLVEMENT");
      expect(res.severity).toBe("HIGH");
      expect(res.evidence.detectedCompetitors).toContain("salesforce");
    });

    it("CompetitorDetector: should NOT fire when no competitor mentions exist", () => {
      const deal = mockDeals[0] as DealDataForAnalysis;
      const res = CompetitorDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(false);
    });

    it("LegalProcurementDetector: should fire on overdue legal task and slipped close date", () => {
      const deal = mockDeals[1] as DealDataForAnalysis;
      const res = LegalProcurementDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(true);
      expect(res.riskType).toBe("LEGAL_PROCUREMENT_DELAY");
      expect(res.evidence.delayedLegalTasksCount).toBeGreaterThan(0);
      expect(res.evidence.isCloseDateOverdue).toBe(true);
    });

    it("LegalProcurementDetector: should NOT fire when tasks are completed and close date is future", () => {
      const deal = mockDeals[0] as DealDataForAnalysis;
      const res = LegalProcurementDetector.run(deal, undefined, asOf);

      expect(res.detected).toBe(false);
    });
  });

  // ==========================================================================
  // 3. DETECTOR CONFIGURATION & ORGANIZATION SCOPING
  // ==========================================================================
  describe("3. Configurable Detectors & Scoping", () => {
    it("should allow ADMIN to retrieve detector configurations", async () => {
      const res = await request(app)
        .get("/api/deals/risk-detectors/config")
        .set("Authorization", `Bearer ${adminTokenA}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBe(6);
      const inactivityCfg = res.body.find((c: any) => c.detector === "INACTIVITY");
      expect(inactivityCfg).toBeDefined();
      expect(inactivityCfg.isEnabled).toBe(true);
    });

    it("should allow MANAGER to update detector configuration with custom thresholds", async () => {
      const res = await request(app)
        .put("/api/deals/risk-detectors/config/INACTIVITY")
        .set("Authorization", `Bearer ${managerTokenA}`)
        .send({
          isEnabled: true,
          severity: "CRITICAL",
          parameters: { inactivityDaysThreshold: 21 },
        });

      expect(res.status).toBe(200);
      expect(res.body.detector).toBe("INACTIVITY");
      expect(res.body.severity).toBe("CRITICAL");
      expect(res.body.parameters.inactivityDaysThreshold).toBe(21);

      // Verify audit log recorded
      expect(mockAuditLogs.length).toBeGreaterThan(0);
      const audit = mockAuditLogs.find((a) => a.action === "DEAL_RISK_DETECTOR_CONFIG_UPDATED");
      expect(audit).toBeDefined();
      expect(audit.organizationId).toBe(orgA);
    });

    it("should reject detector configuration update by regular USER (403 Forbidden)", async () => {
      const res = await request(app)
        .put("/api/deals/risk-detectors/config/INACTIVITY")
        .set("Authorization", `Bearer ${userTokenA}`)
        .send({ severity: "HIGH" });

      expect(res.status).toBe(403);
    });

    it("should reject detector configuration update by VIEWER (403 Forbidden)", async () => {
      const res = await request(app)
        .put("/api/deals/risk-detectors/config/INACTIVITY")
        .set("Authorization", `Bearer ${viewerTokenA}`)
        .send({ severity: "HIGH" });

      expect(res.status).toBe(403);
    });

    it("should reject detector configuration update for invalid detector name (400 Bad Request)", async () => {
      const res = await request(app)
        .put("/api/deals/risk-detectors/config/NON_EXISTENT_DETECTOR")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({ isEnabled: false });

      expect(res.status).toBe(400);
    });
  });

  // ==========================================================================
  // 4. DEAL HEALTH & RISK APIS
  // ==========================================================================
  describe("4. Deal Health & Risk APIs", () => {
    it("should compute and return deal health via GET /api/deals/:id/health", async () => {
      const res = await request(app)
        .get("/api/deals/deal_101/health")
        .set("Authorization", `Bearer ${userTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.dealId).toBe("deal_101");
      expect(res.body.score).toBeDefined();
      expect(res.body.status).toBe("HEALTHY");
      expect(res.body.factorScores).toBeDefined();
      expect(res.body.factorScores.engagement).toBe(20);
      expect(res.body.modelVersion).toBe("1.0.0");
    });

    it("should recalculate deal health and detect risks via POST /api/deals/:id/health/recalculate", async () => {
      const res = await request(app)
        .post("/api/deals/deal_inactive_critical/health/recalculate")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({ asOfDate: asOf.toISOString() });

      expect(res.status).toBe(200);
      expect(res.body.health).toBeDefined();
      expect(res.body.health.score).toBeLessThan(50);
      expect(res.body.health.status).toBe("CRITICAL");
      expect(res.body.detectedRisks.length).toBeGreaterThan(0);

      // Verify persistent risks in store
      expect(mockDealRisks.length).toBeGreaterThan(0);
    });

    it("should list risks for a specific deal with structured evidence via GET /api/deals/:id/risks", async () => {
      // First ensure risks exist
      await request(app)
        .post("/api/deals/deal_inactive_critical/health/recalculate")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({ asOfDate: asOf.toISOString() });

      const res = await request(app)
        .get("/api/deals/deal_inactive_critical/risks")
        .set("Authorization", `Bearer ${userTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      const risk = res.body.data[0];
      expect(risk.evidence).toBeDefined();
      // Issue 10: ensure human-readable summary is provided and internal detectorVersion is omitted
      expect(risk.evidence.summary).toBeDefined();
      expect(risk.detectorVersion).toBeUndefined();
      expect(risk.evidenceTimestamp).toBeDefined();
      expect(risk.severity).toBeDefined();
      expect(risk.reason).toBeDefined();
    });

    it("should filter risks by severity via GET /api/deals/risks/all?severity=HIGH", async () => {
      const res = await request(app)
        .get("/api/deals/risks/all?severity=HIGH")
        .set("Authorization", `Bearer ${userTokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toBeDefined();
      res.body.data.forEach((r: any) => {
        expect(r.severity).toBe("HIGH");
      });
    });

    it("should allow MANAGER to resolve a risk via PATCH /api/deals/risks/:riskId/resolve", async () => {
      // Recalculate to generate risk
      await request(app)
        .post("/api/deals/deal_inactive_critical/health/recalculate")
        .set("Authorization", `Bearer ${adminTokenA}`)
        .send({ asOfDate: asOf.toISOString() });

      const activeRisk = mockDealRisks.find((r) => r.dealId === "deal_inactive_critical" && r.isActive);
      expect(activeRisk).toBeDefined();

      const res = await request(app)
        .patch(`/api/deals/risks/${activeRisk.id}/resolve`)
        .set("Authorization", `Bearer ${managerTokenA}`)
        .send({ resolutionNotes: "Executive alignment confirmed with procurement." });

      expect(res.status).toBe(200);
      expect(res.body.isActive).toBe(false);
      expect(res.body.resolutionNotes).toContain("Executive alignment confirmed");

      // Verify audit log recorded
      const resolveAudit = mockAuditLogs.find((a) => a.action === "DEAL_RISK_RESOLVED");
      expect(resolveAudit).toBeDefined();
    });

    it("should reject risk resolution by regular USER (403 Forbidden)", async () => {
      const res = await request(app)
        .patch(`/api/deals/risks/any_risk_id/resolve`)
        .set("Authorization", `Bearer ${userTokenA}`)
        .send({ resolutionNotes: "Done" });

      expect(res.status).toBe(403);
    });
  });

  // ==========================================================================
  // 5. MULTI-TENANT ISOLATION
  // ==========================================================================
  describe("5. Multi-Tenant Organization Isolation", () => {
    it("should prevent Organization B from accessing Organization A's deal health (404 Not Found)", async () => {
      const res = await request(app)
        .get("/api/deals/deal_101/health")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(404);
    });

    it("should prevent Organization B from recalculating Organization A's deal health (404 Not Found)", async () => {
      const res = await request(app)
        .post("/api/deals/deal_101/health/recalculate")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(404);
    });

    it("should prevent Organization B from accessing Organization A's deal risks (404 Not Found)", async () => {
      const res = await request(app)
        .get("/api/deals/deal_101/risks")
        .set("Authorization", `Bearer ${adminTokenB}`);

      expect(res.status).toBe(404);
    });

    it("should prevent Organization B from resolving Organization A's deal risk (404 Not Found)", async () => {
      // Create a risk in Org A
      const risk = await prisma.dealRisk.create({
        data: {
          dealId: "deal_101",
          organizationId: orgA,
          riskType: "INACTIVITY",
          severity: "MEDIUM",
          reason: "Test",
          evidence: {},
          detector: "InactivityDetector",
          detectorVersion: "1.0.0",
          isActive: true,
        },
      });

      const res = await request(app)
        .patch(`/api/deals/risks/${risk.id}/resolve`)
        .set("Authorization", `Bearer ${adminTokenB}`)
        .send({ resolutionNotes: "Cross org attempt" });

      expect(res.status).toBe(404);
    });

    it("should reject unauthenticated requests with 401 Unauthorized", async () => {
      const res = await request(app).get("/api/deals/deal_101/health");
      expect(res.status).toBe(401);
    });
  });

  // ==========================================================================
  // 6. SWAGGER / OPENAPI SPECIFICATION
  // ==========================================================================
  describe("6. Swagger / OpenAPI Documentation", () => {
    it("should document all Day 2 deal health and risk endpoints in openApiSpec", () => {
      const paths = (openApiSpec as any).paths || {};
      expect(paths["/api/deals/{id}/health"]).toBeDefined();
      expect(paths["/api/deals/{id}/health/recalculate"]).toBeDefined();
      expect(paths["/api/deals/{id}/risks"]).toBeDefined();
      expect(paths["/api/deals/risks/all"]).toBeDefined();
      expect(paths["/api/deals/risks/{riskId}"]).toBeDefined();
      expect(paths["/api/deals/risks/{riskId}/resolve"]).toBeDefined();
      expect(paths["/api/deals/risk-detectors/config"]).toBeDefined();
      expect(paths["/api/deals/risk-detectors/config/{detector}"]).toBeDefined();
    });
  });
});

