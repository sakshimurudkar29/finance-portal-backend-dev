import express from "express";
import request from "supertest";
import fs from "fs";
import path from "path";

// Mock Prisma
const mockPrisma = {
  user: {
    findUnique: jest.fn(),
  },
  employee: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  payslip: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    delete: jest.fn(),
  },
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));

// Mock permission cache service
const mockGetCachedPermissions = jest.fn();
jest.mock("../services/rbac/permissionCache.service", () => ({
  getCachedPermissions: (...args: any[]) => mockGetCachedPermissions(...args),
}));

// Mock Notification adapter
jest.mock("../services/notification/adapters/hrNotification.adapter", () => ({
  HrNotificationAdapter: {
    notifyPayslipGenerated: jest.fn().mockResolvedValue({ success: true }),
  },
}));

import { payslipRouter } from "../routes/hr/payslip";
import { requireAuth, requireOrganization, signAccessToken } from "../middleware/auth";
import { errorHandler } from "../middleware/errorHandler";

const app = express();
app.use(express.json());
app.use("/hr/payslips", requireAuth, requireOrganization, payslipRouter);
app.use(errorHandler);

// Test fixtures
const orgA = "org-alpha";
const orgB = "org-beta";

// Employees in Org A
const userEmp1Id = "user-emp-1";
const emp1Id = "emp-profile-1";

const userEmp2Id = "user-emp-2";
const emp2Id = "emp-profile-2";

// HR Manager in Org A
const userHrManagerId = "user-hr-manager";

// User in Org B
const userOrgBId = "user-org-b";
const empOrgBId = "emp-profile-b";

// Tokens
const tokenEmp1 = signAccessToken({ userId: userEmp1Id, role: "EMPLOYEE", organizationId: orgA });
const tokenEmp2 = signAccessToken({ userId: userEmp2Id, role: "EMPLOYEE", organizationId: orgA });
const tokenHrManager = signAccessToken({ userId: userHrManagerId, role: "HR_MANAGER", organizationId: orgA });
const tokenOrgB = signAccessToken({ userId: userOrgBId, role: "EMPLOYEE", organizationId: orgB });

const authEmp1 = { Authorization: `Bearer ${tokenEmp1}` };
const authEmp2 = { Authorization: `Bearer ${tokenEmp2}` };
const authHrManager = { Authorization: `Bearer ${tokenHrManager}` };
const authOrgB = { Authorization: `Bearer ${tokenOrgB}` };

describe("Stage 1: Employee Self-Service Payslip Privacy", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // Mock User lookups
    mockPrisma.user.findUnique.mockImplementation(({ where }: { where: { id: string } }) => {
      const activeUsers: Record<string, any> = {
        [userEmp1Id]: { id: userEmp1Id, isActive: true, isSuspended: false, organizationId: orgA },
        [userEmp2Id]: { id: userEmp2Id, isActive: true, isSuspended: false, organizationId: orgA },
        [userHrManagerId]: { id: userHrManagerId, isActive: true, isSuspended: false, organizationId: orgA },
        [userOrgBId]: { id: userOrgBId, isActive: true, isSuspended: false, organizationId: orgB },
      };
      return Promise.resolve(activeUsers[where.id] || null);
    });

    // Mock Employee lookups
    mockPrisma.employee.findFirst.mockImplementation(({ where }: { where: { userId: string; organizationId: string } }) => {
      if (where.userId === userEmp1Id && where.organizationId === orgA) {
        return Promise.resolve({ id: emp1Id, userId: userEmp1Id, organizationId: orgA, salary: 60000 });
      }
      if (where.userId === userEmp2Id && where.organizationId === orgA) {
        return Promise.resolve({ id: emp2Id, userId: userEmp2Id, organizationId: orgA, salary: 90000 });
      }
      if (where.userId === userOrgBId && where.organizationId === orgB) {
        return Promise.resolve({ id: empOrgBId, userId: userOrgBId, organizationId: orgB, salary: 50000 });
      }
      return Promise.resolve(null);
    });

    // Standard employee permissions (NO payslips.view or payslips.create)
    mockGetCachedPermissions.mockImplementation((userId: string) => {
      if (userId === userHrManagerId) {
        return Promise.resolve(["hr.view", "employees.view", "payslips.view", "payslips.create"]);
      }
      return Promise.resolve(["dashboard.view"]); // regular employee
    });
  });

  // =========================================================================
  // 1. UNAUTHENTICATED & FORBIDDEN ACCESS CHECKS
  // =========================================================================
  describe("1. Unauthenticated & Context Enforcement", () => {
    it("rejects unauthenticated GET /hr/payslips/my-payslips with 401", async () => {
      await request(app).get("/hr/payslips/my-payslips").expect(401);
    });

    it("rejects unauthenticated GET /hr/payslips/my-payslips/:id/download with 401", async () => {
      await request(app).get("/hr/payslips/my-payslips/ps-1/download").expect(401);
    });

    it("rejects request if user has no organization context with 403", async () => {
      const userNoOrgId = "user-no-org";
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: userNoOrgId,
        isActive: true,
        isSuspended: false,
        organizationId: null,
      });
      const tokenNoOrg = signAccessToken({ userId: userNoOrgId, role: "EMPLOYEE", organizationId: "" });
      await request(app)
        .get("/hr/payslips/my-payslips")
        .set({ Authorization: `Bearer ${tokenNoOrg}` })
        .expect(403);
    });
  });

  // =========================================================================
  // 2. EMPLOYEE SELF-SERVICE LISTING
  // =========================================================================
  describe("2. Employee Self-Service Listing (/my-payslips)", () => {
    it("allows standard employee without payslips.view permission to fetch their own payslips", async () => {
      const mockEmp1Payslips = [
        { id: "ps-emp1-nov", employeeId: emp1Id, month: 11, year: 2026, netSalary: 75000, pdfUrl: "/uploads/payslips/ps1.pdf" },
        { id: "ps-emp1-oct", employeeId: emp1Id, month: 10, year: 2026, netSalary: 75000, pdfUrl: "/uploads/payslips/ps2.pdf" },
      ];

      mockPrisma.payslip.findMany.mockResolvedValue(mockEmp1Payslips);

      const res = await request(app)
        .get("/hr/payslips/my-payslips")
        .set(authEmp1)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.data[0].id).toBe("ps-emp1-nov");

      // Verify that database query was strictly scoped to emp1Id and orgA
      expect(mockPrisma.payslip.findMany).toHaveBeenCalledWith({
        where: {
          employeeId: emp1Id,
          employee: {
            organizationId: orgA,
          },
        },
        orderBy: [
          { year: "desc" },
          { month: "desc" },
        ],
      });
    });

    it("returns 404 if authenticated user has no Employee record in the organization", async () => {
      // User with no employee profile
      const userNoProfileId = "user-no-profile";
      mockPrisma.user.findUnique.mockResolvedValue({ id: userNoProfileId, isActive: true, isSuspended: false, organizationId: orgA });
      const tokenNoProfile = signAccessToken({ userId: userNoProfileId, role: "EMPLOYEE", organizationId: orgA });

      const res = await request(app)
        .get("/hr/payslips/my-payslips")
        .set({ Authorization: `Bearer ${tokenNoProfile}` })
        .expect(404);

      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain("Employee profile not found");
      expect(mockPrisma.payslip.findMany).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // 3. INTRA-ORGANIZATIONAL PRIVACY (CROSS-EMPLOYEE ISOLATION)
  // =========================================================================
  describe("3. Intra-Organizational Privacy (Cross-Employee Protection)", () => {
    it("ensures Employee 1 cannot see Employee 2's payslips in the list", async () => {
      mockPrisma.payslip.findMany.mockResolvedValue([]);

      await request(app)
        .get("/hr/payslips/my-payslips")
        .set(authEmp1)
        .expect(200);

      // Must query employeeId = emp1Id, never emp2Id
      expect(mockPrisma.payslip.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            employeeId: emp1Id,
            employee: { organizationId: orgA },
          },
        })
      );
    });

    it("prevents Employee 1 from downloading Employee 2's payslip (returns 404)", async () => {
      // Employee 1 attempts to download Employee 2's payslip ID
      // Database query searches for id = ps-emp2-123 AND employeeId = emp1Id -> returns null
      mockPrisma.payslip.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .get("/hr/payslips/my-payslips/ps-emp2-123/download")
        .set(authEmp1)
        .expect(404);

      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe("Payslip not found.");

      expect(mockPrisma.payslip.findFirst).toHaveBeenCalledWith({
        where: {
          id: "ps-emp2-123",
          employeeId: emp1Id, // Locked to caller's employee ID
          employee: { organizationId: orgA },
        },
      });
    });

    it("allows Employee 1 to download their own payslip when file exists", async () => {
      const testPdfPath = path.join(process.cwd(), "uploads", "test_payslip.pdf");
      const testDir = path.dirname(testPdfPath);
      if (!fs.existsSync(testDir)) {
        fs.mkdirSync(testDir, { recursive: true });
      }
      fs.writeFileSync(testPdfPath, "%PDF-1.4 test payslip content");

      mockPrisma.payslip.findFirst.mockResolvedValue({
        id: "ps-emp1-nov",
        employeeId: emp1Id,
        pdfUrl: "/uploads/test_payslip.pdf",
      });

      try {
        const res = await request(app)
          .get("/hr/payslips/my-payslips/ps-emp1-nov/download")
          .set(authEmp1)
          .expect(200);

        expect(res.header["content-type"]).toContain("pdf");
      } finally {
        if (fs.existsSync(testPdfPath)) {
          fs.unlinkSync(testPdfPath);
        }
      }
    });
  });

  // =========================================================================
  // 4. MULTI-TENANT ISOLATION (CROSS-ORGANIZATION PROTECTION)
  // =========================================================================
  describe("4. Multi-Tenant Isolation (Cross-Organization Protection)", () => {
    it("ensures Org B user queries only Org B employee profile and payslips", async () => {
      mockPrisma.payslip.findMany.mockResolvedValue([]);

      await request(app)
        .get("/hr/payslips/my-payslips")
        .set(authOrgB)
        .expect(200);

      expect(mockPrisma.employee.findFirst).toHaveBeenCalledWith({
        where: {
          userId: userOrgBId,
          organizationId: orgB,
        },
      });

      expect(mockPrisma.payslip.findMany).toHaveBeenCalledWith({
        where: {
          employeeId: empOrgBId,
          employee: { organizationId: orgB },
        },
        orderBy: [
          { year: "desc" },
          { month: "desc" },
        ],
      });
    });
  });

  // =========================================================================
  // 5. PRESERVATION OF EXISTING HR ADMIN FUNCTIONALITY
  // =========================================================================
  describe("5. Preservation of HR Admin Functionality", () => {
    it("allows HR Manager with payslips.view permission to access the administrative /hr/payslips endpoint", async () => {
      mockPrisma.payslip.findMany.mockResolvedValue([
        { id: "ps-1", employeeId: emp1Id, month: 11, year: 2026 },
        { id: "ps-2", employeeId: emp2Id, month: 11, year: 2026 },
      ]);

      const res = await request(app)
        .get("/hr/payslips")
        .set(authHrManager)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
      expect(mockPrisma.payslip.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { employee: { organizationId: orgA } },
        })
      );
    });

    it("blocks standard employee from accessing the administrative /hr/payslips endpoint (returns 403)", async () => {
      const res = await request(app)
        .get("/hr/payslips")
        .set(authEmp1)
        .expect(403);

      expect(res.body.success).toBe(false);
      expect(res.body.requiredPermission).toBe("payslips.view");
      expect(mockPrisma.payslip.findMany).not.toHaveBeenCalled();
    });
  });
});
