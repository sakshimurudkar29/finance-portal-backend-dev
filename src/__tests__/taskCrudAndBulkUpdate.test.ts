import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";

jest.mock("../lib/prisma", () => ({
  prisma: {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
    task: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    taskReminder: {
      create: jest.fn(),
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    taskDependency: {
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    taskActivity: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    taskComment: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    lead: {
      findFirst: jest.fn(),
    },
    deal: {
      findFirst: jest.fn(),
    },
    project: {
      findFirst: jest.fn(),
    },
    organization: {
      findFirst: jest.fn(),
    },
  },
}));

// Mock automation and notifications to avoid unhandled async dependencies
jest.mock("../services/automation.service", () => ({
  runAutomation: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../services/notificationEvent.service", () => ({
  notifyTaskAssigned: jest.fn().mockResolvedValue(undefined),
}));

const mockPrisma = prisma as any;

describe("Task CRUD & Workspace Bulk Update Test Suite", () => {
  const orgA = "org_task_alpha_111";
  const orgB = "org_task_beta_222";
  const userA = "usr_task_alpha_user";
  const userB = "usr_task_beta_user";

  let tokenOrgA: string;
  let tokenOrgB: string;

  let storedTasks: any[] = [];
  let storedReminders: any[] = [];
  let storedDependencies: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    storedTasks = [];
    storedReminders = [];
    storedDependencies = [];

    tokenOrgA = signAccessToken({
      userId: userA,
      role: "ADMIN",
      organizationId: orgA,
    });

    tokenOrgB = signAccessToken({
      userId: userB,
      role: "ADMIN",
      organizationId: orgB,
    });

    mockPrisma.$transaction.mockImplementation(async (callback: any) => {
      return callback(mockPrisma);
    });

    // Mock Users
    mockPrisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === userA) {
        return { id: userA, isActive: true, isSuspended: false, organizationId: orgA };
      }
      if (where.id === userB) {
        return { id: userB, isActive: true, isSuspended: false, organizationId: orgB };
      }
      return null;
    });

    mockPrisma.user.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === userA && (!where.organizationId || where.organizationId === orgA)) {
        return { id: userA, name: "User A", email: "userA@orgA.com", organizationId: orgA };
      }
      if (where.id === userB && (!where.organizationId || where.organizationId === orgB)) {
        return { id: userB, name: "User B", email: "userB@orgB.com", organizationId: orgB };
      }
      return null;
    });

    // Mock Relations (lead, deal, project)
    mockPrisma.lead.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === "lead_org_a" && where.organizationId === orgA) return { id: "lead_org_a" };
      return null;
    });

    mockPrisma.deal.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === "deal_org_a" && where.organizationId === orgA) return { id: "deal_org_a" };
      return null;
    });

    mockPrisma.project.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === "proj_org_a" && where.organizationId === orgA) return { id: "proj_org_a" };
      return null;
    });

    // Task Prisma Mocks
    mockPrisma.task.create.mockImplementation(async ({ data }: any) => {
      const newTask = {
        id: `task_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        title: data.title,
        description: data.description ?? null,
        assignedToId: data.assignedToId ?? null,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        priority: data.priority ?? "MEDIUM",
        status: data.status ?? "TODO",
        leadId: data.leadId ?? null,
        dealId: data.dealId ?? null,
        projectId: data.projectId ?? null,
        organizationId: data.organizationId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      storedTasks.push(newTask);
      return newTask;
    });

    mockPrisma.task.findFirst.mockImplementation(async ({ where }: any) => {
      const found = storedTasks.find((t) => {
        if (where.id && t.id !== where.id) return false;
        if (where.organizationId && t.organizationId !== where.organizationId) return false;
        return true;
      });
      if (!found) return null;
      return {
        ...found,
        assignedTo: found.assignedToId ? { id: found.assignedToId, name: "User", email: "user@test.com" } : null,
        reminders: storedReminders.filter((r) => r.taskId === found.id),
        dependsOn: storedDependencies.filter((d) => d.dependentId === found.id),
      };
    });

    mockPrisma.task.findMany.mockImplementation(async ({ where }: any) => {
      return storedTasks.filter((t) => {
        if (where.organizationId && t.organizationId !== where.organizationId) return false;
        if (where.id?.in && !where.id.in.includes(t.id)) return false;
        if (where.status && t.status !== where.status) return false;
        if (where.priority && t.priority !== where.priority) return false;
        if (where.assignedToId && t.assignedToId !== where.assignedToId) return false;
        return true;
      }).map((t) => ({
        ...t,
        assignedTo: t.assignedToId ? { id: t.assignedToId, name: "User", email: "user@test.com" } : null,
        reminders: storedReminders.filter((r) => r.taskId === t.id),
        dependsOn: storedDependencies.filter((d) => d.dependentId === t.id),
      }));
    });

    mockPrisma.task.update.mockImplementation(async ({ where, data }: any) => {
      const idx = storedTasks.findIndex((t) => t.id === where.id);
      if (idx >= 0) {
        storedTasks[idx] = { ...storedTasks[idx], ...data, updatedAt: new Date() };
        return {
          ...storedTasks[idx],
          assignedTo: storedTasks[idx].assignedToId ? { id: storedTasks[idx].assignedToId, name: "User", email: "user@test.com" } : null,
          reminders: [],
          dependsOn: [],
        };
      }
      return null;
    });

    mockPrisma.task.updateMany.mockImplementation(async ({ where, data }: any) => {
      let count = 0;
      for (let i = 0; i < storedTasks.length; i++) {
        const t = storedTasks[i];
        const matchOrg = !where.organizationId || t.organizationId === where.organizationId;
        const matchId = !where.id?.in || where.id.in.includes(t.id);
        if (matchOrg && matchId) {
          storedTasks[i] = { ...storedTasks[i], ...data, updatedAt: new Date() };
          count++;
        }
      }
      return { count };
    });

    mockPrisma.task.delete.mockImplementation(async ({ where }: any) => {
      const idx = storedTasks.findIndex((t) => t.id === where.id);
      if (idx >= 0) {
        const deleted = storedTasks.splice(idx, 1)[0];
        return deleted;
      }
      return null;
    });

    // Reminders and dependencies mocks
    mockPrisma.taskReminder.create.mockImplementation(async ({ data }: any) => {
      const newR = { id: `rem_${Date.now()}`, ...data };
      storedReminders.push(newR);
      return newR;
    });
    mockPrisma.taskReminder.createMany.mockImplementation(async ({ data }: any) => {
      for (const item of data) {
        storedReminders.push({ id: `rem_${Date.now()}_${Math.random()}`, ...item });
      }
      return { count: data.length };
    });
    mockPrisma.taskReminder.deleteMany.mockResolvedValue({ count: 1 });

    mockPrisma.taskDependency.createMany.mockImplementation(async ({ data }: any) => {
      for (const item of data) {
        storedDependencies.push({ id: `dep_${Date.now()}_${Math.random()}`, ...item });
      }
      return { count: data.length };
    });
    mockPrisma.taskDependency.deleteMany.mockResolvedValue({ count: 1 });
  });

  describe("1. Single Task CRUD Operations (POST /tasks, GET /tasks, PATCH /tasks/:id)", () => {
    it("should create a task successfully with valid input (POST /tasks)", async () => {
      const res = await request(app)
        .post("/tasks")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          title: "Initial Client Meeting",
          description: "Discuss project scope and deliverables",
          priority: "HIGH",
          status: "TODO",
          assignedToId: userA,
          leadId: "lead_org_a",
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.title).toBe("Initial Client Meeting");
      expect(res.body.priority).toBe("HIGH");
      expect(res.body.status).toBe("TODO");
      expect(res.body.assignedTo).toBeDefined();
    });

    it("should support legacy route alias (POST /tasks/create)", async () => {
      const res = await request(app)
        .post("/tasks/create")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          title: "Legacy Create Task Test",
          priority: "MEDIUM",
        });

      expect(res.status).toBe(201);
      expect(res.body.title).toBe("Legacy Create Task Test");
    });

    it("should reject task creation with missing title (400 Bad Request)", async () => {
      const res = await request(app)
        .post("/tasks")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          description: "Missing title",
        });

      expect(res.status).toBe(400);
    });

    it("should reject task creation when assignee belongs to another organization (400 Bad Request)", async () => {
      const res = await request(app)
        .post("/tasks")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          title: "Cross Org Assignee Task",
          assignedToId: userB, // userB belongs to orgB
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("Invalid assignee");
    });

    it("should list tasks for the authenticated organization (GET /tasks)", async () => {
      // Seed 2 tasks for Org A
      storedTasks.push({
        id: "task_a1",
        organizationId: orgA,
        title: "Org A Task 1",
        status: "TODO",
        priority: "HIGH",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      storedTasks.push({
        id: "task_a2",
        organizationId: orgA,
        title: "Org A Task 2",
        status: "DONE",
        priority: "LOW",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .get("/tasks")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBe(2);
    });

    it("should update a single task (PATCH /tasks/:id)", async () => {
      storedTasks.push({
        id: "task_to_update",
        organizationId: orgA,
        title: "Old Title",
        status: "TODO",
        priority: "LOW",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .patch("/tasks/task_to_update")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          title: "New Title",
          status: "IN_PROGRESS",
          priority: "HIGH",
        });

      expect(res.status).toBe(200);
      expect(res.body.title).toBe("New Title");
      expect(res.body.status).toBe("IN_PROGRESS");
      expect(res.body.priority).toBe("HIGH");
    });

    it("should get a single task by ID (GET /tasks/:id)", async () => {
      storedTasks.push({
        id: "task_get_by_id_1",
        organizationId: orgA,
        title: "Specific Task Details",
        status: "IN_PROGRESS",
        priority: "HIGH",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .get("/tasks/task_get_by_id_1")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe("task_get_by_id_1");
      expect(res.body.title).toBe("Specific Task Details");
      expect(res.body.status).toBe("IN_PROGRESS");
    });

    it("should return 404 when getting non-existent task by ID (GET /tasks/:id)", async () => {
      const res = await request(app)
        .get("/tasks/non_existent_id_999")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(404);
      expect(res.body.message).toContain("Task not found");
    });

    it("should delete a single task (DELETE /tasks/:id)", async () => {
      storedTasks.push({
        id: "task_to_delete",
        organizationId: orgA,
        title: "Task To Delete",
        status: "TODO",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .delete("/tasks/task_to_delete")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toContain("deleted");

      // Verify task was removed
      const taskInDb = storedTasks.find((t) => t.id === "task_to_delete");
      expect(taskInDb).toBeUndefined();
    });

    it("should return 404 when deleting non-existent task (DELETE /tasks/:id)", async () => {
      const res = await request(app)
        .delete("/tasks/non_existent_id_999")
        .set("Authorization", `Bearer ${tokenOrgA}`);

      expect(res.status).toBe(404);
      expect(res.body.message).toContain("Task not found");
    });
  });

  describe("2. Security & Multi-Tenant Isolation", () => {
    beforeEach(() => {
      storedTasks.push({
        id: "task_org_a_secret",
        organizationId: orgA,
        title: "Org A Secret Task",
        status: "TODO",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });

    it("should reject unauthenticated requests without token (401 Unauthorized)", async () => {
      const res = await request(app).get("/tasks");
      expect(res.status).toBe(401);
    });

    it("should prevent Org B from reading Org A's tasks (Tenant Isolation)", async () => {
      const res = await request(app)
        .get("/tasks")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(200);
      expect(res.body.length).toBe(0); // Org B cannot see Org A's tasks
    });

    it("should prevent Org B from updating Org A's task (404 NOT_FOUND)", async () => {
      const res = await request(app)
        .patch("/tasks/task_org_a_secret")
        .set("Authorization", `Bearer ${tokenOrgB}`)
        .send({
          title: "Compromised Title",
        });

      expect(res.status).toBe(404);
    });

    it("should prevent Org B from reading Org A's specific task by ID (404 NOT_FOUND)", async () => {
      const res = await request(app)
        .get("/tasks/task_org_a_secret")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
      expect(res.body.message).toContain("Task not found");
    });

    it("should prevent Org B from deleting Org A's task (404 NOT_FOUND)", async () => {
      const res = await request(app)
        .delete("/tasks/task_org_a_secret")
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
      expect(res.body.message).toContain("Task not found");

      // Verify task still exists in Org A
      const taskInDb = storedTasks.find((t) => t.id === "task_org_a_secret");
      expect(taskInDb).toBeDefined();
    });

    it("should reject request when workspaceId does not match organization context (403 Forbidden)", async () => {
      const res = await request(app)
        .post("/tasks")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          title: "Task with mismatched workspace",
          workspaceId: "wrong_workspace_id_999",
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain("Workspace context");
    });
  });

  describe("3. Workspace Bulk Task Updates (POST /workspace/tasks/bulk-update)", () => {
    it("should bulk update 1 task successfully in ONE request", async () => {
      storedTasks.push({
        id: "task_single_bulk",
        organizationId: orgA,
        title: "Single Bulk Task",
        status: "TODO",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .post("/workspace/tasks/bulk-update")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          taskIds: ["task_single_bulk"],
          update: {
            status: "DONE",
            priority: "HIGH",
          },
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.totalRequested).toBe(1);
      expect(res.body.totalUpdated).toBe(1);
      expect(res.body.totalFailed).toBe(0);
      expect(res.body.results).toEqual([
        { taskId: "task_single_bulk", success: true },
      ]);
    });

    it("should bulk update 10 tasks successfully in ONE request", async () => {
      const tenTaskIds: string[] = [];
      for (let i = 1; i <= 10; i++) {
        const id = `task_batch_10_${i}`;
        tenTaskIds.push(id);
        storedTasks.push({
          id,
          organizationId: orgA,
          title: `Batch 10 Task ${i}`,
          status: "TODO",
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }

      const res = await request(app)
        .post("/workspace/tasks/bulk-update")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          taskIds: tenTaskIds,
          update: {
            status: "IN_PROGRESS",
          },
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.totalRequested).toBe(10);
      expect(res.body.totalUpdated).toBe(10);
      expect(res.body.totalFailed).toBe(0);
      expect(res.body.results.length).toBe(10);
      expect(res.body.results.every((r: any) => r.success === true)).toBe(true);
    });

    it("should bulk update 20 tasks successfully in ONE request", async () => {
      const twentyTaskIds: string[] = [];
      for (let i = 1; i <= 20; i++) {
        const id = `task_batch_20_${i}`;
        twentyTaskIds.push(id);
        storedTasks.push({
          id,
          organizationId: orgA,
          title: `Batch 20 Task ${i}`,
          status: "TODO",
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }

      const res = await request(app)
        .post("/workspace/tasks/bulk-update")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          taskIds: twentyTaskIds,
          update: {
            status: "DONE",
          },
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.totalRequested).toBe(20);
      expect(res.body.totalUpdated).toBe(20);
      expect(res.body.totalFailed).toBe(0);
      expect(res.body.results.length).toBe(20);
    });

    it("should reject bulk update exceeding 20 tasks limit with 21 tasks (400 Bad Request)", async () => {
      const overLimitIds: string[] = [];
      for (let i = 1; i <= 21; i++) {
        overLimitIds.push(`task_overlimit_${i}`);
      }

      const res = await request(app)
        .post("/workspace/tasks/bulk-update")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          taskIds: overLimitIds,
          update: { status: "DONE" },
        });

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain("Maximum 20 tasks can be updated at once");
    });

    it("should report per-task success/failure on mixed valid, non-existent, and cross-organization tasks", async () => {
      // 2 valid tasks for Org A
      storedTasks.push({
        id: "task_valid_a1",
        organizationId: orgA,
        title: "Valid A1",
        status: "TODO",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      storedTasks.push({
        id: "task_valid_a2",
        organizationId: orgA,
        title: "Valid A2",
        status: "TODO",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      // 1 task belonging to Org B
      storedTasks.push({
        id: "task_belonging_to_org_b",
        organizationId: orgB,
        title: "Org B Task",
        status: "TODO",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const requestedIds = [
        "task_valid_a1",
        "task_missing_999", // Non-existent
        "task_belonging_to_org_b", // Cross-organization
        "task_valid_a2",
      ];

      const res = await request(app)
        .post("/workspace/tasks/bulk-update")
        .set("Authorization", `Bearer ${tokenOrgA}`)
        .send({
          taskIds: requestedIds,
          update: {
            status: "DONE",
          },
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.totalRequested).toBe(4);
      expect(res.body.totalUpdated).toBe(2);
      expect(res.body.totalFailed).toBe(2);

      // Verify per-task results
      expect(res.body.results).toEqual([
        { taskId: "task_valid_a1", success: true },
        {
          taskId: "task_missing_999",
          success: false,
          error: "Task does not belong to this organization or does not exist",
        },
        {
          taskId: "task_belonging_to_org_b",
          success: false,
          error: "Task does not belong to this organization or does not exist",
        },
        { taskId: "task_valid_a2", success: true },
      ]);

      // Confirm Org B task was NOT mutated
      const orgBTask = storedTasks.find((t) => t.id === "task_belonging_to_org_b");
      expect(orgBTask?.status).toBe("TODO");
    });
  });
});

