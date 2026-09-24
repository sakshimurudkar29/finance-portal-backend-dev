import express from "express";
import request from "supertest";

const mockPageService = {
  serializePageContent: jest.fn(),
  getAiContext: jest.fn(),
  translatePage: jest.fn(),
  turnIntoWiki: jest.fn(),
};

const mockImportService = {
  previewPageImport: jest.fn(),
  commitPageImport: jest.fn(),
};

const mockPermissionService = {
  canEdit: jest.fn(),
  canView: jest.fn(),
};

jest.mock("../services/workspace/WorkspacePageService", () => ({ workspacePageService: mockPageService }));
jest.mock("../services/workspace/WorkspaceImportService", () => ({ workspaceImportService: mockImportService }));
jest.mock("../services/permission/centralizedPermission.service", () => ({ CentralizedPermissionService: mockPermissionService }));
jest.mock("../middleware/auth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    req.user = { userId: "user-1", role: "ADMIN", organizationId: "org-1", tokenType: "access" };
    next();
  }
}));

import { workspaceRouter } from "../routes/workspace";

const app = express();
app.use(express.json());
app.use((req: any, res: any, next: any) => {
  if (!req.user) {
    req.user = { userId: "user-1", role: "ADMIN", organizationId: "org-1", tokenType: "access" };
  }
  next();
});
app.use("/workspace", workspaceRouter);
app.use((err: any, req: any, res: any, next: any) => {
  console.error("Test Error Handler Caught:", err);
  if (err.statusCode) {
    res.status(err.statusCode).json({ success: false, error: err.message });
  } else {
    res.status(500).json({ success: false, error: err.message });
  }
});

describe("Workspace Page Actions APIs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Day 1: Content Import, Serialization & AI Context", () => {
    it("should preview page import", async () => {
      mockPermissionService.canEdit.mockResolvedValue(true);
      mockImportService.previewPageImport.mockResolvedValue({ preview: true, blockCount: 1, blocks: [] });

      const res = await request(app)
        .post("/workspace/pages/clxyz1234abcd/import/preview")
        .send({ content: "# Title", format: "markdown" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPermissionService.canEdit).toHaveBeenCalledWith(expect.objectContaining({ targetId: "clxyz1234abcd" }));
      expect(mockImportService.previewPageImport).toHaveBeenCalledWith("# Title", "markdown");
    });

    it("should commit page import", async () => {
      mockPermissionService.canEdit.mockResolvedValue(true);
      mockImportService.commitPageImport.mockResolvedValue({ success: true, blocksCreated: 2 });

      const res = await request(app)
        .post("/workspace/pages/clxyz1234abcd/import/commit")
        .send({ content: "Some content", format: "text" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPermissionService.canEdit).toHaveBeenCalledWith(expect.objectContaining({ targetId: "clxyz1234abcd" }));
      expect(mockImportService.commitPageImport).toHaveBeenCalledWith("clxyz1234abcd", "org-1", "Some content", "text");
    });

    it("should reject import if no permission", async () => {
      mockPermissionService.canEdit.mockResolvedValue(false);

      const res = await request(app)
        .post("/workspace/pages/clxyz1234abcd/import/preview")
        .send({ content: "# Title", format: "markdown" });

      expect(res.status).toBe(403);
    });

    it("should serialize page content", async () => {
      mockPermissionService.canView.mockResolvedValue(true);
      mockPageService.serializePageContent.mockResolvedValue({ markdown: "# Page", blocks: [] });

      const res = await request(app).get("/workspace/pages/clxyz1234abcd/content");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPermissionService.canView).toHaveBeenCalledWith(expect.objectContaining({ targetId: "clxyz1234abcd" }));
      expect(mockPageService.serializePageContent).toHaveBeenCalledWith("clxyz1234abcd", "org-1");
    });

    it("should return AI context", async () => {
      mockPermissionService.canView.mockResolvedValue(true);
      mockPageService.getAiContext.mockResolvedValue({ content: "Context", contextId: "clxyz1234abcd" });

      const res = await request(app).get("/workspace/pages/clxyz1234abcd/ai-context");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPermissionService.canView).toHaveBeenCalledWith(expect.objectContaining({ targetId: "clxyz1234abcd" }));
      expect(mockPageService.getAiContext).toHaveBeenCalledWith("clxyz1234abcd", "org-1");
    });
  });

  describe("Day 2: Translation, Wiki Conversion, Permissions", () => {
    it("should translate page", async () => {
      mockPermissionService.canEdit.mockResolvedValue(true);
      mockPageService.translatePage.mockResolvedValue({ title: "Título", blocks: [] });

      const res = await request(app)
        .post("/workspace/pages/clxyz1234abcd/translate")
        .send({ targetLanguage: "es" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPermissionService.canEdit).toHaveBeenCalledWith(expect.objectContaining({ targetId: "clxyz1234abcd" }));
      expect(mockPageService.translatePage).toHaveBeenCalledWith("clxyz1234abcd", "org-1", "es");
    });

    it("should fail translation if no permission", async () => {
      mockPermissionService.canEdit.mockResolvedValue(false);

      const res = await request(app)
        .post("/workspace/pages/clxyz1234abcd/translate")
        .send({ targetLanguage: "es" });

      expect(res.status).toBe(403);
    });

    it("should convert to wiki", async () => {
      mockPermissionService.canEdit.mockResolvedValue(true);
      mockPageService.turnIntoWiki.mockResolvedValue({ id: "clxyz1234abcd", settings: { isWiki: true } });

      const res = await request(app).post("/workspace/pages/clxyz1234abcd/wiki");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPermissionService.canEdit).toHaveBeenCalledWith(expect.objectContaining({ targetId: "clxyz1234abcd" }));
      expect(mockPageService.turnIntoWiki).toHaveBeenCalledWith("clxyz1234abcd", "org-1");
    });
  });
});
