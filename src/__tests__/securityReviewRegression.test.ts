import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { AttachmentTargetType, ProjectMemberRole, DatabasePropertyType } from "@prisma/client";
import { sanitizeCsvFormula, generateCSV } from "../utils/csv";
import { escapeHtml, ExportService } from "../services/export/export.service";
import { TaskService } from "../services/task.service";
import { workspaceDatabaseService } from "../services/workspace/WorkspaceDatabaseService";
import { workspaceBlockService } from "../services/workspace/WorkspaceBlockService";
import { workspaceImportService } from "../services/workspace/WorkspaceImportService";
import { AppError, ErrorCode } from "../shared/error";

jest.mock("../lib/s3", () => ({
  getS3SignedDownloadUrl: jest.fn().mockImplementation((key: string, exp: number) => {
    return Promise.resolve(`https://zyoris-bucket.s3.amazonaws.com/${key}?signed=true&expiresIn=${exp}`);
  }),
  uploadFileToS3: jest.fn().mockResolvedValue({
    s3Key: "uploads/org_test/test.pdf",
    s3Url: "https://zyoris-bucket.s3.amazonaws.com/uploads/org_test/test.pdf",
  }),
}));

jest.mock("../lib/prisma", () => ({
  prisma: {
    $queryRaw: jest.fn(),
    $transaction: jest.fn((callbackOrArray) => {
      if (typeof callbackOrArray === "function") {
        return callbackOrArray(prisma);
      }
      return Promise.all(callbackOrArray);
    }),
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
      delete: jest.fn(),
      count: jest.fn(),
    },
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
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    taskDependency: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    taskActivity: {
      create: jest.fn().mockResolvedValue({ id: "act_1" }),
    },
    fileUpload: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    attachment: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    workspacePage: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    workspaceBlock: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    workspaceDatabase: {
      findFirst: jest.fn(),
    },
    databaseProperty: {
      createMany: jest.fn(),
    },
    databaseRow: {
      findMany: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue({ id: "audit_1" }),
    },
  },
}));

const mockPrisma = prisma as any;

describe("Security Review & Reliability Hardening Suite", () => {
  const orgA = "org_sec_alpha";
  const orgB = "org_sec_beta";

  const adminUserA = "usr_sec_admin_a";
  const memberUserA = "usr_sec_member_a";
  const outsiderUserA = "usr_sec_outsider_a";
  const viewerUserA = "usr_sec_viewer_a";

  let tokenAdminA: string;
  let tokenMemberA: string;
  let tokenOutsiderA: string;
  let tokenViewerA: string;
  let tokenOrgB: string;

  beforeAll(() => {
    tokenAdminA = signAccessToken({
      userId: adminUserA,
      role: "ADMIN",
      organizationId: orgA,
    });

    tokenMemberA = signAccessToken({
      userId: memberUserA,
      role: "MEMBER",
      organizationId: orgA,
    });

    tokenOutsiderA = signAccessToken({
      userId: outsiderUserA,
      role: "MEMBER",
      organizationId: orgA,
    });

    tokenViewerA = signAccessToken({
      userId: viewerUserA,
      role: "VIEWER",
      organizationId: orgA,
    });

    tokenOrgB = signAccessToken({
      userId: "usr_sec_b",
      role: "ADMIN",
      organizationId: orgB,
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      return {
        id: where.id,
        isActive: true,
        isSuspended: false,
        organizationId: where.id?.includes("sec_b") || where.id?.includes("org_b") ? orgB : orgA,
      };
    });
  });

  describe("1. S3 & File Authorization Hardening", () => {
    it("should forbid downloading project file if caller is not a member of the project (403)", async () => {
      const fileId = "file_proj_restricted";
      const projectId = "proj_private_1";

      mockPrisma.fileUpload.findFirst.mockResolvedValue({
        id: fileId,
        organizationId: orgA,
        fileName: "private_spec.pdf",
        s3Key: "uploads/org_sec_alpha/private_spec.pdf",
        projectId,
      });

      // Project has members, but outsiderUserA is NOT one of them
      mockPrisma.project.findFirst.mockResolvedValue({
        id: projectId,
        organizationId: orgA,
        members: [
          { userId: memberUserA, role: ProjectMemberRole.MEMBER },
        ],
      });

      const res = await request(app)
        .get(`/uploads/${fileId}/download`)
        .set("Authorization", `Bearer ${tokenOutsiderA}`);

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/do not have access to this project/i);
    });

    it("should allow downloading project file if caller is project member or org admin", async () => {
      const fileId = "file_proj_allowed";
      const projectId = "proj_private_1";

      mockPrisma.fileUpload.findFirst.mockResolvedValue({
        id: fileId,
        organizationId: orgA,
        fileName: "private_spec.pdf",
        s3Key: "uploads/org_sec_alpha/private_spec.pdf",
        projectId,
      });

      mockPrisma.project.findFirst.mockResolvedValue({
        id: projectId,
        organizationId: orgA,
        members: [
          { userId: memberUserA, role: ProjectMemberRole.MEMBER },
        ],
      });

      const res = await request(app)
        .get(`/uploads/${fileId}/download`)
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(200);
      expect(res.body.downloadUrl).toContain("https://zyoris-bucket.s3.amazonaws.com");
    });

    it("should reject downloading an archived attachment (400)", async () => {
      const attachmentId = "att_archived_1";

      mockPrisma.attachment.findFirst.mockResolvedValue({
        id: attachmentId,
        organizationId: orgA,
        fileUploadId: "file_123",
        entityType: AttachmentTargetType.PROJECT,
        entityId: "proj_1",
        isArchived: true,
        fileUpload: {
          id: "file_123",
          organizationId: orgA,
          s3Key: "uploads/org_sec_alpha/file_123.pdf",
          fileName: "file_123.pdf",
          fileType: "application/pdf",
          fileSize: 1024,
        },
      });

      mockPrisma.project.findFirst.mockResolvedValue({
        id: "proj_1",
        organizationId: orgA,
        members: [{ userId: memberUserA, role: ProjectMemberRole.MEMBER }],
      });

      const res = await request(app)
        .get(`/attachments/${attachmentId}/download`)
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/archived/i);
    });

    it("should reject previewing an archived attachment (400)", async () => {
      const attachmentId = "att_archived_2";

      mockPrisma.attachment.findFirst.mockResolvedValue({
        id: attachmentId,
        organizationId: orgA,
        fileUploadId: "file_456",
        entityType: AttachmentTargetType.PROJECT,
        entityId: "proj_1",
        isArchived: true,
        fileUpload: {
          id: "file_456",
          organizationId: orgA,
          s3Key: "uploads/org_sec_alpha/file_456.png",
          fileName: "file_456.png",
          fileType: "image/png",
          fileSize: 2048,
        },
      });

      mockPrisma.project.findFirst.mockResolvedValue({
        id: "proj_1",
        organizationId: orgA,
        members: [{ userId: memberUserA, role: ProjectMemberRole.MEMBER }],
      });

      const res = await request(app)
        .get(`/attachments/${attachmentId}/preview`)
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/archived/i);
    });
  });

  describe("2. Database Import & Mutation Isolation", () => {
    it("should forbid VIEWER role from accessing import preview (403)", async () => {
      const res = await request(app)
        .post("/workspace/databases/cjld2cjxh0000qzrmn831i7rn/import/preview")
        .set("Authorization", `Bearer ${tokenViewerA}`)
        .send({ data: [{ name: "Alice", score: 100 }] });

      expect(res.status).toBe(403);
    });

    it("should reject import preview if database belongs to another organization (404)", async () => {
      mockPrisma.workspaceDatabase.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .post("/workspace/databases/cjld2cjxh0000qzrmn831i7rn/import/preview")
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ data: [{ name: "Alice", score: 100 }] });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/not found or belongs to another organization/i);
    });

    it("should reject import commit if database belongs to another organization (404)", async () => {
      mockPrisma.workspaceDatabase.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .post("/workspace/databases/cjld2cjxh0000qzrmn831i7rn/import/commit")
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({
          schema: { name: "TEXT" },
          rows: [{ name: "Alice" }],
        });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/not found or belongs to another organization/i);
    });

    it("should reject bulkUpsertRows when row ID does not belong to the target database and organization (404)", async () => {
      mockPrisma.workspaceDatabase.findFirst.mockResolvedValue({
        id: "db_target_1",
        organizationId: orgA,
      });

      // Target database only has row_1, but caller attempts to update row_stolen_from_org_b
      mockPrisma.databaseRow.findMany.mockResolvedValue([
        { id: "row_1" },
      ]);

      await expect(
        workspaceDatabaseService.bulkUpsertRows(
          "db_target_1",
          [{ id: "row_stolen_from_org_b", data: { hacked: true } }],
          orgA
        )
      ).rejects.toThrow(/not found in this database/i);
    });

    it("should reject reorderBlocks when block ID does not belong to the target page and organization (404)", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValue({
        id: "page_target_1",
        organizationId: orgA,
      });

      // Target page only has block_1, caller sends block_2 from another tenant
      mockPrisma.workspaceBlock.findMany.mockResolvedValue([
        { id: "block_1" },
      ]);

      await expect(
        workspaceBlockService.reorderBlocks(
          "page_target_1",
          [{ id: "block_foreign_tenant", position: 1 }],
          orgA
        )
      ).rejects.toThrow(/not found on this page/i);
    });
  });

  describe("3. CSV / Formula & Script Injection Protection", () => {
    it("should neutralize formula injection characters (=, +, -, @, \\t, \\r) in CSV", () => {
      const maliciousPayload = [
        { formula: "=cmd|' /C calc'!A0", safe: "normal text" },
        { formula: "+SUM(A1:A10)", safe: "value" },
        { formula: "@alert(1)", safe: "value" },
        { formula: "-2+3*cmd", safe: "value" },
      ];

      const csv = generateCSV(maliciousPayload, ["formula", "safe"]);
      expect(csv).toContain("'=cmd|' /C calc'!A0");
      expect(csv).toContain("'+SUM(A1:A10)");
      expect(csv).toContain("'@alert(1)");
      expect(csv).toContain("'-2+3*cmd");
    });

    it("should neutralize dangerous script protocols in escapeHtml", () => {
      const xssJs = 'javascript:alert("XSS")';
      const xssVb = 'vbscript:msgbox("XSS")';
      const xssData = 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==';

      expect(escapeHtml(xssJs)).toContain("javascript_blocked:");
      expect(escapeHtml(xssVb)).toContain("vbscript_blocked:");
      expect(escapeHtml(xssData)).toContain("data_blocked:");
    });
  });

  describe("4. Bounded Pagination & Resource Limits", () => {
    it("should bound TaskService.listTasks to max 100 limit", async () => {
      let capturedArgs: any;

      mockPrisma.task.findMany.mockImplementation(async (args: any) => {
        capturedArgs = args;
        return [];
      });

      await TaskService.listTasks(orgA, { limit: 500, page: 2 } as any);

      expect(capturedArgs.take).toBe(100);
      expect(capturedArgs.skip).toBe(100); // (2 - 1) * 100
    });

    it("should bound GET /projects to max 100 limit", async () => {
      mockPrisma.project.findMany.mockImplementation(async (args: any) => {
        return [{ id: "proj_1", name: "Alpha", _count: {} }];
      });

      const res = await request(app)
        .get("/projects?limit=9999&page=1")
        .set("Authorization", `Bearer ${tokenAdminA}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);

      const lastCall = mockPrisma.project.findMany.mock.calls[0][0];
      expect(lastCall.take).toBe(100);
      expect(lastCall.skip).toBe(0);
    });
  });

  describe("5. API Error Envelope & Secret Sanitization", () => {
    it("should not leak Prisma internal error code to client responses", async () => {
      // Simulate unique constraint conflict
      const prismaError: any = new Error("Unique constraint failed");
      prismaError.code = "P2002";
      prismaError.meta = { target: ["email"] };
      Object.setPrototypeOf(prismaError, require("@prisma/client").Prisma.PrismaClientKnownRequestError.prototype);

      mockPrisma.project.create.mockRejectedValue(prismaError);

      const res = await request(app)
        .post("/projects")
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ name: "Duplicate Project" });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe("DB_UNIQUE_CONSTRAINT");
      expect(res.body.details?.prismaCode).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain("P2002");
    });
  });

  describe("6. Transactional Integrity & Rollback Verification", () => {
    it("should rollback bulkUpdateTasks and reject if an operation inside transaction fails", async () => {
      // Mock existing tasks
      mockPrisma.task.findMany.mockResolvedValue([
        {
          id: "task_rb_1",
          assignedToId: "user_prev",
          title: "Task 1",
          status: "TODO",
          priority: "MEDIUM",
          dueDate: null,
        },
      ]);

      // Mock assignee relation check
      mockPrisma.user.findFirst.mockResolvedValue({ id: "user_new", organizationId: orgA });

      mockPrisma.task.updateMany.mockRejectedValue(new Error("Database write failed: connection abort"));

      await expect(
        TaskService.bulkUpdateTasks(
          orgA,
          {
            taskIds: ["task_rb_1"],
            assignedToId: "user_new",
          },
          adminUserA,
          null,
          "ADMIN"
        )
      ).rejects.toThrow("Database write failed: connection abort");

      expect(mockPrisma.task.updateMany).toHaveBeenCalled();
    });

    it("should rollback commitImport and abort if database row insertion fails", async () => {
      mockPrisma.workspaceDatabase.findFirst.mockResolvedValue({
        id: "cjld2cjxh0000qzrmn831i7rn",
        organizationId: orgA,
      });

      let propertyCreateCalled = false;
      mockPrisma.databaseProperty.createMany.mockImplementation(async () => {
        propertyCreateCalled = true;
        return { count: 1 };
      });

      // Row creation fails
      mockPrisma.databaseRow.createMany.mockRejectedValue(new Error("Disk full: row write failed"));

      await expect(
        workspaceImportService.commitImport(
          "cjld2cjxh0000qzrmn831i7rn",
          orgA,
          { name: DatabasePropertyType.TEXT },
          [{ name: "Alice" }]
        )
      ).rejects.toThrow("Disk full: row write failed");

      expect(propertyCreateCalled).toBe(true);
    });
  });
});
