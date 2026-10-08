import request from "supertest";
import { app } from "../../src/app";
import { signAccessToken } from "../../src/middleware/auth";
import { prisma } from "../../src/lib/prisma";
import { leadScoringEngine } from "../../src/services/lead/leadScoringEngine.service";
import { leadRoutingEngine } from "../../src/services/lead/leadRoutingEngine.service";
import { LeadAssignmentStrategy } from "@prisma/client";

jest.mock("../../src/lib/socket", () => ({
  initSocket: jest.fn(),
  getIO: () => ({
    to: jest.fn().mockReturnValue({ emit: jest.fn() }),
    emit: jest.fn(),
  }),
}));

describe("BE-1 Sales Execution — Task 3: Lead Scoring, Calibration & Routing Engine", () => {
  const orgAlpha = "org_scoring_alpha";
  const orgBeta = "org_scoring_beta";
  const userAlpha = "user_rep_alpha";
  const userAlpha2 = "user_rep_alpha_2";

  const tokenAlpha = signAccessToken({
    userId: userAlpha,
    role: "ADMIN",
    organizationId: orgAlpha,
  });

  const tokenBeta = signAccessToken({
    userId: "user_rep_beta",
    role: "ADMIN",
    organizationId: orgBeta,
  });

  let inMemoryLeads: any[] = [];
  let inMemorySnapshots: any[] = [];
  let inMemoryEvidences: any[] = [];
  let inMemoryQualifications: any[] = [];
  let inMemoryAssignments: any[] = [];
  let inMemoryAssignmentHistories: any[] = [];
  let inMemoryActivities: any[] = [];
  let inMemoryRules: any[] = [];
  let inMemoryUsers: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();

    inMemorySnapshots = [];
    inMemoryEvidences = [];
    inMemoryQualifications = [];
    inMemoryAssignments = [];
    inMemoryAssignmentHistories = [];
    inMemoryActivities = [];

    inMemoryUsers = [
      {
        id: userAlpha,
        name: "Alice Rep",
        email: "alice@alpha.com",
        organizationId: orgAlpha,
        role: "ADMIN",
        isActive: true,
        isSuspended: false,
      },
      {
        id: userAlpha2,
        name: "Bob Rep",
        email: "bob@alpha.com",
        organizationId: orgAlpha,
        role: "REP",
        isActive: true,
        isSuspended: false,
      },
    ];

    inMemoryLeads = [
      {
        id: "lead_high_value_01",
        organizationId: orgAlpha,
        name: "Enterprise Buyer",
        email: "buyer@enterprise.com",
        phone: "+15551234567",
        company: "MegaCorp Inc",
        jobTitle: "Chief Technology Officer",
        companySize: "1000+",
        budget: 75000,
        source: "Referral",
        status: "NEW",
        assignedToId: null,
        country: "USA",
        language: "English",
        pinCode: "10001",
        createdAt: new Date(),
        updatedAt: new Date(),
        activities: [
          { id: "act_1", leadId: "lead_high_value_01", type: "NOTE_ADDED", createdAt: new Date() },
          { id: "act_2", leadId: "lead_high_value_01", type: "EMAIL_SENT", createdAt: new Date() },
        ],
        capturedActivities: [
          { id: "cap_1", leadId: "lead_high_value_01", channel: "CALL", occurredAt: new Date() },
          { id: "cap_2", leadId: "lead_high_value_01", channel: "MEETING", occurredAt: new Date() },
        ],
        signals: [
          { id: "sig_1", leadId: "lead_high_value_01", source: "PRICING_PAGE_VIEW", occurredAt: new Date() },
          { id: "sig_2", leadId: "lead_high_value_01", source: "DEMO_REQUEST", occurredAt: new Date() },
        ],
        emails: [{ id: "em_1" }],
        meetings: [{ id: "mt_1" }],
        qualifications: [],
        scoreSnapshots: [],
      },
      {
        id: "lead_low_value_02",
        organizationId: orgAlpha,
        name: "Casual Inquirer",
        email: "casual@unknown.com",
        phone: null,
        company: null,
        jobTitle: "Intern",
        companySize: "1-10",
        budget: 0,
        source: "ColdCall",
        status: "LOST",
        assignedToId: null,
        country: "USA",
        language: "English",
        pinCode: "10001",
        createdAt: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000), // 60 days old
        updatedAt: new Date(),
        activities: [],
        capturedActivities: [],
        signals: [],
        emails: [],
        meetings: [],
        qualifications: [],
        scoreSnapshots: [],
      },
      {
        id: "lead_mid_value_03",
        organizationId: orgAlpha,
        name: "Mid Market Lead",
        email: "manager@midmarket.com",
        phone: "+15559876543",
        company: "MidCo",
        jobTitle: "Marketing Manager",
        companySize: "10-20",
        budget: 2000,
        source: "ColdCall",
        status: "NEW",
        assignedToId: null,
        country: "USA",
        language: "English",
        pinCode: "10001",
        createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        updatedAt: new Date(),
        activities: [{ id: "act_3", leadId: "lead_mid_value_03", type: "NOTE_ADDED", createdAt: new Date() }],
        capturedActivities: [],
        signals: [],
        emails: [],
        meetings: [],
        qualifications: [],
        scoreSnapshots: [],
      },
      {
        id: "lead_tenant_beta_01",
        organizationId: orgBeta,
        name: "Beta Lead",
        email: "beta@otherorg.com",
        status: "NEW",
        budget: 50000,
        jobTitle: "VP Sales",
        activities: [],
        capturedActivities: [],
        signals: [],
        emails: [],
        meetings: [],
        qualifications: [],
        scoreSnapshots: [],
      },
    ];

    inMemoryRules = [
      {
        id: "rule_round_robin_01",
        organizationId: orgAlpha,
        name: "North America Round Robin",
        strategy: LeadAssignmentStrategy.ROUND_ROBIN,
        status: "ACTIVE",
        priority: 1,
        territories: [],
        products: [],
        cities: [],
        states: [],
        countries: ["USA"],
        languages: [],
        pinCodes: [],
        minBudget: null,
        maxBudget: null,
        assigneeIds: [userAlpha, userAlpha2],
        lastAssignedIndex: 0,
        assignmentCount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    // Setup Prisma mocks
    jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
      return inMemoryUsers.find((u) => u.id === where.id) || null;
    });

    jest.spyOn(prisma.user, "findFirst").mockImplementation(async ({ where }: any) => {
      return (
        inMemoryUsers.find(
          (u) =>
            u.id === where.id &&
            (!where.organizationId || u.organizationId === where.organizationId)
        ) || null
      );
    });

    jest.spyOn(prisma.user, "findMany").mockImplementation(async ({ where }: any) => {
      return inMemoryUsers.filter(
        (u) => !where?.organizationId || u.organizationId === where.organizationId
      );
    });

    jest.spyOn(prisma.lead, "findFirst").mockImplementation(async ({ where }: any) => {
      const found = inMemoryLeads.find(
        (l) =>
          l.id === where.id &&
          (!where.organizationId || l.organizationId === where.organizationId)
      );
      if (!found) return null;
      return {
        ...found,
        scoreSnapshots: inMemorySnapshots
          .filter((s) => s.leadId === found.id)
          .map((s) => ({
            ...s,
            evidence: inMemoryEvidences.filter((e) => e.snapshotId === s.id),
          })),
        qualifications: inMemoryQualifications.filter((q) => q.leadId === found.id),
        assignments: inMemoryAssignments.filter((a) => a.leadId === found.id),
        assignmentHistory: inMemoryAssignmentHistories.filter((h) => h.leadId === found.id),
        assignedTo: found.assignedToId
          ? inMemoryUsers.find((u) => u.id === found.assignedToId) || null
          : null,
      };
    });

    jest.spyOn(prisma.lead, "findUnique").mockImplementation(async ({ where }: any) => {
      const found = inMemoryLeads.find((l) => l.id === where.id);
      if (!found) return null;
      return {
        ...found,
        scoreSnapshots: inMemorySnapshots.filter((s) => s.leadId === found.id),
        qualifications: inMemoryQualifications.filter((q) => q.leadId === found.id),
      };
    });

    jest.spyOn(prisma.lead, "update").mockImplementation(async ({ where, data }: any) => {
      const idx = inMemoryLeads.findIndex((l) => l.id === where.id);
      if (idx >= 0) {
        inMemoryLeads[idx] = { ...inMemoryLeads[idx], ...data };
        return inMemoryLeads[idx];
      }
      return null as any;
    });

    jest.spyOn(prisma, "$transaction").mockImplementation(async (callback: any) => {
      return await callback(prisma);
    });

    jest.spyOn(prisma.leadScoreSnapshot, "create").mockImplementation(async ({ data }: any) => {
      const item = {
        id: `snap_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        ...data,
      };
      inMemorySnapshots.push(item);
      return item as any;
    });

    jest.spyOn(prisma.scoreFactorEvidence, "create").mockImplementation(async ({ data }: any) => {
      const item = { id: `ev_${Date.now()}_${Math.random()}`, ...data };
      inMemoryEvidences.push(item);
      return item as any;
    });

    jest.spyOn(prisma.leadQualification, "create").mockImplementation(async ({ data }: any) => {
      const item = { id: `qual_${Date.now()}`, ...data };
      inMemoryQualifications.push(item);
      return item as any;
    });

    jest.spyOn(prisma.leadActivity, "create").mockImplementation(async ({ data }: any) => {
      const item = { id: `act_${Date.now()}`, ...data, createdAt: new Date() };
      inMemoryActivities.push(item);
      return item as any;
    });

    jest.spyOn(prisma.leadAssignment, "create").mockImplementation(async ({ data }: any) => {
      const item = { id: `asgn_${Date.now()}`, ...data, assignedAt: new Date() };
      inMemoryAssignments.push(item);
      return item as any;
    });

    jest.spyOn(prisma.leadAssignmentHistory, "create").mockImplementation(async ({ data }: any) => {
      const item = { id: `hist_${Date.now()}`, ...data, assignedAt: new Date() };
      inMemoryAssignmentHistories.push(item);
      return item as any;
    });

    jest.spyOn(prisma.orgScoringConfig, "findFirst").mockImplementation(async () => {
      return {
        id: "config_alpha_v1",
        organizationId: orgAlpha,
        version: 1,
        isActive: true,
        sourceWeights: { Referral: 30, Website: 20, LinkedIn: 18, ColdCall: 8 },
        statusWeights: { NEW: 10, WARM: 20, HOT: 30, LOST: 0, DEAD: 0 },
        dimensions: [],
      } as any;
    });

    jest.spyOn(prisma.leadAssignmentRule, "findMany").mockImplementation(async ({ where }: any) => {
      return inMemoryRules.filter((r) => r.organizationId === where.organizationId && r.status === "ACTIVE");
    });

    jest.spyOn(prisma.leadAssignmentRule, "findUnique").mockImplementation(async ({ where }: any) => {
      return inMemoryRules.find((r) => r.id === where.id) || null;
    });

    jest.spyOn(prisma.leadAssignmentRule, "update").mockImplementation(async ({ where, data }: any) => {
      const idx = inMemoryRules.findIndex((r) => r.id === where.id);
      if (idx >= 0) {
        inMemoryRules[idx] = { ...inMemoryRules[idx], ...data };
        return inMemoryRules[idx];
      }
      return null as any;
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. LEAD SCORING & CALIBRATION ENGINE TESTS
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Lead Scoring & Calibration Engine", () => {
    it("deterministically scores high-value lead with explainable reasons and factors", async () => {
      const result = await leadScoringEngine.scoreLead({
        leadId: "lead_high_value_01",
        organizationId: orgAlpha,
        userId: userAlpha,
      });

      expect(result.score).toBeGreaterThanOrEqual(70);
      expect(result.confidence).toBeGreaterThanOrEqual(70);
      expect(result.qualificationStatus).toBe("QUALIFIED");

      // Verify human-readable scoring reasons
      expect(result.scoringReasons).toBeInstanceOf(Array);
      expect(result.scoringReasons.some((r) => r.includes("High budget") || r.includes("budget"))).toBe(true);
      expect(result.scoringReasons.some((r) => r.includes("Decision maker"))).toBe(true);
      expect(result.scoringReasons.some((r) => r.includes("buyer intent"))).toBe(true);

      // Verify factor breakdowns
      expect(result.factors).toBeDefined();
      expect(result.factors!.length).toBeGreaterThanOrEqual(4);
      const factorKeys = result.factors!.map((f) => f.factorKey);
      expect(factorKeys).toContain("source");
      expect(factorKeys).toContain("profile_fit");
      expect(factorKeys).toContain("engagement");
      expect(factorKeys).toContain("intent");

      // Verify calibration metadata
      expect(result.calibration).toBeDefined();
      expect(result.calibration!.method).toBe("MIN_MAX_BOUNDED");
      expect(result.calibration!.version).toBe("1.0.0");
      expect(result.calibration!.bounds).toEqual({ min: 0, max: 100 });
      expect(result.calibratedScore).toBe(result.score);
    });

    it("evaluates low-value stale lead as UNQUALIFIED with appropriate penalty", async () => {
      const result = await leadScoringEngine.scoreLead({
        leadId: "lead_low_value_02",
        organizationId: orgAlpha,
        userId: userAlpha,
      });

      expect(result.score).toBeLessThan(35);
      expect(result.qualificationStatus).toBe("UNQUALIFIED");
      expect(result.scoringReasons.some((r) => r.toLowerCase().includes("lost") || r.toLowerCase().includes("dead") || r.toLowerCase().includes("stale"))).toBe(true);
    });

    it("evaluates mid-value lead as REVIEW_NEEDED", async () => {
      const result = await leadScoringEngine.scoreLead({
        leadId: "lead_mid_value_03",
        organizationId: orgAlpha,
        userId: userAlpha,
      });

      expect(result.score).toBeGreaterThanOrEqual(30);
      expect(result.score).toBeLessThan(70);
      expect(result.qualificationStatus).toBe("REVIEW_NEEDED");
    });

    it("persists snapshot, factor evidence, qualification, and updates leadScore column", async () => {
      const result = await leadScoringEngine.scoreLead({
        leadId: "lead_high_value_01",
        organizationId: orgAlpha,
        userId: userAlpha,
      });

      expect(result.snapshotId).toBeDefined();
      expect(inMemorySnapshots.length).toBe(1);
      expect(inMemorySnapshots[0].totalScore).toBe(result.score);
      expect(inMemorySnapshots[0].rawScore).toBeDefined();
      expect(inMemorySnapshots[0].calibratedScore).toBe(result.score);

      // Verify ScoreFactorEvidence persisted
      expect(inMemoryEvidences.length).toBeGreaterThan(0);
      expect(inMemoryEvidences[0].snapshotId).toBe(inMemorySnapshots[0].id);

      // Verify LeadQualification persisted
      expect(inMemoryQualifications.length).toBe(1);
      expect(inMemoryQualifications[0].status).toBe("QUALIFIED");

      // Verify Lead.leadScore updated
      const updatedLead = inMemoryLeads.find((l) => l.id === "lead_high_value_01");
      expect(updatedLead?.leadScore).toBe(result.score);
    });

    it("fetches persisted score via getLeadScore", async () => {
      // First score to create snapshot
      await leadScoringEngine.scoreLead({
        leadId: "lead_high_value_01",
        organizationId: orgAlpha,
        userId: userAlpha,
      });

      const retrieved = await leadScoringEngine.getLeadScore(orgAlpha, "lead_high_value_01");

      expect(retrieved.score).toBeDefined();
      expect(retrieved.confidence).toBeDefined();
      expect(retrieved.scoringReasons).toBeInstanceOf(Array);
      expect(retrieved.snapshotId).toBeDefined();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. LEAD ROUTING ENGINE TESTS
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Lead Routing Engine", () => {
    it("routes to rep with highest capacity deterministically when reps provided", async () => {
      const reps = [
        { id: "rep_alice", name: "Alice", capacity: 3 },
        { id: "rep_bob", name: "Bob", capacity: 8 },
        { id: "rep_carol", name: "Carol", capacity: 2 },
      ];

      const result = await leadRoutingEngine.routeLead(
        { leadId: "lead_high_value_01", organizationId: orgAlpha, userId: userAlpha },
        reps
      );

      expect(result.assignedOwnerId).toBe("rep_bob");
      expect(result.assignedToName).toBe("Bob");
      expect(result.routingRuleMatched).toBe("Highest Capacity Rule");
      expect(result.auditTrail).toBeInstanceOf(Array);
      expect(result.auditTrail.some((t) => t.includes("highest capacity (8)"))).toBe(true);
    });

    it("throws 503 Service Unavailable when all provided reps have 0 capacity", async () => {
      const reps = [
        { id: "rep_alice", name: "Alice", capacity: 0 },
        { id: "rep_bob", name: "Bob", capacity: 0 },
      ];

      await expect(
        leadRoutingEngine.routeLead(
          { leadId: "lead_high_value_01", organizationId: orgAlpha, userId: userAlpha },
          reps
        )
      ).rejects.toThrow("No capacity available");
    });

    it("routes via active database assignment rules when reps not provided", async () => {
      const result = await leadRoutingEngine.routeLead({
        leadId: "lead_high_value_01",
        organizationId: orgAlpha,
        userId: userAlpha,
      });

      expect(result.assignedOwnerId).toBeDefined();
      expect(result.routingRuleMatched).toContain("Rule");
      expect(result.auditTrail).toBeInstanceOf(Array);
      expect(result.auditTrail.length).toBeGreaterThan(0);
    });

    it("retrieves routing status and assignment history via getLeadRoutingStatus", async () => {
      // First route the lead
      await leadRoutingEngine.routeLead(
        { leadId: "lead_high_value_01", organizationId: orgAlpha, userId: userAlpha },
        [{ id: userAlpha, name: "Alice Rep", capacity: 5 }]
      );

      const status = await leadRoutingEngine.getLeadRoutingStatus(orgAlpha, "lead_high_value_01");

      expect(status.leadId).toBe("lead_high_value_01");
      expect(status.isAssigned).toBe(true);
      expect(status.assignedOwnerId).toBe(userAlpha);
      expect(status.auditTrail).toBeInstanceOf(Array);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. REST API ENDPOINTS & TENANT ISOLATION TESTS
  // ═══════════════════════════════════════════════════════════════════════════
  describe("Scoring & Routing REST Endpoints & Tenant Isolation", () => {
    it("POST /leads/:id/score calculates and returns 200 with complete scoring contract", async () => {
      const res = await request(app)
        .post("/leads/lead_high_value_01/score")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.score).toBeDefined();
      expect(res.body.confidence).toBeDefined();
      expect(res.body.scoringReasons).toBeInstanceOf(Array);
      expect(res.body.calibration).toBeDefined();
      expect(res.body.qualificationStatus).toBe("QUALIFIED");
    });

    it("GET /leads/:id/score returns latest score snapshot and factors", async () => {
      // Run score first
      await request(app)
        .post("/leads/lead_high_value_01/score")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      const res = await request(app)
        .get("/leads/lead_high_value_01/score")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.score).toBeDefined();
      expect(res.body.scoringReasons).toBeInstanceOf(Array);
    });

    it("POST /leads/:id/route routes lead with capacity and returns audit trail", async () => {
      const res = await request(app)
        .post("/leads/lead_high_value_01/route")
        .set("Authorization", `Bearer ${tokenAlpha}`)
        .send({
          reps: [
            { id: "rep_10", name: "Ten", capacity: 1 },
            { id: "rep_20", name: "Twenty", capacity: 10 },
          ],
        });

      expect(res.status).toBe(200);
      expect(res.body.assignedOwnerId).toBe("rep_20");
      expect(res.body.routingRuleMatched).toBe("Highest Capacity Rule");
      expect(res.body.auditTrail).toBeInstanceOf(Array);
    });

    it("GET /leads/:id/routing returns routing status and audit trail", async () => {
      const res = await request(app)
        .get("/leads/lead_high_value_01/routing")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.leadId).toBe("lead_high_value_01");
      expect(res.body.auditTrail).toBeInstanceOf(Array);
    });

    it("works with /api/leads prefix identically", async () => {
      const res = await request(app)
        .post("/api/leads/lead_high_value_01/score")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.score).toBeDefined();
    });

    it("rejects invalid lead ID (< 5 chars) with 400 Bad Request", async () => {
      const resScore = await request(app)
        .post("/leads/123/score")
        .set("Authorization", `Bearer ${tokenAlpha}`);
      expect(resScore.status).toBe(400);

      const resRoute = await request(app)
        .post("/leads/123/route")
        .set("Authorization", `Bearer ${tokenAlpha}`);
      expect(resRoute.status).toBe(400);

      const resGetScore = await request(app)
        .get("/leads/123/score")
        .set("Authorization", `Bearer ${tokenAlpha}`);
      expect(resGetScore.status).toBe(400);
    });

    it("enforces tenant isolation: rejects cross-tenant access to another org's lead", async () => {
      // User from Org Alpha tries to access lead belonging to Org Beta
      const resScore = await request(app)
        .get("/leads/lead_tenant_beta_01/score")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(resScore.status).toBe(404);

      const resRouting = await request(app)
        .get("/leads/lead_tenant_beta_01/routing")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(resRouting.status).toBe(404);
    });
  });
});
