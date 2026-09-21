import request from "supertest";
import { app } from "../src/app";
import { prisma } from "../src/lib/prisma";
import jwt from "jsonwebtoken";
import { config } from "../src/shared/config";

const generateTestToken = (userId: string, organizationId: string) => {
  return jwt.sign({ userId, organizationId, role: "ADMIN", tokenType: "access" }, config.jwtSecret, { expiresIn: "1h" });
};

describe("Day 4: Lead Lifecycle & Nurture Engine", () => {
  let token: string;
  let testLeadId: string;
  const orgId = "org_lifecycle_" + Date.now();
  const userId = "usr_lifecycle_" + Date.now();

  beforeAll(async () => {
    // Make sure we have an org for testing
    const org = await prisma.organization.upsert({
      where: { id: orgId },
      update: {},
      create: { name: "Test Org Lifecycle", slug: orgId, id: orgId },
    });

    let role = await prisma.role.findFirst({ where: { name: "ADMIN" } });
    if (!role) {
      role = await prisma.role.create({ data: { name: "ADMIN" } });
    }
    
    // Create a user for auth
    const user = await prisma.user.upsert({
      where: { email: "test-lifecycle-user@example.com" },
      update: {},
      create: {
        id: userId,
        email: "test-lifecycle-user@example.com",
        name: "Test User",
        organization: { connect: { id: org.id } },
        role: { connect: { id: role.id } },
        isActive: true,
        password: "dummy_password_123",
      }
    });

    token = generateTestToken(user.id, org.id);

    const lead = await prisma.lead.create({
      data: {
        organizationId: orgId,
        name: "Lifecycle Test Lead",
        status: "NEW",
        source: "Test",
      },
    });
    testLeadId = lead.id;
  });

  afterAll(async () => {
    if (testLeadId) {
      await prisma.leadActivity.deleteMany({ where: { leadId: testLeadId } });
      await prisma.leadStatusHistory.deleteMany({ where: { leadId: testLeadId } });
      await prisma.activity.deleteMany({ where: { entityId: testLeadId } });
      await prisma.lead.delete({ where: { id: testLeadId } });
    }
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
  });

  it("should successfully transition lead lifecycle (200 OK)", async () => {
    const res = await request(app)
      .post(`/leads/${testLeadId}/lifecycle/transition`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        toStatus: "WARM",
        reason: "Contacted via email",
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const lead = await prisma.lead.findUnique({ where: { id: testLeadId } });
    expect(lead?.status).toBe("WARM");
  });

  it("should return 400 Bad Request for invalid lifecycle transition", async () => {
    const res = await request(app)
      .post(`/leads/${testLeadId}/lifecycle/transition`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        toStatus: "NEW",
      });

    expect(res.status).toBe(400);
  });

  it("should start nurture workflow (201 Created)", async () => {
    const res = await request(app)
      .post(`/leads/${testLeadId}/nurture/start`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        reason: "Needs more drip campaigns",
        automationTemplateId: "auto_123",
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
  });

  it("should return 400 Bad Request if lead is already in nurture workflow", async () => {
    const res = await request(app)
      .post(`/leads/${testLeadId}/nurture/start`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        reason: "Duplicate start",
      });

    expect(res.status).toBe(400);
  });
});
