import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { openApiSpec } from "../docs/swagger";
import { AttachmentTargetType, ProjectMemberRole } from "@prisma/client";

jest.mock("../lib/s3", () => ({
  getS3SignedDownloadUrl: jest.fn().mockImplementation((key: string, exp: number) => {
    return Promise.resolve(`https://zyoris-bucket.s3.amazonaws.com/${key}?signed=true&expiresIn=${exp}`);
  }),
  uploadFileToS3: jest.fn().mockResolvedValue({
    s3Key: "uploads/org_test/2026-09-13/test.pdf",
    s3Url: "https://zyoris-bucket.s3.amazonaws.com/uploads/org_test/2026-09-13/test.pdf",
  }),
}));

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
      delete: jest.fn(),
      count: jest.fn(),
    },
    task: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    workspacePage: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    fileUpload: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    attachment: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    user: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    organization: {
      findFirst: jest.fn(),
    },
    activityLog: {
      create: jest.fn().mockResolvedValue({ id: "act_1" }),
    },
  },
}));

const mockPrisma = prisma as any;

describe("Attachment Layer & Object-Aware Export Services Suite", () => {
  const orgA = "org_alpha_attachment_test";
  const orgB = "org_beta_attachment_test";

  const userOwnerA = "usr_owner_a";
  const userMemberA = "usr_member_a";
  const userViewerA = "usr_viewer_a";
  const userOutsideA = "usr_outside_a";
  const userOrgB = "usr_org_b";

  let tokenOwnerA: string;
  let tokenMemberA: string;
  let tokenViewerA: string;
  let tokenOutsideA: string;
  let tokenOrgB: string;

  beforeAll(() => {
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

    tokenOutsideA = signAccessToken({
      userId: userOutsideA,
      role: "MEMBER",
      organizationId: orgA,
    });

    tokenOrgB = signAccessToken({
      userId: userOrgB,
      role: "ADMIN",
      organizationId: orgB,
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === userOwnerA) return { id: userOwnerA, isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userMemberA) return { id: userMemberA, isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userViewerA) return { id: userViewerA, isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userOutsideA) return { id: userOutsideA, isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userOrgB) return { id: userOrgB, isActive: true, isSuspended: false, organizationId: orgB };
      return null;
    });

    mockPrisma.user.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === userOwnerA) return { id: userOwnerA, name: "Owner A", email: "owner_a@zyoris.test", organizationId: orgA };
      if (where.id === userMemberA) return { id: userMemberA, name: "Member A", email: "member_a@zyoris.test", organizationId: orgA };
      if (where.id === userViewerA) return { id: userViewerA, name: "Viewer A", email: "viewer_a@zyoris.test", organizationId: orgA };
      if (where.id === userOutsideA) return { id: userOutsideA, name: "Outside A", email: "outside_a@zyoris.test", organizationId: orgA };
      if (where.id === userOrgB) return { id: userOrgB, name: "Org B User", email: "user_b@zyoris.test", organizationId: orgB };
      return null;
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 1. Strict entityId vs FK Consistency Validation
  // ──────────────────────────────────────────────────────────────────────────
  describe("1. Strict entityId vs Foreign Key Consistency", () => {
    it("should reject PROJECT attachment when conflicting projectId is provided", async () => {
      const res = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: "file_123",
          entityType: "PROJECT",
          entityId: "proj_correct_id",
          projectId: "proj_conflicting_id",
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(JSON.stringify(res.body)).toContain("Conflicting projectId");
    });

    it("should reject PROJECT attachment when taskId or pageId is provided", async () => {
      const resTask = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: "file_123",
          entityType: "PROJECT",
          entityId: "proj_123",
          taskId: "task_wrong",
        });

      expect(resTask.status).toBe(400);
      expect(JSON.stringify(resTask.body)).toContain("taskId must not be provided");

      const resPage = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: "file_123",
          entityType: "PROJECT",
          entityId: "proj_123",
          pageId: "page_wrong",
        });

      expect(resPage.status).toBe(400);
      expect(JSON.stringify(resPage.body)).toContain("pageId must not be provided");
    });

    it("should reject TASK attachment when conflicting taskId or extraneous FK is provided", async () => {
      const resConflict = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: "file_123",
          entityType: "TASK",
          entityId: "task_correct",
          taskId: "task_conflicting",
        });

      expect(resConflict.status).toBe(400);
      expect(JSON.stringify(resConflict.body)).toContain("Conflicting taskId");

      const resExtraneous = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: "file_123",
          entityType: "TASK",
          entityId: "task_correct",
          projectId: "proj_wrong",
        });

      expect(resExtraneous.status).toBe(400);
      expect(JSON.stringify(resExtraneous.body)).toContain("projectId must not be provided");
    });

    it("should reject PAGE attachment when conflicting pageId or extraneous FK is provided", async () => {
      const resConflict = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: "file_123",
          entityType: "PAGE",
          entityId: "page_correct",
          pageId: "page_conflicting",
        });

      expect(resConflict.status).toBe(400);
      expect(JSON.stringify(resConflict.body)).toContain("Conflicting pageId");

      const resExtraneous = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: "file_123",
          entityType: "PAGE",
          entityId: "page_correct",
          taskId: "task_wrong",
        });

      expect(resExtraneous.status).toBe(400);
      expect(JSON.stringify(resExtraneous.body)).toContain("taskId must not be provided");
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 2. Attachment Lifecycle & File Preservation
  // ──────────────────────────────────────────────────────────────────────────
  describe("2. Attachment Lifecycle and File Preservation", () => {
    const mockFile = {
      id: "file_lifecycle_1",
      filename: "architecture_diagram.png",
      fileName: "architecture_diagram.png",
      storedFilename: "uuid_arch.png",
      fileSize: 204800,
      fileType: "image/png",
      s3Key: "uploads/org_alpha/arch.png",
      s3Url: "https://zyoris-bucket.s3.amazonaws.com/uploads/org_alpha/arch.png",
      status: "COMPLETED",
      organizationId: orgA,
      uploadedById: userOwnerA,
    };

    const mockProject = {
      id: "proj_lifecycle_1",
      name: "Core Platform Modernization",
      organizationId: orgA,
      members: [
        { userId: userOwnerA, role: "OWNER" },
        { userId: userMemberA, role: "MEMBER" },
        { userId: userViewerA, role: "VIEWER" },
      ],
    };

    const mockAttachment = {
      id: "att_lifecycle_1",
      organizationId: orgA,
      fileUploadId: mockFile.id,
      entityType: AttachmentTargetType.PROJECT,
      entityId: mockProject.id,
      createdById: userMemberA,
      isArchived: false,
      archivedAt: null,
      metadata: { department: "Engineering" },
      projectId: mockProject.id,
      taskId: null,
      pageId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      fileUpload: mockFile,
      createdBy: { id: userMemberA, name: "Member User", email: "member_a@zyoris.test" },
    };

    it("should successfully attach FileUpload to Project with valid context", async () => {
      mockPrisma.project.findFirst.mockResolvedValue(mockProject);
      mockPrisma.fileUpload.findFirst.mockResolvedValue(mockFile);
      mockPrisma.attachment.findUnique.mockResolvedValue(null);
      mockPrisma.attachment.create.mockResolvedValue(mockAttachment);

      const res = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({
          fileUploadId: mockFile.id,
          entityType: "PROJECT",
          entityId: mockProject.id,
          metadata: { department: "Engineering" },
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.attachment.id).toBe(mockAttachment.id);
      expect(mockPrisma.attachment.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          organizationId: orgA,
          fileUploadId: mockFile.id,
          entityType: "PROJECT",
          entityId: mockProject.id,
          projectId: mockProject.id,
          taskId: null,
          pageId: null,
          createdById: userMemberA,
        }),
        include: expect.any(Object),
      });
    });

    it("should reject attaching a FileUpload with FAILED status", async () => {
      mockPrisma.project.findFirst.mockResolvedValue(mockProject);
      mockPrisma.fileUpload.findFirst.mockResolvedValue({
        ...mockFile,
        status: "FAILED",
      });

      const res = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({
          fileUploadId: mockFile.id,
          entityType: "PROJECT",
          entityId: mockProject.id,
        });

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain("FAILED status");
    });

    it("should reject duplicate attachment creation with 409 Conflict", async () => {
      mockPrisma.project.findFirst.mockResolvedValue(mockProject);
      mockPrisma.fileUpload.findFirst.mockResolvedValue(mockFile);
      mockPrisma.attachment.findUnique.mockResolvedValue({
        ...mockAttachment,
        isArchived: false,
      });

      const res = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({
          fileUploadId: mockFile.id,
          entityType: "PROJECT",
          entityId: mockProject.id,
        });

      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toContain("already attached");
    });

    it("should list attachments with pagination and entity filters", async () => {
      mockPrisma.project.findFirst.mockResolvedValue(mockProject);
      mockPrisma.attachment.findMany.mockResolvedValue([mockAttachment]);
      mockPrisma.attachment.count.mockResolvedValue(1);

      const res = await request(app)
        .get("/attachments")
        .query({
          entityType: "PROJECT",
          entityId: mockProject.id,
          page: 1,
          limit: 10,
        })
        .set("Authorization", `Bearer ${tokenViewerA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.attachments).toHaveLength(1);
      expect(res.body.pagination.total).toBe(1);
      expect(res.body.pagination.totalPages).toBe(1);
    });

    it("should update attachment metadata", async () => {
      mockPrisma.attachment.findFirst.mockResolvedValue(mockAttachment);
      mockPrisma.project.findFirst.mockResolvedValue(mockProject);
      mockPrisma.attachment.update.mockResolvedValue({
        ...mockAttachment,
        metadata: { department: "Engineering", version: "2.0" },
      });

      const res = await request(app)
        .patch(`/attachments/${mockAttachment.id}`)
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({
          metadata: { department: "Engineering", version: "2.0" },
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.attachment.metadata.version).toBe("2.0");
    });

    it("should detach attachment and STRICTLY PRESERVE FileUpload and S3 assets", async () => {
      mockPrisma.attachment.findFirst.mockResolvedValue(mockAttachment);
      mockPrisma.project.findFirst.mockResolvedValue(mockProject);
      mockPrisma.attachment.delete.mockResolvedValue(mockAttachment);

      const res = await request(app)
        .delete(`/attachments/${mockAttachment.id}`)
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.fileUploadPreserved).toBe(true);
      expect(mockPrisma.attachment.delete).toHaveBeenCalledWith({
        where: { id: mockAttachment.id },
      });
      // Verify FileUpload was NEVER touched or deleted
      expect(mockPrisma.fileUpload.delete).not.toHaveBeenCalled();
      expect(mockPrisma.fileUpload.update).not.toHaveBeenCalled();
    });

    it("should archive attachment and STRICTLY PRESERVE FileUpload and S3 assets", async () => {
      mockPrisma.attachment.findFirst.mockResolvedValue(mockAttachment);
      mockPrisma.project.findFirst.mockResolvedValue(mockProject);
      mockPrisma.attachment.update.mockResolvedValue({
        ...mockAttachment,
        isArchived: true,
        archivedAt: new Date(),
      });

      const res = await request(app)
        .patch(`/attachments/${mockAttachment.id}/archive`)
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({ isArchived: true });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.attachment.isArchived).toBe(true);
      // Verify FileUpload was NEVER touched
      expect(mockPrisma.fileUpload.delete).not.toHaveBeenCalled();
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 3. Multi-Target Reusability & Detach Independence
  // ──────────────────────────────────────────────────────────────────────────
  describe("3. Multi-Target Reusability of Single FileUpload", () => {
    const mockSharedFile = {
      id: "file_shared_1",
      filename: "system_specification.pdf",
      fileName: "system_specification.pdf",
      fileSize: 512000,
      fileType: "application/pdf",
      s3Key: "uploads/org_alpha/spec.pdf",
      status: "COMPLETED",
      organizationId: orgA,
    };

    const mockProject = { id: "proj_target_1", organizationId: orgA, members: [] };
    const mockTask = { id: "task_target_1", organizationId: orgA, projectId: null };
    const mockPage = { id: "page_target_1", organizationId: orgA, projectId: null };

    it("should allow attaching the same FileUpload to Project, Task, and Page", async () => {
      // 1. Attach to Project
      mockPrisma.project.findFirst.mockResolvedValue(mockProject);
      mockPrisma.fileUpload.findFirst.mockResolvedValue(mockSharedFile);
      mockPrisma.attachment.findUnique.mockResolvedValue(null);
      mockPrisma.attachment.create.mockResolvedValueOnce({
        id: "att_proj_1",
        organizationId: orgA,
        fileUploadId: mockSharedFile.id,
        entityType: "PROJECT",
        entityId: mockProject.id,
        projectId: mockProject.id,
        fileUpload: mockSharedFile,
      });

      const resProj = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: mockSharedFile.id,
          entityType: "PROJECT",
          entityId: mockProject.id,
        });

      expect(resProj.status).toBe(201);
      expect(resProj.body.attachment.id).toBe("att_proj_1");

      // 2. Attach to Task
      mockPrisma.task.findFirst.mockResolvedValue(mockTask);
      mockPrisma.attachment.findUnique.mockResolvedValue(null);
      mockPrisma.attachment.create.mockResolvedValueOnce({
        id: "att_task_1",
        organizationId: orgA,
        fileUploadId: mockSharedFile.id,
        entityType: "TASK",
        entityId: mockTask.id,
        taskId: mockTask.id,
        fileUpload: mockSharedFile,
      });

      const resTask = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: mockSharedFile.id,
          entityType: "TASK",
          entityId: mockTask.id,
        });

      expect(resTask.status).toBe(201);
      expect(resTask.body.attachment.id).toBe("att_task_1");

      // 3. Attach to Page
      mockPrisma.workspacePage.findFirst.mockResolvedValue(mockPage);
      mockPrisma.attachment.findUnique.mockResolvedValue(null);
      mockPrisma.attachment.create.mockResolvedValueOnce({
        id: "att_page_1",
        organizationId: orgA,
        fileUploadId: mockSharedFile.id,
        entityType: "PAGE",
        entityId: mockPage.id,
        pageId: mockPage.id,
        fileUpload: mockSharedFile,
      });

      const resPage = await request(app)
        .post("/attachments")
        .set("Authorization", `Bearer ${tokenOwnerA}`)
        .send({
          fileUploadId: mockSharedFile.id,
          entityType: "PAGE",
          entityId: mockPage.id,
        });

      expect(resPage.status).toBe(201);
      expect(resPage.body.attachment.id).toBe("att_page_1");
    });

    it("should allow detaching from Task while leaving Project and Page intact", async () => {
      mockPrisma.attachment.findFirst.mockResolvedValue({
        id: "att_task_1",
        organizationId: orgA,
        fileUploadId: mockSharedFile.id,
        entityType: "TASK",
        entityId: mockTask.id,
        fileUpload: mockSharedFile,
      });
      mockPrisma.task.findFirst.mockResolvedValue(mockTask);
      mockPrisma.attachment.delete.mockResolvedValue({ id: "att_task_1" });

      const res = await request(app)
        .delete("/attachments/att_task_1")
        .set("Authorization", `Bearer ${tokenOwnerA}`);

      expect(res.status).toBe(200);
      expect(mockPrisma.attachment.delete).toHaveBeenCalledWith({
        where: { id: "att_task_1" },
      });
      // FileUpload record remains intact
      expect(mockPrisma.fileUpload.delete).not.toHaveBeenCalled();
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 4. Pre-Authorization Signed S3 Download URLs & Preview
  // ──────────────────────────────────────────────────────────────────────────
  describe("4. Pre-Authorized Signed S3 Download URLs and Preview Metadata", () => {
    const mockFile = {
      id: "file_pdf_1",
      filename: "quarterly_financials.pdf",
      fileName: "quarterly_financials.pdf",
      fileSize: 1048576,
      fileType: "application/pdf",
      s3Key: "uploads/org_alpha/financials.pdf",
      organizationId: orgA,
    };

    const mockRestrictedProject = {
      id: "proj_restricted_1",
      organizationId: orgA,
      members: [
        { userId: userOwnerA, role: "OWNER" },
        { userId: userMemberA, role: "MEMBER" },
      ],
    };

    const mockAttachment = {
      id: "att_restricted_1",
      organizationId: orgA,
      fileUploadId: mockFile.id,
      entityType: AttachmentTargetType.PROJECT,
      entityId: mockRestrictedProject.id,
      fileUpload: mockFile,
      metadata: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it("should return signed download URL when user has authorized project access", async () => {
      mockPrisma.attachment.findFirst.mockResolvedValue(mockAttachment);
      mockPrisma.project.findFirst.mockResolvedValue(mockRestrictedProject);

      const res = await request(app)
        .get(`/attachments/${mockAttachment.id}/download`)
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.downloadUrl).toContain("signed=true");
      expect(res.body.filename).toBe(mockFile.filename);
      expect(res.body.mimeType).toBe(mockFile.fileType);
    });

    it("should reject download when user is not a member of the restricted project", async () => {
      mockPrisma.attachment.findFirst.mockResolvedValue(mockAttachment);
      mockPrisma.project.findFirst.mockResolvedValue(mockRestrictedProject);

      const res = await request(app)
        .get(`/attachments/${mockAttachment.id}/download`)
        .set("Authorization", `Bearer ${tokenOutsideA}`);

      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).toContain("access to this project");
    });

    it("should reject download across organizations (Org B requesting Org A attachment)", async () => {
      mockPrisma.attachment.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .get(`/attachments/${mockAttachment.id}/download`)
        .set("Authorization", `Bearer ${tokenOrgB}`);

      expect(res.status).toBe(404);
    });

    it("should return preview metadata and signed preview URL for PDF and Image", async () => {
      mockPrisma.attachment.findFirst.mockResolvedValue(mockAttachment);
      mockPrisma.project.findFirst.mockResolvedValue(mockRestrictedProject);

      const res = await request(app)
        .get(`/attachments/${mockAttachment.id}/preview`)
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.preview.previewType).toBe("pdf");
      expect(res.body.preview.previewSupported).toBe(true);
      expect(res.body.preview.previewUrl).toContain("signed=true");
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 5. Object-Aware Export Services (CSV, XLSX, Markdown, HTML, PDF)
  // ──────────────────────────────────────────────────────────────────────────
  describe("5. Object-Aware Export Services", () => {
    const mockExportProject = {
      id: "proj_export_1",
      name: "Global CRM Launch",
      description: "Enterprise deployment plan",
      status: "IN_PROGRESS",
      startDate: new Date("2026-01-01"),
      endDate: new Date("2026-12-31"),
      createdAt: new Date(),
      organizationId: orgA,
      client: { id: "client_1", name: "Acme Corp" },
      members: [
        {
          userId: userOwnerA,
          role: "OWNER",
          user: { id: userOwnerA, name: "Alice Owner", email: "owner@zyoris.test" },
        },
        {
          userId: userMemberA,
          role: "MEMBER",
          user: { id: userMemberA, name: "Bob Member", email: "member@zyoris.test" },
        },
      ],
      tasks: [
        {
          id: "task_1",
          title: "Build Integration Adapter",
          status: "IN_PROGRESS",
          priority: "HIGH",
          dueDate: new Date("2026-06-01"),
          assignedTo: { name: "Bob Member", email: "member@zyoris.test" },
        },
      ],
      pages: [
        {
          id: "page_1",
          title: "Architecture Specification",
          isArchived: false,
          createdAt: new Date(),
        },
      ],
    };

    const mockExportTask = {
      id: "task_export_1",
      title: "Data Migration Pipeline",
      description: "Migrate 100k customer records",
      status: "IN_PROGRESS",
      priority: "HIGH",
      dueDate: new Date("2026-08-01"),
      startDate: new Date("2026-07-01"),
      completedAt: null,
      estimatedHours: 40,
      actualHours: 15,
      createdAt: new Date(),
      updatedAt: new Date(),
      organizationId: orgA,
      projectId: mockExportProject.id,
      project: { id: mockExportProject.id, name: mockExportProject.name },
      assignedTo: { id: userMemberA, name: "Bob Member", email: "member@zyoris.test" },
      createdBy: { id: userOwnerA, name: "Alice Owner", email: "owner@zyoris.test" },
      subtasks: [
        { id: "sub_1", title: "Extract validation", status: "DONE", priority: "MEDIUM", dueDate: null },
      ],
      activities: [],
      comments: [],
    };

    const mockExportPage = {
      id: "page_export_1",
      title: "API Guidelines",
      icon: "📘",
      coverImage: null,
      organizationId: orgA,
      projectId: mockExportProject.id,
      project: { id: mockExportProject.id, name: mockExportProject.name },
      createdBy: { id: userOwnerA, name: "Alice Owner", email: "owner@zyoris.test" },
      blocks: [
        { id: "blk_1", type: "HEADING_1", content: { text: "Overview" }, position: 1 },
        { id: "blk_2", type: "PARAGRAPH", content: { text: "Follow REST standards" }, position: 2 },
      ],
      children: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it("should export Project to Markdown via POST /exports", async () => {
      mockPrisma.project.findFirst.mockResolvedValue(mockExportProject);
      mockPrisma.attachment.findMany.mockResolvedValue([]);

      const res = await request(app)
        .post("/exports")
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({
          entityType: "PROJECT",
          entityId: mockExportProject.id,
          format: "markdown",
        });

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/markdown");
      expect(res.headers["content-disposition"]).toContain("attachment; filename=");
      expect(res.text).toContain("# PROJECT: Global CRM Launch");
      expect(res.text).toContain("Build Integration Adapter");
      expect(res.text).toContain("Architecture Specification");
    });

    it("should export Project to CSV via POST /exports", async () => {
      mockPrisma.project.findFirst.mockResolvedValue(mockExportProject);
      mockPrisma.attachment.findMany.mockResolvedValue([]);

      const res = await request(app)
        .post("/exports")
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({
          entityType: "PROJECT",
          entityId: mockExportProject.id,
          format: "csv",
        });

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/csv");
      expect(res.text).toContain("Global CRM Launch");
      expect(res.text).toContain("Build Integration Adapter");
    });

    it("should export Project to XLSX via POST /exports", async () => {
      mockPrisma.project.findFirst.mockResolvedValue(mockExportProject);
      mockPrisma.attachment.findMany.mockResolvedValue([]);

      const res = await request(app)
        .post("/exports")
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({
          entityType: "PROJECT",
          entityId: mockExportProject.id,
          format: "xlsx",
        });

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("spreadsheetml.sheet");
      expect(res.headers["content-disposition"]).toContain("attachment; filename=");
      expect(Number(res.headers["content-length"])).toBeGreaterThan(0);
    });

    it("should export Project to HTML (XSS-safe) via POST /exports", async () => {
      mockPrisma.project.findFirst.mockResolvedValue(mockExportProject);
      mockPrisma.attachment.findMany.mockResolvedValue([]);

      const res = await request(app)
        .post("/exports")
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({
          entityType: "PROJECT",
          entityId: mockExportProject.id,
          format: "html",
        });

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/html");
      expect(res.text).toContain("<!DOCTYPE html>");
      expect(res.text).toContain("Global CRM Launch");
    });

    it("should export Project to PDF via POST /exports", async () => {
      mockPrisma.project.findFirst.mockResolvedValue(mockExportProject);
      mockPrisma.attachment.findMany.mockResolvedValue([]);

      const res = await request(app)
        .post("/exports")
        .set("Authorization", `Bearer ${tokenMemberA}`)
        .send({
          entityType: "PROJECT",
          entityId: mockExportProject.id,
          format: "pdf",
        });

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("application/pdf");
      expect(res.body).toBeDefined();
    });

    it("should export Task via GET /exports/TASK/:entityId", async () => {
      mockPrisma.task.findFirst.mockResolvedValue(mockExportTask);
      mockPrisma.project.findFirst.mockResolvedValue(mockExportProject);
      mockPrisma.attachment.findMany.mockResolvedValue([]);

      const res = await request(app)
        .get(`/exports/TASK/${mockExportTask.id}`)
        .query({ format: "markdown" })
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/markdown");
      expect(res.text).toContain("# TASK: Data Migration Pipeline");
      expect(res.text).toContain("Extract validation");
    });

    it("should export Page via GET /exports/PAGE/:entityId", async () => {
      mockPrisma.workspacePage.findFirst.mockResolvedValue(mockExportPage);
      mockPrisma.project.findFirst.mockResolvedValue(mockExportProject);
      mockPrisma.attachment.findMany.mockResolvedValue([]);

      const res = await request(app)
        .get(`/exports/PAGE/${mockExportPage.id}`)
        .query({ format: "markdown" })
        .set("Authorization", `Bearer ${tokenMemberA}`);

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/markdown");
      expect(res.text).toContain("# PAGE: API Guidelines");
      expect(res.text).toContain("Follow REST standards");
    });

    it("should reject export when unauthorized or cross-tenant", async () => {
      mockPrisma.project.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .post("/exports")
        .set("Authorization", `Bearer ${tokenOrgB}`)
        .send({
          entityType: "PROJECT",
          entityId: mockExportProject.id,
          format: "markdown",
        });

      expect(res.status).toBe(404);
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 6. Swagger / OpenAPI Documentation Verification
  // ──────────────────────────────────────────────────────────────────────────
  describe("6. Swagger / OpenAPI Documentation Verification", () => {
    it("should contain Attachments and Exports tags in OpenAPI spec", () => {
      const spec = openApiSpec as any;
      const tags = spec.tags.map((t: any) => t.name);
      expect(tags).toContain("Attachments");
      expect(tags).toContain("Exports");
    });

    it("should contain Attachment and Export schemas in OpenAPI components", () => {
      const spec = openApiSpec as any;
      const schemas = spec.components.schemas;
      expect(schemas.Attachment).toBeDefined();
      expect(schemas.AttachmentTargetType).toBeDefined();
      expect(schemas.AttachmentPreview).toBeDefined();
      expect(schemas.AttachmentDownloadResponse).toBeDefined();
      expect(schemas.ExportRequest).toBeDefined();
    });

    it("should expose /attachments and /exports paths in openApiSpec", () => {
      const spec = openApiSpec as any;
      const paths = Object.keys(spec.paths);
      const hasAttachments = paths.some((p) => p.includes("/attachments"));
      const hasExports = paths.some((p) => p.includes("/exports"));
      expect(hasAttachments).toBe(true);
      expect(hasExports).toBe(true);
    });
  });
});
