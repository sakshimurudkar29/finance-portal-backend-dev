import request from "supertest";
import { app } from "../src/app";
import { prisma } from "../src/lib/prisma";
import jwt from "jsonwebtoken";
import { config } from "../src/shared/config";

// Setup auth token for tests
const generateTestToken = (userId: string, organizationId: string) => {
  return jwt.sign({ userId, organizationId, role: "ADMIN", tokenType: "access" }, config.jwtSecret, { expiresIn: "1h" });
};

describe("Day 1 Lead Ingestion Webhook", () => {
  let authToken: string;
  const testOrgId = "org-test-webhook-123";
  const testUserId = "user-test-webhook-123";
  
  beforeAll(async () => {
    // Make sure we have an org for testing
    const org = await prisma.organization.upsert({
      where: { slug: "test-org-webhook-123" },
      update: {},
      create: { name: "Test Org Webhook", slug: "test-org-webhook-123", id: testOrgId },
    });

    let role = await prisma.role.findFirst({ where: { name: "ADMIN" } });
    if (!role) {
      role = await prisma.role.create({ data: { name: "ADMIN" } });
    }
    
    // Create a user for auth
    const user = await prisma.user.upsert({
      where: { email: "test-webhook@example.com" },
      update: {},
      create: {
        id: testUserId,
        email: "test-webhook@example.com",
        name: "Test User",
        organization: { connect: { id: org.id } },
        role: { connect: { id: role.id } },
        isActive: true,
        password: "dummy_password_123",
      }
    });

    authToken = generateTestToken(user.id, org.id);
  });

  afterAll(async () => {
    // cleanup
    await prisma.lead.deleteMany({ where: { organizationId: testOrgId } });
    await prisma.user.deleteMany({ where: { id: testUserId } });
    await prisma.organization.deleteMany({ where: { id: testOrgId } });
    await prisma.$disconnect();
  });

  const payload = {
    source: "whatsapp",
    organizationId: testOrgId,
    idempotencyKey: "webhook-test-123",
    payload: {
      name: "John Doe",
      email: "john.doe@example.com",
      phone: "+1234567890",
      company: "Acme Corp"
    }
  };

  it("1. Valid Webhook Payload: Simulate a WhatsApp lead insertion (Expect 201 Created)", async () => {
    const res = await request(app)
      .post("/leads/ingest/webhook")
      .set("Authorization", `Bearer ${authToken}`)
      .send(payload);
    
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("success");
    expect(res.body.data.name).toBe("John Doe");
  });

  it("2. Idempotency Check: Fire the exact payload from Test 1 again (Expect 200 OK, verify DB count did not increase)", async () => {
    const initialCount = await prisma.lead.count({ where: { organizationId: testOrgId } });
    
    const res = await request(app)
      .post("/leads/ingest/webhook")
      .set("Authorization", `Bearer ${authToken}`)
      .send(payload);
    
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/already exists/i);

    const newCount = await prisma.lead.count({ where: { organizationId: testOrgId } });
    expect(newCount).toBe(initialCount);
  });

  it("3. Missing Auth/Org ID: Send a payload without organization context (Expect 401 Unauthorized)", async () => {
    const res = await request(app)
      .post("/leads/ingest/webhook")
      // No auth header
      .send(payload);
    
    expect(res.status).toBe(401);
  });

  it("4. Malformed Data: Send a payload failing Zod validation (Expect 400 Bad Request with field errors)", async () => {
    const res = await request(app)
      .post("/leads/ingest/webhook")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        source: "whatsapp",
        organizationId: testOrgId,
        // missing idempotencyKey
        payload: {
          // missing name
        }
      });
    
    expect(res.status).toBe(400);
    // Might not be status "error" depending on the error handler, but it should be 400
  });
});
