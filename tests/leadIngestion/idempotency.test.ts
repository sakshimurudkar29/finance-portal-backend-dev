import { Prisma } from "@prisma/client";

// Mock prisma before importing leadIngestionService
const mockLead = {
  id: "lead_idem_101",
  organizationId: "org_idem_1",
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

const mockPrisma = {
  webhookEvent: {
    findUnique: jest.fn(),
    upsert: jest.fn().mockResolvedValue({ id: "we_101", status: "COMPLETED" }),
  },
  lead: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  leadTag: {
    createMany: jest.fn().mockResolvedValue({ count: 1 }),
  },
  leadNote: {
    create: jest.fn().mockResolvedValue({ id: "note_1" }),
  },
  leadStatusHistory: {
    create: jest.fn().mockResolvedValue({ id: "lsh_1" }),
  },
  leadActivity: {
    create: jest.fn().mockResolvedValue({ id: "act_1", createdAt: new Date(), type: "CREATED", message: "msg" }),
  },
  leadSignal: {
    findUnique: jest.fn(),
    create: jest.fn(),
  },
  leadSignalEvent: {
    upsert: jest.fn().mockResolvedValue({ id: "lse_1" }),
  },
  customer: {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(null),
  },
  contact: {
    findFirst: jest.fn().mockResolvedValue(null),
  },
  $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb(mockPrisma)),
};

jest.mock("../../src/lib/prisma", () => ({
  prisma: mockPrisma,
}));

jest.mock("../../src/services/assignmentEngine.service", () => ({
  assignLeadByRule: jest.fn().mockResolvedValue({ assigned: false }),
}));

jest.mock("../../src/services/automation.service", () => ({
  runAutomation: jest.fn().mockResolvedValue(undefined),
}));

import { leadIngestionService } from "../../src/services/lead/leadIngestion.service";
import { FormLeadPayloadExample } from "../../src/contracts/examples/leadIngestionExamples";

describe("Lead Ingestion - Durable Idempotency Suite", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Webhook / Event ID Idempotency", () => {
    it("should return DUPLICATE_IDEMPOTENT when the exact eventId was already completed", async () => {
      // Mock existing completed webhook event
      mockPrisma.webhookEvent.findUnique.mockResolvedValueOnce({
        id: "we_001",
        organizationId: "org_idem_1",
        source: "WEBSITE_FORM",
        eventId: "evt_dup_999",
        status: "COMPLETED",
      });

      // Mock finding the already created lead
      mockPrisma.lead.findFirst.mockResolvedValueOnce(mockLead);

      const result = await leadIngestionService.ingestLead({
        organizationId: "org_idem_1",
        channel: "FORMS",
        eventId: "evt_dup_999",
        payload: FormLeadPayloadExample,
      });

      expect(result.idempotencyResult).toBe("DUPLICATE_IDEMPOTENT");
      expect(result.isNewLead).toBe(false);
      expect(result.leadId).toBe("lead_idem_101");
      // Verify no new lead was created
      expect(mockPrisma.lead.create).not.toHaveBeenCalled();
    });
  });

  describe("Tenant-Scoped Duplicate Matching", () => {
    it("should enrich existing lead when identical email is ingested within the tenant", async () => {
      // No existing completed webhookEvent
      mockPrisma.webhookEvent.findUnique.mockResolvedValueOnce(null);
      // Lead already exists with this email
      mockPrisma.lead.findFirst.mockResolvedValueOnce(mockLead);
      mockPrisma.lead.findUnique.mockResolvedValueOnce(mockLead);

      const result = await leadIngestionService.ingestLead({
        organizationId: "org_idem_1",
        channel: "FORMS",
        payload: {
          ...FormLeadPayloadExample,
          note: "Customer followed up with extra inquiry",
        },
      });

      expect(result.idempotencyResult).toBe("UPDATED");
      expect(result.isNewLead).toBe(false);
      expect(result.leadId).toBe("lead_idem_101");
      // Should not create duplicate lead
      expect(mockPrisma.lead.create).not.toHaveBeenCalled();
      // Should create updated activity
      expect(mockPrisma.leadActivity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            leadId: "lead_idem_101",
            type: "UPDATED",
          }),
        })
      );
    });
  });

  describe("Concurrent P2002 Race Condition Handling", () => {
    it("should catch Prisma P2002 unique constraint error and resolve existing lead gracefully", async () => {
      mockPrisma.webhookEvent.findUnique.mockResolvedValueOnce(null);

      // In the transaction, simulate concurrent race condition on lead create
      const p2002Error = new Prisma.PrismaClientKnownRequestError(
        "Unique constraint failed on externalId",
        {
          code: "P2002",
          clientVersion: "5.22.0",
        }
      );

      mockPrisma.$transaction.mockRejectedValueOnce(p2002Error);
      // Fallback query finds the concurrently created lead
      mockPrisma.lead.findFirst.mockResolvedValueOnce(mockLead);

      const result = await leadIngestionService.ingestLead({
        organizationId: "org_idem_1",
        channel: "FORMS",
        sourceId: "sub_concurrent_123",
        payload: FormLeadPayloadExample,
      });

      expect(result.idempotencyResult).toBe("DUPLICATE_IDEMPOTENT");
      expect(result.isNewLead).toBe(false);
      expect(result.leadId).toBe("lead_idem_101");
    });
  });
});
