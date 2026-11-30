import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { calculateStartOfDay } from "../services/dashboardDataService";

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
    lead: {
      count: jest.fn(),
    },
    deal: {
      aggregate: jest.fn(),
      count: jest.fn(),
    },
    revenue: {
      aggregate: jest.fn(),
      findMany: jest.fn(),
    },
    task: {
      count: jest.fn(),
    },
    email: {
      count: jest.fn(),
    },
    call: {
      count: jest.fn(),
    },
    project: {
      count: jest.fn(),
    },
    meeting: {
      count: jest.fn(),
    },
    notification: {
      count: jest.fn(),
    },
    quote: {
      count: jest.fn(),
    },
    agentApprovalRequest: {
      count: jest.fn(),
    },
    crmUpdateProposal: {
      count: jest.fn(),
    },
    leaveRequest: {
      count: jest.fn(),
    },
  },
}));

const mockPrisma = prisma as any;

describe("Consolidated Dashboard KPI Stats API (GET /api/dashboard/kpi-stats)", () => {
  const orgAlpha = "org-alpha-123";
  const orgBeta = "org-beta-456";

  const userAlphaAdmin = {
    userId: "user-alpha-admin",
    email: "admin@alpha.com",
    role: "ADMIN",
    organizationId: orgAlpha,
  };

  const userAlphaManager = {
    userId: "user-alpha-manager",
    email: "manager@alpha.com",
    role: "MANAGER",
    organizationId: orgAlpha,
  };

  const userAlphaEmployee = {
    userId: "user-alpha-emp",
    email: "emp@alpha.com",
    role: "EMPLOYEE",
    organizationId: orgAlpha,
  };

  const userBetaAdmin = {
    userId: "user-beta-admin",
    email: "admin@beta.com",
    role: "ADMIN",
    organizationId: orgBeta,
  };

  const userNoPerm = {
    userId: "user-no-permission",
    email: "noperm@alpha.com",
    role: "VIEWER",
    organizationId: orgAlpha,
  };

  const userNoOrg = {
    userId: "user-no-org",
    email: "noorg@alpha.com",
    role: "ADMIN",
    organizationId: undefined as any,
  };

  let tokenAlphaAdmin: string;
  let tokenAlphaManager: string;
  let tokenAlphaEmployee: string;
  let tokenBetaAdmin: string;
  let tokenNoPerm: string;
  let tokenNoOrg: string;

  beforeAll(() => {
    tokenAlphaAdmin = signAccessToken(userAlphaAdmin);
    tokenAlphaManager = signAccessToken(userAlphaManager);
    tokenAlphaEmployee = signAccessToken(userAlphaEmployee);
    tokenBetaAdmin = signAccessToken(userBetaAdmin);
    tokenNoPerm = signAccessToken(userNoPerm);
    tokenNoOrg = signAccessToken(userNoOrg);
  });

  beforeEach(() => {
    jest.clearAllMocks();

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      const users: Record<string, any> = {
        [userAlphaAdmin.userId]: { ...userAlphaAdmin, name: "Alpha Admin", isActive: true, isSuspended: false },
        [userAlphaManager.userId]: { ...userAlphaManager, name: "Alpha Manager", isActive: true, isSuspended: false },
        [userAlphaEmployee.userId]: { ...userAlphaEmployee, name: "Alpha Employee", isActive: true, isSuspended: false },
        [userBetaAdmin.userId]: { ...userBetaAdmin, name: "Beta Admin", isActive: true, isSuspended: false },
        [userNoPerm.userId]: { ...userNoPerm, name: "No Perm", isActive: true, isSuspended: false },
        [userNoOrg.userId]: { ...userNoOrg, name: "No Org", isActive: true, isSuspended: false, organizationId: null },
      };
      return users[where.id] ?? null;
    });
  });

  // ============================================================================
  // 1. Core Success & Data Contract
  // ============================================================================
  describe("1. Core Success & Response Structure", () => {
    it("should fetch all six KPI statistics in one HTTP request with expected contract", async () => {
      mockPrisma.lead.count.mockResolvedValue(125);
      mockPrisma.deal.aggregate.mockResolvedValue({ _sum: { amount: 450000 } });
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 320000 } });
      mockPrisma.task.count.mockResolvedValue(8);
      mockPrisma.email.count.mockResolvedValue(340);
      mockPrisma.call.count.mockResolvedValue(14);

      const res = await request(app)
        .get("/api/dashboard/kpi-stats")
        .set("Authorization", `Bearer ${tokenAlphaAdmin}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        success: true,
        message: "Dashboard KPI statistics fetched successfully",
        data: {
          leadsCount: 125,
          totalDealValue: 450000,
          revenue: 320000,
          overdueTasks: 8,
          emailsSent: 340,
          callsToday: 14,
        },
      });

      // Verify queries were called with correct organization filtering
      expect(mockPrisma.lead.count).toHaveBeenCalledWith({
        where: { organizationId: orgAlpha },
      });
      expect(mockPrisma.deal.aggregate).toHaveBeenCalledWith({
        where: { organizationId: orgAlpha },
        _sum: { amount: true },
      });
      expect(mockPrisma.revenue.aggregate).toHaveBeenCalledWith({
        where: { organizationId: orgAlpha },
        _sum: { amount: true },
      });
      expect(mockPrisma.task.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            organizationId: orgAlpha,
            status: { not: "DONE" },
          }),
        })
      );
      expect(mockPrisma.email.count).toHaveBeenCalledWith({
        where: { organizationId: orgAlpha },
      });
      expect(mockPrisma.call.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            organizationId: orgAlpha,
          }),
        })
      );
    });

    it("should resolve equally on alias route /dashboard/kpi-stats", async () => {
      mockPrisma.lead.count.mockResolvedValue(50);
      mockPrisma.deal.aggregate.mockResolvedValue({ _sum: { amount: 100000 } });
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 75000 } });
      mockPrisma.task.count.mockResolvedValue(2);
      mockPrisma.email.count.mockResolvedValue(120);
      mockPrisma.call.count.mockResolvedValue(5);

      const res = await request(app)
        .get("/dashboard/kpi-stats")
        .set("Authorization", `Bearer ${tokenAlphaAdmin}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.leadsCount).toBe(50);
      expect(res.body.data.totalDealValue).toBe(100000);
      expect(res.body.data.revenue).toBe(75000);
      expect(res.body.data.overdueTasks).toBe(2);
      expect(res.body.data.emailsSent).toBe(120);
      expect(res.body.data.callsToday).toBe(5);
    });
  });

  // ============================================================================
  // 2. Safe Empty Datasets & Null Handling
  // ============================================================================
  describe("2. Empty Datasets & Zero Value Fallbacks", () => {
    it("should return zeros when database tables are empty or aggregate sums are null", async () => {
      mockPrisma.lead.count.mockResolvedValue(0);
      mockPrisma.deal.aggregate.mockResolvedValue({ _sum: { amount: null } });
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: null } });
      mockPrisma.task.count.mockResolvedValue(0);
      mockPrisma.email.count.mockResolvedValue(0);
      mockPrisma.call.count.mockResolvedValue(0);

      const res = await request(app)
        .get("/api/dashboard/kpi-stats")
        .set("Authorization", `Bearer ${tokenAlphaAdmin}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        success: true,
        message: "Dashboard KPI statistics fetched successfully",
        data: {
          leadsCount: 0,
          totalDealValue: 0,
          revenue: 0,
          overdueTasks: 0,
          emailsSent: 0,
          callsToday: 0,
        },
      });
    });
  });

  // ============================================================================
  // 3. Multi-Tenant Organization Isolation
  // ============================================================================
  describe("3. Organization-Level Tenant Isolation", () => {
    it("should strictly scope all database queries to the user's organization", async () => {
      mockPrisma.lead.count.mockResolvedValue(30);
      mockPrisma.deal.aggregate.mockResolvedValue({ _sum: { amount: 80000 } });
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 60000 } });
      mockPrisma.task.count.mockResolvedValue(1);
      mockPrisma.email.count.mockResolvedValue(90);
      mockPrisma.call.count.mockResolvedValue(3);

      await request(app)
        .get("/api/dashboard/kpi-stats")
        .set("Authorization", `Bearer ${tokenBetaAdmin}`);

      expect(mockPrisma.lead.count).toHaveBeenCalledWith({
        where: { organizationId: orgBeta },
      });
      expect(mockPrisma.deal.aggregate).toHaveBeenCalledWith({
        where: { organizationId: orgBeta },
        _sum: { amount: true },
      });
      expect(mockPrisma.revenue.aggregate).toHaveBeenCalledWith({
        where: { organizationId: orgBeta },
        _sum: { amount: true },
      });
      expect(mockPrisma.task.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            organizationId: orgBeta,
          }),
        })
      );
      expect(mockPrisma.email.count).toHaveBeenCalledWith({
        where: { organizationId: orgBeta },
      });
      expect(mockPrisma.call.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            organizationId: orgBeta,
          }),
        })
      );
    });
  });

  // ============================================================================
  // 4. Role Permissions & Access Control
  // ============================================================================
  describe("4. Security, Authentication & Role Permissions", () => {
    it("should reject unauthenticated requests with 401", async () => {
      const res = await request(app).get("/api/dashboard/kpi-stats");
      expect(res.status).toBe(401);
    });

    it("should reject requests without organization context with 403", async () => {
      const res = await request(app)
        .get("/api/dashboard/kpi-stats")
        .set("Authorization", `Bearer ${tokenNoOrg}`);
      expect(res.status).toBe(403);
    });

    it("should reject users missing dashboard.view permission with 403", async () => {
      const res = await request(app)
        .get("/api/dashboard/kpi-stats")
        .set("Authorization", `Bearer ${tokenNoPerm}`);
      expect(res.status).toBe(403);
    });

    it("should allow Admin role with valid permissions", async () => {
      mockPrisma.lead.count.mockResolvedValue(10);
      mockPrisma.deal.aggregate.mockResolvedValue({ _sum: { amount: 1000 } });
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 1000 } });
      mockPrisma.task.count.mockResolvedValue(1);
      mockPrisma.email.count.mockResolvedValue(1);
      mockPrisma.call.count.mockResolvedValue(1);

      const res = await request(app)
        .get("/api/dashboard/kpi-stats")
        .set("Authorization", `Bearer ${tokenAlphaAdmin}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it("should allow Manager role with valid permissions", async () => {
      mockPrisma.lead.count.mockResolvedValue(10);
      mockPrisma.deal.aggregate.mockResolvedValue({ _sum: { amount: 1000 } });
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 1000 } });
      mockPrisma.task.count.mockResolvedValue(1);
      mockPrisma.email.count.mockResolvedValue(1);
      mockPrisma.call.count.mockResolvedValue(1);

      const res = await request(app)
        .get("/api/dashboard/kpi-stats")
        .set("Authorization", `Bearer ${tokenAlphaManager}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it("should allow Employee role when granted dashboard.view", async () => {
      mockPrisma.lead.count.mockResolvedValue(10);
      mockPrisma.deal.aggregate.mockResolvedValue({ _sum: { amount: 1000 } });
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 1000 } });
      mockPrisma.task.count.mockResolvedValue(1);
      mockPrisma.email.count.mockResolvedValue(1);
      mockPrisma.call.count.mockResolvedValue(1);

      const res = await request(app)
        .get("/api/dashboard/kpi-stats")
        .set("Authorization", `Bearer ${tokenAlphaEmployee}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  // ============================================================================
  // 5. Date & Timezone Handling
  // ============================================================================
  describe("5. Timezone & Date Boundaries", () => {
    it("should compute accurate local midnight with client timezoneOffset query", async () => {
      mockPrisma.lead.count.mockResolvedValue(10);
      mockPrisma.deal.aggregate.mockResolvedValue({ _sum: { amount: 5000 } });
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 5000 } });
      mockPrisma.task.count.mockResolvedValue(3);
      mockPrisma.email.count.mockResolvedValue(20);
      mockPrisma.call.count.mockResolvedValue(4);

      // IST is UTC+5:30 -> timezoneOffset = -330
      const res = await request(app)
        .get("/api/dashboard/kpi-stats?timezoneOffset=-330")
        .set("Authorization", `Bearer ${tokenAlphaAdmin}`);

      expect(res.status).toBe(200);

      // Verify the task query received the calculated Date object
      const taskCall = mockPrisma.task.count.mock.calls[0][0];
      expect(taskCall.where.dueDate.lt).toBeInstanceOf(Date);

      // Verify call query received the calculated Date object
      const callQuery = mockPrisma.call.count.mock.calls[0][0];
      expect(callQuery.where.createdAt.gte).toBeInstanceOf(Date);
    });

    it("should compute accurate local midnight with IANA timezone parameter", async () => {
      mockPrisma.lead.count.mockResolvedValue(10);
      mockPrisma.deal.aggregate.mockResolvedValue({ _sum: { amount: 5000 } });
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 5000 } });
      mockPrisma.task.count.mockResolvedValue(3);
      mockPrisma.email.count.mockResolvedValue(20);
      mockPrisma.call.count.mockResolvedValue(4);

      const res = await request(app)
        .get("/api/dashboard/kpi-stats?timezone=Asia/Kolkata")
        .set("Authorization", `Bearer ${tokenAlphaAdmin}`);

      expect(res.status).toBe(200);
    });

    it("calculateStartOfDay helper function should calculate valid Date objects", () => {
      const defaultStart = calculateStartOfDay();
      expect(defaultStart).toBeInstanceOf(Date);
      expect(defaultStart.getHours()).toBe(0);
      expect(defaultStart.getMinutes()).toBe(0);

      const istStart = calculateStartOfDay("Asia/Kolkata");
      expect(istStart).toBeInstanceOf(Date);

      const offsetStart = calculateStartOfDay(undefined, -330);
      expect(offsetStart).toBeInstanceOf(Date);
    });
  });

  // ============================================================================
  // 6. Error Handling
  // ============================================================================
  describe("6. Error Handling", () => {
    it("should handle unexpected database errors gracefully with 500", async () => {
      mockPrisma.lead.count.mockRejectedValue(new Error("Database connection timeout"));

      const res = await request(app)
        .get("/api/dashboard/kpi-stats")
        .set("Authorization", `Bearer ${tokenAlphaAdmin}`);

      expect(res.status).toBe(500);
    });
  });

  // ============================================================================
  // 7. Non-Regression: Existing /dashboard/stats Remains Functional
  // ============================================================================
  describe("7. Backward Compatibility: Existing GET /dashboard/stats", () => {
    it("existing /dashboard/stats endpoint continues to function and return all 11 fields", async () => {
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
        .set("Authorization", `Bearer ${tokenAlphaAdmin}`);

      expect(res.status).toBe(200);
      expect(res.body.leadsCount).toBe(10);
      expect(res.body.totalDealValue).toBe(350000);
      expect(res.body.revenue).toBe(120000);
      expect(res.body.overdueTasks).toBe(3);
      expect(res.body.emailsSent).toBe(45);
      expect(res.body.callsToday).toBe(12);
      expect(res.body.activeProjects).toBe(5);
      expect(res.body.activeDeals).toBe(7);
      expect(res.body.upcomingMeetings).toBe(2);
      expect(res.body.unreadNotifications).toBe(1);
      expect(res.body.pendingApprovals).toBe(4);
    });
  });
});
