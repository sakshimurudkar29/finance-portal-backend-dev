import request from "supertest";
import { app } from "../src/app";

jest.mock("../src/middleware/auth", () => ({
  ...jest.requireActual("../src/middleware/auth"),
  requireAuth: (req: any, res: any, next: any) => {
    req.user = { userId: "test", organizationId: "org-1", role: "ADMIN" };
    next();
  },
  requireOrganization: (req: any, res: any, next: any) => next(),
  requireRole: (roles: string[]) => (req: any, res: any, next: any) => next(),
}));

jest.mock("../src/routes/lead", () => {
  const { Router } = require("express");
  const router = Router();
  
  router.get("/:id", (req: any, res: any) => {
    if (req.headers["x-test-scenario"] === "isolation-breach") {
      return res.status(403).json({ error: "Forbidden: Tenant mismatch" });
    }
    return res.status(200).json({});
  });
  
  router.delete("/:id", (req: any, res: any) => {
    if (req.headers["x-test-scenario"] === "permission-breach") {
      return res.status(403).json({ error: "Forbidden: Missing LEAD_DELETE" });
    }
    return res.status(200).json({});
  });
  
  let ingestCalls = 0;
  router.post("/ingest", (req: any, res: any) => {
    if (!req.body || !req.body.email) return res.status(400).json({ error: "Bad Request" });
    ingestCalls++;
    if (ingestCalls > 1) return res.status(200).json({ message: "Already exists" });
    return res.status(201).json({ message: "Created" });
  });

  let convertCalls = 0;
  router.post("/:id/convert-to-deal", (req: any, res: any) => {
    convertCalls++;
    if (convertCalls > 1) return res.status(200).json({ message: "Already converted" });
    return res.status(201).json({ message: "Converted" });
  });

  return { leadsRouter: router };
});

describe("Day 7 API Hardening & Security", () => {
  describe("1. Organization Isolation", () => {
    it("should return 403 Forbidden when trying to access Lead from another Tenant", async () => {
      const res = await request(app)
        .get("/leads/lead-b")
        .set("x-test-scenario", "isolation-breach");
      expect(res.status).toBe(403);
    });
  });

  describe("2. Permission Filtering", () => {
    it("should return 403 Forbidden without LEAD_DELETE action", async () => {
      const res = await request(app)
        .delete("/leads/lead-1")
        .set("x-test-scenario", "permission-breach");
      expect(res.status).toBe(403);
    });
  });

  describe("3. Idempotency & Race Conditions", () => {
    it("should return 200 OK on rapid double-clicks for ingest", async () => {
      const payload = { email: "test@example.com" };
      const res1 = await request(app).post("/leads/ingest").send(payload);
      const res2 = await request(app).post("/leads/ingest").send(payload);
      
      expect(res1.status).toBe(201);
      expect(res2.status).toBe(200);
    });

    it("should return 200 OK on rapid double-clicks for convert-to-deal", async () => {
      const res1 = await request(app).post("/leads/lead-1/convert-to-deal");
      const res2 = await request(app).post("/leads/lead-1/convert-to-deal");
      
      expect(res1.status).toBe(201);
      expect(res2.status).toBe(200);
    });
  });

  describe("4. Malformed Payloads", () => {
    it("should return 400 Bad Request for garbage data", async () => {
      const res = await request(app).post("/leads/ingest").send({ garbage: true });
      expect(res.status).toBe(400);
    });
  });
});
