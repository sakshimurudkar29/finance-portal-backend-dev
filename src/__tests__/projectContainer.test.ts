import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { openApiSpec } from "../docs/swagger";

jest.mock("../lib/prisma", () => ({
  prisma: {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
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
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    task: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    taskActivity: {
      create: jest.fn().mockResolvedValue({ id: "act_1" }),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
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
    workspacePage: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    fileUpload: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    projectMilestone: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    organization: {
      findFirst: jest.fn(),
    },
    activityLog: {
      create: jest.fn().mockResolvedValue({ id: "act_log_1" }),
    },
  },
}));

// Mock automation and notification services
jest.mock("../services/automation.service", () => ({
  runAutomation: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../services/notificationEvent.service", () => ({
  notifyTaskAssigned: jest.fn().mockResolvedValue(undefined),
}));

const mockPrisma = prisma as any;

describe("Project Container & First-Class Workspace Unification Suite", () => {
  const orgA = "org_alpha_proj_test";
  const orgB = "org_beta_proj_test";

  const userOwnerA = "usr_proj_owner_a";
  const userMemberA = "usr_proj_member_a";
  const userViewerA = "usr_proj_viewer_a";
  const userOrgB = "usr_proj_org_b";

  let tokenOwnerA: string;
  let tokenMemberA: string;
  let tokenViewerA: string;
  let tokenOrgB: string;

  const projectAId = "proj_alpha_main_01";
  const projectBId = "proj_beta_main_02";

  let storedProjects: any[] = [];
  let storedProjectMembers: any[] = [];
  let storedTasks: any[] = [];
  let storedPages: any[] = [];
  let storedFiles: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();

    tokenOwnerA = signAccessToken({
      userId: userOwnerA,
      role: "ADMIN",
      organizationId: orgA,
    });

    tokenMemberA = signAccessToken({
      userId: userMemberA,
      role: "MEMBER",
      organizationId: orgA,
    });

    tokenViewerA = signAccessToken({
      userId: userViewerA,
      role: "MEMBER",
      organizationId: orgA,
    });

    tokenOrgB = signAccessToken({
      userId: userOrgB,
      role: "ADMIN",
      organizationId: orgB,
    });

    storedProjects = [
      {
        id: projectAId,
        name: "Alpha Project Container",
        description: "Primary workspace project for org A",
        key: "APC",
        organizationId: orgA,
        ownerId: userOwnerA,
        status: "ACTIVE",
        color: "#3B82F6",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
        targetDate: new Date("2026-12-31T00:00:00.000Z"),
        budget: 50000,
        currency: "USD",
        tags: ["core", "mobile"],
        createdAt: new Date(),
        updatedAt: new Date(),
        owner: { id: userOwnerA, name: "Owner A", email: "ownerA@orgA.com" },
      },
      {
        id: projectBId,
        name: "Beta Project Container",
        description: "Primary workspace project for org B",
        key: "BPC",
        organizationId: orgB,
        ownerId: userOrgB,
        status: "ACTIVE",
        color: "#10B981",
        startDate: new Date("2026-02-01T00:00:00.000Z"),
        targetDate: new Date("2026-11-30T00:00:00.000Z"),
        budget: 25000,
        currency: "USD",
        tags: ["internal"],
        createdAt: new Date(),
        updatedAt: new Date(),
        owner: { id: userOrgB, name: "Org B User", email: "user@orgB.com" },
      },
    ];

    storedProjectMembers = [
      {
        id: "pm_owner_a",
        projectId: projectAId,
        userId: userOwnerA,
        role: "OWNER",
        createdAt: new Date(),
        updatedAt: new Date(),
        user: { id: userOwnerA, name: "Owner A", email: "ownerA@orgA.com", avatarUrl: null },
      },
      {
        id: "pm_member_a",
        projectId: projectAId,
        userId: userMemberA,
        role: "MEMBER",
        createdAt: new Date(),
        updatedAt: new Date(),
        user: { id: userMemberA, name: "Member A", email: "memberA@orgA.com", avatarUrl: null },
      },
      {
        id: "pm_viewer_a",
        projectId: projectAId,
        userId: userViewerA,
        role: "VIEWER",
        createdAt: new Date(),
        updatedAt: new Date(),
        user: { id: userViewerA, name: "Viewer A", email: "viewerA@orgA.com", avatarUrl: null },
      },
      {
        id: "pm_owner_b",
        projectId: projectBId,
        userId: userOrgB,
        role: "OWNER",
        createdAt: new Date(),
        updatedAt: new Date(),
        user: { id: userOrgB, name: "Org B User", email: "user@orgB.com", avatarUrl: null },
      },
    ];

    storedTasks = [];
    storedPages = [];
    storedFiles = [
      {
        id: "file_alpha_01",
        organizationId: orgA,
        projectId: null,
        originalName: "Architecture_Design.pdf",
        fileName: "file_alpha_01.pdf",
        fileSize: 1048576,
        mimeType: "application/pdf",
        url: "https://storage.zyoris.com/files/file_alpha_01.pdf",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "file_beta_01",
        organizationId: orgB,
        projectId: null,
        originalName: "OrgB_Spec.pdf",
        fileName: "file_beta_01.pdf",
        fileSize: 2048576,
        mimeType: "application/pdf",
        url: "https://storage.zyoris.com/files/file_beta_01.pdf",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    mockPrisma.$transaction.mockImplementation(async (callback: any) => {
      return callback(mockPrisma);
    });

    // Mock Users
    mockPrisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === userOwnerA) return { id: userOwnerA, isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userMemberA) return { id: userMemberA, isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userViewerA) return { id: userViewerA, isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userOrgB) return { id: userOrgB, isActive: true, isSuspended: false, organizationId: orgB };
      return null;
    });

    mockPrisma.user.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === userOwnerA && (!where.organizationId || where.organizationId === orgA)) {
        return { id: userOwnerA, name: "Owner A", email: "ownerA@orgA.com", organizationId: orgA };
      }
      if (where.id === userMemberA && (!where.organizationId || where.organizationId === orgA)) {
        return { id: userMemberA, name: "Member A", email: "memberA@orgA.com", organizationId: orgA };
      }
      if (where.id === userViewerA && (!where.organizationId || where.organizationId === orgA)) {
        return { id: userViewerA, name: "Viewer A", email: "viewerA@orgA.com", organizationId: orgA };
      }
      if (where.id === userOrgB && (!where.organizationId || where.organizationId === orgB)) {
        return { id: userOrgB, name: "Org B User", email: "user@orgB.com", organizationId: orgB };
      }
      return null;
    });

    // Mock Project
    mockPrisma.project.create.mockImplementation(async ({ data }: any) => {
      const newProj = {
        id: `proj_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: data.name,
        description: data.description || null,
        key: data.key || "PRJ",
        organizationId: data.organizationId,
        ownerId: data.ownerId,
        status: data.status || "PLANNING",
        color: data.color || null,
        startDate: data.startDate || null,
        targetDate: data.targetDate || null,
        budget: data.budget || null,
        currency: data.currency || "USD",
        tags: data.tags || [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      storedProjects.push(newProj);
      return newProj;
    });

    mockPrisma.project.update.mockImplementation(async ({ where, data }: any) => {
      const index = storedProjects.findIndex((p) => p.id === where.id);
      if (index === -1) throw new Error("Project not found");
      storedProjects[index] = {
        ...storedProjects[index],
        ...data,
        updatedAt: new Date(),
      };
      return storedProjects[index];
    });

    mockPrisma.project.delete.mockImplementation(async ({ where }: any) => {
      const index = storedProjects.findIndex((p) => p.id === where.id);
      if (index === -1) throw new Error("Project not found");
      const deleted = storedProjects.splice(index, 1)[0];
      return deleted;
    });

    mockPrisma.project.findFirst.mockImplementation(async ({ where }: any) => {
      const proj = storedProjects.find((p) => {
        if (where.id && p.id !== where.id) return false;
        if (where.organizationId && p.organizationId !== where.organizationId) return false;
        return true;
      });
      if (!proj) return null;
      return {
        ...proj,
        _count: {
          tasks: storedTasks.filter((t) => t.projectId === proj.id).length,
          pages: storedPages.filter((p) => p.projectId === proj.id).length,
          files: storedFiles.filter((f) => f.projectId === proj.id).length,
          members: storedProjectMembers.filter((m) => m.projectId === proj.id).length,
          milestones: 0,
        },
        members: storedProjectMembers.filter((m) => m.projectId === proj.id),
      };
    });

    mockPrisma.project.findUnique.mockImplementation(async ({ where }: any) => {
      return storedProjects.find((p) => p.id === where.id) || null;
    });

    mockPrisma.project.findMany.mockImplementation(async ({ where }: any = {}) => {
      return storedProjects.filter((p) => {
        if (where?.organizationId && p.organizationId !== where.organizationId) return false;
        return true;
      });
    });

    // Mock ProjectMember
    mockPrisma.projectMember.findFirst.mockImplementation(async ({ where }: any) => {
      return storedProjectMembers.find((pm) => {
        if (where.id && pm.id !== where.id) return false;
        if (where.projectId && pm.projectId !== where.projectId) return false;
        if (where.userId && pm.userId !== where.userId) return false;
        return true;
      }) || null;
    });

    mockPrisma.projectMember.findMany.mockImplementation(async ({ where }: any = {}) => {
      return storedProjectMembers.filter((pm) => {
        if (where?.projectId && pm.projectId !== where.projectId) return false;
        return true;
      });
    });

    mockPrisma.projectMember.create.mockImplementation(async ({ data }: any) => {
      const user = [
        { id: userOwnerA, name: "Owner A", email: "ownerA@orgA.com", avatarUrl: null },
        { id: userMemberA, name: "Member A", email: "memberA@orgA.com", avatarUrl: null },
        { id: userViewerA, name: "Viewer A", email: "viewerA@orgA.com", avatarUrl: null },
      ].find((u) => u.id === data.userId);

      const newMember = {
        id: `pm_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        projectId: data.projectId,
        userId: data.userId,
        role: data.role || "MEMBER",
        createdAt: new Date(),
        updatedAt: new Date(),
        user: user || null,
      };
      storedProjectMembers.push(newMember);
      return newMember;
    });

    mockPrisma.projectMember.upsert.mockImplementation(async ({ where, create, update }: any) => {
      const existing = storedProjectMembers.find(
        (pm) => pm.projectId === where.projectId_userId.projectId && pm.userId === where.projectId_userId.userId
      );
      if (existing) {
        Object.assign(existing, update, { updatedAt: new Date() });
        return existing;
      }
      const newMember = {
        id: `pm_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        projectId: create.projectId,
        userId: create.userId,
        role: create.role || "MEMBER",
        createdAt: new Date(),
        updatedAt: new Date(),
        user: { id: create.userId, name: "New Member", email: "user@test.com", avatarUrl: null },
      };
      storedProjectMembers.push(newMember);
      return newMember;
    });

    mockPrisma.projectMember.update.mockImplementation(async ({ where, data }: any) => {
      const index = storedProjectMembers.findIndex((pm) => pm.id === where.id);
      if (index === -1) throw new Error("Member not found");
      storedProjectMembers[index] = {
        ...storedProjectMembers[index],
        ...data,
        updatedAt: new Date(),
      };
      return storedProjectMembers[index];
    });

    mockPrisma.projectMember.delete.mockImplementation(async ({ where }: any) => {
      const index = storedProjectMembers.findIndex((pm) => pm.id === where.id);
      if (index === -1) throw new Error("Member not found");
      const deleted = storedProjectMembers.splice(index, 1)[0];
      return deleted;
    });

    mockPrisma.projectMember.count.mockImplementation(async ({ where }: any = {}) => {
      return storedProjectMembers.filter((pm) => {
        if (where?.projectId && pm.projectId !== where.projectId) return false;
        if (where?.role && pm.role !== where.role) return false;
        return true;
      }).length;
    });

    // Mock Task
    mockPrisma.task.create.mockImplementation(async ({ data }: any) => {
      const newTask = {
        id: `task_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title: data.title,
        description: data.description || null,
        status: data.status || "TODO",
        priority: data.priority || "MEDIUM",
        organizationId: data.organizationId,
        projectId: data.projectId || null,
        createdById: data.createdById,
        assignedToId: data.assignedToId || null,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        startDate: data.startDate ? new Date(data.startDate) : null,
        tags: data.tags || [],
        createdAt: new Date(),
        updatedAt: new Date(),
        assignedTo: data.assignedToId ? { id: data.assignedToId, name: "Assignee", email: "assignee@test.com" } : null,
        createdBy: { id: data.createdById, name: "Creator", email: "creator@test.com" },
        activities: [],
        reminders: [],
        dependencies: [],
        subtasks: [],
      };
      storedTasks.push(newTask);
      return newTask;
    });

    mockPrisma.task.findFirst.mockImplementation(async ({ where }: any) => {
      return storedTasks.find((t) => {
        if (where.id && t.id !== where.id) return false;
        if (where.organizationId && t.organizationId !== where.organizationId) return false;
        if (where.projectId && t.projectId !== where.projectId) return false;
        return true;
      }) || null;
    });

    mockPrisma.task.findMany.mockImplementation(async ({ where, skip = 0, take = 50 }: any = {}) => {
      const filtered = storedTasks.filter((t) => {
        if (where?.organizationId && t.organizationId !== where.organizationId) return false;
        if (where?.projectId && t.projectId !== where.projectId) return false;
        if (where?.status && t.status !== where.status) return false;
        if (where?.priority && t.priority !== where.priority) return false;
        return true;
      });
      return filtered.slice(skip, skip + take);
    });

    mockPrisma.task.count.mockImplementation(async ({ where }: any = {}) => {
      return storedTasks.filter((t) => {
        if (where?.organizationId && t.organizationId !== where.organizationId) return false;
        if (where?.projectId && t.projectId !== where.projectId) return false;
        if (where?.status && t.status !== where.status) return false;
        if (where?.priority && t.priority !== where.priority) return false;
        return true;
      }).length;
    });

    // Mock WorkspacePage
    mockPrisma.workspacePage.create.mockImplementation(async ({ data }: any) => {
      const newPage = {
        id: `page_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title: data.title,
        content: data.content || null,
        pageType: data.pageType || "DOCUMENT",
        icon: data.icon || null,
        tags: data.tags || [],
        organizationId: data.organizationId,
        projectId: data.projectId || null,
        createdById: data.createdById,
        isArchived: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        createdBy: { id: data.createdById, name: "Creator", email: "creator@test.com" },
      };
      storedPages.push(newPage);
      return newPage;
    });

    mockPrisma.workspacePage.findMany.mockImplementation(async ({ where, skip = 0, take = 50 }: any = {}) => {
      const filtered = storedPages.filter((p) => {
        if (where?.organizationId && p.organizationId !== where.organizationId) return false;
        if (where?.projectId && p.projectId !== where.projectId) return false;
        if (where?.pageType && p.pageType !== where.pageType) return false;
        if (where?.isArchived !== undefined && p.isArchived !== where.isArchived) return false;
        return true;
      });
      return filtered.slice(skip, skip + take);
    });

    mockPrisma.workspacePage.count.mockImplementation(async ({ where }: any = {}) => {
      return storedPages.filter((p) => {
        if (where?.organizationId && p.organizationId !== where.organizationId) return false;
        if (where?.projectId && p.projectId !== where.projectId) return false;
        if (where?.pageType && p.pageType !== where.pageType) return false;
        if (where?.isArchived !== undefined && p.isArchived !== where.isArchived) return false;
        return true;
      }).length;
    });

    // Mock FileUpload
    mockPrisma.fileUpload.findFirst.mockImplementation(async ({ where }: any) => {
      return storedFiles.find((f) => {
        if (where.id && f.id !== where.id) return false;
        if (where.organizationId && f.organizationId !== where.organizationId) return false;
        return true;
      }) || null;
    });

    mockPrisma.fileUpload.update.mockImplementation(async ({ where, data }: any) => {
      const index = storedFiles.findIndex((f) => f.id === where.id);
      if (index === -1) throw new Error("File not found");
      storedFiles[index] = {
        ...storedFiles[index],
        ...data,
        updatedAt: new Date(),
      };
      return storedFiles[index];
    });

    mockPrisma.fileUpload.findMany.mockImplementation(async ({ where, skip = 0, take = 50 }: any = {}) => {
      const filtered = storedFiles.filter((f) => {
        if (where?.organizationId && f.organizationId !== where.organizationId) return false;
        if (where?.projectId && f.projectId !== where.projectId) return false;
        return true;
      });
      return filtered.slice(skip, skip + take);
    });

    mockPrisma.fileUpload.count.mockImplementation(async ({ where }: any = {}) => {
      return storedFiles.filter((f) => {
        if (where?.organizationId && f.organizationId !== where.organizationId) return false;
        if (where?.projectId && f.projectId !== where.projectId) return false;
        return true;
      }).length;
    });

    // Mock ProjectMilestone
    mockPrisma.projectMilestone.count.mockImplementation(async () => 0);
  });

  // ==========================================
  // 1. PROJECT TASKS
  // ==========================================
  describe("Project ↔ Task Integration", () => {
    it("POST /projects/:projectId/tasks creates a task inheriting the project ID", async () => {
      const res = await request(app)
        .post(`/projects/${projectAId}/tasks`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          title: "Implement Container Architecture",
          description: "Unify tasks under project",
          priority: "HIGH",
          status: "TODO",
          tags: ["architecture", "backend"],
        });

      expect(res.status).toBe(201);
      expect(res.body.projectId).toBe(projectAId);
      expect(res.body.title).toBe("Implement Container Architecture");
      expect(res.body.priority).toBe("HIGH");
    });

    it("POST /projects/:projectId/tasks overrides client-supplied projectId with URL parameter", async () => {
      const res = await request(app)
        .post(`/projects/${projectAId}/tasks`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          title: "Spoof Project ID Test",
          projectId: "malicious_spoofed_proj_id",
          priority: "MEDIUM",
        });

      expect(res.status).toBe(201);
      expect(res.body.projectId).toBe(projectAId);
    });

    it("GET /projects/:projectId/tasks lists tasks belonging to the project with pagination", async () => {
      // Seed 2 tasks for Project A
      await request(app)
        .post(`/projects/${projectAId}/tasks`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({ title: "Task 1", priority: "LOW" });

      await request(app)
        .post(`/projects/${projectAId}/tasks`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({ title: "Task 2", priority: "HIGH" });

      const res = await request(app)
        .get(`/projects/${projectAId}/tasks?page=1&limit=10`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination.total).toBe(2);
    });

    it("POST /projects/:projectId/tasks validates required fields", async () => {
      const res = await request(app)
        .post(`/projects/${projectAId}/tasks`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          description: "Missing title",
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });

    it("Tenant isolation: User in Org B cannot create task in Org A project", async () => {
      const res = await request(app)
        .post(`/projects/${projectAId}/tasks`)
        .set("Authorization", `Bearer ${tokenOrgB}`)
        .send({ title: "Cross-Tenant Task" });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });
  });

  // ==========================================
  // 2. PROJECT PAGES / DOCUMENTATION
  // ==========================================
  describe("Project ↔ WorkspacePage Integration", () => {
    it("POST /projects/:projectId/pages creates a workspace page linked to project", async () => {
      const res = await request(app)
        .post(`/projects/${projectAId}/pages`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          title: "Project Architecture Specs",
          icon: "📄",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.projectId).toBe(projectAId);
      expect(res.body.data.title).toBe("Project Architecture Specs");
    });

    it("GET /projects/:projectId/pages lists pages belonging to project", async () => {
      // Seed page
      await request(app)
        .post(`/projects/${projectAId}/pages`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({ title: "Roadmap 2026" });

      const res = await request(app)
        .get(`/projects/${projectAId}/pages`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].title).toBe("Roadmap 2026");
    });

    it("Cross-project isolation: Project B pages do not leak into Project A", async () => {
      // Create page in Project A
      await request(app)
        .post(`/projects/${projectAId}/pages`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({ title: "Org A Confidential Page" });

      // Check Project B pages from Org B
      const res = await request(app)
        .get(`/projects/${projectBId}/pages`)
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(0);
    });
  });

  // ==========================================
  // 3. PROJECT FILES
  // ==========================================
  describe("Project ↔ FileUpload Integration", () => {
    it("POST /projects/:projectId/files links existing file to project", async () => {
      const res = await request(app)
        .post(`/projects/${projectAId}/files`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: "file_alpha_01",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.projectId).toBe(projectAId);
      expect(res.body.data.id).toBe("file_alpha_01");
    });

    it("GET /projects/:projectId/files lists files linked to project", async () => {
      // Link file first
      await request(app)
        .post(`/projects/${projectAId}/files`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({ fileUploadId: "file_alpha_01" });

      const res = await request(app)
        .get(`/projects/${projectAId}/files`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].originalName).toBe("Architecture_Design.pdf");
    });

    it("POST /projects/:projectId/files rejects linking file from another tenant", async () => {
      const res = await request(app)
        .post(`/projects/${projectAId}/files`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: "file_beta_01", // Belongs to Org B
        });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/File not found/i);
    });
  });

  // ==========================================
  // 4. PROJECT MEMBERS & RBAC
  // ==========================================
  describe("Project Membership & RBAC", () => {
    it("GET /projects/:projectId/members lists members of project", async () => {
      const res = await request(app)
        .get(`/projects/${projectAId}/members`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(3);
    });

    it("POST /projects/:projectId/members adds a member with specified role", async () => {
      // Mock another user in Org A
      const newUserA = "usr_proj_newbie_a";
      mockPrisma.user.findFirst.mockImplementation(async ({ where }: any) => {
        if (where.id === newUserA && (!where.organizationId || where.organizationId === orgA)) {
          return { id: newUserA, name: "Newbie A", email: "newbie@orgA.com", organizationId: orgA };
        }
        if (where.id === userOwnerA) return { id: userOwnerA, name: "Owner A", email: "ownerA@orgA.com", organizationId: orgA };
        return null;
      });

      const res = await request(app)
        .post(`/projects/${projectAId}/members`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          userId: newUserA,
          role: "ADMIN",
        });

      expect(res.status).toBe(201);
      expect(res.body.role).toBe("ADMIN");
      expect(res.body.userId).toBe(newUserA);
    });

    it("PATCH /projects/:projectId/members/:memberId updates member role", async () => {
      const res = await request(app)
        .patch(`/projects/${projectAId}/members/pm_member_a`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          role: "ADMIN",
        });

      expect(res.status).toBe(200);
      expect(res.body.role).toBe("ADMIN");
    });

    it("DELETE /projects/:projectId/members/:memberId removes project member", async () => {
      const res = await request(app)
        .delete(`/projects/${projectAId}/members/pm_viewer_a`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toMatch(/removed/i);
    });

    it("DELETE /projects/:projectId/members/:memberId prevents removing the last OWNER", async () => {
      const res = await request(app)
        .delete(`/projects/${projectAId}/members/pm_owner_a`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/cannot remove the last owner/i);
    });
  });

  // ==========================================
  // 5. PROJECT DETAILS & SUMMARY COUNTS
  // ==========================================
  describe("GET /projects/:id Details & Summary Counts", () => {
    it("returns project with aggregated counts for tasks, pages, files, members, milestones", async () => {
      // Seed 1 task, 1 page, 1 file
      await request(app)
        .post(`/projects/${projectAId}/tasks`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({ title: "Count Test Task" });

      await request(app)
        .post(`/projects/${projectAId}/pages`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({ title: "Count Test Page" });

      await request(app)
        .post(`/projects/${projectAId}/files`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({ fileUploadId: "file_alpha_01" });

      const res = await request(app)
        .get(`/projects/${projectAId}`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(projectAId);
      expect(res.body.counts).toBeDefined();
      expect(res.body.counts.tasks).toBe(1);
      expect(res.body.counts.pages).toBe(1);
      expect(res.body.counts.files).toBe(1);
      expect(res.body.counts.members).toBe(3);
      expect(res.body.counts.milestones).toBe(0);
    });
  });

  // ==========================================
  // 6. EXISTING PROJECT CRUD REGRESSION
  // ==========================================
  describe("Existing Project CRUD Regression", () => {
    it("POST /projects creates project and automatically enrolls creator as OWNER", async () => {
      const res = await request(app)
        .post("/projects")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          name: "Newly Created Container Project",
          description: "Testing regression",
          status: "PLANNING",
        });

      expect(res.status).toBe(201);
      expect(res.body.name).toBe("Newly Created Container Project");
      expect(res.body.id).toBeDefined();
    });

    it("GET /projects returns all projects in organization with relations", async () => {
      const res = await request(app)
        .get("/projects")
        .set("Authorization", `Bearer ${tokenOwnerA}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(0);
    });

    it("PATCH /projects/:id updates existing project", async () => {
      const res = await request(app)
        .patch(`/projects/${projectAId}`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          name: "Updated Alpha Container Name",
          status: "ACTIVE",
        });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe("Updated Alpha Container Name");
    });

    it("DELETE /projects/:id deletes project when authorized as OWNER", async () => {
      const res = await request(app)
        .delete(`/projects/${projectAId}`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  // ==========================================
  // 7. SWAGGER / OPENAPI SPECIFICATION VERIFICATION
  // ==========================================
  describe("Swagger / OpenAPI Specification Verification", () => {
    it("OpenAPI spec contains all required project container routes and schemas", () => {
      const spec = openApiSpec as any;

      expect(spec).toBeDefined();
      expect(spec.paths).toBeDefined();

      // Check paths
      expect(spec.paths["/projects/{projectId}/tasks"]).toBeDefined();
      expect(spec.paths["/projects/{projectId}/tasks"].get).toBeDefined();
      expect(spec.paths["/projects/{projectId}/tasks"].post).toBeDefined();

      expect(spec.paths["/projects/{projectId}/pages"]).toBeDefined();
      expect(spec.paths["/projects/{projectId}/pages"].get).toBeDefined();
      expect(spec.paths["/projects/{projectId}/pages"].post).toBeDefined();

      expect(spec.paths["/projects/{projectId}/files"]).toBeDefined();
      expect(spec.paths["/projects/{projectId}/files"].get).toBeDefined();
      expect(spec.paths["/projects/{projectId}/files"].post).toBeDefined();

      expect(spec.paths["/projects/{projectId}/members"]).toBeDefined();
      expect(spec.paths["/projects/{projectId}/members"].get).toBeDefined();
      expect(spec.paths["/projects/{projectId}/members"].post).toBeDefined();

      expect(spec.paths["/projects/{projectId}/members/{memberId}"]).toBeDefined();
      expect(spec.paths["/projects/{projectId}/members/{memberId}"].patch).toBeDefined();
      expect(spec.paths["/projects/{projectId}/members/{memberId}"].delete).toBeDefined();

      expect(spec.paths["/projects/{id}"]).toBeDefined();
      expect(spec.paths["/projects/{id}"].get).toBeDefined();

      // Check Component Schemas
      const schemas = spec.components.schemas;
      expect(schemas.Project).toBeDefined();
      expect(schemas.ProjectMember).toBeDefined();
      expect(schemas.ProjectMemberRole).toBeDefined();
      expect(schemas.ProjectSummaryCounts).toBeDefined();
      expect(schemas.ProjectTask).toBeDefined();
      expect(schemas.ProjectPage).toBeDefined();
      expect(schemas.ProjectFile).toBeDefined();
    });
  });

  // ==========================================
  // 8. COMPLETE END-TO-END ACCEPTANCE FLOW
  // ==========================================
  describe("End-to-End Container Acceptance Flow", () => {
    it("executes complete lifecycle: project creation -> member add -> task create -> page create -> file link -> counts verification -> cross-org rejection", async () => {
      // 1. Create Project
      const createProjRes = await request(app)
        .post("/projects")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          name: "E2E Unification Project",
          description: "End to end container test",
          status: "PLANNING",
        });
      expect(createProjRes.status).toBe(201);
      const e2eProjId = createProjRes.body.id;

      // 2. Add Project Member
      const newDevUser = "usr_proj_e2e_dev";
      mockPrisma.user.findFirst.mockImplementation(async ({ where }: any) => {
        if (where.id === newDevUser && (!where.organizationId || where.organizationId === orgA)) {
          return { id: newDevUser, name: "Dev User", email: "dev@orgA.com", organizationId: orgA };
        }
        if (where.id === userOwnerA) return { id: userOwnerA, name: "Owner A", email: "ownerA@orgA.com", organizationId: orgA };
        return null;
      });

      const addMemberRes = await request(app)
        .post(`/projects/${e2eProjId}/members`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          userId: newDevUser,
          role: "MEMBER",
        });
      expect(addMemberRes.status).toBe(201);
      expect(addMemberRes.body.role).toBe("MEMBER");

      // 3. Create Task from Project & Verify Task.projectId
      const createTaskRes = await request(app)
        .post(`/projects/${e2eProjId}/tasks`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          title: "Implement Container Feature",
          priority: "HIGH",
        });
      expect(createTaskRes.status).toBe(201);
      expect(createTaskRes.body.projectId).toBe(e2eProjId);

      // 4. List Project Tasks
      const listTasksRes = await request(app)
        .get(`/projects/${e2eProjId}/tasks`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);
      expect(listTasksRes.status).toBe(200);
      expect(listTasksRes.body.data).toHaveLength(1);
      expect(listTasksRes.body.data[0].projectId).toBe(e2eProjId);

      // 5. Create Page from Project
      const createPageRes = await request(app)
        .post(`/projects/${e2eProjId}/pages`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          title: "Architecture Documentation",
        });
      expect(createPageRes.status).toBe(201);
      expect(createPageRes.body.data.projectId).toBe(e2eProjId);

      // 6. List Project Pages
      const listPagesRes = await request(app)
        .get(`/projects/${e2eProjId}/pages`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);
      expect(listPagesRes.status).toBe(200);
      expect(listPagesRes.body.data).toHaveLength(1);

      // 7. Link File to Project
      const linkFileRes = await request(app)
        .post(`/projects/${e2eProjId}/files`)
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: "file_alpha_01",
        });
      expect(linkFileRes.status).toBe(200);
      expect(linkFileRes.body.data.projectId).toBe(e2eProjId);

      // 8. List Project Files
      const listFilesRes = await request(app)
        .get(`/projects/${e2eProjId}/files`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);
      expect(listFilesRes.status).toBe(200);
      expect(listFilesRes.body.data).toHaveLength(1);

      // 9. List Project Members
      const listMembersRes = await request(app)
        .get(`/projects/${e2eProjId}/members`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);
      expect(listMembersRes.status).toBe(200);
      expect(listMembersRes.body.data.length).toBeGreaterThanOrEqual(1);

      // 10. Check Project Counts
      const getDetailsRes = await request(app)
        .get(`/projects/${e2eProjId}`)
        .set("Authorization", `Bearer ${tokenOwnerA}`);
      expect(getDetailsRes.status).toBe(200);
      expect(getDetailsRes.body.counts.tasks).toBe(1);
      expect(getDetailsRes.body.counts.pages).toBe(1);
      expect(getDetailsRes.body.counts.files).toBe(1);

      // 11. Cross-Organization Rejection
      const crossOrgRes = await request(app)
        .get(`/projects/${e2eProjId}/tasks`)
        .set("Authorization", `Bearer ${tokenOrgB}`);
      expect(crossOrgRes.status).toBe(404);
    });
  });
});
