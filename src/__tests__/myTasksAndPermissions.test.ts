import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { TaskPriority, TaskStatus, ProjectMemberRole } from "@prisma/client";
import { AuditEventService, scrubAuditMetadata } from "../services/auditEvent.service";
import { CentralizedPermissionService } from "../services/permission/centralizedPermission.service";
import { TaskAssignmentEventService } from "../services/taskAssignmentEvent.service";
import { openApiSpec } from "../docs/swagger";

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

// Mock notification service
jest.mock("../services/notificationEvent.service", () => ({
  notifyTaskAssigned: jest.fn().mockResolvedValue(true),
}));

// Mock Prisma
jest.mock("../lib/prisma", () => ({
  prisma: {
    $queryRaw: jest.fn(),
    $transaction: jest.fn((callback) => callback(prisma)),
    project: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    projectMember: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
      upsert: jest.fn(),
    },
    task: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    taskActivity: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    taskReminder: {
      create: jest.fn(),
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    taskDependency: {
      create: jest.fn(),
      createMany: jest.fn(),
      deleteMany: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      delete: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    lead: {
      findFirst: jest.fn(),
    },
    deal: {
      findFirst: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    attachment: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    workspaceDatabase: {
      findFirst: jest.fn(),
    },
    databaseRow: {
      createMany: jest.fn(),
    },
    databaseProperty: {
      createMany: jest.fn(),
    },
  },
}));

const mockPrisma = prisma as any;

describe("Zyoris Backend — My Tasks, Permissions, Assignment Events & Audit", () => {
  const orgA = "org-a";
  const orgB = "org-b";

  const adminUser = { userId: "user-admin-1", email: "admin@zyoris.com", role: "ADMIN", organizationId: orgA };
  const managerUser = { userId: "user-manager-1", email: "manager@zyoris.com", role: "MANAGER", organizationId: orgA };
  const memberUser = { userId: "user-member-1", email: "member@zyoris.com", role: "MEMBER", organizationId: orgA };
  const viewerUser = { userId: "user-viewer-1", email: "viewer@zyoris.com", role: "VIEWER", organizationId: orgA };
  const otherOrgUser = { userId: "user-other-org", email: "other@other.com", role: "ADMIN", organizationId: orgB };

  let tokenAdmin: string;
  let tokenManager: string;
  let tokenMember: string;
  let tokenViewer: string;
  let tokenOtherOrg: string;

  beforeAll(() => {
    tokenAdmin = signAccessToken(adminUser);
    tokenManager = signAccessToken(managerUser);
    tokenMember = signAccessToken(memberUser);
    tokenViewer = signAccessToken(viewerUser);
    tokenOtherOrg = signAccessToken(otherOrgUser);
  });

  beforeEach(() => {
    jest.clearAllMocks();

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.id === adminUser.userId) return { id: adminUser.userId, isActive: true, isSuspended: false, organizationId: orgA, role: adminUser.role };
      if (where.id === managerUser.userId) return { id: managerUser.userId, isActive: true, isSuspended: false, organizationId: orgA, role: managerUser.role };
      if (where.id === memberUser.userId) return { id: memberUser.userId, isActive: true, isSuspended: false, organizationId: orgA, role: memberUser.role };
      if (where.id === viewerUser.userId) return { id: viewerUser.userId, isActive: true, isSuspended: false, organizationId: orgA, role: viewerUser.role };
      if (where.id === otherOrgUser.userId) return { id: otherOrgUser.userId, isActive: true, isSuspended: false, organizationId: orgB, role: otherOrgUser.role };
      return null;
    });
  });

  // ==========================================================================
  // 1. My Tasks API Tests
  // ==========================================================================
  describe("1. My Tasks API (GET /workspace/my-tasks & GET /tasks/my-tasks)", () => {
    it("should reject unauthenticated requests with 401", async () => {
      const res = await request(app).get("/workspace/my-tasks");
      expect(res.status).toBe(401);
    });

    it("should strictly bind identity to authenticated user and ignore client assignedToId", async () => {
      mockPrisma.projectMember.findMany.mockResolvedValue([{ projectId: "proj-1" }]);
      mockPrisma.task.count.mockResolvedValue(1);
      mockPrisma.task.findMany.mockResolvedValue([
        {
          id: "task-1",
          title: "My assigned task",
          assignedToId: memberUser.userId,
          organizationId: orgA,
          status: TaskStatus.TODO,
          priority: TaskPriority.HIGH,
          projectId: "proj-1",
          assignedTo: { id: memberUser.userId, name: "Member User", email: memberUser.email },
        },
      ]);

      const res = await request(app)
        .get(`/workspace/my-tasks?assignedToId=hacker-target-id`)
        .set("Authorization", `Bearer ${tokenMember}`);

      expect(res.status).toBe(200);
      expect(res.body.tasks).toHaveLength(1);
      expect(res.body.pagination.total).toBe(1);

      // Verify Prisma query strictly used authenticated memberUser.userId
      const callArgs = mockPrisma.task.findMany.mock.calls[0][0];
      expect(callArgs.where.assignedToId).toBe(memberUser.userId);
      expect(callArgs.where.organizationId).toBe(orgA);
    });

    it("should filter by accessible projects for non-admin user", async () => {
      // Member is only in proj-1, not in proj-secret
      mockPrisma.projectMember.findMany.mockResolvedValue([{ projectId: "proj-1" }]);
      mockPrisma.task.count.mockResolvedValue(1);
      mockPrisma.task.findMany.mockResolvedValue([
        {
          id: "task-1",
          title: "Project 1 Task",
          assignedToId: memberUser.userId,
          organizationId: orgA,
          projectId: "proj-1",
        },
      ]);

      const res = await request(app)
        .get("/workspace/my-tasks")
        .set("Authorization", `Bearer ${tokenMember}`);

      expect(res.status).toBe(200);
      const callArgs = mockPrisma.task.findMany.mock.calls[0][0];
      // Must contain OR clause allowing projectId: null OR in permitted projectIds
      expect(callArgs.where.AND).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            OR: [{ projectId: null }, { projectId: { in: ["proj-1"] } }],
          }),
        ])
      );
    });

    it("should return empty results if non-admin queries a project they are NOT a member of", async () => {
      mockPrisma.projectMember.findUnique.mockResolvedValue(null); // not a member

      const res = await request(app)
        .get("/workspace/my-tasks?projectId=proj-forbidden")
        .set("Authorization", `Bearer ${tokenMember}`);

      expect(res.status).toBe(200);
      expect(res.body.tasks).toEqual([]);
      expect(res.body.pagination.total).toBe(0);
      expect(mockPrisma.task.findMany).not.toHaveBeenCalled();
    });

    it("should allow Admin to see tasks across all projects without explicit membership check", async () => {
      mockPrisma.task.count.mockResolvedValue(2);
      mockPrisma.task.findMany.mockResolvedValue([
        { id: "task-1", title: "Task 1", assignedToId: adminUser.userId, organizationId: orgA, projectId: "proj-any" },
        { id: "task-2", title: "Task 2", assignedToId: adminUser.userId, organizationId: orgA, projectId: null },
      ]);

      const res = await request(app)
        .get("/workspace/my-tasks")
        .set("Authorization", `Bearer ${tokenAdmin}`);

      expect(res.status).toBe(200);
      expect(res.body.tasks).toHaveLength(2);
      // Admin query does not need project membership filter
      expect(mockPrisma.projectMember.findMany).not.toHaveBeenCalled();
    });

    it("should support route alias /tasks/my-tasks", async () => {
      mockPrisma.projectMember.findMany.mockResolvedValue([]);
      mockPrisma.task.count.mockResolvedValue(0);
      mockPrisma.task.findMany.mockResolvedValue([]);

      const res = await request(app)
        .get("/tasks/my-tasks")
        .set("Authorization", `Bearer ${tokenMember}`);

      expect(res.status).toBe(200);
      expect(res.body.tasks).toBeDefined();
      expect(res.body.pagination).toBeDefined();
    });

    it("should hide raw source-page markdown, workspace page URLs/IDs, and assignment scope from customer-facing my-tasks response", async () => {
      mockPrisma.projectMember.findMany.mockResolvedValue([]);
      mockPrisma.task.count.mockResolvedValue(2);
      mockPrisma.task.findMany.mockResolvedValue([
        {
          id: "task-legacy-1",
          title: "Architecture Review",
          description:
            "Review customer authentication flows\n\n---\n\n**Source Page**: [Auth Design](/workspace/pages/clxpage123456789)\n\n**Assignment Scope**: Direct Employee Assignment",
          organizationId: "org-a",
          assignedToId: "user-member-1",
          assignedTo: { id: "user-member-1", name: "Member One", email: "member@zyoris.com" },
        },
        {
          id: "task-legacy-2",
          title: "Database Sync",
          description:
            "---\n\n**Source Page**: [DB Specs](/workspace/pages/clxpage987654321)\n\n**Assignment Scope**: Department: Engineering (Team Queue)",
          organizationId: "org-a",
          assignedToId: "user-member-1",
          assignedTo: { id: "user-member-1", name: "Member One", email: "member@zyoris.com" },
        },
      ]);

      const res = await request(app)
        .get("/workspace/my-tasks")
        .set("Authorization", `Bearer ${tokenMember}`);

      expect(res.status).toBe(200);
      expect(res.body.tasks).toHaveLength(2);

      // Task 1 should only have the customer description
      expect(res.body.tasks[0].description).toBe("Review customer authentication flows");
      expect(res.body.tasks[0].description).not.toContain("**Source Page**");
      expect(res.body.tasks[0].description).not.toContain("/workspace/pages/");
      expect(res.body.tasks[0].description).not.toContain("**Assignment Scope**");
      expect(res.body.tasks[0].description).not.toContain("Direct Employee Assignment");

      // Task 2 had only technical metadata, so sanitized description becomes null
      expect(res.body.tasks[1].description).toBeNull();
    });
  });

  // ==========================================================================
  // 2. Assignment-Change Events & Real-time Delivery
  // ==========================================================================
  describe("2. Assignment-Change Events & Socket/Polling", () => {
    it("should publish TASK_ASSIGNED on task creation with assignee", async () => {
      const createdTask = {
        id: "task-new-1",
        title: "Brand new task",
        assignedToId: memberUser.userId,
        organizationId: orgA,
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        projectId: null,
      };

      mockPrisma.user.findFirst.mockResolvedValue({ id: memberUser.userId, organizationId: orgA });
      mockPrisma.task.create.mockResolvedValue(createdTask);

      const res = await request(app)
        .post("/tasks")
        .set("Authorization", `Bearer ${tokenAdmin}`)
        .send({
          title: "Brand new task",
          assignedToId: memberUser.userId,
        });

      expect(res.status).toBe(201);
      // Verify socket broadcast to org and assignee
      expect(toMock).toHaveBeenCalledWith(`org:${orgA}`);
      expect(toMock).toHaveBeenCalledWith(`user:${memberUser.userId}`);
      expect(emitMock).toHaveBeenCalledWith(
        "task.assignment_changed",
        expect.objectContaining({
          eventType: "TASK_ASSIGNED",
          taskId: "task-new-1",
          newAssigneeId: memberUser.userId,
        })
      );
    });

    it("should publish TASK_REASSIGNED on task update when assignee changes", async () => {
      const existingTask = {
        id: "task-existing-1",
        title: "Existing task",
        assignedToId: memberUser.userId,
        organizationId: orgA,
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        projectId: null,
      };

      mockPrisma.task.findFirst.mockResolvedValue(existingTask);
      mockPrisma.user.findFirst.mockResolvedValue({ id: managerUser.userId, organizationId: orgA });
      mockPrisma.task.update.mockResolvedValue({
        ...existingTask,
        assignedToId: managerUser.userId,
      });

      const res = await request(app)
        .patch(`/tasks/${existingTask.id}`)
        .set("Authorization", `Bearer ${tokenAdmin}`)
        .send({
          assignedToId: managerUser.userId,
        });

      expect(res.status).toBe(200);
      expect(emitMock).toHaveBeenCalledWith(
        "task.assignment_changed",
        expect.objectContaining({
          eventType: "TASK_REASSIGNED",
          taskId: existingTask.id,
          previousAssigneeId: memberUser.userId,
          newAssigneeId: managerUser.userId,
        })
      );
    });

    it("should publish TASK_UNASSIGNED when task assignee is removed", async () => {
      const existingTask = {
        id: "task-existing-2",
        title: "Task to unassign",
        assignedToId: memberUser.userId,
        organizationId: orgA,
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        projectId: null,
      };

      mockPrisma.task.findFirst.mockResolvedValue(existingTask);
      mockPrisma.task.update.mockResolvedValue({
        ...existingTask,
        assignedToId: null,
      });

      const res = await request(app)
        .patch(`/tasks/${existingTask.id}`)
        .set("Authorization", `Bearer ${tokenAdmin}`)
        .send({
          assignedToId: null,
        });

      expect(res.status).toBe(200);
      expect(emitMock).toHaveBeenCalledWith(
        "task.assignment_changed",
        expect.objectContaining({
          eventType: "TASK_UNASSIGNED",
          taskId: existingTask.id,
          previousAssigneeId: memberUser.userId,
          newAssigneeId: null,
        })
      );
    });

    it("should support short polling endpoint GET /workspace/tasks/assignment-events", async () => {
      const mockActivities = [
        {
          id: "act-1",
          taskId: "task-1",
          type: "TASK_ASSIGNED",
          actorId: adminUser.userId,
          oldValue: null,
          newValue: memberUser.userId,
          createdAt: new Date(),
          task: { id: "task-1", title: "Task 1", status: "TODO", priority: "HIGH", projectId: null },
          actor: { id: adminUser.userId, name: "Admin", email: adminUser.email },
        },
      ];

      mockPrisma.taskActivity.findMany.mockResolvedValue(mockActivities);

      const res = await request(app)
        .get("/workspace/tasks/assignment-events?limit=10")
        .set("Authorization", `Bearer ${tokenMember}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.events).toHaveLength(1);
      expect(res.body.events[0].eventType).toBe("TASK_ASSIGNED");
      expect(res.body.events[0].newAssigneeId).toBe(memberUser.userId);
    });
  });

  // ==========================================================================
  // 3. Action-Level RBAC Tests (Admin / Manager / Member / Viewer)
  // ==========================================================================
  describe("3. Role-Based Permissions & Centralized Checks", () => {
    it("should forbid VIEWER from creating tasks (403)", async () => {
      const res = await request(app)
        .post("/tasks")
        .set("Authorization", `Bearer ${tokenViewer}`)
        .send({ title: "Viewer attempting creation" });

      expect(res.status).toBe(403);
      expect(mockPrisma.task.create).not.toHaveBeenCalled();
    });

    it("should forbid VIEWER from updating tasks (403)", async () => {
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-view-1",
        title: "Task",
        organizationId: orgA,
        status: TaskStatus.TODO,
        assignedToId: viewerUser.userId,
      });

      const res = await request(app)
        .patch("/tasks/task-view-1")
        .set("Authorization", `Bearer ${tokenViewer}`)
        .send({ status: TaskStatus.IN_PROGRESS });

      expect(res.status).toBe(403);
      expect(mockPrisma.task.update).not.toHaveBeenCalled();
    });

    it("should forbid VIEWER from deleting tasks (403)", async () => {
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-view-2",
        title: "Task to delete",
        organizationId: orgA,
        projectId: null,
      });

      const res = await request(app)
        .delete("/tasks/task-view-2")
        .set("Authorization", `Bearer ${tokenViewer}`);

      expect(res.status).toBe(403);
      expect(mockPrisma.task.delete).not.toHaveBeenCalled();
    });

    it("should forbid regular MEMBER from deleting tasks without Manager/Admin role (403)", async () => {
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-mem-del",
        title: "Task to delete",
        organizationId: orgA,
        projectId: null,
      });

      const res = await request(app)
        .delete("/tasks/task-mem-del")
        .set("Authorization", `Bearer ${tokenMember}`);

      expect(res.status).toBe(403);
      expect(mockPrisma.task.delete).not.toHaveBeenCalled();
    });

    it("should allow MANAGER and ADMIN to delete tasks", async () => {
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-mgr-del",
        title: "Task to delete",
        organizationId: orgA,
        projectId: null,
      });
      mockPrisma.task.delete.mockResolvedValue({ id: "task-mgr-del" });

      const res = await request(app)
        .delete("/tasks/task-mgr-del")
        .set("Authorization", `Bearer ${tokenManager}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it("should forbid non-managers/non-admins from bulk assigning (403)", async () => {
      const res = await request(app)
        .post("/workspace/tasks/bulk-update")
        .set("Authorization", `Bearer ${tokenMember}`)
        .send({
          taskIds: ["task-1", "task-2"],
          assignedToId: memberUser.userId,
        });

      expect(res.status).toBe(403);
    });

    it("should allow ADMIN to bulk assign up to 20 tasks and reject >20 tasks", async () => {
      mockPrisma.task.findMany.mockResolvedValue([
        { id: "task-1", title: "Task 1", assignedToId: null },
        { id: "task-2", title: "Task 2", assignedToId: null },
      ]);
      mockPrisma.task.updateMany.mockResolvedValue({ count: 2 });

      // Valid batch of 2
      const res = await request(app)
        .post("/workspace/tasks/bulk-update")
        .set("Authorization", `Bearer ${tokenAdmin}`)
        .send({
          taskIds: ["task-1", "task-2"],
          assignedToId: memberUser.userId,
        });

      expect(res.status).toBe(200);
      expect(res.body.totalUpdated).toBe(2);

      // Over 20 limit
      const tooManyIds = Array.from({ length: 21 }, (_, i) => `task-${i + 1}`);
      const resOverLimit = await request(app)
        .post("/workspace/tasks/bulk-update")
        .set("Authorization", `Bearer ${tokenAdmin}`)
        .send({
          taskIds: tooManyIds,
          assignedToId: memberUser.userId,
        });

      expect(resOverLimit.status).toBe(400);
    });

    it("should forbid VIEWER from committing database imports (403)", async () => {
      const res = await request(app)
        .post("/workspace/databases/db-1/import/commit")
        .set("Authorization", `Bearer ${tokenViewer}`)
        .send({
          schema: { Name: "TEXT" },
          rows: [{ Name: "Sample" }],
        });

      expect(res.status).toBe(403);
    });
  });

  // ==========================================================================
  // 4. Audit Event Service & Secret Scrubbing
  // ==========================================================================
  describe("4. Centralized Audit Service & Secret Scrubbing", () => {
    it("should scrub sensitive keys recursively from metadata", () => {
      const rawMetadata = {
        action: "TEST_METADATA",
        normalKey: "regular value",
        nested: {
          password: "mySecretPassword123!",
          accessToken: "eyJhbGciOiJIUzI1NiIsInR5cCI...",
          apiKey: "sk-live-abcdef123456",
          authorization: "Bearer secret-token",
          signedUrl: "https://bucket.s3.amazonaws.com/file?X-Amz-Signature=secret",
          safeNumber: 42,
        },
        nestedArray: ["harmless", { client_secret: "superSecret" }],
        standaloneToken: "my-token-123",
      };

      const scrubbed = scrubAuditMetadata(rawMetadata);

      expect(scrubbed.normalKey).toBe("regular value");
      expect(scrubbed.nested.password).toBe("[REDACTED]");
      expect(scrubbed.nested.accessToken).toBe("[REDACTED]");
      expect(scrubbed.nested.apiKey).toBe("[REDACTED]");
      expect(scrubbed.nested.authorization).toBe("[REDACTED]");
      expect(scrubbed.nested.signedUrl).toBe("[REDACTED]");
      expect(scrubbed.nested.safeNumber).toBe(42);
      expect(scrubbed.nestedArray[1].client_secret).toBe("[REDACTED]");
      expect(scrubbed.standaloneToken).toBe("[REDACTED]");
    });

    it("should record audit log on sensitive task deletion", async () => {
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-audit-del",
        title: "Task to delete and audit",
        organizationId: orgA,
        projectId: null,
      });
      mockPrisma.task.delete.mockResolvedValue({ id: "task-audit-del" });

      await request(app)
        .delete("/tasks/task-audit-del")
        .set("Authorization", `Bearer ${tokenAdmin}`);

      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          organizationId: orgA,
          userId: adminUser.userId,
          action: "TASK_DELETED",
          metadata: expect.objectContaining({
            entityType: "TASK",
            entityId: "task-audit-del",
          }),
        }),
      });
    });

    it("should record audit log on bulk task assignment", async () => {
      mockPrisma.task.findMany.mockResolvedValue([
        { id: "task-b1", title: "Task B1", assignedToId: null },
      ]);
      mockPrisma.task.updateMany.mockResolvedValue({ count: 1 });

      await request(app)
        .post("/workspace/tasks/bulk-update")
        .set("Authorization", `Bearer ${tokenAdmin}`)
        .send({
          taskIds: ["task-b1"],
          assignedToId: memberUser.userId,
        });

      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          organizationId: orgA,
          userId: adminUser.userId,
          action: "TASK_BULK_ASSIGNED",
          metadata: expect.objectContaining({
            entityType: "Task",
            taskIds: ["task-b1"],
            count: 1,
            assignedToId: memberUser.userId,
          }),
        }),
      });
    });
  });

  // ==========================================================================
  // 5. Cross-Organization Scoping
  // ==========================================================================
  describe("5. Cross-Organization Isolation", () => {
    it("should reject accessing tasks from a different organization", async () => {
      mockPrisma.task.findFirst.mockResolvedValue(null); // Not found in Org B

      const res = await request(app)
        .get("/tasks/task-org-a-1")
        .set("Authorization", `Bearer ${tokenOtherOrg}`);

      expect(res.status).toBe(404);
      expect(mockPrisma.task.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: "task-org-a-1",
            organizationId: orgB,
          }),
        })
      );
    });
  });

  // ==========================================================================
  // 6. Swagger / OpenAPI Documentation Verification
  // ==========================================================================
  describe("6. Swagger / OpenAPI Documentation Verification", () => {
    it("should document /workspace/my-tasks and /workspace/tasks/assignment-events in openApiSpec", () => {
      const spec = openApiSpec as any;
      const paths = Object.keys(spec.paths || {});
      expect(paths).toContain("/workspace/my-tasks");
      expect(paths).toContain("/workspace/tasks/assignment-events");
      expect(paths).toContain("/tasks/my-tasks");
      expect(paths).toContain("/tasks/assignment-events");
    });

    it("should have correct tags, security, and response definitions for my-tasks", () => {
      const spec = openApiSpec as any;
      const myTasks = spec.paths["/workspace/my-tasks"]?.get;
      expect(myTasks).toBeDefined();
      expect(myTasks.security).toBeDefined();
      expect(myTasks.responses["200"]).toBeDefined();
      expect(myTasks.responses["401"]).toBeDefined();
    });
  });
});


