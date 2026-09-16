import request from "supertest";
import { app } from "../../src/app";
import { signAccessToken } from "../../src/middleware/auth";
import { prisma } from "../../src/lib/prisma";
import {
  FormLeadPayloadExample,
  WhatsAppLeadPayloadExample,
  WebsiteLeadPayloadExample,
} from "../../src/contracts/examples/leadIngestionExamples";

jest.mock("../../src/lib/socket", () => ({
  initSocket: jest.fn(),
  getIO: () => ({
    to: jest.fn().mockReturnValue({ emit: jest.fn() }),
    emit: jest.fn(),
  }),
}));

jest.mock("../../src/services/assignmentEngine.service", () => ({
  assignLeadByRule: jest.fn().mockResolvedValue({ assigned: false }),
}));

jest.mock("../../src/services/automation.service", () => ({
  runAutomation: jest.fn().mockResolvedValue(undefined),
}));

describe("Lead Ingestion REST API Endpoints", () => {
  const orgId = "org_api_alpha";

  const adminToken = signAccessToken({
    userId: "user_api_1",
    role: "ADMIN",
    organizationId: orgId,
  });

  const createdLeadRecord = {
    id: "lead_api_created_101",
    organizationId: orgId,
    name: "Alexander Hamilton",
    email: "alexander.hamilton@treasury-corp.com",
    phone: "+12125550199",
    company: "Treasury Corp",
    status: "NEW",
    source: "WEBSITE_FORM",
    assignedToId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    jest.clearAllMocks();

    jest.spyOn(prisma, "$transaction").mockImplementation(async (cb: any) => cb(prisma));
    jest.spyOn(prisma.user, "findUnique").mockImplementation(async ({ where }: any) => {
      return {
        id: where.id || "user_api_1",
        isActive: true,
        isSuspended: false,
        organizationId: orgId,
        role: "ADMIN",
      } as any;
    });

    jest.spyOn(prisma.organization, "findUnique").mockResolvedValue({ id: orgId, name: "Alpha Corp" } as any);
    jest.spyOn(prisma.webhookEvent, "findUnique").mockResolvedValue(null);
    jest.spyOn(prisma.webhookEvent, "upsert").mockResolvedValue({ id: "we_api_1", status: "COMPLETED" } as any);
    jest.spyOn(prisma.leadActivity, "create").mockResolvedValue({ id: "act_api_1", createdAt: new Date(), type: "CREATED", message: "msg" } as any);
    jest.spyOn(prisma.leadTag, "createMany").mockResolvedValue({ count: 1 });
    jest.spyOn(prisma.leadStatusHistory, "create").mockResolvedValue({ id: "lsh_1" } as any);
    jest.spyOn(prisma.leadNote, "create").mockResolvedValue({ id: "note_1" } as any);
    jest.spyOn(prisma.leadSignal, "findUnique").mockResolvedValue(null);
    jest.spyOn(prisma.leadSignalEvent, "upsert").mockResolvedValue({ id: "lse_1" } as any);
    jest.spyOn(prisma.customer, "findMany").mockResolvedValue([]);
    jest.spyOn(prisma.customer, "findFirst").mockResolvedValue(null);
  });

  describe("POST /leads/ingest", () => {
    it("should reject request without bearer authentication with 401", async () => {
      const res = await request(app)
        .post("/leads/ingest")
        .send({
          channel: "FORMS",
          payload: FormLeadPayloadExample,
        });

      expect(res.status).toBe(401);
    });

    it("should reject request with invalid channel with 400", async () => {
      const res = await request(app)
        .post("/leads/ingest")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          channel: "INVALID_CHANNEL",
          payload: FormLeadPayloadExample,
        });

      expect(res.status).toBe(400);
    });

    it("should successfully ingest lead from Form payload and return 201", async () => {
      jest.spyOn(prisma.lead, "findFirst").mockResolvedValue(null);
      jest.spyOn(prisma.lead, "create").mockResolvedValueOnce(createdLeadRecord as any);
      jest.spyOn(prisma.lead, "findUnique").mockResolvedValue(createdLeadRecord as any);

      const res = await request(app)
        .post("/leads/ingest")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          channel: "FORMS",
          payload: FormLeadPayloadExample,
        });

      expect(res.status).toBe(201);
      expect(res.body.leadId).toBe("lead_api_created_101");
      expect(res.body.channel).toBe("FORMS");
      expect(res.body.isNewLead).toBe(true);
      expect(res.body.idempotencyResult).toBe("PROCESSED");
      expect(res.body.lead.name).toBe("Alexander Hamilton");
    });

    it("should reject request with 401 when an invalid x-webhook-signature header is provided", async () => {
      const res = await request(app)
        .post("/leads/ingest")
        .set("Authorization", `Bearer ${adminToken}`)
        .set("x-webhook-signature", "invalid_hmac_signature_hex_1234567890abcdef")
        .send({
          channel: "FORMS",
          payload: FormLeadPayloadExample,
        });

      expect(res.status).toBe(401);
      expect(res.body.message).toContain("Invalid webhook signature");
    });
  });

  describe("POST /leads/ingest/:channel", () => {
    it("should successfully ingest through channel-scoped endpoint (/leads/ingest/whatsapp)", async () => {
      const waLead = {
        ...createdLeadRecord,
        id: "lead_wa_202",
        name: "Priya Sharma",
        phone: "+15550199999",
      };

      jest.spyOn(prisma.lead, "findFirst").mockResolvedValue(null);
      jest.spyOn(prisma.lead, "create").mockResolvedValueOnce(waLead as any);
      jest.spyOn(prisma.lead, "findUnique").mockResolvedValue(waLead as any);

      const res = await request(app)
        .post("/leads/ingest/whatsapp")
        .set("Authorization", `Bearer ${adminToken}`)
        .send(WhatsAppLeadPayloadExample);

      expect(res.status).toBe(201);
      expect(res.body.leadId).toBe("lead_wa_202");
      expect(res.body.channel).toBe("WHATSAPP");
      expect(res.body.lead.name).toBe("Priya Sharma");
    });

    it("should successfully ingest through /leads/ingest/website", async () => {
      const webLead = {
        ...createdLeadRecord,
        id: "lead_web_303",
        name: "Sarah Connor",
      };

      jest.spyOn(prisma.lead, "findFirst").mockResolvedValue(null);
      jest.spyOn(prisma.lead, "create").mockResolvedValueOnce(webLead as any);
      jest.spyOn(prisma.lead, "findUnique").mockResolvedValue(webLead as any);

      const res = await request(app)
        .post("/leads/ingest/website")
        .set("Authorization", `Bearer ${adminToken}`)
        .send(WebsiteLeadPayloadExample);

      expect(res.status).toBe(201);
      expect(res.body.channel).toBe("WEBSITE");
    });

    it("should return 400 for unsupported channel param", async () => {
      const res = await request(app)
        .post("/leads/ingest/invalidchannel")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({});

      expect(res.status).toBe(400);
    });
  });
});
