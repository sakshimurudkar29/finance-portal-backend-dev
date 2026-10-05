import request from "supertest";
import { prisma } from "../lib/prisma";


jest.mock("../middleware/auth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    req.user = {
      userId: "test-user-id",
      organizationId: "test-org-id",
      role: "ADMIN",
    };
    next();
  },
  requireOrganization: (req: any, res: any, next: any) => next(),
  requireRole: () => () => (req: any, res: any, next: any) => next(),
}));

// ✅ MOCK ACTIVITY
jest.mock("../middleware/activityMiddleware", () => ({
  withActivityLog: () => (handler: any) => handler,
}));

import app from "../app";

describe("CRM Smoke Tests", () => {
  let contactId: string;
  let dealId: string;
  let leadId: string;

  beforeAll(async () => {
    // ✅ SAFE CLEANUP (ONLY TEST DATA)
    await prisma.deal.deleteMany({
      where: { organizationId: "test-org-id" },
    });

    await prisma.contact.deleteMany({
      where: { organizationId: "test-org-id" },
    });

    await prisma.lead.deleteMany({
      where: { organizationId: "test-org-id" },
    });

    // ✅ SAFE ORG
    await prisma.organization.upsert({
      where: { id: "test-org-id" },
      update: {},
      create: {
        id: "test-org-id",
        name: "Test Org",
        slug: "test-org",
      },
    });

    // ✅ SAFE ROLE
    const role = await prisma.role.upsert({
      where: { name: "ADMIN" },
      update: {},
      create: { name: "ADMIN" },
    });

    // ✅ SAFE USER
    await prisma.user.upsert({
      where: { id: "test-user-id" },
      update: {},
      create: {
        id: "test-user-id",
        email: "test@user.com",
        password: "hashedpassword",
        name: "Test User",
        roleId: role.id,
        organizationId: "test-org-id",
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("should create a contact", async () => {
    const res = await request(app).post("/api/contact/create").send({
      name: "Test Contact",
      email: "test@mail.com",
      phone: "9999999999",
    });

    expect(res.status).toBe(201);
    contactId = res.body.id;
  });

  it("should create a lead", async () => {
    const res = await request(app).post("/leads/create-leads").send({
      name: "Test Lead",
      email: "lead@mail.com",
      phone: "8888888888",
    });

    expect(res.status).toBe(201);
    leadId = res.body.id;
  });

  it("should convert lead to deal", async () => {
    const res = await request(app)
      .post(`/leads/${leadId}/convert-to-deal`)
      .send();

    expect(res.status).toBe(201);
    dealId = res.body.id;
  });

  it("should create a deal", async () => {
    const res = await request(app).post("/api/deals/create").send({
      name: "Manual Deal",
      amount: 5000,
      stage: "NEW",
      contactId: contactId,
    });

    expect(res.status).toBe(201);
    dealId = res.body.id;
  });

  it("should assign a deal", async () => {
    const res = await request(app)
      .post(`/api/deals/assign-deal/${dealId}`)
      .send({
        assignedToId: "test-user-id",
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it("should return CRM lead timeline through the crm route", async () => {
    const res = await request(app).get(`/crm/timeline/${leadId}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it("should return CRM lead activity through the crm route", async () => {
    const res = await request(app).get(`/crm/activity/${leadId}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it("should delete a meeting through the shorthand route", async () => {
    const meeting = await prisma.meeting.create({
      data: {
        title: "Test Meeting",
        startTime: new Date(),
        endTime: new Date(Date.now() + 3600000),
        organizationId: "test-org-id",
      },
    });

    const res = await request(app).delete(`/api/meetings/${meeting.id}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const deletedMeeting = await prisma.meeting.findUnique({
      where: { id: meeting.id },
    });

    expect(deletedMeeting).toBeNull();
  });
});