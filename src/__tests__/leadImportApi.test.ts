import request from "supertest";
import * as XLSX from "xlsx";

let currentUserRole = "ADMIN";
let currentUserOrg = "org_a";

// Mock auth middleware for isolated HTTP testing
jest.mock("../middleware/auth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Missing or malformed authorization header." });
    }
    const token = auth.replace("Bearer ", "");
    if (token === "viewer_token") {
      req.user = { userId: "user_viewer", organizationId: currentUserOrg, role: "VIEWER" };
    } else if (token === "org_b_token") {
      req.user = { userId: "user_org_b", organizationId: "org_b", role: "ADMIN" };
    } else {
      req.user = { userId: "user_admin", organizationId: currentUserOrg, role: currentUserRole };
    }
    next();
  },
  requireOrganization: (req: any, res: any, next: any) => {
    if (!req.user?.organizationId) {
      return res.status(400).json({ message: "Invalid organization." });
    }
    next();
  },
  requireRole: () => () => (req: any, res: any, next: any) => next(),
  signAccessToken: jest.fn(),
}));

// Mock socket.io
jest.mock("../lib/socket", () => ({
  initSocket: jest.fn(),
  getIO: () => ({
    to: jest.fn().mockReturnValue({ emit: jest.fn() }),
    emit: jest.fn(),
  }),
}));

// Mock S3
jest.mock("../lib/s3", () => ({
  uploadFileToS3: jest.fn().mockResolvedValue({
    s3Key: "uploads/test.csv",
    s3Url: "https://s3.amazonaws.com/bucket/uploads/test.csv",
  }),
  getS3SignedDownloadUrl: jest.fn().mockResolvedValue("https://s3.amazonaws.com/bucket/download"),
}));

import { AppError } from "../shared/error";

// Mock lead import service
jest.mock("../services/import/leadImport.service", () => ({
  createLeadImport: jest.fn().mockResolvedValue({ jobId: "mock-job-123" }),
  getLeadImportStatus: jest.fn().mockImplementation(({ jobId, organizationId }) => {
    if (organizationId === "org_b" && jobId === "mock-job-123") {
      throw AppError.notFound("Import job not found.");
    }
    return Promise.resolve({
      id: jobId,
      status: "PROCESSING",
      totalRows: 10,
      processedRows: 5,
      successRows: 5,
      failedRows: 0,
      progress: 50,
      errorCsvPath: null,
      startedAt: new Date(),
      completedAt: null,
    });
  }),
  getLeadImportErrorFile: jest.fn().mockResolvedValue("uploads/import-errors/mock-job-123.csv"),
}));

import app from "../app";

describe("Lead Import HTTP API Endpoints", () => {
  beforeEach(() => {
    currentUserRole = "ADMIN";
    currentUserOrg = "org_a";
  });

  it("rejects unauthenticated requests with 401", async () => {
    const res = await request(app)
      .post("/leads/import")
      .attach("file", Buffer.from("name,email\nTest,test@example.com"), "leads.csv");

    expect(res.status).toBe(401);
  });

  it("enforces RBAC and rejects VIEWER role with 403 Forbidden", async () => {
    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", "Bearer viewer_token")
      .attach("file", Buffer.from("name,email\nTest,test@example.com"), "leads.csv");

    expect(res.status).toBe(403);
    expect(res.body.message).toContain("permission");
  });

  it("rejects requests missing an attached file with 400 Bad Request", async () => {
    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", "Bearer admin_token");

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/required/i);
  });

  it("rejects unsupported file formats (e.g. .pdf or .exe) with 400 Bad Request", async () => {
    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", "Bearer admin_token")
      .attach("file", Buffer.from("%PDF-1.4..."), "document.pdf");

    expect(res.status).toBe(400);
    expect(res.body.message).toContain("Only CSV, XLSX, or XLS files are allowed");
  });

  it("accepts valid CSV file with ADMIN role and starts import job (202 Accepted)", async () => {
    const csvData =
      "name,email,company,industry,territory,product,budget\n" +
      "Test User,test_user_import@test.com,Acme,SaaS,Global,CRM,10000\n";

    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", "Bearer admin_token")
      .attach("file", Buffer.from(csvData), "leads.csv");

    expect(res.status).toBe(202);
    expect(res.body.success).toBe(true);
    expect(res.body.jobId).toBe("mock-job-123");
    expect(res.body.message).toContain("started successfully");
  });

  it("accepts valid XLSX Excel spreadsheet with ADMIN role and starts import job (202 Accepted)", async () => {
    const ws = XLSX.utils.json_to_sheet([
      {
        "Full Name": "Excel Lead",
        "Email Address": "excel_lead@test.com",
        "Company Name": "Excel Corp",
      },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Leads");
    const excelBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    const res = await request(app)
      .post("/leads/import")
      .set("Authorization", "Bearer admin_token")
      .attach("file", excelBuffer, {
        filename: "leads.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });

    expect(res.status).toBe(202);
    expect(res.body.success).toBe(true);
    expect(res.body.jobId).toBe("mock-job-123");
  });

  it("returns job progress status on GET /leads/import/:jobId", async () => {
    const res = await request(app)
      .get("/leads/import/mock-job-123")
      .set("Authorization", "Bearer admin_token");

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe("mock-job-123");
    expect(res.body.data.status).toBe("PROCESSING");
    expect(res.body.data.progress).toBe(50);
  });

  it("enforces organization isolation: Org B cannot access Org A import job", async () => {
    const resB = await request(app)
      .get("/leads/import/mock-job-123")
      .set("Authorization", "Bearer org_b_token");

    expect(resB.status).toBe(404);
  });
});
