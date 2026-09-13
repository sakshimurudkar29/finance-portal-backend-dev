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
    taskComment: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    taskDependency: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      createMany: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
    taskActivity: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      count: jest.fn(),
    },
    taskReminder: {
      create: jest.fn(),
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    lead: { findFirst: jest.fn() },
    deal: { findFirst: jest.fn() },
    project: { findFirst: jest.fn() },
    organization: { findFirst: jest.fn() },
  },
}));

jest.mock("../services/automation.service", () => ({
  runAutomation: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../services/notificationEvent.service", () => ({
  notifyTaskAssigned: jest.fn().mockResolvedValue(undefined),
}));

const mockPrisma = prisma as any;

describe("Task Collaboration Test Suite (Comments, Subtasks, Dependencies, Activity Timeline)", () => {
  const orgA = "org_collab_alpha_111";
  const orgB = "org_collab_beta_222";
  const userAdminA = "usr_collab_admin_a";
  const userMemberA = "usr_collab_member_a";
  const userMemberA2 = "usr_collab_member_a2";
  const userAdminB = "usr_collab_admin_b";

  let tokenAdminA: string;
  let tokenMemberA: string;
  let tokenMemberA2: string;
  let tokenAdminB: string;

  let storedTasks: any[] = [];
  let storedComments: any[] = [];
  let storedDependencies: any[] = [];
  let storedActivities: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    storedTasks = [];
    storedComments = [];
    storedDependencies = [];
    storedActivities = [];

    tokenAdminA = signAccessToken({
      userId: userAdminA,
      role: "ADMIN",
      organizationId: orgA,
    });

    tokenMemberA = signAccessToken({
      userId: userMemberA,
      role: "MEMBER",
      organizationId: orgA,
    });

    tokenMemberA2 = signAccessToken({
      userId: userMemberA2,
      role: "MEMBER",
      organizationId: orgA,
    });

    tokenAdminB = signAccessToken({
      userId: userAdminB,
      role: "ADMIN",
      organizationId: orgB,
    });

    mockPrisma.$transaction.mockImplementation(async (callback: any) => {
      return callback(mockPrisma);
    });

    // Mock Users
    mockPrisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === userAdminA) return { id: userAdminA, role: "ADMIN", isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userMemberA) return { id: userMemberA, role: "MEMBER", isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userMemberA2) return { id: userMemberA2, role: "MEMBER", isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userAdminB) return { id: userAdminB, role: "ADMIN", isActive: true, isSuspended: false, organizationId: orgB };
      return null;
    });

    mockPrisma.user.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === userAdminA && (!where.organizationId || where.organizationId === orgA)) {
        return { id: userAdminA, name: "Admin A", email: "adminA@orgA.com", organizationId: orgA };
      }
      if (where.id === userMemberA && (!where.organizationId || where.organizationId === orgA)) {
        return { id: userMemberA, name: "Member A", email: "memberA@orgA.com", organizationId: orgA };
      }
      if (where.id === userMemberA2 && (!where.organizationId || where.organizationId === orgA)) {
        return { id: userMemberA2, name: "Member A2", email: "memberA2@orgA.com", organizationId: orgA };
      }
      if (where.id === userAdminB && (!where.organizationId || where.organizationId === orgB)) {
        return { id: userAdminB, name: "Admin B", email: "adminB@orgB.com", organizationId: orgB };
      }
      return null;
    });

    // Mock Task Database Operations
    mockPrisma.task.create.mockImplementation(async ({ data }: any) => {
      const newTask = {
        id: `task_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        organizationId: data.organizationId,
        title: data.title,
        description: data.description ?? null,
        assignedToId: data.assignedToId ?? null,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        priority: data.priority ?? "MEDIUM",
        status: data.status ?? "TODO",
        leadId: data.leadId ?? null,
        dealId: data.dealId ?? null,
        projectId: data.projectId ?? null,
        parentTaskId: data.parentTaskId ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      storedTasks.push(newTask);
      return {
        ...newTask,
        assignedTo: newTask.assignedToId ? { id: newTask.assignedToId, name: "User", email: "user@test.com" } : null,
      };
    });

    mockPrisma.task.findFirst.mockImplementation(async ({ where }: any) => {
      const found = storedTasks.find((t) => {
        if (where.id && t.id !== where.id) return false;
        if (where.organizationId && t.organizationId !== where.organizationId) return false;
        if (where.parentTaskId && t.parentTaskId !== where.parentTaskId) return false;
        return true;
      });
      if (!found) return null;
      return {
        ...found,
        assignedTo: found.assignedToId ? { id: found.assignedToId, name: "User", email: "user@test.com" } : null,
        parentTask: found.parentTaskId ? storedTasks.find((p) => p.id === found.parentTaskId) : null,
        subtasks: storedTasks.filter((s) => s.parentTaskId === found.id),
        comments: storedComments.filter((c) => c.taskId === found.id),
        reminders: [],
        dependsOn: storedDependencies.filter((d) => d.dependentId === found.id),
      };
    });

    mockPrisma.task.findMany.mockImplementation(async ({ where }: any) => {
      return storedTasks.filter((t) => {
        if (where.organizationId && t.organizationId !== where.organizationId) return false;
        if (where.parentTaskId && t.parentTaskId !== where.parentTaskId) return false;
        if (where.id?.in && !where.id.in.includes(t.id)) return false;
        if (where.status && t.status !== where.status) return false;
        return true;
      }).map((t) => ({
        ...t,
        assignedTo: t.assignedToId ? { id: t.assignedToId, name: "User", email: "user@test.com" } : null,
        parentTask: t.parentTaskId ? storedTasks.find((p) => p.id === t.parentTaskId) : null,
        subtasks: storedTasks.filter((s) => s.parentTaskId === t.id),
        reminders: [],
        dependsOn: [],
      }));
    });

    mockPrisma.task.update.mockImplementation(async ({ where, data }: any) => {
      const idx = storedTasks.findIndex((t) => t.id === where.id);
      if (idx >= 0) {
        storedTasks[idx] = { ...storedTasks[idx], ...data, updatedAt: new Date() };
        return {
          ...storedTasks[idx],
          assignedTo: storedTasks[idx].assignedToId ? { id: storedTasks[idx].assignedToId, name: "User", email: "user@test.com" } : null,
        };
      }
      return null;
    });

    mockPrisma.task.delete.mockImplementation(async ({ where }: any) => {
      const idx = storedTasks.findIndex((t) => t.id === where.id);
      if (idx >= 0) {
        return storedTasks.splice(idx, 1)[0];
      }
      return null;
    });

    // Mock Comments Database Operations
    mockPrisma.taskComment.create.mockImplementation(async ({ data }: any) => {
      const newComment = {
        id: `comment_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        taskId: data.taskId,
        authorId: data.authorId,
        content: data.content,
        createdAt: new Date(),
        updatedAt: new Date(),
        author: { id: data.authorId, name: "Author", email: "author@test.com" },
      };
      storedComments.push(newComment);
      return newComment;
    });

    mockPrisma.taskComment.findFirst.mockImplementation(async ({ where }: any) => {
      const found = storedComments.find((c) => {
        if (where.id && c.id !== where.id) return false;
        if (where.taskId && c.taskId !== where.taskId) return false;
        return true;
      });
      return found || null;
    });

    mockPrisma.taskComment.findMany.mockImplementation(async ({ where }: any) => {
      return storedComments.filter((c) => {
        if (where.taskId && c.taskId !== where.taskId) return false;
        return true;
      });
    });

    mockPrisma.taskComment.count.mockImplementation(async ({ where }: any) => {
      return storedComments.filter((c) => c.taskId === where.taskId).length;
    });

    mockPrisma.taskComment.update.mockImplementation(async ({ where, data }: any) => {
      const idx = storedComments.findIndex((c) => c.id === where.id);
      if (idx >= 0) {
        storedComments[idx] = { ...storedComments[idx], ...data, updatedAt: new Date() };
        return storedComments[idx];
      }
      return null;
    });

    mockPrisma.taskComment.delete.mockImplementation(async ({ where }: any) => {
      const idx = storedComments.findIndex((c) => c.id === where.id);
      if (idx >= 0) {
        return storedComments.splice(idx, 1)[0];
      }
      return null;
    });

    // Mock Dependencies Database Operations
    mockPrisma.taskDependency.create.mockImplementation(async ({ data }: any) => {
      const newDep = {
        id: `dep_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        dependentId: data.dependentId,
        dependencyId: data.dependencyId,
        createdAt: new Date(),
      };
      storedDependencies.push(newDep);
      return {
        ...newDep,
        dependency: storedTasks.find((t) => t.id === data.dependencyId) || { id: data.dependencyId, title: "Target Task" },
        dependent: storedTasks.find((t) => t.id === data.dependentId) || { id: data.dependentId, title: "Source Task" },
      };
    });

    mockPrisma.taskDependency.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.OR) {
        return storedDependencies.find((d) => {
          return where.OR.some((clause: any) => {
            if (clause.id && d.id === clause.id && (!clause.dependentId || d.dependentId === clause.dependentId)) return true;
            if (clause.dependentId && clause.dependencyId && d.dependentId === clause.dependentId && d.dependencyId === clause.dependencyId) return true;
            return false;
          });
        }) || null;
      }
      return storedDependencies.find((d) => {
        if (where.dependentId && d.dependentId !== where.dependentId) return false;
        if (where.dependencyId && d.dependencyId !== where.dependencyId) return false;
        return true;
      }) || null;
    });

    mockPrisma.taskDependency.findMany.mockImplementation(async ({ where }: any) => {
      return storedDependencies.filter((d) => {
        if (where.dependentId && d.dependentId !== where.dependentId) return false;
        if (where.dependencyId && d.dependencyId !== where.dependencyId) return false;
        return true;
      }).map((d) => ({
        ...d,
        dependency: storedTasks.find((t) => t.id === d.dependencyId) || { id: d.dependencyId, title: "Target Task" },
        dependent: storedTasks.find((t) => t.id === d.dependentId) || { id: d.dependentId, title: "Source Task" },
      }));
    });

    mockPrisma.taskDependency.delete.mockImplementation(async ({ where }: any) => {
      const idx = storedDependencies.findIndex((d) => d.id === where.id);
      if (idx >= 0) {
        return storedDependencies.splice(idx, 1)[0];
      }
      return null;
    });

    // Mock Task Activity
    mockPrisma.taskActivity.create.mockImplementation(async ({ data }: any) => {
      const newAct = {
        id: `act_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        taskId: data.taskId,
        actorId: data.actorId ?? null,
        type: data.type,
        oldValue: data.oldValue ?? null,
        newValue: data.newValue ?? null,
        metadata: data.metadata ?? null,
        createdAt: new Date(),
        actor: data.actorId ? { id: data.actorId, name: "Actor", email: "actor@test.com" } : null,
      };
      storedActivities.push(newAct);
      return newAct;
    });

    mockPrisma.taskActivity.findMany.mockImplementation(async ({ where }: any) => {
      return storedActivities.filter((a) => {
        if (where.taskId && a.taskId !== where.taskId) return false;
        if (where.type && a.type !== where.type) return false;
        return true;
      });
    });

    mockPrisma.taskActivity.count.mockImplementation(async ({ where }: any) => {
      return storedActivities.filter((a) => a.taskId === where.taskId).length;
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 1. COMMENTS TESTS
  // ──────────────────────────────────────────────────────────────────────────
  describe("1. Task Comments (CRUD, RBAC, Activity & Isolation)", () => {
    let mainTaskId: string;

    beforeEach(async () => {
      const task = {
        id: "task_comment_main",
        organizationId: orgA,
        title: "Main Task for Comments",
        status: "TODO",
        priority: "HIGH",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      storedTasks.push(task);
      mainTaskId = task.id;
    });

    it("should add a comment to a task (POST /tasks/:taskId/comments)", async () => {
      const res = await request(app)
        .post(`/tasks/${mainTaskId}/comments`)
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({ content: "Working on the backend requirements." });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.content).toBe("Working on the backend requirements.");
      expect(res.body.author).toBeDefined();

      // Check activity event COMMENT_ADDED was recorded
      const activity = storedActivities.find(
        (a) => a.taskId === mainTaskId && a.type === "COMMENT_ADDED"
      );
      expect(activity).toBeDefined();
      expect(activity.actorId).toBe(userMemberA);
    });

    it("should list comments for a task with pagination (GET /tasks/:taskId/comments)", async () => {
      storedComments.push({
        id: "c1",
        taskId: mainTaskId,
        authorId: userMemberA,
        content: "Comment 1",
        createdAt: new Date(),
        author: { id: userMemberA, name: "User" },
      });
      storedComments.push({
        id: "c2",
        taskId: mainTaskId,
        authorId: userAdminA,
        content: "Comment 2",
        createdAt: new Date(),
        author: { id: userAdminA, name: "Admin" },
      });

      const res = await request(app)
        .get(`/tasks/${mainTaskId}/comments?page=1&limit=10`)
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(2);
      expect(res.body.pagination.total).toBe(2);
    });

    it("should get a specific comment by ID (GET /tasks/:taskId/comments/:commentId)", async () => {
      storedComments.push({
        id: "comm_single",
        taskId: mainTaskId,
        authorId: userMemberA,
        content: "Detailed comment content",
        createdAt: new Date(),
        author: { id: userMemberA, name: "User" },
      });

      const res = await request(app)
        .get(`/tasks/${mainTaskId}/comments/comm_single`)
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe("comm_single");
      expect(res.body.content).toBe("Detailed comment content");
    });

    it("should update own comment (PATCH /tasks/:taskId/comments/:commentId)", async () => {
      storedComments.push({
        id: "comm_to_edit",
        taskId: mainTaskId,
        authorId: userMemberA,
        content: "Old comment text",
        createdAt: new Date(),
      });

      const res = await request(app)
        .patch(`/tasks/${mainTaskId}/comments/comm_to_edit`)
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({ content: "Updated comment text" });

      expect(res.status).toBe(200);
      expect(res.body.content).toBe("Updated comment text");

      // Verify activity COMMENT_UPDATED recorded
      const activity = storedActivities.find(
        (a) => a.taskId === mainTaskId && a.type === "COMMENT_UPDATED"
      );
      expect(activity).toBeDefined();
    });

    it("should allow ADMIN to edit another user's comment", async () => {
      storedComments.push({
        id: "comm_by_member",
        taskId: mainTaskId,
        authorId: userMemberA,
        content: "Original member comment",
        createdAt: new Date(),
      });

      const res = await request(app)
        .patch(`/tasks/${mainTaskId}/comments/comm_by_member`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ content: "Admin moderated comment" });

      expect(res.status).toBe(200);
      expect(res.body.content).toBe("Admin moderated comment");
    });

    it("should forbid non-admin member from editing another member's comment (403 Forbidden)", async () => {
      storedComments.push({
        id: "comm_by_member_1",
        taskId: mainTaskId,
        authorId: userMemberA,
        content: "Member 1 text",
        createdAt: new Date(),
      });

      const res = await request(app)
        .patch(`/tasks/${mainTaskId}/comments/comm_by_member_1`)
        .set("Authorization", `Bearer ${tokenMemberA2}`)
        .send({ content: "Malicious edit attempt" });

      expect(res.status).toBe(403);
    });

    it("should delete own comment (DELETE /tasks/:taskId/comments/:commentId)", async () => {
      storedComments.push({
        id: "comm_to_delete",
        taskId: mainTaskId,
        authorId: userMemberA,
        content: "To be deleted",
        createdAt: new Date(),
      });

      const res = await request(app)
        .delete(`/tasks/${mainTaskId}/comments/comm_to_delete`)
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Verify activity COMMENT_DELETED recorded
      const activity = storedActivities.find(
        (a) => a.taskId === mainTaskId && a.type === "COMMENT_DELETED"
      );
      expect(activity).toBeDefined();
    });

    it("should reject comment creation with empty content (400 Bad Request)", async () => {
      const res = await request(app)
        .post(`/tasks/${mainTaskId}/comments`)
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({ content: "   " });

      expect(res.status).toBe(400);
    });

    it("should reject cross-organization comment access (404 Not Found)", async () => {
      const res = await request(app)
        .post(`/tasks/${mainTaskId}/comments`)
        .set("Authorization", `Bearer ${tokenAdminB}`)
        .send({ content: "Cross-org injection" });

      expect(res.status).toBe(404);
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 2. SUBTASKS TESTS
  // ──────────────────────────────────────────────────────────────────────────
  describe("2. Subtasks (Hierarchical Relationships & Validation)", () => {
    let parentTaskId: string;

    beforeEach(() => {
      const parent = {
        id: "task_parent_1",
        organizationId: orgA,
        title: "Parent Epic Task",
        status: "TODO",
        priority: "HIGH",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      storedTasks.push(parent);
      parentTaskId = parent.id;
    });

    it("should create a subtask under a parent task (POST /tasks/:taskId/subtasks)", async () => {
      const res = await request(app)
        .post(`/tasks/${parentTaskId}/subtasks`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({
          title: "Subtask 1: Write Unit Tests",
          priority: "MEDIUM",
          status: "TODO",
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.title).toBe("Subtask 1: Write Unit Tests");
      expect(res.body.parentTaskId).toBe(parentTaskId);

      // Verify SUBTASK_CREATED activity was recorded on the parent task
      const activity = storedActivities.find(
        (a) => a.taskId === parentTaskId && a.type === "SUBTASK_CREATED"
      );
      expect(activity).toBeDefined();
    });

    it("should list subtasks of a parent task (GET /tasks/:taskId/subtasks)", async () => {
      storedTasks.push({
        id: "sub_1",
        organizationId: orgA,
        parentTaskId,
        title: "Subtask Alpha",
        status: "TODO",
        priority: "LOW",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .get(`/tasks/${parentTaskId}/subtasks`)
        .set("Authorization", `Bearer ${tokenAdminA}`);

      expect(res.status).toBe(200);
      expect(res.body.length).toBe(1);
      expect(res.body[0].title).toBe("Subtask Alpha");
    });

    it("should get a specific subtask by ID (GET /tasks/:taskId/subtasks/:subtaskId)", async () => {
      storedTasks.push({
        id: "sub_spec_1",
        organizationId: orgA,
        parentTaskId,
        title: "Specific Subtask",
        status: "IN_PROGRESS",
        priority: "HIGH",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .get(`/tasks/${parentTaskId}/subtasks/sub_spec_1`)
        .set("Authorization", `Bearer ${tokenAdminA}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe("sub_spec_1");
      expect(res.body.title).toBe("Specific Subtask");
    });

    it("should update a subtask (PATCH /tasks/:taskId/subtasks/:subtaskId)", async () => {
      storedTasks.push({
        id: "sub_to_update",
        organizationId: orgA,
        parentTaskId,
        title: "Old Subtask Title",
        status: "TODO",
        priority: "LOW",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .patch(`/tasks/${parentTaskId}/subtasks/sub_to_update`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({
          title: "Updated Subtask Title",
          status: "DONE",
        });

      expect(res.status).toBe(200);
      expect(res.body.title).toBe("Updated Subtask Title");
      expect(res.body.status).toBe("DONE");
    });

    it("should delete a subtask (DELETE /tasks/:taskId/subtasks/:subtaskId)", async () => {
      storedTasks.push({
        id: "sub_to_del",
        organizationId: orgA,
        parentTaskId,
        title: "Subtask to remove",
        status: "TODO",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .delete(`/tasks/${parentTaskId}/subtasks/sub_to_del`)
        .set("Authorization", `Bearer ${tokenAdminA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Verify SUBTASK_DELETED recorded on parent task
      const activity = storedActivities.find(
        (a) => a.taskId === parentTaskId && a.type === "SUBTASK_DELETED"
      );
      expect(activity).toBeDefined();
    });

    it("should reject a task becoming its own parent (400 Bad Request)", async () => {
      const res = await request(app)
        .patch(`/tasks/${parentTaskId}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ parentTaskId: parentTaskId });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("own parent");
    });

    it("should reject creating subtask under non-existent parent task (404 Not Found)", async () => {
      const res = await request(app)
        .post(`/tasks/non_existent_parent_999/subtasks`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ title: "Orphaned Subtask" });

      expect(res.status).toBe(404);
    });

    it("should reject cross-organization subtask creation (404 Not Found)", async () => {
      const res = await request(app)
        .post(`/tasks/${parentTaskId}/subtasks`)
        .set("Authorization", `Bearer ${tokenAdminB}`)
        .send({ title: "Cross-org Subtask" });

      expect(res.status).toBe(404);
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 3. DEPENDENCIES & CYCLE DETECTION TESTS
  // ──────────────────────────────────────────────────────────────────────────
  describe("3. Task Dependencies & Graph Cycle Detection", () => {
    let taskA: string;
    let taskB: string;
    let taskC: string;
    let taskD: string;

    beforeEach(() => {
      const tA = { id: "task_node_A", organizationId: orgA, title: "Task A", status: "TODO", createdAt: new Date() };
      const tB = { id: "task_node_B", organizationId: orgA, title: "Task B", status: "TODO", createdAt: new Date() };
      const tC = { id: "task_node_C", organizationId: orgA, title: "Task C", status: "TODO", createdAt: new Date() };
      const tD = { id: "task_node_D", organizationId: orgA, title: "Task D", status: "TODO", createdAt: new Date() };
      const tOrgB = { id: "task_org_B_only", organizationId: orgB, title: "Task Org B", status: "TODO", createdAt: new Date() };

      storedTasks.push(tA, tB, tC, tD, tOrgB);
      taskA = tA.id;
      taskB = tB.id;
      taskC = tC.id;
      taskD = tD.id;
    });

    it("should create a dependency relationship (POST /tasks/:taskId/dependencies)", async () => {
      const res = await request(app)
        .post(`/tasks/${taskA}/dependencies`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ dependencyId: taskB });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.dependentId).toBe(taskA);
      expect(res.body.data.dependencyId).toBe(taskB);

      // Verify DEPENDENCY_ADDED activity recorded
      const activity = storedActivities.find(
        (a) => a.taskId === taskA && a.type === "DEPENDENCY_ADDED"
      );
      expect(activity).toBeDefined();
    });

    it("should list dependencies for a task (GET /tasks/:taskId/dependencies)", async () => {
      storedDependencies.push({
        id: "dep_1",
        dependentId: taskA,
        dependencyId: taskB,
        createdAt: new Date(),
      });

      const res = await request(app)
        .get(`/tasks/${taskA}/dependencies`)
        .set("Authorization", `Bearer ${tokenAdminA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.dependsOn.length).toBe(1);
      expect(res.body.data.dependsOn[0].task.id).toBe(taskB);
    });

    it("should remove a dependency relationship (DELETE /tasks/:taskId/dependencies/:dependencyId)", async () => {
      storedDependencies.push({
        id: "dep_to_del",
        dependentId: taskA,
        dependencyId: taskB,
        createdAt: new Date(),
      });

      const res = await request(app)
        .delete(`/tasks/${taskA}/dependencies/dep_to_del`)
        .set("Authorization", `Bearer ${tokenAdminA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Verify DEPENDENCY_REMOVED activity recorded
      const activity = storedActivities.find(
        (a) => a.taskId === taskA && a.type === "DEPENDENCY_REMOVED"
      );
      expect(activity).toBeDefined();
    });

    it("should reject self-dependency (A -> A) with 400 Bad Request", async () => {
      const res = await request(app)
        .post(`/tasks/${taskA}/dependencies`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ dependencyId: taskA });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("cannot depend on itself");
    });

    it("should reject duplicate dependency with 400 Bad Request", async () => {
      storedDependencies.push({
        id: "dep_dup",
        dependentId: taskA,
        dependencyId: taskB,
        createdAt: new Date(),
      });

      const res = await request(app)
        .post(`/tasks/${taskA}/dependencies`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ dependencyId: taskB });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("already exists");
    });

    it("should reject cross-organization dependency (404 Not Found)", async () => {
      const res = await request(app)
        .post(`/tasks/${taskA}/dependencies`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ dependencyId: "task_org_B_only" });

      expect(res.status).toBe(404);
    });

    it("should DETECT AND REJECT DIRECT CIRCULAR DEPENDENCY: A -> B, then B -> A", async () => {
      // Step 1: A depends on B
      storedDependencies.push({
        id: "dep_ab",
        dependentId: taskA,
        dependencyId: taskB,
        createdAt: new Date(),
      });

      // Step 2: Attempt B depends on A
      const res = await request(app)
        .post(`/tasks/${taskB}/dependencies`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ dependencyId: taskA });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("cycle");
    });

    it("should DETECT AND REJECT MULTI-HOP CIRCULAR DEPENDENCY: A -> B -> C -> A", async () => {
      // Step 1: A depends on B
      storedDependencies.push({
        id: "dep_ab_2",
        dependentId: taskA,
        dependencyId: taskB,
        createdAt: new Date(),
      });

      // Step 2: B depends on C
      storedDependencies.push({
        id: "dep_bc_2",
        dependentId: taskB,
        dependencyId: taskC,
        createdAt: new Date(),
      });

      // Step 3: Attempt C depends on A (Forms A -> B -> C -> A cycle)
      const res = await request(app)
        .post(`/tasks/${taskC}/dependencies`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ dependencyId: taskA });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("cycle");
    });

    it("should allow valid branching DAG dependencies without cycle: A -> B, A -> C, B -> D, C -> D", async () => {
      // Step 1: A depends on B
      storedDependencies.push({ id: "d1", dependentId: taskA, dependencyId: taskB, createdAt: new Date() });
      // Step 2: A depends on C
      storedDependencies.push({ id: "d2", dependentId: taskA, dependencyId: taskC, createdAt: new Date() });
      // Step 3: B depends on D
      storedDependencies.push({ id: "d3", dependentId: taskB, dependencyId: taskD, createdAt: new Date() });

      // Step 4: C depends on D (Valid diamond graph DAG, not a cycle)
      const res = await request(app)
        .post(`/tasks/${taskC}/dependencies`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ dependencyId: taskD });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 4. ACTIVITY TIMELINE & AUTO-RECORDING TESTS
  // ──────────────────────────────────────────────────────────────────────────
  describe("4. Task Activity Timeline & Automatic Event Generation", () => {
    let trackingTaskId: string;

    beforeEach(() => {
      const task = {
        id: "task_tracking_100",
        organizationId: orgA,
        title: "Activity Tracking Task",
        status: "TODO",
        priority: "LOW",
        assignedToId: userMemberA,
        dueDate: new Date("2026-10-01T00:00:00.000Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      storedTasks.push(task);
      trackingTaskId = task.id;
    });

    it("should automatically record STATUS_CHANGED activity when status changes", async () => {
      const res = await request(app)
        .patch(`/tasks/${trackingTaskId}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ status: "IN_PROGRESS" });

      expect(res.status).toBe(200);

      const activity = storedActivities.find(
        (a) => a.taskId === trackingTaskId && a.type === "STATUS_CHANGED"
      );
      expect(activity).toBeDefined();
      expect(activity.oldValue).toBe("TODO");
      expect(activity.newValue).toBe("IN_PROGRESS");
    });

    it("should automatically record PRIORITY_CHANGED activity when priority changes", async () => {
      const res = await request(app)
        .patch(`/tasks/${trackingTaskId}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ priority: "HIGH" });

      expect(res.status).toBe(200);

      const activity = storedActivities.find(
        (a) => a.taskId === trackingTaskId && a.type === "PRIORITY_CHANGED"
      );
      expect(activity).toBeDefined();
      expect(activity.oldValue).toBe("LOW");
      expect(activity.newValue).toBe("HIGH");
    });

    it("should automatically record DUE_DATE_CHANGED activity when due date changes", async () => {
      const res = await request(app)
        .patch(`/tasks/${trackingTaskId}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ dueDate: "2026-11-15T00:00:00.000Z" });

      expect(res.status).toBe(200);

      const activity = storedActivities.find(
        (a) => a.taskId === trackingTaskId && a.type === "DUE_DATE_CHANGED"
      );
      expect(activity).toBeDefined();
    });

    it("should automatically record TASK_ASSIGNED and TASK_UNASSIGNED", async () => {
      // 1. Reassign to member A2
      await request(app)
        .patch(`/tasks/${trackingTaskId}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ assignedToId: userMemberA2 });

      let activity = storedActivities.find(
        (a) => a.taskId === trackingTaskId && a.type === "TASK_ASSIGNED"
      );
      expect(activity).toBeDefined();
      expect(activity.newValue).toBe(userMemberA2);

      // 2. Unassign (set to null)
      await request(app)
        .patch(`/tasks/${trackingTaskId}`)
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ assignedToId: null });

      activity = storedActivities.find(
        (a) => a.taskId === trackingTaskId && a.type === "TASK_UNASSIGNED"
      );
      expect(activity).toBeDefined();
    });

    it("should list activity timeline sorted with pagination (GET /tasks/:taskId/activity)", async () => {
      storedActivities.push({
        id: "act_1",
        taskId: trackingTaskId,
        actorId: userAdminA,
        type: "TASK_CREATED",
        newValue: "Activity Tracking Task",
        createdAt: new Date("2026-09-09T10:00:00Z"),
      });
      storedActivities.push({
        id: "act_2",
        taskId: trackingTaskId,
        actorId: userAdminA,
        type: "STATUS_CHANGED",
        oldValue: "TODO",
        newValue: "IN_PROGRESS",
        createdAt: new Date("2026-09-09T11:00:00Z"),
      });

      const res = await request(app)
        .get(`/tasks/${trackingTaskId}/activity?page=1&limit=10`)
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(2);
      expect(res.body.pagination.total).toBe(2);
    });

    it("should reject reading activity timeline from another organization (404 Not Found)", async () => {
      const res = await request(app)
        .get(`/tasks/${trackingTaskId}/activity`)
        .set("Authorization", `Bearer ${tokenAdminB}`);

      expect(res.status).toBe(404);
    });
  });
});

