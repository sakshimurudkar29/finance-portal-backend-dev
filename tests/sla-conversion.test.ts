import request from "supertest";
import { app } from "../src/app";
import { prisma } from "../src/lib/prisma";

jest.mock("../src/lib/prisma", () => ({
  prisma: {
    lead: {
      findUnique: jest.fn().mockResolvedValue({ id: "lead-456" }),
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

describe("Day 6 SLA, Conversion Preservation & Feedback Loop", () => {
  const testLeadId = "lead-456";

  it("should check SLA state successfully (200 OK)", async () => {
    const res = await request(app)
      .post(`/leads/${testLeadId}/sla/check`)
      .send({
        maxResponseTimeMinutes: 30,
        escalationRule: "MANAGER_ALERT"
      });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("success");
  });

  it("should submit feedback loop outcome successfully (201 Created)", async () => {
    const res = await request(app)
      .post(`/leads/${testLeadId}/feedback`)
      .send({
        outcome: "WON",
        reason: "Great pricing",
        feedbackScore: 90
      });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("success");
  });

  it("should convert to deal preserving intelligence (201 Created)", async () => {
    const res = await request(app)
      .post(`/leads/${testLeadId}/convert-to-deal`);

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("success");
  });
});
