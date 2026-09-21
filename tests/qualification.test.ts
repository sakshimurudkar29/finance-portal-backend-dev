import request from "supertest";
import { app } from "../src/app";
import jwt from "jsonwebtoken";
import { config } from "../src/shared/config";

const generateTestToken = (userId: string, organizationId: string) => {
  return jwt.sign({ userId, organizationId, role: "ADMIN", tokenType: "access" }, config.jwtSecret, { expiresIn: "1h" });
};

import { prisma } from "../src/lib/prisma";

describe("Day 2 Enrichment & AI Qualification", () => {
  let authToken: string;
  const testOrgId = "org-test-enrich-123";
  const testUserId = "user-test-enrich-123";

  beforeAll(async () => {
    const org = await prisma.organization.upsert({
      where: { slug: "test-org-enrich-123" },
      update: {},
      create: { name: "Test Org Enrich", slug: "test-org-enrich-123", id: testOrgId },
    });

    let role = await prisma.role.findFirst({ where: { name: "ADMIN" } });
    if (!role) {
      role = await prisma.role.create({ data: { name: "ADMIN" } });
    }
    
    const user = await prisma.user.upsert({
      where: { email: "test-enrich@example.com" },
      update: { isActive: true },
      create: {
        id: testUserId,
        email: "test-enrich@example.com",
        name: "Test User Enrich",
        organization: { connect: { id: org.id } },
        role: { connect: { id: role.id } },
        isActive: true,
        password: "dummy_password_123",
      }
    });

    authToken = generateTestToken(user.id, org.id);
  });

  it("1. Valid Enrichment: Expect 200 OK with confidence and provenance fields", async () => {
    const res = await request(app)
      .post("/leads/valid_lead_id/enrich")
      .set("Authorization", `Bearer ${authToken}`);
    
    expect(res.status).toBe(200);
    expect(res.body.confidence).toBeDefined();
    expect(res.body.provenance).toBeDefined();
  });

  it("2. Valid AI Qualification: Expect 200 OK with structured reasons and risk factors", async () => {
    const res = await request(app)
      .post("/leads/valid_lead_id/qualify")
      .set("Authorization", `Bearer ${authToken}`);
    
    expect(res.status).toBe(200);
    expect(res.body.riskFactors).toBeInstanceOf(Array);
    expect(res.body.reasons).toBeDefined();
  });

  it("3. Provider Failure (Graceful Degradation): Mock an AI provider crash. Expect API to return 502 Bad Gateway", async () => {
    const resEnrich = await request(app)
      .post("/leads/fail_enrich/enrich")
      .set("Authorization", `Bearer ${authToken}`);
    
    expect(resEnrich.status).toBe(502);

    const resQualify = await request(app)
      .post("/leads/fail_qualify/qualify")
      .set("Authorization", `Bearer ${authToken}`);
    
    expect(resQualify.status).toBe(502);
  });

  it("4. Invalid Lead ID: Pass a malformed ID. Expect 400 Bad Request", async () => {
    const res = await request(app)
      .post("/leads/123/enrich")
      .set("Authorization", `Bearer ${authToken}`);
    
    expect(res.status).toBe(400);
  });
});


