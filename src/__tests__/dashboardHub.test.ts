import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { TaskPriority, TaskStatus, ActivityEntityType, DealStage, ProjectStatus, QuoteStatus } from "@prisma/client";

// Mock socket.io
const emitMock = jest.fn();
const toMock = jest.fn().mockReturnValue({ emit: emitMock });
jest.mock("../lib/socket", () => ({
  initSocket: jest.fn(),
  getIO: () => ({
    to: toMock,
    emit: emitMock,
  }),
}));

// Mock S3
jest.mock("../lib/s3", () => ({
  getS3SignedDownloadUrl: jest.fn().mockImplementation((key: string) => {
    return Promise.resolve(`https://zyoris-bucket.s3.amazonaws.com/${key}?signed=true`);
  }),
  uploadFileToS3: jest.fn().mockResolvedValue({
    s3Key: "uploads/org-a/test.pdf",
    s3Url: "https://zyoris-bucket.s3.amazonaws.com/uploads/org-a/test.pdf",
  }),
}));

// Mock permission service for RBAC testing
jest.mock("../services/rbac/permission.service", () => ({
  hasPermission: jest.fn().mockImplementation((userId: string, perm: string) => {
    if (userId === "user-no-permission") {
      return Promise.resolve(false);
    }
    return Promise.resolve(true);
  }),
  getUserPermissions: jest.fn().mockImplementation((userId: string) => {
    if (userId === "user-no-permission") return Promise.resolve([]);
    return Promise.resolve(["dashboard.view"]);
  }),
  hasAnyPermission: jest.fn().mockResolvedValue(true),
  hasAllPermissions: jest.fn().mockResolvedValue(true),
}));

// Mock Prisma client
jest.mock("../lib/prisma", () => ({
  prisma: {
    $queryRaw: jest.fn(),
    $transaction: jest.fn((callback) => callback(prisma)),
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    organization: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    task: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    project: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    workspacePage: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    deal: {
      findMany: jest.fn(),
      count: jest.fn(),
      aggregate: jest.fn(),
      groupBy: jest.fn(),
    },
    dealRisk: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    meeting: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    quote: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    salesSequence: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    activity: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    notification: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    agentApprovalRequest: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    crmUpdateProposal: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    leaveRequest: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    lead: {
      count: jest.fn(),
      findMany: jest.fn(),
    },
    customer: {
      count: jest.fn(),
      findMany: jest.fn(),
    },
    employee: {
      count: jest.fn(),
      findMany: jest.fn(),
    },
    invoice: {
      count: jest.fn(),
      findMany: jest.fn(),
    },
    inventory: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    revenue: {
      findMany: jest.fn(),
      aggregate: jest.fn(),
    },
    marketingSpend: {
      findMany: jest.fn(),
    },
    expense: {
      findMany: jest.fn(),
    },
    call: {
      count: jest.fn(),
    },
    email: {
      count: jest.fn(),
    },
    pipeline: {
      findMany: jest.fn(),
    },
  },
}));

const mockPrisma = prisma as any;

describe("Zyoris Dashboard Hub Backend - Real Data, Tenant Isolation & RBAC", () => {
  const orgA = "org-alpha-123";
  const orgB = "org-beta-456";

  const userAlpha = {
    userId: "user-alpha-1",
    email: "alpha@zyoris.com",
    role: "ADMIN",
    organizationId: orgA,
  };

  const userBeta = {
    userId: "user-beta-2",
    email: "beta@zyoris.com",
    role: "ADMIN",
    organizationId: orgB,
  };

  const userNoPerm = {
    userId: "user-no-permission",
    email: "noperm@zyoris.com",
    role: "VIEWER",
    organizationId: orgA,
  };

  let tokenAlpha: string;
  let tokenBeta: string;
  let tokenNoPerm: string;

  beforeAll(() => {
    tokenAlpha = signAccessToken(userAlpha);
    tokenBeta = signAccessToken(userBeta);
    tokenNoPerm = signAccessToken(userNoPerm);
  });

  beforeEach(() => {
    jest.clearAllMocks();

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.id === userAlpha.userId) {
        return {
          id: userAlpha.userId,
          name: "Alpha User",
          email: userAlpha.email,
          role: userAlpha.role,
          isActive: true,
          isSuspended: false,
          organizationId: orgA,
        };
      }
      if (where.id === userBeta.userId) {
        return {
          id: userBeta.userId,
          name: "Beta User",
          email: userBeta.email,
          role: userBeta.role,
          isActive: true,
          isSuspended: false,
          organizationId: orgB,
        };
      }
      if (where.id === userNoPerm.userId) {
        return {
          id: userNoPerm.userId,
          name: "No Perm User",
          email: userNoPerm.email,
          role: userNoPerm.role,
          isActive: true,
          isSuspended: false,
          organizationId: orgA,
        };
      }
      return null;
    });

    mockPrisma.organization.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.id === orgA) return { id: orgA, name: "Alpha Corp" };
      if (where.id === orgB) return { id: orgB, name: "Beta LLC" };
      return null;
    });

    // Default zero/empty mocks
    mockPrisma.task.count.mockResolvedValue(0);
    mockPrisma.task.findMany.mockResolvedValue([]);
    mockPrisma.project.count.mockResolvedValue(0);
    mockPrisma.project.findMany.mockResolvedValue([]);
    mockPrisma.workspacePage.count.mockResolvedValue(0);
    mockPrisma.workspacePage.findMany.mockResolvedValue([]);
    mockPrisma.deal.count.mockResolvedValue(0);
    mockPrisma.deal.findMany.mockResolvedValue([]);
    mockPrisma.deal.aggregate.mockResolvedValue({ _count: { _all: 0 }, _sum: { amount: 0 } });
    mockPrisma.deal.groupBy.mockResolvedValue([]);
    mockPrisma.dealRisk.count.mockResolvedValue(0);
    mockPrisma.dealRisk.findMany.mockResolvedValue([]);
    mockPrisma.meeting.count.mockResolvedValue(0);
    mockPrisma.meeting.findMany.mockResolvedValue([]);
    mockPrisma.quote.count.mockResolvedValue(0);
    mockPrisma.quote.findMany.mockResolvedValue([]);
    mockPrisma.salesSequence.count.mockResolvedValue(0);
    mockPrisma.salesSequence.findMany.mockResolvedValue([]);
    mockPrisma.activity.count.mockResolvedValue(0);
    mockPrisma.activity.findMany.mockResolvedValue([]);
    mockPrisma.notification.count.mockResolvedValue(0);
    mockPrisma.notification.findMany.mockResolvedValue([]);
    mockPrisma.agentApprovalRequest.count.mockResolvedValue(0);
    mockPrisma.agentApprovalRequest.findMany.mockResolvedValue([]);
    mockPrisma.crmUpdateProposal.count.mockResolvedValue(0);
    mockPrisma.crmUpdateProposal.findMany.mockResolvedValue([]);
    mockPrisma.leaveRequest.count.mockResolvedValue(0);
    mockPrisma.leaveRequest.findMany.mockResolvedValue([]);
    mockPrisma.lead.count.mockResolvedValue(0);
    mockPrisma.customer.count.mockResolvedValue(0);
    mockPrisma.employee.count.mockResolvedValue(0);
    mockPrisma.invoice.count.mockResolvedValue(0);
    mockPrisma.inventory.findMany.mockResolvedValue([]);
    mockPrisma.inventory.count.mockResolvedValue(0);
    mockPrisma.revenue.findMany.mockResolvedValue([]);
    mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
    mockPrisma.marketingSpend.findMany.mockResolvedValue([]);
    mockPrisma.expense.findMany.mockResolvedValue([]);
    mockPrisma.call.count.mockResolvedValue(0);
    mockPrisma.email.count.mockResolvedValue(0);
    mockPrisma.pipeline.findMany.mockResolvedValue([]);
  });

  // ============================================================================
  // 1. Authentication & RBAC Authorization
  // ============================================================================
  describe("1. Authentication & RBAC Authorization", () => {
    it("should reject unauthenticated requests to /dashboard with 401", async () => {
      const res = await request(app).get("/dashboard");
      expect(res.status).toBe(401);
    });

    it("should reject unauthenticated requests to /api/dashboard with 401", async () => {
      const res = await request(app).get("/api/dashboard");
      expect(res.status).toBe(401);
    });

    it("should reject unauthenticated requests to /api/v1/dashboard with 401", async () => {
      const res = await request(app).get("/api/v1/dashboard");
      expect(res.status).toBe(401);
    });

    it("should reject users missing dashboard.view permission with 403 Forbidden", async () => {
      const res = await request(app)
        .get("/dashboard")
        .set("Authorization", `Bearer ${tokenNoPerm}`);
      expect(res.status).toBe(403);
    });
  });

  // ============================================================================
  // 2. Central Dashboard Hub Overview (GET /dashboard, /overview, /hub)
  // ============================================================================
  describe("2. Central Dashboard Hub Overview", () => {
    it("should return clean empty structure when database has no records", async () => {
      const res = await request(app)
        .get("/dashboard")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.user).toEqual({
        id: userAlpha.userId,
        name: "Alpha User",
        email: userAlpha.email,
        role: userAlpha.role,
      });
      expect(res.body.organization).toEqual({
        id: orgA,
        name: "Alpha Corp",
      });
      expect(res.body.summary).toEqual({
        myOpenTasksCount: 0,
        totalOpenTasksCount: 0,
        activeProjectsCount: 0,
        activeDealsCount: 0,
        pipelineTotalValue: 0,
        wonRevenue: 0,
        upcomingMeetingsCount: 0,
        unreadNotificationsCount: 0,
        pendingAttentionCount: 0,
      });
      expect(res.body.myTasks).toEqual([]);
      expect(res.body.recentTasks).toEqual([]);
      expect(res.body.activeProjects).toEqual([]);
      expect(res.body.workspacePages).toEqual([]);
      expect(res.body.crm.recentDeals).toEqual([]);
      expect(res.body.crm.activeRisks).toEqual([]);
      expect(res.body.salesExecution.upcomingMeetings).toEqual([]);
      expect(res.body.salesExecution.activeSequences).toEqual([]);
      expect(res.body.salesExecution.pendingQuotes).toEqual([]);
      expect(res.body.recentActivity).toEqual([]);
      expect(res.body.unreadNotifications).toEqual([]);
      expect(Array.isArray(res.body.modules)).toBe(true);
    });

    it("should return populated real database records with deep links", async () => {
      mockPrisma.task.count.mockResolvedValue(5);
      mockPrisma.task.findMany.mockImplementation(async ({ where }: any) => {
        if (where.assignedToId === userAlpha.userId) {
          return [
            {
              id: "task-alpha-1",
              title: "Draft Board Presentation",
              status: TaskStatus.IN_PROGRESS,
              priority: TaskPriority.HIGH,
              dueDate: new Date("2026-10-15T00:00:00Z"),
              project: { id: "proj-1", name: "Q4 Strategy" },
            },
          ];
        }
        return [
          {
            id: "task-recent-1",
            title: "Review Financial Audit",
            status: TaskStatus.TODO,
            priority: TaskPriority.MEDIUM,
            dueDate: new Date("2026-10-20T00:00:00Z"),
            assignedTo: { id: "user-2", name: "Jane Doe" },
            project: { id: "proj-1", name: "Q4 Strategy" },
          },
        ];
      });

      mockPrisma.project.count.mockResolvedValue(2);
      mockPrisma.project.findMany.mockResolvedValue([
        {
          id: "proj-1",
          name: "Q4 Strategy",
          status: ProjectStatus.ACTIVE,
          startDate: new Date("2026-09-01T00:00:00Z"),
          endDate: new Date("2026-12-31T00:00:00Z"),
          _count: { tasks: 12, members: 4 },
        },
      ]);

      mockPrisma.deal.count.mockResolvedValue(3);
      mockPrisma.deal.aggregate.mockImplementation(async ({ where }: any) => {
        if (where.stage === "WON") {
          return { _count: { _all: 1 }, _sum: { amount: 50000 } };
        }
        return { _count: { _all: 3 }, _sum: { amount: 150000 } };
      });
      mockPrisma.deal.findMany.mockResolvedValue([
        {
          id: "deal-1",
          name: "Acme Renewal",
          amount: 50000,
          currency: "USD",
          stage: DealStage.HOT,
          closeDate: new Date("2026-10-30T00:00:00Z"),
          assignedTo: { id: userAlpha.userId, name: "Alpha User" },
        },
      ]);

      mockPrisma.dealRisk.findMany.mockResolvedValue([
        {
          id: "risk-1",
          dealId: "deal-1",
          riskType: "STALLED_STAGE",
          severity: "HIGH",
          reason: "No activity for 21 days",
          deal: { id: "deal-1", name: "Acme Renewal", amount: 50000, stage: DealStage.HOT },
        },
      ]);
      mockPrisma.dealRisk.count.mockResolvedValue(1);

      mockPrisma.meeting.findMany.mockResolvedValue([
        {
          id: "meet-1",
          title: "Executive Sync",
          startTime: new Date("2026-10-02T14:00:00Z"),
          endTime: new Date("2026-10-02T15:00:00Z"),
          joinUrl: "https://meet.google.com/abc-defg",
          meetingLink: "https://meet.google.com/abc-defg",
          location: "Google Meet",
        },
      ]);
      mockPrisma.meeting.count.mockResolvedValue(1);

      const res = await request(app)
        .get("/dashboard/overview")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.summary.pipelineTotalValue).toBe(150000);
      expect(res.body.summary.wonRevenue).toBe(50000);

      // Verify Deep Links
      expect(res.body.myTasks[0].deepLink).toBe("/tasks?taskId=task-alpha-1");
      expect(res.body.activeProjects[0].deepLink).toBe("/projects/proj-1");
      expect(res.body.crm.recentDeals[0].deepLink).toBe("/crm/deals/deal-1");
      expect(res.body.crm.activeRisks[0].deepLink).toBe("/crm/deals/deal-1");
      expect(res.body.salesExecution.upcomingMeetings[0].deepLink).toBe("/calendar?meetingId=meet-1");
    });

    it("should strictly enforce tenant organization scoping on queries", async () => {
      await request(app)
        .get("/dashboard")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      // Verify task queries had organizationId: orgA
      const taskCalls = mockPrisma.task.findMany.mock.calls;
      for (const call of taskCalls) {
        expect(call[0].where.organizationId).toBe(orgA);
      }

      // Verify deal queries had organizationId: orgA
      const dealCalls = mockPrisma.deal.findMany.mock.calls;
      for (const call of dealCalls) {
        expect(call[0].where.organizationId).toBe(orgA);
      }

      // Verify project queries had organizationId: orgA
      const projectCalls = mockPrisma.project.findMany.mock.calls;
      for (const call of projectCalls) {
        expect(call[0].where.organizationId).toBe(orgA);
      }
    });
  });

  // ============================================================================
  // 3. User My Tasks (GET /dashboard/my-tasks)
  // ============================================================================
  describe("3. My Tasks Endpoint (GET /dashboard/my-tasks)", () => {
    it("should strictly bind assignedToId to authenticated user and support pagination", async () => {
      mockPrisma.task.count.mockResolvedValue(1);
      mockPrisma.task.findMany.mockResolvedValue([
        {
          id: "task-alpha-only",
          title: "My Personal Task",
          description: "Details here",
          status: TaskStatus.TODO,
          priority: TaskPriority.HIGH,
          dueDate: new Date("2026-10-12T00:00:00Z"),
          projectId: "proj-1",
          project: { id: "proj-1", name: "Alpha Project" },
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);

      const res = await request(app)
        .get("/dashboard/my-tasks?page=1&limit=5&status=OPEN&priority=HIGH")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe("task-alpha-only");
      expect(res.body.data[0].deepLink).toBe("/tasks?taskId=task-alpha-only");
      expect(res.body.pagination).toEqual({
        total: 1,
        page: 1,
        limit: 5,
        totalPages: 1,
      });

      const findCall = mockPrisma.task.findMany.mock.calls[0][0];
      expect(findCall.where.organizationId).toBe(orgA);
      expect(findCall.where.assignedToId).toBe(userAlpha.userId);
      expect(findCall.where.status).toEqual({ not: TaskStatus.DONE });
      expect(findCall.where.priority).toBe(TaskPriority.HIGH);
      expect(findCall.skip).toBe(0);
      expect(findCall.take).toBe(5);
    });
  });

  // ============================================================================
  // 4. Pipeline Breakdown (GET /dashboard/pipeline)
  // ============================================================================
  describe("4. Pipeline Breakdown (GET /dashboard/pipeline)", () => {
    it("should compute pipeline win rate, total deals and stage aggregates", async () => {
      mockPrisma.pipeline.findMany.mockResolvedValue([
        {
          id: "pipe-1",
          name: "Enterprise Sales",
          isActive: true,
          stages: [
            { id: "stg-1", name: "Discovery", order: 1 },
            { id: "stg-2", name: "Negotiation", order: 2 },
          ],
        },
      ]);

      mockPrisma.deal.groupBy.mockResolvedValue([
        { stage: DealStage.HOT, _count: { _all: 3 }, _sum: { amount: 150000 } },
        { stage: DealStage.WON, _count: { _all: 2 }, _sum: { amount: 100000 } },
      ]);

      mockPrisma.deal.aggregate.mockImplementation(async ({ where }: any) => {
        if (where.stage === "WON") {
          return { _count: { _all: 2 }, _sum: { amount: 100000 } };
        }
        return { _count: { _all: 5 }, _sum: { amount: 250000 } };
      });

      const res = await request(app)
        .get("/dashboard/pipeline")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.summary).toEqual({
        totalDeals: 5,
        totalValue: 250000,
        wonDeals: 2,
        wonValue: 100000,
        winRate: 40,
      });
      expect(res.body.stages).toHaveLength(2);
      expect(res.body.pipelines[0].name).toBe("Enterprise Sales");
    });
  });

  // ============================================================================
  // 5. Attention Items (GET /dashboard/attention)
  // ============================================================================
  describe("5. Attention Items Endpoint (GET /dashboard/attention)", () => {
    it("should return items requiring attention with accurate counts", async () => {
      mockPrisma.task.count.mockResolvedValue(2);
      mockPrisma.task.findMany.mockResolvedValue([
        {
          id: "task-overdue-1",
          title: "Overdue Quarterly Filing",
          priority: TaskPriority.HIGH,
          dueDate: new Date("2026-09-01T00:00:00Z"),
          assignedToId: userAlpha.userId,
          assignedTo: { id: userAlpha.userId, name: "Alpha User" },
          project: { id: "proj-1", name: "Finance" },
        },
      ]);

      mockPrisma.dealRisk.count.mockResolvedValue(1);
      mockPrisma.dealRisk.findMany.mockResolvedValue([
        {
          id: "risk-crit-1",
          dealId: "deal-99",
          riskType: "COMPETITOR_INVOLVED",
          severity: "CRITICAL",
          reason: "Key stakeholder evaluating competitor",
          detectedAt: new Date(),
          deal: { id: "deal-99", name: "MegaCorp", amount: 200000, stage: DealStage.HOT },
        },
      ]);

      mockPrisma.quote.count.mockResolvedValue(1);
      mockPrisma.quote.findMany.mockResolvedValue([
        {
          id: "quote-1",
          quoteNumber: "Q-2026-001",
          status: QuoteStatus.PENDING_APPROVAL,
          totalAmount: 75000,
          currency: "USD",
          validUntil: new Date("2026-11-01T00:00:00Z"),
          deal: { id: "deal-99", name: "MegaCorp" },
        },
      ]);

      const res = await request(app)
        .get("/dashboard/attention")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.counts.total).toBe(4); // 2 tasks + 1 risk + 1 quote + 0 others
      expect(res.body.counts.overdueTasks).toBe(2);
      expect(res.body.counts.criticalRisks).toBe(1);
      expect(res.body.counts.pendingQuotes).toBe(1);
      expect(res.body.overdueTasks[0].deepLink).toBe("/tasks?taskId=task-overdue-1");
      expect(res.body.criticalRisks[0].deepLink).toBe("/crm/deals/deal-99");
      expect(res.body.pendingQuotes[0].deepLink).toBe("/quotes/quote-1");
    });
  });

  // ============================================================================
  // 6. Organization Activity Audit Feed (GET /dashboard/activity)
  // ============================================================================
  describe("6. Organization Activity Feed (GET /dashboard/activity)", () => {
    it("should return paginated activity events scoped to organization", async () => {
      mockPrisma.activity.count.mockResolvedValue(1);
      mockPrisma.activity.findMany.mockResolvedValue([
        {
          id: "act-1",
          entityType: ActivityEntityType.DEAL,
          entityId: "deal-1",
          type: "STAGE_CHANGE",
          message: "Deal moved to HOT",
          metadata: { previousStage: "WARM" },
          createdAt: new Date(),
          createdBy: { id: userAlpha.userId, name: "Alpha User", email: userAlpha.email },
        },
      ]);

      const res = await request(app)
        .get("/dashboard/activity?page=1&limit=10&entityType=DEAL")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].deepLink).toBe("/crm/deals/deal-1");
      expect(res.body.pagination.total).toBe(1);

      const findCall = mockPrisma.activity.findMany.mock.calls[0][0];
      expect(findCall.where.organizationId).toBe(orgA);
      expect(findCall.where.entityType).toBe(ActivityEntityType.DEAL);
    });
  });

  // ============================================================================
  // 7. Modules Metadata Discovery (GET /dashboard/modules)
  // ============================================================================
  describe("7. Modules Metadata Discovery (GET /dashboard/modules)", () => {
    it("should expose available modules with live record counts and shortcuts", async () => {
      mockPrisma.task.count.mockResolvedValue(15);
      mockPrisma.project.count.mockResolvedValue(4);
      mockPrisma.deal.count.mockResolvedValue(8);
      mockPrisma.lead.count.mockResolvedValue(22);

      const res = await request(app)
        .get("/dashboard/modules")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.modules)).toBe(true);

      const crmModule = res.body.modules.find((m: any) => m.id === "crm");
      expect(crmModule).toBeDefined();
      expect(crmModule.counts.deals).toBe(8);
      expect(crmModule.counts.leads).toBe(22);
      expect(crmModule.shortcuts[0].route).toBe("/crm/deals");

      const projModule = res.body.modules.find((m: any) => m.id === "projects");
      expect(projModule).toBeDefined();
      expect(projModule.counts.projects).toBe(4);
      expect(projModule.counts.tasks).toBe(15);
    });
  });

  // ============================================================================
  // 8. Enriched Stats & Role Endpoints (GET /stats, /cfo, /operations)
  // ============================================================================
  describe("8. Enriched Stats & CFO/Operations Endpoints", () => {
    it("GET /dashboard/stats returns enriched real-data counts", async () => {
      mockPrisma.lead.count.mockResolvedValue(10);
      mockPrisma.deal.aggregate.mockResolvedValue({ _sum: { amount: 350000 } });
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 120000 } });
      mockPrisma.task.count.mockResolvedValue(3);
      mockPrisma.email.count.mockResolvedValue(45);
      mockPrisma.call.count.mockResolvedValue(12);
      mockPrisma.project.count.mockResolvedValue(5);
      mockPrisma.deal.count.mockResolvedValue(7);
      mockPrisma.meeting.count.mockResolvedValue(2);
      mockPrisma.notification.count.mockResolvedValue(1);
      mockPrisma.quote.count.mockResolvedValue(2);
      mockPrisma.agentApprovalRequest.count.mockResolvedValue(1);
      mockPrisma.crmUpdateProposal.count.mockResolvedValue(0);
      mockPrisma.leaveRequest.count.mockResolvedValue(1);

      const res = await request(app)
        .get("/dashboard/stats")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.leadsCount).toBe(10);
      expect(res.body.totalDealValue).toBe(350000);
      expect(res.body.revenue).toBe(120000);
      expect(res.body.activeProjects).toBe(5);
      expect(res.body.activeDeals).toBe(7);
      expect(res.body.upcomingMeetings).toBe(2);
      expect(res.body.unreadNotifications).toBe(1);
      expect(res.body.pendingApprovals).toBe(4); // 2 quotes + 1 agent approval + 0 crm + 1 leave
    });

    it("GET /dashboard/cfo returns real database-backed pending approvals count", async () => {
      mockPrisma.revenue.findMany.mockResolvedValue([]);
      mockPrisma.marketingSpend.findMany.mockResolvedValue([]);
      mockPrisma.expense.findMany.mockResolvedValue([]);
      mockPrisma.quote.count.mockResolvedValue(2);
      mockPrisma.agentApprovalRequest.count.mockResolvedValue(1);
      mockPrisma.crmUpdateProposal.count.mockResolvedValue(1);
      mockPrisma.leaveRequest.count.mockResolvedValue(0);

      const res = await request(app)
        .get("/dashboard/cfo")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.approvalWorkflows.pendingApprovals).toBe(4);
      expect(res.body.approvalWorkflows.breakdown).toEqual({
        quotes: 2,
        agentApprovals: 1,
        crmProposals: 1,
        leaveRequests: 0,
      });
    });

    it("GET /dashboard/operations returns real optimization suggestions for high-risk inventory", async () => {
      mockPrisma.inventory.findMany.mockResolvedValue([
        {
          sku: "SKU-LOW-STOCK",
          name: "High Precision Sensor",
          quantity: 5,
          safetyStock: 20, // ratio = 0.25 -> HIGH risk
        },
        {
          sku: "SKU-OK",
          name: "Standard Bracket",
          quantity: 50,
          safetyStock: 30, // ratio = 1.66 -> LOW risk
        },
      ]);
      mockPrisma.revenue.findMany.mockResolvedValue([]);

      const res = await request(app)
        .get("/dashboard/operations")
        .set("Authorization", `Bearer ${tokenAlpha}`);

      expect(res.status).toBe(200);
      expect(res.body.inventoryRiskAlerts).toHaveLength(1);
      expect(res.body.optimizationSuggestions).toHaveLength(1);
      expect(res.body.optimizationSuggestions[0].sku).toBe("SKU-LOW-STOCK");
      expect(res.body.optimizationSuggestions[0].action).toBe("REORDER");
    });
  });
});
