import request from "supertest";
import { app } from "../src/app";
import { LeadStatus } from "@prisma/client";
import { prisma } from "../src/lib/prisma";

jest.mock("../src/lib/prisma", () => ({
  prisma: {
    lead: {
      findUnique: jest.fn().mockResolvedValue({ id: "lead-123" }),
      create: jest.fn(),
      delete: jest.fn(),
    },
    leadActivity: {
      create: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn(),
    },
  },
}));

jest.mock("../src/middleware/auth", () => ({
  ...jest.requireActual("../src/middleware/auth"),
  authenticate: (req: any, res: any, next: any) => {
    req.user = {
      userId: "test-user",
      role: "ADMIN",
      organizationId: "org-1",
    };
    next();
  },
  requireAuth: (req: any, res: any, next: any) => next(),
  requireOrganization: (req: any, res: any, next: any) => next(),
  requireRole: (roles: string[]) => (req: any, res: any, next: any) => next(),
}));

describe("Day 5 Intent Signals & Identity Resolution API Tests", () => {
  const testLeadId = "lead-123";

  it("should ingest an intent signal successfully (201 Created)", async () => {
    const res = await request(app)
      .post(`/leads/${testLeadId}/signals`)
      .send({
        sourceText: "example.com/pricing",
        sourceType: "WEBSITE",
        score: 85,
      });

    expect(res.status).toBe(201);
  });

  it("should link a session successfully when consentGranted is true (200 OK)", async () => {
    const res = await request(app)
      .post("/leads/sessions/link")
      .send({
        sessionId: "anon-sess-999",
        leadId: testLeadId,
        consentGranted: true,
      });

    expect(res.status).toBe(200);
  });

  it("should fail to link a session when consentGranted is false (400 Bad Request)", async () => {
    const res = await request(app)
      .post("/leads/sessions/link")
      .send({
        sessionId: "anon-sess-999",
        leadId: testLeadId,
        consentGranted: false,
      });

    expect(res.status).toBe(400);
  });
});

