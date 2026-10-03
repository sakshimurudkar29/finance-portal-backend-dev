import express from "express";
import request from "supertest";
import * as jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";

jest.mock("../lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn().mockImplementation(({ where }) => {
        if (where.id === "user-normal") return Promise.resolve({ isActive: true, isSuspended: false, organizationId: "org-1", role: "USER" });
        if (where.id === "user-admin") return Promise.resolve({ isActive: true, isSuspended: false, organizationId: "org-1", role: "ADMIN" });
        if (where.id === "user-admin-b") return Promise.resolve({ isActive: true, isSuspended: false, organizationId: "org-b", role: "ADMIN" });
        return Promise.resolve(null);
      })
    },
    organization: {
      findFirst: jest.fn().mockResolvedValue({ id: "org-1" })
    }
  }
}));

import { ingestionRouter } from "../routes/ingestion";
import { requireAuth, requireOrganization, requireRole } from "../middleware/auth";
import { errorHandler } from "../middleware/errorHandler";

const testApp = express();
testApp.use(express.json());
testApp.use("/ingestion", requireAuth, requireOrganization, requireRole(["ADMIN", "DEVELOPER"]), ingestionRouter);
testApp.use(errorHandler);

const generateToken = (payload: any, expiresIn: number = 7200) => {
  return jwt.sign({ ...payload, tokenType: "access" }, JWT_SECRET, { expiresIn });
};

describe("Lead Ingestion Center Security Tests (Issues 6 & 7)", () => {
  
  it("Test Angle 1 (Normal User): should return 403 Forbidden", async () => {
    const token = generateToken({ userId: "user-normal", role: "USER", organizationId: "org-1" });
    const res = await request(testApp).post("/ingestion/run").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it("Test Angle 2 (Authorized Admin): should return 200 OK (or not 401/403 if it passes auth)", async () => {
    const token = generateToken({ userId: "user-admin", role: "ADMIN", organizationId: "org-1" });
    const res = await request(testApp).post("/ingestion/run").set("Authorization", `Bearer ${token}`);
    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(403);
  });

  it("Test Angle 3 (Expired Session): should return 401 Unauthorized", async () => {
    const token = generateToken({ userId: "user-admin", role: "ADMIN", organizationId: "org-1" }, -3600);
    const res = await request(testApp).post("/ingestion/run").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("Test Angle 4 (Cross-Org Check): should process with its own org", async () => {
    const token = generateToken({ userId: "user-admin-b", role: "ADMIN", organizationId: "org-b" });
    const res = await request(testApp).post("/ingestion/run").set("Authorization", `Bearer ${token}`);
    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(403);
  });

});
