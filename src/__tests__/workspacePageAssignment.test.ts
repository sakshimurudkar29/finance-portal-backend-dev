import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { AuditEventService } from "../services/auditEvent.service";
import { TaskAssignmentEventService } from "../services/taskAssignmentEvent.service";
import { TaskActivityService } from "../services/taskActivity.service";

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
      findFirst: jest.fn(),
      update: jest.fn(),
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

jest.mock("../services/taskActivity.service", () => ({
  TaskActivityService: {
    recordActivity: jest.fn().mockResolvedValue({ id: "act_1" }),
  },
}));

const mockPrisma = prisma as any;

describe("Workspace Task & Page Assignment, Scope Hierarchy & Audit Test Suite", () => {
  const orgA = "org_alpha_1111111111111111111111111";
  const orgB = "org_beta_22222222222222222222222222";
  const adminA = "usr_admin_alpha_111111111111111111";
  const managerA = "usr_manager_alpha_111111111111111";
  const memberA = "clxuser000000000000000099"; // Valid CUID
  const viewerA = "usr_viewer_alpha_11111111111111111";

  const validPageId = "clxpage000000000000000001";
  const validTaskId = "clxtask000000000000000001";
  const validTargetUserId = "clxuser000000000000000001";

  let adminToken: string;
  let managerToken: string;
  let memberToken: string;
  let viewerToken: string;

  beforeEach(() => {
    jest.clearAllMocks();

    adminToken = signAccessToken({
      userId: adminA,
      role: "ADMIN",
      organizationId: orgA,
    });

    managerToken = signAccessToken({
      userId: managerA,
      role: "MANAGER",
      organizationId: orgA,
    });

    memberToken = signAccessToken({
      userId: memberA,
      role: "MEMBER",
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
      if (where.id === managerA) {
        return { id: managerA, isActive: true, isSuspended: false, organizationId: orgA, role: "MANAGER" };
      }
      if (where.id === memberA) {
        return { id: memberA, isActive: true, isSuspended: false, organizationId: orgA, role: "MEMBER" };
      }
      if (where.id === viewerA) {
        return { id: viewerA, isActive: true, isSuspended: false, organizationId: orgA, role: "VIEWER" };
      }
      return null;
    });
  });

  describe("1. Scope Resolution: GET /workspace/assignable-scopes", () => {
    it("returns distinct departments and active employees across org for ADMIN", async () => {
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

    it("returns only manager's department and members for MANAGER", async () => {
      mockPrisma.employee.findFirst.mockResolvedValueOnce({
        userId: managerA,
        department: "Engineering",
      });

      mockPrisma.employee.findMany.mockResolvedValueOnce([
        {
          id: "emp_1",
          department: "Engineering",
          organizationId: orgA,
          user: { id: "usr_1", name: "Alice", email: "alice@zyoris.com", role: "MEMBER" },
        },
      ]);

      const res = await request(app)
        .get("/workspace/assignable-scopes")
        .set("Authorization", `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.departments).toEqual([
        { name: "Engineering", memberCount: 1 },
      ]);
      expect(res.body.data.employees).toHaveLength(1);
      expect(res.body.data.employees[0].department).toBe("Engineering");
    });

    it("returns empty scopes for VIEWER (no assignment privileges)", async () => {
      const res = await request(app)
        .get("/workspace/assignable-scopes")
        .set("Authorization", `Bearer ${viewerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.departments).toEqual([]);
      expect(res.body.data.employees).toEqual([]);
    });

    it("rejects unauthenticated calls with 401", async () => {
      const res = await request(app).get("/workspace/assignable-scopes");
      expect(res.status).toBe(401);
    });
  });

  describe("2. Direct Person Assignment (USER Scope)", () => {
    it("successfully creates task, links page context, and records audit trail for ADMIN", async () => {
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
        assignedTo: { id: validTargetUserId, name: "Dev Lead", email: "devlead@zyoris.com" },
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
      expect(res.body.data.effectiveAssignment).toBeDefined();

      expect(AuditEventService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: orgA,
          actorId: adminA,
          action: "WORKSPACE_PAGE_ASSIGNED_AS_TASK",
          entity: "WorkspacePage",
          entityId: validPageId,
        })
      );

      expect(TaskAssignmentEventService.publishAssignmentEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: orgA,
          taskId: "task_101",
          newAssigneeId: validTargetUserId,
        })
      );
    });

    it("allows MANAGER to assign to member within the same department", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Sprint 42 Architecture Blueprint",
        organizationId: orgA,
      });

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: validTargetUserId,
        name: "Dev Lead",
        email: "devlead@zyoris.com",
        organizationId: orgA,
      });

      // Target user is in Engineering, Manager is in Engineering
      mockPrisma.employee.findFirst
        .mockResolvedValueOnce({ userId: validTargetUserId, department: "Engineering" }) // targetEmp
        .mockResolvedValueOnce({ userId: managerA, department: "Engineering" }); // managerEmp

      mockPrisma.task.create.mockResolvedValueOnce({
        id: "task_101_mgr",
        title: "[Page Task] Sprint 42 Architecture Blueprint",
        description: "Review architecture",
        assignedToId: validTargetUserId,
        dueDate: null,
        priority: "HIGH",
        status: "TODO",
        createdAt: new Date(),
        assignedTo: { id: validTargetUserId, name: "Dev Lead", email: "devlead@zyoris.com" },
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${managerToken}`)
        .send({
          assigneeType: "USER",
          targetUserId: validTargetUserId,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.assignedToId).toBe(validTargetUserId);
    });

    it("rejects MANAGER with 403 when assigning to member in another department", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Sprint 42 Architecture Blueprint",
        organizationId: orgA,
      });

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: validTargetUserId,
        name: "Marketing Lead",
        organizationId: orgA,
      });

      // Target user is in Marketing, manager is in Engineering
      mockPrisma.employee.findFirst
        .mockResolvedValueOnce({ userId: validTargetUserId, department: "Marketing" }) // targetEmp
        .mockResolvedValueOnce({ userId: managerA, department: "Engineering" }); // managerEmp

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${managerToken}`)
        .send({
          assigneeType: "USER",
          targetUserId: validTargetUserId,
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain("Managers can only assign tasks to members of their own department");
    });

    it("rejects MEMBER with 403 when attempting to assign to another user", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Sprint 42 Architecture Blueprint",
        organizationId: orgA,
      });

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: validTargetUserId,
        name: "Dev Lead",
        organizationId: orgA,
      });

      mockPrisma.employee.findFirst.mockResolvedValueOnce({
        userId: validTargetUserId,
        department: "Engineering",
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${memberToken}`)
        .send({
          assigneeType: "USER",
          targetUserId: validTargetUserId,
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain("Members can only assign tasks to themselves");
    });

    it("allows MEMBER to self-assign a task (targetUserId == actor.userId)", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Self Assigned Page",
        organizationId: orgA,
      });

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: memberA,
        name: "Self User",
        organizationId: orgA,
      });

      mockPrisma.employee.findFirst.mockResolvedValueOnce({
        userId: memberA,
        department: "Engineering",
      });

      mockPrisma.task.create.mockResolvedValueOnce({
        id: "task_self",
        title: "[Page Task] Self Assigned Page",
        description: "Self assigned",
        assignedToId: memberA,
        dueDate: null,
        priority: "MEDIUM",
        status: "TODO",
        createdAt: new Date(),
        assignedTo: { id: memberA, name: "Self User", email: "self@zyoris.com" },
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${memberToken}`)
        .send({
          assigneeType: "USER",
          targetUserId: memberA,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.assignedToId).toBe(memberA);
    });
  });

  describe("3. Department-level Assignment", () => {
    it("deterministically sets assignedToId to null when assigned to department queue by ADMIN", async () => {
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
        assignedTo: null,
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
      expect(TaskAssignmentEventService.publishAssignmentEvent).not.toHaveBeenCalled();
    });

    it("allows MANAGER to assign to their own department queue", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Engineering Queue Task",
        organizationId: orgA,
      });

      mockPrisma.employee.findFirst.mockResolvedValueOnce({
        userId: managerA,
        department: "Engineering",
      });

      mockPrisma.task.create.mockResolvedValueOnce({
        id: "task_mgr_dept",
        title: "Eng Queue",
        description: "Queue task",
        assignedToId: null,
        dueDate: null,
        priority: "MEDIUM",
        status: "TODO",
        createdAt: new Date(),
        assignedTo: null,
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${managerToken}`)
        .send({
          assigneeType: "DEPARTMENT",
          targetDepartment: "Engineering",
          title: "Eng Queue",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.department).toBe("Engineering");
      expect(res.body.data.assignedToId).toBeNull();
    });

    it("rejects MANAGER with 403 when assigning to a different department queue", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Cross Department Task",
        organizationId: orgA,
      });

      mockPrisma.employee.findFirst.mockResolvedValueOnce({
        userId: managerA,
        department: "Engineering",
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${managerToken}`)
        .send({
          assigneeType: "DEPARTMENT",
          targetDepartment: "Marketing",
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain("Managers can only assign tasks within their own department");
    });

    it("rejects MEMBER with 403 when assigning to department queues", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Member Department Task",
        organizationId: orgA,
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${memberToken}`)
        .send({
          assigneeType: "DEPARTMENT",
          targetDepartment: "Engineering",
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain("Members cannot assign tasks to department queues");
    });

    it("deterministically assigns member when both department and designated member are specified", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Design System Specs",
        organizationId: orgA,
        projectId: null,
      });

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
        assignedTo: { id: validTargetUserId, name: "Designer", email: "designer@zyoris.com" },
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

  describe("4. Task Reassignment & History Tracking", () => {
    it("successfully reassigns task, records history in TaskActivity and audit trail for ADMIN", async () => {
      mockPrisma.task.findFirst.mockResolvedValueOnce({
        id: validTaskId,
        title: "Database Index Optimization",
        organizationId: orgA,
        assignedToId: "usr_old_assignee_111111111",
        assignedTo: { id: "usr_old_assignee_111111111", name: "Old Dev", email: "old@zyoris.com" },
      });

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: validTargetUserId,
        name: "New Dev",
        email: "new@zyoris.com",
        organizationId: orgA,
      });

      mockPrisma.employee.findFirst.mockResolvedValueOnce({
        userId: validTargetUserId,
        department: "Engineering",
      });

      mockPrisma.task.update.mockResolvedValueOnce({
        id: validTaskId,
        title: "Database Index Optimization",
        organizationId: orgA,
        assignedToId: validTargetUserId,
        status: "TODO",
        priority: "HIGH",
        dueDate: null,
        assignedTo: { id: validTargetUserId, name: "New Dev", email: "new@zyoris.com" },
      });

      const res = await request(app)
        .post(`/workspace/tasks/${validTaskId}/reassign`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          assigneeType: "USER",
          targetUserId: validTargetUserId,
          reason: "Sprint balance re-allocation",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.taskId).toBe(validTaskId);
      expect(res.body.data.assignedTo.id).toBe(validTargetUserId);
      expect(res.body.data.previousAssigneeId).toBe("usr_old_assignee_111111111");

      // Verify history preserved in TaskActivityService
      expect(TaskActivityService.recordActivity).toHaveBeenCalledWith(
        expect.objectContaining({
          taskId: validTaskId,
          actorId: adminA,
          type: "TASK_REASSIGNED",
          oldValue: "usr_old_assignee_111111111",
          newValue: validTargetUserId,
        })
      );

      // Verify audit record in AuditEventService
      expect(AuditEventService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: orgA,
          actorId: adminA,
          action: "TASK_REASSIGNED",
          entity: "Task",
          entityId: validTaskId,
        })
      );
    });

    it("rejects MANAGER with 403 when reassigning task to member in another department", async () => {
      mockPrisma.task.findFirst.mockResolvedValueOnce({
        id: validTaskId,
        title: "Database Index Optimization",
        organizationId: orgA,
        assignedToId: null,
      });

      mockPrisma.user.findFirst.mockResolvedValueOnce({
        id: validTargetUserId,
        name: "Marketing Rep",
        organizationId: orgA,
      });

      // Target user in Marketing, Manager in Engineering
      mockPrisma.employee.findFirst
        .mockResolvedValueOnce({ userId: validTargetUserId, department: "Marketing" })
        .mockResolvedValueOnce({ userId: managerA, department: "Engineering" });

      const res = await request(app)
        .post(`/workspace/tasks/${validTaskId}/reassign`)
        .set("Authorization", `Bearer ${managerToken}`)
        .send({
          assigneeType: "USER",
          targetUserId: validTargetUserId,
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain("Managers can only assign tasks to members of their own department");
    });
  });

  describe("5. CSV Task Import with Bulk-Safe RBAC Validation", () => {
    it("processes valid CSV rows and flags cross-department rows for MANAGER without bypassing RBAC", async () => {
      // Row 1: Engineering member (allowed for Manager in Engineering)
      // Row 2: Marketing member (forbidden for Manager in Engineering)
      const validUserId1 = "clxuser000000000000000001";
      const crossDeptUserId2 = "clxuser000000000000000002";

      // Row 1 mock chain:
      mockPrisma.user.findFirst.mockResolvedValueOnce({ id: validUserId1, organizationId: orgA });
      mockPrisma.employee.findFirst
        .mockResolvedValueOnce({ userId: validUserId1, department: "Engineering" }) // targetEmp
        .mockResolvedValueOnce({ userId: managerA, department: "Engineering" }); // managerEmp

      mockPrisma.task.create.mockResolvedValueOnce({
        id: "task_csv_1",
        title: "Frontend task",
        assignedToId: validUserId1,
        organizationId: orgA,
        status: "TODO",
        priority: "MEDIUM",
        assignedTo: { id: validUserId1, name: "Eng User", email: "eng@zyoris.com" },
      });

      // Row 2 mock chain:
      mockPrisma.user.findFirst.mockResolvedValueOnce({ id: crossDeptUserId2, organizationId: orgA });
      mockPrisma.employee.findFirst
        .mockResolvedValueOnce({ userId: crossDeptUserId2, department: "Marketing" }) // targetEmp
        .mockResolvedValueOnce({ userId: managerA, department: "Engineering" }); // managerEmp

      const res = await request(app)
        .post("/workspace/tasks/import-csv")
        .set("Authorization", `Bearer ${managerToken}`)
        .send({
          rows: [
            {
              title: "Frontend task",
              assigneeType: "USER",
              targetUserId: validUserId1,
            },
            {
              title: "Marketing campaign prep",
              assigneeType: "USER",
              targetUserId: crossDeptUserId2,
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.successCount).toBe(1);
      expect(res.body.data.failureCount).toBe(1);
      expect(res.body.data.successful[0].taskId).toBe("task_csv_1");
      expect(res.body.data.failed[0].title).toBe("Marketing campaign prep");
      expect(res.body.data.failed[0].error).toContain("Managers can only assign tasks to members of their own department");
    });
  });

  describe("6. Multi-Tenant Organization Boundary Enforcement", () => {
    it("returns 404 if the page belongs to another organization", async () => {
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

  describe("7. RBAC Permission Layer Enforcement", () => {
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

  describe("8. Customer-Facing UI Data Protection (Workspace -> Tasks -> My Tasks)", () => {
    it("never includes raw source-page markdown, page URLs/IDs, or assignment scope in task.description", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Architecture Doc",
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
        id: "task_clean_1",
        title: "[Page Task] Architecture Doc",
        description: "Please implement the API specs",
        assignedToId: validTargetUserId,
        dueDate: null,
        priority: "MEDIUM",
        status: "TODO",
        createdAt: new Date(),
        assignedTo: { id: validTargetUserId, name: "Dev Lead", email: "devlead@zyoris.com" },
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          assigneeType: "USER",
          targetUserId: validTargetUserId,
          description: "Please implement the API specs",
        });

      expect(res.status).toBe(201);

      // Verify task creation data passed to Prisma DOES NOT have technical internal metadata
      expect(mockPrisma.task.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            description: "Please implement the API specs",
          }),
        })
      );

      const createCall = mockPrisma.task.create.mock.calls[mockPrisma.task.create.mock.calls.length - 1][0];
      expect(createCall.data.description).not.toContain("**Source Page**");
      expect(createCall.data.description).not.toContain("/workspace/pages/");
      expect(createCall.data.description).not.toContain("**Assignment Scope**");
      expect(createCall.data.description).not.toContain("Direct Employee Assignment");
    });

    it("sets description to null when no description is provided, instead of markdown placeholders", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValueOnce({
        id: validPageId,
        title: "Compliance Checklist",
        organizationId: orgA,
        projectId: null,
      });

      mockPrisma.employee.findFirst.mockResolvedValueOnce({
        userId: "any_member",
        department: "Security",
      });

      mockPrisma.task.create.mockResolvedValueOnce({
        id: "task_clean_2",
        title: "[Page Task] Compliance Checklist",
        description: null,
        assignedToId: null,
        dueDate: null,
        priority: "MEDIUM",
        status: "TODO",
        createdAt: new Date(),
        assignedTo: null,
      });

      const res = await request(app)
        .post(`/workspace/pages/${validPageId}/assign-as-task`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          assigneeType: "DEPARTMENT",
          targetDepartment: "Security",
        });

      expect(res.status).toBe(201);

      const createCall = mockPrisma.task.create.mock.calls[mockPrisma.task.create.mock.calls.length - 1][0];
      expect(createCall.data.description).toBeNull();
    });
  });
});
