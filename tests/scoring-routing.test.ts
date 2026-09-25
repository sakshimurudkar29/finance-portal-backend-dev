import request from "supertest";
import { app } from "../src/app";
import jwt from "jsonwebtoken";
import { config } from "../src/shared/config";
import { prisma } from "../src/lib/prisma";

const generateTestToken = (userId: string, organizationId: string) => {
  return jwt.sign({ userId, organizationId, role: "ADMIN", tokenType: "access" }, config.jwtSecret, { expiresIn: "1h" });
};

describe("Day 3 Scoring & Routing Engine", () => {
  let authToken: string;
  const testOrgId = "org-test-score-123";
  const testUserId = "user-test-score-123";

  beforeAll(async () => {
    try {
      const org = await prisma.organization.upsert({
        where: { slug: "test-org-score-123" },
        update: {},
        create: { name: "Test Org Score", slug: "test-org-score-123", id: testOrgId },
      });

      let role = await prisma.role.findFirst({ where: { name: "ADMIN" } });
      if (!role) {
        role = await prisma.role.create({ data: { name: "ADMIN" } });
      }

      const user = await prisma.user.upsert({
        where: { email: "test-score@example.com" },
        update: { isActive: true },
        create: {
          id: testUserId,
          email: "test-score@example.com",
          name: "Test User Score",
          organization: { connect: { id: org.id } },
          role: { connect: { id: role.id } },
          isActive: true,
          password: "dummy_password_123",
        },
      });

      authToken = generateTestToken(user.id, org.id);
    } catch {
      jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
        if (where.id === testUserId) {
          return {
            id: testUserId,
            isActive: true,
            isSuspended: false,
            organizationId: testOrgId,
            role: "ADMIN",
            email: "test-score@example.com",
          } as any;
        }
        return null;
      });
      authToken = generateTestToken(testUserId, testOrgId);
    }
  });

  it("1. Valid Scoring: Expect 200 OK with correct JSON payload", async () => {
    const res = await request(app)
      .post("/leads/valid_lead_123/score")
      .set("Authorization", `Bearer ${authToken}`);
    
    expect(res.status).toBe(200);
    expect(res.body.score).toBeDefined();
    expect(res.body.confidence).toBeDefined();
    expect(res.body.scoringReasons).toBeInstanceOf(Array);
  });

  it("2. Valid Routing: Expect 200 OK with assignedOwnerId and auditTrail", async () => {
    const res = await request(app)
      .post("/leads/valid_lead_123/route")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        reps: [
          { id: "rep_1", name: "Alice", capacity: 2 },
          { id: "rep_2", name: "Bob", capacity: 5 }
        ]
      });
    
    expect(res.status).toBe(200);
    expect(res.body.assignedOwnerId).toBe("rep_2");
    expect(res.body.routingRuleMatched).toBeDefined();
    expect(res.body.auditTrail).toBeInstanceOf(Array);
  });

  it("3. Routing Capacity Exhausted: Mock 0 capacity for all reps. Expect 503 Service Unavailable", async () => {
    const res = await request(app)
      .post("/leads/valid_lead_123/route")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        reps: [
          { id: "rep_1", name: "Alice", capacity: 0 },
          { id: "rep_2", name: "Bob", capacity: 0 }
        ]
      });
    
    expect(res.status).toBe(503);
  });

  it("4. Invalid Lead ID: Expect 400 Bad Request", async () => {
    const resScore = await request(app)
      .post("/leads/123/score")
      .set("Authorization", `Bearer ${authToken}`);
    expect(resScore.status).toBe(400);

    const resRoute = await request(app)
      .post("/leads/123/route")
      .set("Authorization", `Bearer ${authToken}`);
    expect(resRoute.status).toBe(400);
  });
});
