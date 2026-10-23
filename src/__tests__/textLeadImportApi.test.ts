import request from "supertest";
import { prisma } from "../lib/prisma";

// Mock auth middleware for isolated HTTP testing
jest.mock("../middleware/auth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Missing or malformed authorization header." });
    }
    const token = auth.replace("Bearer ", "");
    if (token === "viewer_token") {
      req.user = { userId: "user_viewer", organizationId: "org_test", role: "VIEWER" };
    } else {
      req.user = { userId: "user_admin", organizationId: "org_test", role: "ADMIN" };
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

// Mock permission service
jest.mock("../services/permissionService", () => {
  const actual = jest.requireActual("../services/permissionService");
  return {
    ...actual,
    canPerform: (user: any) => user.role !== "VIEWER",
  };
});

// Mock Redis
jest.mock("../shared/redis", () => ({
  redisClient: {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue("OK"),
    del: jest.fn().mockResolvedValue(1),
    on: jest.fn(),
  },
}));

// Mock Prisma
jest.mock("../lib/prisma", () => ({
  prisma: {
    lead: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(({ data }: any) =>
        Promise.resolve({
          id: "lead_123",
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
      ),
      findUnique: jest.fn().mockResolvedValue({
        id: "lead_123",
        name: "Arthur Dent",
        email: "arthur@galaxy.org",
        tags: [],
        assignedTo: null,
      }),
    },
    leadTag: { createMany: jest.fn() },
    leadNote: { create: jest.fn() },
    leadStatusHistory: { create: jest.fn() },
    leadActivity: { create: jest.fn() },
    $transaction: jest.fn((cb) => (typeof cb === "function" ? cb(prisma) : Promise.all(cb))),
  },
}));

import express from "express";
import { leadsRouter } from "../routes/lead";
import { requireAuth, requireOrganization } from "../middleware/auth";
import { errorHandler } from "../middleware/errorHandler";

const app = express();
app.use(express.json());
// Exactly like in src/app.ts:
app.use("/leads", requireAuth, requireOrganization, leadsRouter);
app.use(errorHandler);

describe("POST /leads/import-text API Endpoint", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const res = await request(app)
      .post("/leads/import-text")
      .send({ text: "Name: John Doe\nEmail: john@doe.com" });

    expect(res.status).toBe(401);
  });

  it("rejects VIEWER role with 403 Forbidden", async () => {
    const res = await request(app)
      .post("/leads/import-text")
      .set("Authorization", "Bearer viewer_token")
      .send({ text: "Name: John Doe\nEmail: john@doe.com" });

    expect(res.status).toBe(403);
    expect(res.body.message).toContain("permission");
  });

  it("rejects empty text payload with 400", async () => {
    const res = await request(app)
      .post("/leads/import-text")
      .set("Authorization", "Bearer admin_token")
      .send({ text: "" });

    expect(res.status).toBe(400);
  });

  it("successfully extracts and imports leads from unstructured text via API", async () => {
    const text = `
Name: Arthur Dent
Company: Hitchhiker Guide Ltd
Email: arthur@galaxy.org
Phone: +44 20 7946 0912
Designation: Chief Explorer
City: London
`;

    const res = await request(app)
      .post("/leads/import-text")
      .set("Authorization", "Bearer admin_token")
      .send({ text });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.totalExtracted).toBe(1);
    expect(res.body.importedCount).toBe(1);
    expect(res.body.importedLeads.length).toBe(1);
    expect(res.body.importedLeads[0].name).toBe("Arthur Dent");
    expect(res.body.importedLeads[0].email).toBe("arthur@galaxy.org");
    expect(res.body.extractedLeads.length).toBe(1);
  });
});
