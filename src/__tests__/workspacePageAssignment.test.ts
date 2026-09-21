import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { AuditEventService } from "../services/auditEvent.service";
import { TaskAssignmentEventService } from "../services/taskAssignmentEvent.service";

jest.mock("../lib/prisma", () => ({
  prisma: {
    workspacePage: {
      findFirst: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    employee: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    task: {
      create: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
    },
  },
}));

jest.mock("../services/auditEvent.service", () => ({
  AuditEventService: {
    record: jest.fn().mockResolvedValue({ id: "audit_1" }),
  },
}));

jest.mock("../services/taskAssignmentEvent.service", () => ({
  TaskAssignmentEventService: {
    publishAssignmentEvent: jest.fn().mockResolvedValue(null),
  },
}));

const mockPrisma = prisma as any;

describe("Workspace Page Task Assignment & Scope Hierarchy Test Suite", () => {
  const orgA = "org_alpha_1111111111111111111111111";
  const orgB = "org_beta_22222222222222222222222222";
  const adminA = "usr_admin_alpha_111111111111111111";
  const viewerA = "usr_viewer_alpha_11111111111111111";
  const empUserA = "usr_employee_alpha_111111111111111";
  const empUserB = "usr_employee_beta_2222222222222222";

  const validPageId = "clxpage000000000000000001";
  const validTargetUserId = "clxuser000000000000000001";

  let adminToken: string;
  let viewerToken: string;

  beforeEach(() => {
    jest.clearAllMocks();

    adminToken = signAccessToken({
      userId: adminA,
      role: "ADMIN",
      organizationId: orgA,
    });

    viewerToken = signAccessToken({
      userId: viewerA,
      role: "VIEWER",
      organizationId: orgA,
    });

    // Default mock for user lookup in auth middleware
    mockPrisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === adminA) {
        return { id: adminA, isActive: true, isSuspended: false, organizationId: orgA, role: "ADMIN" };
      }
      if (where.id === viewerA) {
        return { id: viewerA, isActive: true, isSuspended: false, organizationId: orgA, role: "VIEWER" };
      }
      return null;
    });
  });

  describe("1. Scope Resolution: GET /workspace/assignable-scopes", () => {
    it("returns distinct departments and active employees for the caller's organization", async () => {
      mockPrisma.employee.findMany.mockResolvedValueOnce([
        {
          id: "emp_1",
          department: "Engineering",
          organizationId: orgA,
          user: { id: "usr_1", name: "Alice", email: "alice@zyoris.com", role: "MEMBER" },
        },
        {
          id: "emp_2",
          department: "Engineering",
          organizationId: orgA,
          user: { id: "usr_2", name: "Bob", email: "bob@zyoris.com", role: "MEMBER" },
        },
        {
          id: "emp_3",
          department: "Product",
          organizationId: orgA,
          user: { id: "usr_3", name: "Charlie", email: "charlie@zyoris.com", role: "MANAGER" },
        },
      ]);

      const res = await request(app)
        .get("/workspace/assignable-scopes")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.organizationId).toBe(orgA);
      expect(res.body.data.departments).toEqual([
        { name: "Engineering", memberCount: 2 },
        { name: "Product", memberCount: 1 },
      ]);
      expect(res.body.data.employees).toHaveLength(3);
    });

    it("rejects unauthenticated calls with 401", async () => {
      const res = await request(app).get("/workspace/assignable-scopes");
      expect(res.status).toBe(401);
    });
  });

  describe("2. Direct Person Assignment (USER Scope)", () => {
    it("successfully creates task, links page context, and records audit trail", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Sprint 42 Architecture Blueprint",
        organizationId: orgA,
        projectId: "proj_1",
      });

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: validTargetUserId,
        name: "Dev Lead",
        email: "devlead@zyoris.com",
        organizationId: orgA,
      });

      mockPrisma.employee.findFirst.mockResolvedValueOnce({
        userId: validTargetUserId,
        department: "Engineering",
      });

      mockPrisma.task.create.mockResolvedValueOnce({
        id: "task_101",
        title: "[Page Task] Sprint 42 Architecture Blueprint",
        description: "Review system architecture\n\n---\n\n**Source Page**: [Sprint 42 Architecture Blueprint](/workspace/pages/clxpage000000000000000001)\n\n**Assignment Scope**: Direct Employee Assignment",
        assignedToId: validTargetUserId,
        dueDate: null,
        priority: "HIGH",
        status: "TODO",
        createdAt: new Date(),
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          assigneeType: "USER",
          targetUserId: validTargetUserId,
          priority: "HIGH",
          description: "Review system architecture",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.taskId).toBe("task_101");
      expect(res.body.data.scope).toBe("EMPLOYEE");
      expect(res.body.data.assignedToId).toBe(validTargetUserId);
      expect(res.body.data.department).toBe("Engineering");

      // Verify Audit Log was recorded
      expect(AuditEventService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: orgA,
          actorId: adminA,
          action: "WORKSPACE_PAGE_ASSIGNED_AS_TASK",
          entity: "WorkspacePage",
          entityId: validPageId,
        })
      );

      // Verify Real-time assignment event was emitted
      expect(TaskAssignmentEventService.publishAssignmentEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: orgA,
          taskId: "task_101",
          newAssigneeId: validTargetUserId,
        })
      );
    });
  });

  describe("3. Department-level Assignment", () => {
    it("deterministically sets assignedToId to null when assigned to department queue", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Security Compliance Checklist",
        organizationId: orgA,
        projectId: null,
      });

      mockPrisma.task.create.mockResolvedValueOnce({
        id: "task_102",
        title: "Compliance Review",
        description: "--- \n\n**Source Page**: [Security Compliance Checklist](/workspace/pages/clxpage000000000000000001)\n\n**Assignment Scope**: Department: Security (Team Queue)",
        assignedToId: null,
        dueDate: null,
        priority: "MEDIUM",
        status: "TODO",
        createdAt: new Date(),
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          assigneeType: "DEPARTMENT",
          targetDepartment: "Security",
          title: "Compliance Review",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.scope).toBe("DEPARTMENT");
      expect(res.body.data.department).toBe("Security");
      expect(res.body.data.assignedToId).toBeNull();

      // Should not publish personal user assignment event if unassigned
      expect(TaskAssignmentEventService.publishAssignmentEvent).not.toHaveBeenCalled();
    });

    it("deterministically assigns member when both department and designated member are specified", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Design System Specs",
        organizationId: orgA,
        projectId: null,
      });

      // Target user is verified as belonging to Design department
      mockPrisma.employee.findFirst.mockResolvedValueOnce({
        userId: validTargetUserId,
        department: "Design",
      });

      mockPrisma.task.create.mockResolvedValueOnce({
        id: "task_103",
        title: "[Page Task] Design System Specs",
        description: "--- \n\n**Source Page**: [Design System Specs](/workspace/pages/clxpage000000000000000001)\n\n**Assignment Scope**: Department: Design (Assigned Member)",
        assignedToId: validTargetUserId,
        dueDate: null,
        priority: "MEDIUM",
        status: "TODO",
        createdAt: new Date(),
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          assigneeType: "DEPARTMENT",
          targetDepartment: "Design",
          targetUserId: validTargetUserId,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.scope).toBe("DEPARTMENT");
      expect(res.body.data.department).toBe("Design");
      expect(res.body.data.assignedToId).toBe(validTargetUserId);
      expect(TaskAssignmentEventService.publishAssignmentEvent).toHaveBeenCalled();
    });

    it("fails with 400 if designated member does not belong to specified department", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Marketing Campaign Plan",
        organizationId: orgA,
      });

      // Target user is NOT in Marketing
      mockPrisma.employee.findFirst.mockResolvedValueOnce(null);

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          assigneeType: "DEPARTMENT",
          targetDepartment: "Marketing",
          targetUserId: validTargetUserId,
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("not a member of the 'Marketing' department");
    });
  });

  describe("4. Multi-Tenant Organization Boundary Enforcement", () => {
    it("returns 404 if the page belongs to another organization", async () => {
      // Prisma returns null because lookup enforces organizationId
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce(null);

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          assigneeType: "DEPARTMENT",
          targetDepartment: "Engineering",
        });

      expect(res.status).toBe(404);
      expect(res.body.message).toContain("Workspace page not found or does not belong to this organization");
    });

    it("returns 404 if target user belongs to another organization", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Confidential Roadmap",
        organizationId: orgA,
      });

      // User not found within OrgA
      mockPrisma.user.findFirst.mockResolvedValueOnce(null);

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          assigneeType: "USER",
          targetUserId: validTargetUserId,
        });

      expect(res.status).toBe(404);
      expect(res.body.message).toContain("Target user does not belong to this organization");
    });
  });

  describe("5. RBAC Permission Layer Enforcement", () => {
    it("rejects VIEWER role from creating or assigning tasks with 403 Forbidden", async () => {
      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${viewerToken}`)
        .send({
          assigneeType: "DEPARTMENT",
          targetDepartment: "Engineering",
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain("You do not have permission to create or assign tasks");
    });
  });
});
